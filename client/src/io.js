import { createSocket } from "./utils/socket.js";

const url = new URL("/ws", window.location.href);
url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
if (process.env.NODE_ENV === "development") {
  // The React dev server and the e2e harness run the API on separate ports.
  const apiPorts = { 3118: "3117", 3120: "3119" };
  url.port = apiPorts[url.port] ?? url.port;
}
const socketIO = createSocket(url.href);

// Log the connection URL for debugging
console.log(`Connecting to WebSocket at ${url.href}`);

socketIO.on("disconnect", (socket) => {
  console.log(`socket disconnect`, socket);
});
window.socketIO = socketIO;

window.addEventListener("beforeunload", function () {
  socketIO.disconnect();
});

export default socketIO;
