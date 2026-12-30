// Set E2E_PORT_OFFSET to run the suite in several checkouts at the same time
const offset = Number(process.env.E2E_PORT_OFFSET || 0);

export const apiPort = 3006 + offset;
// The client expects the API one port below its own (client/src/io.js)
export const serverPort = 3119 + offset;
export const clientPort = 3120 + offset;
export const mockApi = `http://localhost:${apiPort}`;
