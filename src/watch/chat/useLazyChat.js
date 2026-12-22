import { useEffect, useRef, useState } from "react";

let loaded = null;

// The clock animations run on: it only moves when a frame is drawn.
const clock = () => document.timeline?.currentTime ?? 0;

/**
 * The chat replay component, fetched once `ready` is true; null until then. `after` is how long
 * the placeholder had been up by then (ms), so the panel can pick up its entrance midway.
 * A failed download leaves the placeholder rather than taking the page down.
 */
export default function useLazyChat(ready) {
  const [state, setState] = useState(() => ({ Chat: loaded, after: 0 }));
  const since = useRef(0);
  useEffect(() => {
    since.current = clock();
  }, []);
  useEffect(() => {
    if (!ready || state.Chat) return;
    let live = true;
    import("./ChatReplay").then(
      (m) => {
        loaded = m.default;
        if (live) setState({ Chat: loaded, after: clock() - since.current });
      },
      (error) => console.error(error)
    );
    return () => {
      live = false;
    };
  }, [ready, state.Chat]);
  return state;
}
