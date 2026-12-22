// Route-level code splitting. The player pulls in Video.js, so it is loaded on
// demand through the router's `lazy` (navigation waits for the chunk, so a view
// transition never snapshots a loading fallback) and warmed up on card hover.
// The home page's extras are split off too, so the other pages don't pay for them.
export const loadHome = () => import("./home/Home");
export const loadWatch = () => import("./watch/Watch");
export const loadNotFound = () => import("./shell/NotFound");

export const preloadWatch = () => {
  loadWatch();
};
