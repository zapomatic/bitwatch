// Browser storage can be blocked, full or hold anything. Even reading
// window.localStorage can throw, so nothing here lets an error reach the UI.
export const readStoredJson = (key) => {
  try {
    return JSON.parse(window.localStorage.getItem(key));
  } catch (error) {
    console.warn(`Failed to read ${key} from localStorage:`, error);
    return null;
  }
};

// Tells a missing entry from an unreadable one, which both read as null
export const hasStoredValue = (key) => {
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
};

export const writeStoredJson = (key, value) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn(`Failed to save ${key} to localStorage:`, error);
  }
};

const DISPLAY_UNIT_KEY = "bitwatch_display_unit";

// true shows balances in BTC, the default
export const getStoredDisplayUnit = () => {
  const stored = readStoredJson(DISPLAY_UNIT_KEY);
  return typeof stored === "boolean" ? stored : true;
};

export const setStoredDisplayUnit = (displayBtc) =>
  writeStoredJson(DISPLAY_UNIT_KEY, displayBtc);
