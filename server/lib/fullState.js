import memory from "./memory.js";
import queue from "./queue/index.js";

// Everything the Watch List needs, sent on connect and on request
export default () => ({
  collections: memory.db.collections,
  monitor: memory.db.monitor,
  api: memory.db.api,
  mempoolUI: memory.db.mempoolUI,
  queueLength: queue.items.length,
});
