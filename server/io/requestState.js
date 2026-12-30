import fullState from "../lib/fullState.js";
import logger from "../lib/logger.js";

export default async ({ socketID, io }) => {
  logger.info(`Client ${socketID} requested state update`);

  // Emit the current state to the requesting client
  io.to(socketID).emit("updateState", fullState());

  return { success: true };
};
