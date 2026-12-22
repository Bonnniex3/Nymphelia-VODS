import { useEffect, useState } from "react";

let loaded = null;

/**
 * The chat replay component, fetched once `ready` is true; null until then.
 * A failed download leaves the placeholder rather than taking the page down.
 */
export default function useLazyChat(ready) {
  const [chat, setChat] = useState(() => loaded);
  useEffect(() => {
    if (!ready || chat) return;
    let live = true;
    import("./ChatReplay").then(
      (m) => {
        loaded = m.default;
        if (live) setChat(() => m.default);
      },
      (error) => console.error(error)
    );
    return () => {
      live = false;
    };
  }, [ready, chat]);
  return chat;
}
