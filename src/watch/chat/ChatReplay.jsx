// Everything that needs the chat archive, loaded once the player is up (see Watch).
import ChatPanel from "./ChatPanel";
import TriggerPanel from "./TriggerPanel";
import useChatReplay from "./useChatReplay";
import useTriggers from "./useTriggers";

export default function ChatReplay({ vod, player, time, onSeek, enterDelay, className }) {
  const chat = useChatReplay(vod);
  const triggers = useTriggers(chat);
  return (
    <>
      <ChatPanel player={player} chat={chat} onSeek={onSeek} enterDelay={enterDelay} className={className} />
      <TriggerPanel triggers={triggers} time={time} onSeek={onSeek} className={className} />
    </>
  );
}
