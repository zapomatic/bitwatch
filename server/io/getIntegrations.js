import memory from "../lib/memory.js";

export default async () => {
  // The bot token is write-only: clients only learn whether one is saved.
  const { token, ...telegram } = memory.db.telegram || {};
  return { telegram: { ...telegram, hasToken: Boolean(token) } };
};
