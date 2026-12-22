import { startTransition } from "react";
import { createRoot } from "react-dom/client";
// Subsetted faces (scripts/vite/font-subset.mjs).
import "virtual:fonts.css";
import "./styles/index.css";
import App from "./App";
import { initFx } from "./fx/perf";
import { steadyCssAnimations } from "./fx/steadyCss";
import { watchForWideText } from "./styles/fonts";

watchForWideText();

// Pick full or lite effects before the first paint (src/fx/perf.js).
initFx();
steadyCssAnimations();

// As a transition, so the first render yields to the browser instead of being one long task.
const root = createRoot(document.getElementById("root"));
startTransition(() => root.render(<App />));
