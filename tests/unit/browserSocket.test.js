import assert from "node:assert/strict";
import { test } from "node:test";
import { createSocket } from "../../client/src/utils/socket.js";

const LOST = "Connection lost. Please try again.";

const start = (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const connections = [];

  class FakeWebSocket {
    static OPEN = 1;
    readyState = 0;
    sent = [];

    constructor() {
      connections.push(this);
    }

    send(message) {
      assert.equal(this.readyState, FakeWebSocket.OPEN);
      this.sent.push(JSON.parse(message));
    }

    open() {
      this.readyState = FakeWebSocket.OPEN;
      this.onopen();
    }

    receive(data) {
      this.onmessage({ data });
    }

    close() {
      this.readyState = 2;
    }

    drop() {
      this.readyState = 3;
      this.onclose();
    }
  }

  globalThis.window = { WebSocket: FakeWebSocket };
  const socket = createSocket("ws://localhost/ws");
  t.after(() => {
    socket.disconnect();
    delete globalThis.window;
  });
  return { socket, connections };
};

test("flushes requests made before the first open in order and matches acks across reconnects", (t) => {
  const { socket, connections } = start(t);
  const events = [];
  socket.on("connect", () => events.push("connect"));
  socket.on("disconnect", () => events.push("disconnect"));
  const [first] = connections;

  socket.emit("requestState");
  socket.emit("getConfig", {}, (data) => events.push(data));
  assert.deepEqual(first.sent, []);
  first.open();
  assert.deepEqual(first.sent, [
    { event: "requestState" },
    { event: "getConfig", data: {}, id: 0 },
  ]);
  first.receive('{"ack":0,"data":{"apiDelay":1}}');
  first.receive('{"ack":0,"data":{"apiDelay":2}}');
  socket.emit("saveConfig", {}, (data) => events.push(data));
  first.drop();

  t.mock.timers.tick(999);
  assert.equal(connections.length, 1);
  t.mock.timers.tick(1);
  const second = connections[1];
  second.open();
  socket.emit("getConfig", {}, (data) => events.push(data));
  const [{ id }] = second.sent;
  second.receive('{"ack":1,"data":{}}');
  second.receive(JSON.stringify({ ack: id, data: { apiDelay: 3 } }));
  assert.deepEqual(events, [
    "connect",
    { apiDelay: 1 },
    { error: LOST },
    "disconnect",
    "connect",
    { apiDelay: 3 },
  ]);
});

test("a failed first connection settles the requests waiting for it and never sends them", (t) => {
  const { socket, connections } = start(t);
  const replies = [];
  socket.emit("requestState");
  socket.emit("getConfig", {}, (data) => replies.push(data));
  connections[0].drop();
  assert.deepEqual(replies, [{ error: LOST }]);

  t.mock.timers.tick(1000);
  const [, second] = connections;
  second.open();
  assert.deepEqual(second.sent, []);
  assert.deepEqual(replies, [{ error: LOST }]);
});

for (const opened of [true, false]) {
  const when = opened ? "after a drop" : "after a failed first connection";
  test(`requests made while disconnected ${when} fail at once and are not replayed`, (t) => {
    const { socket, connections } = start(t);
    const replies = [];
    const save = () => socket.emit("saveConfig", {}, (data) => replies.push(data));
    if (opened) connections[0].open();
    connections[0].drop();

    socket.emit("requestState");
    save();
    assert.deepEqual(replies, [{ error: LOST }]);
    // Still disconnected while the next attempt is under way
    t.mock.timers.tick(1000);
    save();
    assert.deepEqual(replies, [{ error: LOST }, { error: LOST }]);

    const [, second] = connections;
    second.open();
    assert.deepEqual(second.sent, []);
  });
}

test("reconnects after 45 seconds of silence even if the old socket never closes", (t) => {
  const { socket, connections } = start(t);
  const [first] = connections;
  let disconnects = 0;
  socket.on("disconnect", () => disconnects++);
  first.open();
  t.mock.timers.tick(25000);
  first.receive('{"event":"ping"}');
  t.mock.timers.tick(44999);
  first.receive("{");
  assert.equal(first.readyState, 1);
  assert.equal(disconnects, 0);
  t.mock.timers.tick(1);
  assert.equal(first.readyState, 2);
  assert.equal(disconnects, 1);
  t.mock.timers.tick(1000);
  assert.equal(connections.length, 2);
  connections[1].open();
  first.drop();
  assert.equal(disconnects, 1);
});

