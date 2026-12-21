import { useState } from "react";
import {
  Button,
  GenieChatInput,
  GenieChatMessageList,
  useGenieChat,
  type GenieMessageItem,
} from "@databricks/appkit-ui/react";
import { Square } from "lucide-react";

const DONE = new Set(["COMPLETED", "FAILED", "CANCELLED", "QUERY_RESULT_EXPIRED"]);

function stoppedNote(): GenieMessageItem {
  return {
    id: crypto.randomUUID(),
    role: "assistant",
    content: "Stopped. Ask another question to continue.",
    status: "COMPLETED",
    attachments: [],
    queryResults: new Map(),
  };
}

/**
 * Genie chat with a Stop button. The chat hook only cancels a running answer
 * through reset(), so Stop keeps the transcript on screen, drops the
 * unfinished answer, and the next question starts a fresh Genie conversation.
 */
export function GeniePanel({ alias, placeholder }: { alias: string; placeholder: string }) {
  const { messages, status, error, sendMessage, reset, hasPreviousPage, fetchPreviousPage } = useGenieChat({
    alias,
    persistInUrl: false,
  });
  const [earlier, setEarlier] = useState<GenieMessageItem[]>([]);
  const busy = status === "streaming" || status === "loading-history";
  const all = [...earlier, ...messages];

  const stop = () => {
    const kept = messages.filter((m) => m.role === "user" || (m.id !== "" && DONE.has(m.status)));
    setEarlier((prev) => [...prev, ...kept, stoppedNote()]);
    reset();
  };

  const startOver = () => {
    setEarlier([]);
    reset();
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {all.length > 0 && (
        <div className="flex shrink-0 justify-end px-4 pt-2">
          <Button variant="ghost" size="sm" onClick={startOver} className="text-xs text-muted-foreground">
            New conversation
          </Button>
        </div>
      )}
      <GenieChatMessageList
        messages={all}
        status={status}
        hasPreviousPage={hasPreviousPage}
        onFetchPreviousPage={fetchPreviousPage}
        className="min-h-0 flex-1"
      />
      {error && (
        <p role="alert" className="shrink-0 px-4 pb-1 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex shrink-0 items-end gap-2 border-t p-3">
        <GenieChatInput onSend={sendMessage} disabled={busy} placeholder={placeholder} className="min-w-0 flex-1 border-0 p-0" />
        {busy && (
          <Button variant="outline" onClick={stop} className="shrink-0 gap-1.5">
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden />
            Stop
          </Button>
        )}
      </div>
    </div>
  );
}
