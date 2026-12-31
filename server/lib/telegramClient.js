import { EventEmitter } from "node:events";
import { openAsBlob } from "node:fs";
import { basename } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const POLL_INTERVAL = 300;
const POLL_TIMEOUT = 30;
const REQUEST_TIMEOUT = 45_000;

const telegramError = (code, message, response) =>
  Object.assign(new Error(`${code}: ${message}`), { code, response });

export default class TelegramClient extends EventEmitter {
  #token;
  #base;
  #handlers = [];
  #controller;
  #polling;
  #offset = 0;

  constructor(token, { baseUrl = "https://api.telegram.org" } = {}) {
    super();
    this.#token = token;
    const pathToken = encodeURIComponent(token).replaceAll("%3A", ":");
    this.#base = `${baseUrl}/bot${pathToken}/`;
  }

  async #request(method, params = {}, { form, signal } = {}) {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT);
    let response, text;
    try {
      response = await fetch(this.#base + method, {
        method: "POST",
        redirect: "error",
        ...(form
          ? { body: form }
          : {
              headers: { "content-type": "application/json" },
              body: JSON.stringify(params),
            }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      text = await response.text();
    } catch {
      // Fetch errors and their causes can include the request URL.
      throw telegramError("EFATAL", "Telegram request failed");
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw telegramError("EPARSE", "Invalid JSON from Telegram", {
        statusCode: response.status,
      });
    }
    if (response.ok && data?.ok === true) return data.result;

    // Only retain fields callers need. A server may echo the token in its reply.
    const description =
      typeof data?.description === "string"
        ? data.description.replace(/%3a/gi, ":").replaceAll(this.#token, "[redacted]")
        : "Telegram rejected the request";
    throw telegramError("ETELEGRAM", `${response.status} ${description}`, {
      statusCode: response.status,
      body: { description },
    });
  }

  getMe() {
    return this.#request("getMe");
  }

  sendMessage(chat_id, text, options) {
    return this.#request("sendMessage", { ...options, chat_id, text });
  }

  async sendDocument(chatId, document, { caption, filename = "db.json" } = {}) {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    if (caption !== undefined) form.set("caption", caption);
    if (typeof document === "string") {
      let file;
      try {
        file = await openAsBlob(document, { type: "application/json" });
      } catch {
        throw telegramError("EFATAL", "Unable to open Telegram attachment");
      }
      form.set("document", file, basename(document));
    } else {
      const file = new Blob([document], { type: "application/json" });
      form.set("document", file, filename);
    }
    return this.#request("sendDocument", {}, { form });
  }

  onText(pattern, handler) {
    this.#handlers.push([pattern, handler]);
  }

  isPolling() {
    return Boolean(this.#polling);
  }

  startPolling() {
    if (!this.#polling) {
      this.#controller = new AbortController();
      this.#polling = this.#poll(this.#controller.signal).finally(() => {
        this.#controller = undefined;
        this.#polling = undefined;
      });
    }
    return this.#polling;
  }

  async stopPolling() {
    this.#controller?.abort();
    await this.#polling;
  }

  async confirmUpdates() {
    if (this.#offset) {
      await this.#request("getUpdates", {
        offset: this.#offset,
        limit: 1,
        timeout: 0,
      });
    }
  }

  async #getUpdates(signal) {
    const params = { offset: this.#offset, timeout: POLL_TIMEOUT };
    try {
      return await this.#request("getUpdates", params, { signal });
    } catch (error) {
      if (signal.aborted || error.response?.statusCode !== 409) throw error;
      await this.#request("deleteWebhook", {}, { signal });
      return this.#request("getUpdates", params, { signal });
    }
  }

  async #poll(signal) {
    while (!signal.aborted) {
      try {
        const updates = await this.#getUpdates(signal);
        for (const { update_id, message } of updates) {
          if (signal.aborted) return;
          this.#offset = update_id + 1;
          if (!message) continue;

          this.emit("message", message);
          if (!message.text) continue;
          for (const [pattern, handler] of this.#handlers) {
            pattern.lastIndex = 0;
            const match = pattern.exec(message.text);
            if (match) handler(message, match);
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        this.emit("polling_error", error);
      }

      try {
        await delay(POLL_INTERVAL, undefined, { signal });
      } catch (error) {
        if (!signal.aborted) throw error;
      }
    }
  }
}
