import socketIO from "../io/index.js";
import http from "http";
import https from "https";
import memory from "./memory.js";
import logger, { shortAddress } from "./logger.js";
import { trimTrailingSlashes } from "./normalizeUrl.js";

// Socket inactivity limit: a reply that sends nothing (or stalls mid-body) for
// this long is abandoned so the queue can move on to the next address.
const REQUEST_TIMEOUT_MS = 30000;

const attemptCall = async (addr, testResponse, timeoutMs = REQUEST_TIMEOUT_MS) => {
  return new Promise((resolve, reject) => {
    // Throws on a missing or invalid endpoint; the caller reports that as an error
    const api = new URL(memory.db.api);
    const options = {
      headers: {
        Origin: api.origin,
        "User-Agent": `Bitwatch`,
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Content-Type": "application/json;charset=UTF-8",
        "Content-Length": 0,
        Connection: "keep-alive",
      },
      method: "GET",
      // URLs bracket IPv6 hosts ("[::1]"), but the request needs the bare address
      host: api.hostname.replace(/^\[(.*)\]$/, "$1"),
      port: api.port || (api.protocol === "https:" ? 443 : 80),
      path: `${trimTrailingSlashes(api.pathname)}/api/address/${addr}`,
    };

    // If we have a test response, add it to the headers
    if (testResponse) {
      logger.debug(`getAddressBalance with test response for ${addr}`);
      options.headers["x-test-response"] = testResponse;
    }

    const req = (api.protocol === "https:" ? https : http).request(
      options,
      function (res) {
        const { statusCode } = res;
        res.setEncoding("utf8");
        let body = "";
        res.on("aborted", function () {
          reject({ error: true, message: "Response aborted" });
        });
        res.on("error", function (e) {
          reject({ error: true, message: `Response error: ${e.message}` });
        });
        res.on("data", function (d) {
          body += d;
        });
        res.on("end", function () {
          if (statusCode !== 200) {
            logger.error(
              `API error for ${shortAddress(addr)}: HTTP ${statusCode}`
            );
            reject({
              error: true,
              message: `API error: ${statusCode} ${body.slice(0, 200)}`,
            });
            return;
          }

          let json;
          try {
            json = JSON.parse(body);
          } catch {
            logger.error(
              `Failed to parse JSON response for ${shortAddress(addr)}`
            );
            reject({ error: true, message: "Invalid JSON response" });
            return;
          }
          if (!json || typeof json.chain_stats !== "object" || !json.chain_stats) {
            logger.error(
              `Response for ${shortAddress(addr)} is missing chain_stats`
            );
            reject({ error: true, message: "Invalid API response: missing chain_stats" });
            return;
          }

          const result = {
            actual: {
              chain_in: json.chain_stats?.funded_txo_sum || 0,
              chain_out: json.chain_stats?.spent_txo_sum || 0,
              mempool_in: json.mempool_stats?.funded_txo_sum || 0,
              mempool_out: json.mempool_stats?.spent_txo_sum || 0,
              tx_count:
                (json.chain_stats?.tx_count || 0) +
                (json.mempool_stats?.tx_count || 0),
            },
          };

          logger.debug(
            `Balance ${addr}: chain (in=${result.actual.chain_in}, out=${result.actual.chain_out}), mempool (in=${result.actual.mempool_in}, out=${result.actual.mempool_out})`
          );
          resolve(result);
        });
      }
    );
    // Socket inactivity timeout: covers no reply at all and a reply that stalls
    // mid-body. Destroying the request makes the promise settle exactly once
    // (the later "error" event is a no-op on an already-rejected promise).
    req.setTimeout(timeoutMs, () => {
      const message = `Request timed out after ${timeoutMs}ms`;
      logger.error(`Timeout for ${shortAddress(addr)}: ${message}`);
      reject({ error: true, message });
      req.destroy();
    });

    req.on("error", (e) => {
      if (e.statusCode === 504) {
        logger.warning(
          `Server capacity exceeded for ${shortAddress(addr)} - address will be ignored`
        );
        reject({ error: true, message: "Server capacity exceeded" });
      } else {
        logger.error(
          `Network error fetching balance for ${shortAddress(addr)}`
        );
        reject({ error: true, message: `Network error: ${e.message}` });
      }
    });

    req.end();
  });
};

export default async (
  addr,
  onRateLimit,
  testResponse,
  { timeoutMs = REQUEST_TIMEOUT_MS } = {}
) => {
  let retryCount = 0;
  const maxRetries = 5;
  const baseDelay = 2000; // Start with 2 seconds

  while (retryCount < maxRetries) {
    const result = await attemptCall(addr, testResponse, timeoutMs).catch((e) => {
      return { error: true, message: e.message };
    });
    if (!result.error) {
      // If we got here after retries, notify that API is good again
      if (retryCount > 0) {
        socketIO.io.emit("updateState", {
          collections: memory.db.collections,
          apiState: "GOOD",
        });
      }
      return {
        actual: {
          chain_in: result.actual?.chain_in ?? 0,
          chain_out: result.actual?.chain_out ?? 0,
          mempool_in: result.actual?.mempool_in ?? 0,
          mempool_out: result.actual?.mempool_out ?? 0,
          tx_count: result.actual?.tx_count ?? 0,
        },
      };
    }

    // Check if it's a rate limit error
    if (
      result.message?.includes("429") ||
      result.message?.includes("Too Many Requests")
    ) {
      retryCount++;
      if (retryCount === maxRetries) {
        logger.error(
          `Rate limit exceeded for ${shortAddress(addr)} after ${maxRetries} retries`
        );
        return {
          error: true,
          message: "Rate limit exceeded (429). Please try again later.",
        };
      }

      // Calculate exponential backoff delay
      const delay = baseDelay * Math.pow(2, retryCount - 1);
      logger.warning(
        `Rate limited for ${shortAddress(addr)}, retrying in ${delay}ms (attempt ${retryCount}/${maxRetries})`
      );

      // Notify about rate limit through callback if provided
      if (onRateLimit) {
        onRateLimit(delay, retryCount, maxRetries);
      }

      await new Promise((resolve) => setTimeout(resolve, delay));
      continue;
    }

    // For other errors, return immediately
    return { error: true, message: result.message };
  }

  return { error: true, message: "Max retries exceeded" };
};
