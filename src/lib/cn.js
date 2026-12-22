import { clsx } from "clsx";

// Joins class names. It does not merge conflicting utilities: a component default
// meant to be overridable is written `[:where(&)]:…` (see ui/Button.jsx).
export const cn = (...inputs) => clsx(inputs);
