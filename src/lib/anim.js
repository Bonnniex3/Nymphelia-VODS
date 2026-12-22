import { useState } from "react";

// Entrance and exit animations on the Web Animations API. A keyframe here describes the
// hidden state only; the shown state is whatever the element's own styles say.
export const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

// `calm` honours reduced motion the way the watch page does: fade, but don't move.
export const hidden = (from, calm) => {
  if (!calm || !window.matchMedia("(prefers-reduced-motion: reduce)").matches) return from;
  const still = { ...from };
  delete still.transform;
  return still;
};

// Ref callback that plays the entrance once, when the element is first attached.
// Timings are read at mount, so later prop changes don't restart it.
export function useEnter(from, { duration, delay = 0, calm = false } = {}) {
  const [ref] = useState(() => (el) => {
    if (!el?.animate || !from) return undefined;
    const anim = el.animate([{ ...hidden(from, calm), offset: 0 }], { duration, delay, easing: EASE, fill: "backwards" });
    return () => anim.cancel();
  });
  return ref;
}
