import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import net from "node:net";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { WebSocketServer } from "ws";
import logger from "../../server/lib/logger.js";
import memory from "../../server/lib/memory.js";
import mempool from "../../server/lib/mempool.js";

const RECONNECT_DELAY = 10000;
const CONNECTION_TIMEOUT = 10000;

const startMempool = async (port = 0) => {
  const server = new WebSocketServer({ host: "127.0.0.1", port });
  server.on("connection", (socket) =>
    socket.send(JSON.stringify({ mempoolInfo: {} }))
  );
  await once(server, "listening");
  return server;
};

const stop = async (server) => {
  for (const socket of server.clients) socket.terminate();
  await new Promise((resolve) => server.close(resolve));
};

// Mocks setTimeout, so the test decides when the reconnect delay has passed
const setup = (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const warning = t.mock.method(logger, "warning");
  const states = [];
  const io = new EventEmitter();
  io.on("updateState", ({ websocketState, ...rest }) => {
    // A status change must not resend the database
    assert.deepEqual(rest, {});
    if (websocketState) states.push(websocketState);
  });

  const connect = (port) => {
    memory.db = { api: `http://127.0.0.1:${port}`, collections: {} };
    mempool.reconnect(io);
  };
  const waitForState = async (state) => {
    while (states.at(-1) !== state) await once(io, "updateState");
  };
  // Lets a second event from the same failure arrive before counting
  const settle = async () => {
    for (let turn = 0; turn < 20; turn++) await nextTurn();
  };
  // One delay after a failure starts exactly one new attempt
  const retry = async () => {
    await settle();
    const before = states.length;
    t.mock.timers.tick(RECONNECT_DELAY);
    assert.deepEqual(states.slice(before), ["CONNECTING"]);
    const skipped = warning.mock.calls.filter(({ arguments: [message] }) =>
      message.startsWith("Already attempting to connect")
    );
    assert.equal(skipped.length, 0);
  };

  return { states, connect, waitForState, retry };
};

test("keeps retrying until a stopped server comes back", { timeout: 10000 }, async (t) => {
  const { connect, waitForState, retry } = setup(t);
  let server = await startMempool();
  const { port } = server.address();
  t.after(() => stop(server));

  connect(port);
  await waitForState("CONNECTED");

  await stop(server);
  await waitForState("DISCONNECTED");

  // Refused connections, well past the old limit of ten
  for (let attempt = 0; attempt < 15; attempt++) {
    await retry();
    await waitForState("ERROR");
  }

  server = await startMempool(port);
  await retry();
  await waitForState("CONNECTED");
});

test("a stalled upgrade that drops after the timeout is retried once", { timeout: 10000 }, async (t) => {
  const { connect, waitForState, retry } = setup(t);
  // Accepts the connection and never answers the upgrade request
  const server = net.createServer((socket) => socket.on("error", () => {}));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());

  const accepted = once(server, "connection");
  connect(server.address().port);
  const [stalled] = await accepted;

  t.mock.timers.tick(CONNECTION_TIMEOUT);
  await waitForState("ERROR");
  stalled.destroy();

  const retried = once(server, "connection");
  await retry();
  const [second] = await retried;
  second.destroy();
  await waitForState("ERROR");
});

test("a message that is not JSON is ignored", { timeout: 10000 }, async (t) => {
  const { connect, waitForState } = setup(t);
  t.mock.method(logger, "error");
  const server = await startMempool();
  server.on("connection", (socket) => socket.send("<html>Bad gateway</html>"));
  t.after(() => stop(server));

  connect(server.address().port);
  await waitForState("CONNECTED");
  while (logger.error.mock.callCount() === 0) await nextTurn();

  assert.match(logger.error.mock.calls[0].arguments[0], /Failed to parse/);
});
