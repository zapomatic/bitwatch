import assert from "node:assert/strict";
import { test } from "node:test";
import { createSocket } from "../../client/src/utils/socket.js";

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

test("flushes queued messages in order and matches acks across reconnects", (t) => {
  const { socket, connections } = start(t);
  const events = [];
  socket.on("connect", () => events.push("connect"));
  socket.on("disconnect", () => events.push("disconnect"));
  const [first] = connections;

  socket.emit("getConfig", {}, (data) => events.push(data));
  assert.deepEqual(first.sent, []);
  first.open();
  assert.deepEqual(first.sent, [{ event: "getConfig", data: {}, id: 0 }]);
  first.receive('{"ack":0,"data":{"apiDelay":1}}');
  first.receive('{"ack":0,"data":{"apiDelay":2}}');
  socket.emit("saveConfig", {}, () => assert.fail("an old ack was delivered"));
  first.drop();

  socket.emit("requestState");
  socket.emit("getConfig", {}, (data) => events.push(data));
  t.mock.timers.tick(999);
  assert.equal(connections.length, 1);
  t.mock.timers.tick(1);
  const second = connections[1];
  second.open();
  assert.deepEqual(second.sent, [
    { event: "requestState" },
    { event: "getConfig", data: {}, id: 2 },
  ]);
  second.receive('{"ack":1,"data":{}}');
  second.receive('{"ack":2,"data":{"apiDelay":3}}');
  assert.deepEqual(events, [
    "connect", { apiDelay: 1 }, "disconnect", "connect", { apiDelay: 3 },
  ]);
});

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