test("caps retries at five seconds, resets on a successful connection, and stops on disconnect", (t) => {
  const { socket, connections } = start(t);
  for (const delay of [1000, 2000, 4000, 5000, 5000]) {
    const count = connections.length;
    connections.at(-1).drop();
    t.mock.timers.tick(delay - 1);
    assert.equal(connections.length, count);
    t.mock.timers.tick(1);
    assert.equal(connections.length, count + 1);
  }
  connections.at(-1).open();
  connections.at(-1).drop();
  t.mock.timers.tick(1000);
  assert.equal(connections.length, 7);
  connections.at(-1).drop();
  socket.disconnect();
  t.mock.timers.tick(5000);
  assert.equal(connections.length, 7);
});

test("settles requests in flight when the connection drops, once, and ignores their late acks", (t) => {
  const { socket, connections } = start(t);
  const replies = [];
  socket.emit("saveIntegrations", {}, (data) => replies.push(data));
  const [first] = connections;
  first.open();
  first.drop();
  assert.deepEqual(replies, [{ error: LOST }]);

  t.mock.timers.tick(1000);
  const [, second] = connections;
  second.open();
  second.receive('{"ack":0,"data":{"success":true}}');
  assert.deepEqual(replies, [{ error: LOST }]);
});

test("a throwing callback does not stop other callbacks or the reconnect, and a re-emit from a callback fails at once", (t) => {
  t.mock.method(console, "error", () => {});
  const { socket, connections } = start(t);
  const [first] = connections;
  const replies = [];
  socket.emit("first", {}, () => {
    throw new Error("boom");
  });
  socket.emit("second", {}, (data) => {
    replies.push(data);
    socket.emit("retry", {}, (data) => replies.push(data));
  });
  first.open();
  first.drop();
  assert.deepEqual(replies, [{ error: LOST }, { error: LOST }]);

  t.mock.timers.tick(1000);
  assert.equal(connections.length, 2);
  const [, second] = connections;
  second.open();
  assert.deepEqual(second.sent, []);
});

test("disconnect settles requests that were never sent, and later ones at once until it opens again", (t) => {
  const { socket, connections } = start(t);
  const replies = [];
  const load = () => socket.emit("getConfig", {}, (data) => replies.push(data));
  socket.emit("requestState");
  load();
  socket.disconnect();
  assert.deepEqual(replies, [{ error: LOST }]);

  socket.emit("requestState");
  load();
  assert.deepEqual(replies, [{ error: LOST }, { error: LOST }]);

  socket.connect();
  load();
  assert.deepEqual(replies, [{ error: LOST }, { error: LOST }, { error: LOST }]);
  connections[1].open();
  assert.deepEqual(connections[1].sent, []);
});

test("reports whether it is connected, for code that starts listening late", (t) => {
  const { socket, connections } = start(t);
  assert.equal(socket.connected, false);
  connections[0].open();
  assert.equal(socket.connected, true);
  connections[0].drop();
  assert.equal(socket.connected, false);
});

test("connects again after disconnect, with the backoff reset and the old socket ignored", (t) => {
  const { socket, connections } = start(t);
  const events = [];
  socket.on("connect", () => events.push("connect"));
  socket.on("disconnect", () => events.push("disconnect"));
  socket.on("ping", () => events.push("ping"));
  connections[0].drop();
  t.mock.timers.tick(1000);
  const [, first] = connections;
  first.open();

  socket.disconnect();
  assert.equal(socket.connected, false);
  assert.deepEqual(events, ["connect", "disconnect"]);
  socket.connect();
  assert.equal(connections.length, 3);
  const [, , second] = connections;
  second.open();
  first.receive('{"event":"ping"}');
  first.drop();
  assert.equal(socket.connected, true);
  assert.deepEqual(events, ["connect", "disconnect", "connect"]);

  second.drop();
  t.mock.timers.tick(1000);
  assert.equal(connections.length, 4);
});

test("a disconnect before the connection opens fires no event and starts the backoff over", (t) => {
  const { socket, connections } = start(t);
  let disconnects = 0;
  socket.on("disconnect", () => disconnects++);
  connections[0].drop();
  t.mock.timers.tick(1000);
  socket.disconnect();
  socket.connect();
  connections[1].drop();
  assert.equal(disconnects, 0);
  connections[2].drop();
  t.mock.timers.tick(1000);
  assert.equal(connections.length, 4);
});

test("connect does nothing while connecting, open or waiting to retry", (t) => {
  const { socket, connections } = start(t);
  socket.connect();
  connections[0].open();
  socket.connect();
  assert.equal(connections.length, 1);
  connections[0].drop();
  socket.connect();
  assert.equal(connections.length, 1);
  t.mock.timers.tick(1000);
  assert.equal(connections.length, 2);
});
