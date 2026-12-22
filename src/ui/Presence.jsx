import { memo, useLayoutEffect, useRef, useState } from "react";
import { EASE, hidden } from "../lib/anim";

// Keeps what was last on screen while it animates away.
const Frozen = memo(
  ({ children }) => children,
  (_, next) => next.freeze
);

function Animated({ show, onExited, from, duration, calm, children, ...props }) {
  const ref = useRef(null);
  const running = useRef(null);
  const appeared = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el.animate) {
      if (!show) onExited();
      return;
    }
    const off = hidden(from, calm);
    const keys = Object.keys(off);
    // Read where a half-finished animation had got to before cancelling it, so
    // reopening or closing mid-way carries on from there.
    const read = () => Object.fromEntries(keys.map((k) => [k, k === "height" ? `${el.offsetHeight}px` : getComputedStyle(el)[k]]));
    const now = appeared.current ? read() : null;
    running.current?.cancel();
    appeared.current = true;
    // `height: auto` can't be interpolated to, so measure the shown state.
    const shown = read();
    const frames = show ? [now ?? off, shown] : [now, off];
    const anim = el.animate(frames, { duration, easing: EASE, fill: show ? "backwards" : "forwards" });
    running.current = anim;
    if (!show) anim.onfinish = onExited;
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(
    () => () => {
      running.current?.cancel();
      appeared.current = false;
    },
    []
  );

  return (
    <div ref={ref} {...props}>
      <Frozen freeze={!show}>{children}</Frozen>
    </div>
  );
}

/**
 * Mounts its children in a <div> while `show` is true, animating from `from` on the way in
 * and back to it on the way out. Children are frozen during the exit.
 */
export default function Presence({ show, ...props }) {
  const [mounted, setMounted] = useState(show);
  if (show && !mounted) setMounted(true);
  if (!mounted) return null;
  return <Animated show={show} onExited={() => setMounted(false)} {...props} />;
}
