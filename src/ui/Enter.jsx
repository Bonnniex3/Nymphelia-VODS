import { useEnter } from "../lib/anim";

// An element that animates in from `from` (see lib/anim.js).
export default function Enter({ as: Tag = "div", from, duration, delay, calm, ...props }) {
  const ref = useEnter(from, { duration, delay, calm });
  return <Tag ref={ref} {...props} />;
}
