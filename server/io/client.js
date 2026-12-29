import pjson from "../../package.json" with { type: "json" };
import memory from "../lib/memory.js";
import queue from "../lib/queue/index.js";

export default async () => {
  return {
    version: pjson.version,
    collections: memory.db.collections,
    websocketState: memory.state.websocketState,
    apiState: memory.state.apiState,
    queue,
    monitor: memory.db.monitor
  };
}; 