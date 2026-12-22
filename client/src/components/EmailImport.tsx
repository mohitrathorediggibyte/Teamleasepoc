import { useEffect, useRef, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useAnalyticsQuery,
} from "@databricks/appkit-ui/react";
import { sql } from "@databricks/appkit-ui/js";
import { ExternalLink, Mail, RefreshCw } from "lucide-react";
import { Section } from "./Section";
import { EmptyState, ErrorState, TableSkeleton } from "./states";
import { fmt } from "../lib/format";
import { ACTIVE, duration, fetchRuns, runStatus, startJob, type BadgeVariant, type Run } from "../lib/job-runs";

const STAGE_VARIANT: Record<string, BadgeVariant> = {
  "In payroll": "default",
  Processing: "secondary",
  "Waiting for processing": "secondary",
  "Month not found": "destructive",
  "Not a payslip": "outline",
  "Unsupported file type": "outline",
  "Too large": "outline",
};

function friendly(error: string) {
  if (/permission|forbidden|403|not authorized|does not have/i.test(error)) {
    return "The app isn't allowed to run the email job yet. Ask an admin to give the app Can Manage Run on teamlease_poc_upload_from_email.";
  }
  return error;
}

function ImportedAttachments({ asOf }: { asOf: string }) {
  const q = useAnalyticsQuery("email_imports", { as_of: sql.string(asOf) });
  if (q.loading) return <TableSkeleton rows={4} />;
  if (q.error) return <ErrorState message={q.error} />;
  const rows = q.data ?? [];
  if (!rows.length) {
    return (
      <EmptyState
        title="No email attachments imported yet"
        description="Choose Fetch from email now. Matching attachments appear here with their processing status."
      />
    );
  }
  return (
    <Card className="overflow-x-auto p-0">
      <div className="max-h-96 overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Received</TableHead>
              <TableHead>From</TableHead>
              <TableHead>Subject</TableHead>
              <TableHead>Attachment</TableHead>
              <TableHead>Pay period</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={`${r.file_name}-${r.received_at}-${r.imported_at}`}>
                <TableCell className="whitespace-nowrap">{fmt.dateTime(r.received_at)}</TableCell>
                <TableCell className="max-w-48 truncate">{r.sender}</TableCell>
                <TableCell className="max-w-56 truncate text-muted-foreground" title={r.subject ?? undefined}>
                  {r.subject || "—"}
                </TableCell>
                <TableCell className="max-w-56 truncate" title={r.file_name ?? undefined}>
                  {r.file_name}
                </TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{r.pay_period || "—"}</TableCell>
                <TableCell>
                  <Badge variant={STAGE_VARIANT[r.stage ?? ""] ?? "outline"}>{r.stage}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}

function RunLink({ r }: { r: Run }) {
  if (!r.run_page_url) return <>{r.run_id}</>;
  return (
    <a
      href={r.run_page_url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
    >
      {r.run_id}
      <ExternalLink className="h-3 w-3" aria-hidden />
    </a>
  );
}

/** "2. Import from email": starts the upload_from_mail job and shows what it brought in. */
export function EmailImport({ onProcessingStarted }: { onProcessingStarted: () => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [openedAt] = useState(() => Date.now());

  const anyActive = (runs ?? []).some((r) => ACTIVE.has(r.state?.life_cycle_state ?? ""));
  const latestEnd = runs?.[0]?.end_time ?? 0;

  const load = async () => {
    const r = await fetchRuns("email", 5);
    setRuns(r.runs);
    setRunsError(r.error);
  };

  useEffect(() => {
    let alive = true;
    const tick = () =>
      void fetchRuns("email", 5).then((r) => {
        if (!alive) return;
        setRuns(r.runs);
        setRunsError(r.error);
      });
    tick();
    const id = anyActive ? window.setInterval(tick, 10_000) : undefined;
    return () => {
      alive = false;
      if (id !== undefined) window.clearInterval(id);
    };
  }, [anyActive]);

  const onStarted = useRef(onProcessingStarted);
  useEffect(() => {
    onStarted.current = onProcessingStarted;
  }, [onProcessingStarted]);

  // When an import finishes, the newer timestamp refreshes the attachment list,
  // and the processing runs below are reloaded to show the run it started.
  const asOf = new Date(Math.max(openedAt, latestEnd + 60_000)).toISOString();
  useEffect(() => {
    if (latestEnd) onStarted.current();
  }, [latestEnd]);

  const fetchNow = async () => {
    setBusy(true);
    setMessage(null);
    const r = await startJob("email", {});
    setMessage(
      r.error
        ? { kind: "error", text: friendly(r.error) }
        : {
            kind: "ok",
            text: `Checking the mailbox${r.runId ? ` (run ${r.runId})` : ""}. New payslips are processed automatically afterwards.`,
          },
    );
    await load();
    setBusy(false);
  };

  return (
    <Section
      title="2. Import from email"
      description="Fetch payslip attachments from the payroll Outlook mailbox. Processing starts automatically afterwards."
    >
      <Card className="space-y-4 p-5">
        <p className="max-w-prose text-sm text-muted-foreground">
          Picks up emails from approved senders whose subject contains the agreed keyword, received recently (last 30 days by default).
          Each attachment is imported once; the pay month is read from the payslip itself. The mailbox and filters are
          set on the email job by an admin.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void fetchNow()} disabled={busy || anyActive}>
            <Mail className="h-4 w-4" aria-hidden />
            {busy ? "Starting…" : anyActive ? "Checking mailbox…" : "Fetch from email now"}
          </Button>
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            Refresh
          </Button>
        </div>
        {message && (
          <p role="status" className={`text-sm ${message.kind === "error" ? "text-destructive" : "text-foreground"}`}>
            {message.text}
          </p>
        )}
        {runs === null && !runsError ? (
          <TableSkeleton rows={2} />
        ) : runsError ? (
          <ErrorState message={friendly(runsError)} />
        ) : (runs ?? []).length > 0 ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email check</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead className="text-right">Duration</TableHead>
                  <TableHead>Message</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(runs ?? []).map((r) => {
                  const st = runStatus(r);
                  return (
                    <TableRow key={r.run_id}>
                      <TableCell className="tabular-nums">
                        <RunLink r={r} />
                      </TableCell>
                      <TableCell>
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{fmt.dateTime(r.start_time)}</TableCell>
                      <TableCell className="text-right tabular-nums">{duration(r)}</TableCell>
                      <TableCell className="max-w-sm truncate text-muted-foreground">{r.state?.state_message || "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </Card>
      <h3 className="pt-2 text-sm font-medium text-foreground">Imported attachments</h3>
      <ImportedAttachments asOf={asOf} />
    </Section>
  );
}
