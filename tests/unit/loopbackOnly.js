// Preloaded into the server spawned by monitoring.test.js so that it cannot
// reach anything outside this machine, such as Telegram or mempool.space.
import net from "node:net";
import { setImmediate } from "node:timers";

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  // net.connect() passes its arguments on as one [options, callback] array
  const [first, second] = Array.isArray(args[0]) ? args[0] : args;
  const { host, path } =
    typeof first === "object" ? first : { host: second, path: undefined };
  if (path || !host || ["127.0.0.1", "localhost", "::1"].includes(host)) {
    return connect.apply(this, args);
  }
  console.log(`Blocked connection to ${host}`);
  // Deferred so that the caller has attached its error listener
  setImmediate(() => this.destroy(new Error(`Blocked connection to ${host}`)));
  return this;
};
