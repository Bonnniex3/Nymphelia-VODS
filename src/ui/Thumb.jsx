import { useEffect, useRef, useState } from "react";
import { cn } from "../lib/cn";
import { srcSets } from "../lib/thumbs";
import FALLBACK from "../assets/default_thumbnail.webp";

// Native lazy loading starts 1250-2500px ahead on a phone, which on the archive pages is
// most of the page. Lazy thumbnails get their source once they are this close instead.
const MARGIN = "400px";
const waiting = new WeakMap();
let observer;

function whenNear(element, callback) {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) if (entry.isIntersecting) waiting.get(entry.target)?.();
    },
    { rootMargin: MARGIN, scrollMargin: MARGIN }
  );
  waiting.set(element, callback);
  observer.observe(element);
  return () => {
    waiting.delete(element);
    observer.unobserve(element);
  };
}

// What each thumbnail last loaded as. Going back to a page must not wait for the observer (the
// view transition would morph into an empty box), and a larger copy can show it meanwhile.
const loaded = new Map();

// VOD thumbnail that swaps to the branded fallback if the image is missing or fails.
// `sizes` is the rendered width, for picking a resized copy; the default suits the small list slots.
function Picture({ url, className, alt = "", loading = "lazy", sizes = "120px", ...props }) {
  // 0: resized copies, 1: the original file, 2: the fallback.
  const [step, setStep] = useState(url ? 0 : 2);
  const [previous] = useState(() => loaded.get(url));
  const [near, setNear] = useState(() => loading !== "lazy" || previous !== undefined || typeof IntersectionObserver === "undefined");
  const ref = useRef(null);
  const sets = step === 0 ? srcSets(url) : null;
  const src = step < 2 ? url : FALLBACK;

  useEffect(() => {
    if (!near) return whenNear(ref.current, () => setNear(true));
  }, [near]);

  return (
    <picture key={step} className="contents">
      {near && sets && <source type="image/avif" srcSet={sets.avif} sizes={sizes} />}
      {near && sets && <source type="image/webp" srcSet={sets.webp} sizes={sizes} />}
      <img
        ref={ref}
        alt={alt}
        loading={loading}
        decoding="async"
        draggable={false}
        onLoad={(e) => step < 2 && loaded.set(url, e.currentTarget.currentSrc)}
        onError={() => setStep(srcSets(url) && step === 0 ? 1 : 2)}
        className={cn("size-full object-cover", className)}
        style={previous && step < 2 ? { backgroundImage: `url("${previous}")`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
        {...props}
        // Last, so loading and priority are already set when the request starts.
        src={near ? src : undefined}
      />
    </picture>
  );
}

export default function Thumb({ vod, ...props }) {
  const url = vod?.thumbnail_url;
  return <Picture key={url} url={url} {...props} />;
}
