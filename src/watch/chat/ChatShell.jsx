// The parts of chat_replay.log that are on screen before its code has loaded.
import { useState } from "react";
import { ChevronDown, MessageSquareText } from "lucide-react";
import { useEnter } from "../../lib/anim";
import { cn } from "../../lib/cn";
import Window from "../../ui/Window";
import { EYEBROW, RISE_FROM, RISE_MS } from "../tw";
import { OPEN_KEY, readFlag, saveFlag } from "./flags";

export function Skeleton() {
  return (
    <div role="status" aria-label="Loading chat" className="flex h-full flex-col justify-end gap-2.5 p-3">
      {[64, 42, 80, 30, 72, 54].map((w, i) => (
        <div key={i} aria-hidden="true" className="flex items-center gap-2">
          <span className="h-2.5 w-11 shrink-0 rounded-full bg-panel-3" />
          <span className="size-1.5 shrink-0 rounded-full bg-lilac/60" />
          <span className="h-3 animate-pulse rounded-full bg-petal/20" style={{ width: `${w}%`, animationDelay: `${i * 0.15}s` }} />
        </div>
      ))}
      <p className={cn(EYEBROW, "mt-1")}>
        downloading chat<span className="animate-blink">…</span>
      </p>
    </div>
  );
}

/** The window itself. `tall` while it holds (or is loading) a message list. */
export function ChatWindow({ ref, open, onToggle, tall, bodyId, className, children }) {
  return (
    <Window
      ref={ref}
      tone="sky"
      title="chat_replay.log"
      icon={<MessageSquareText className="size-3.5" strokeWidth={2.4} />}
      aria-label="Chat replay"
      actions={
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex h-6 shrink-0 items-center gap-1 rounded-md border border-line-strong bg-ink/60 px-2 font-dot text-[11px] text-mute transition-colors hover:border-petal/60 hover:text-petal"
        >
          <ChevronDown className={cn("size-3 transition-transform", !open && "-rotate-90")} strokeWidth={2.6} />
          {open ? "hide" : "show"}
        </button>
      }
      className={cn(
        open && tall && "h-[clamp(18rem,55dvh,30rem)] lg:h-[clamp(20rem,62dvh,40rem)]",
        open && !tall && "h-auto min-h-48",
        className
      )}
      bodyClassName={cn("flex min-h-0 flex-1 flex-col", !open && "hidden")}
    >
      {children}
    </Window>
  );
}

/** Stands in for the panel, at the same size, until the chat code arrives. */
export default function ChatShell({ enterDelay, className }) {
  const ref = useEnter(RISE_FROM, { duration: RISE_MS, delay: enterDelay, calm: true });
  const [open, setOpen] = useState(() => readFlag(OPEN_KEY));
  const toggle = () => {
    saveFlag(OPEN_KEY, !open);
    setOpen(!open);
  };
  return (
    <ChatWindow ref={ref} open={open} onToggle={toggle} tall className={className}>
      <div className="min-h-0 flex-1">{open && <Skeleton />}</div>
    </ChatWindow>
  );
}
