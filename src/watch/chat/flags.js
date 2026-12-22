export const OPEN_KEY = "nym-chat-open";

export const readFlag = (key) => {
  try {
    return localStorage.getItem(key) !== "0";
  } catch {
    return true;
  }
};
export const saveFlag = (key, on) => {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    /* storage blocked: the preference is a nicety */
  }
};
