// the in-memory queue reference

const queue = {
  items: [],
  lastProcessedTime: 0,
};

// Checks already taken off the waiting queue can still be renamed.
export const activeItems = new Set();

export default queue;
