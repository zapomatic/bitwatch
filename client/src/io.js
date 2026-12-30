import { createSocket } from "./utils/socket.js";

const url = new URL("/ws", window.location.href);
url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
if (process.env.NODE_ENV === "development") {
  // npm run dev and the browser tests serve the API one port below the page
  url.port -= 1;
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
