import { useEffect, useState } from "react";
import { Button } from "@databricks/appkit-ui/react";
import { GeniePanel } from "./GeniePanel";
import { MessageSquareText, X } from "lucide-react";

/**
 * Floating "Ask Genie" button that opens a chat popup with the
 * TeamLease Payroll KPI Genie agent. The chat stays mounted while closed,
 * so the conversation survives closing the popup and switching pages.
 */
export function AskGenie() {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const show = () => {
    setOpen(true);
    setOpened(true);
  };

  return (
    <>
      {opened && (
        <section
          role="dialog"
          aria-label="Ask Genie"
          aria-hidden={!open}
          className={`${open ? "flex" : "hidden"} fixed inset-x-2 bottom-2 z-50 h-[min(640px,calc(100dvh-1rem))] flex-col overflow-hidden rounded-xl border bg-card shadow-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[440px]`}
        >
          <header className="flex items-start justify-between gap-3 border-b px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Ask Genie</h2>
              <p className="text-xs text-muted-foreground">
                Answers from the TeamLease Payroll KPI agent, using your data access.
              </p>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setOpen(false)}>
              <X className="h-4 w-4" />
              <span className="sr-only">Close chat</span>
            </Button>
          </header>
          <div className="min-h-0 flex-1">
            <GeniePanel
              alias="default"
              placeholder="Ask about your organisation or payroll…"
            />
          </div>
        </section>
      )}
      {!open && (
        <Button
          onClick={show}
          className="fixed right-4 bottom-4 z-40 h-11 gap-2 rounded-full px-5 shadow-lg sm:right-6 sm:bottom-6"
        >
          <MessageSquareText className="h-4 w-4" aria-hidden />
          Ask Genie
        </Button>
      )}
    </>
  );
}
