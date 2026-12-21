import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useAnalyticsQuery,
} from "@databricks/appkit-ui/react";
import { ExternalLink, FileUp, Play, RefreshCw, X } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "../components/PageHeader";
import { Section } from "../components/Section";
import { EmptyState, ErrorState, KpiCard, KpiRow, KpiSkeletons, TableSkeleton } from "../components/states";
import { fetchJson, fetchOrThrow } from "../lib/fetch-or-throw";
import { fmt } from "../lib/format";

const VOLUME_ROOT = "/Volumes/teamlease_poc/raw/poc_data";
const ACCEPT = ".pdf,.csv,.xlsx,.xls,.png,.jpg,.jpeg";
const MAX_BYTES = 50_000_000;

const RunSchema = z.object({
  run_id: z.number(),
  start_time: z.number().optional(),
  end_time: z.number().optional(),
  run_page_url: z.string().optional(),
  state: z
    .object({
      life_cycle_state: z.string().optional(),
      result_state: z.string().optional(),
      state_message: z.string().optional(),
    })
    .optional(),
});
type Run = z.infer<typeof RunSchema>;
const RunsSchema = z.object({ runs: z.array(RunSchema).optional() });
const TriggerSchema = z.object({ runId: z.number() });
const EntrySchema = z.object({
  name: z.string().optional(),
  path: z.string().optional(),
  is_directory: z.boolean().optional(),
  file_size: z.number().optional(),
  last_modified: z.union([z.number(), z.string()]).optional(),
});
type Entry = z.infer<typeof EntrySchema>;

const ACTIVE = new Set(["QUEUED", "PENDING", "RUNNING", "TERMINATING", "BLOCKED", "WAITING_FOR_RETRY"]);

function currentPeriod() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function safeName(name: string) {
  return name.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+/, "") || "file";
}

function runStatus(r: Run): { label: string; variant: "default" | "secondary" | "destructive" | "outline" } {
  const life = r.state?.life_cycle_state ?? "";
  const result = r.state?.result_state ?? "";
  if (ACTIVE.has(life)) return { label: life === "RUNNING" ? "Running" : "Queued", variant: "secondary" };
  if (result === "SUCCESS") return { label: "Succeeded", variant: "default" };
  if (result === "CANCELED") return { label: "Cancelled", variant: "outline" };
  if (result) return { label: "Failed", variant: "destructive" };
  return { label: life ? life.charAt(0) + life.slice(1).toLowerCase() : "Unknown", variant: "outline" };
}

function duration(r: Run) {
  if (!r.start_time) return "—";
  const end = r.end_time && r.end_time > 0 ? r.end_time : Date.now();
  const s = Math.max(0, Math.round((end - r.start_time) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

async function fetchRuns(): Promise<{ runs: Run[] | null; error: string | null }> {
  try {
    const body = await fetchJson("/api/jobs/default/runs?limit=10", undefined, RunsSchema, (r) => `Couldn't load runs (${r.status})`);
    return { runs: body.runs ?? [], error: null };
  } catch (e) {
    return { runs: null, error: e instanceof Error ? e.message : "Couldn't load runs" };
  }
}

async function fetchEntries(path: string): Promise<{ entries: Entry[] | null; error: string | null }> {
  try {
    const body = await fetchJson(
      `/api/files/uploads/list?${new URLSearchParams({ path })}`,
      undefined,
      z.array(EntrySchema),
      (r) => (r.status === 404 ? "Folder is empty" : `Couldn't list files (${r.status})`),
    );
    const files = body.filter((e) => !e.is_directory).sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
    return { entries: files, error: null };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Couldn't list files";
    if (/not.?found|does not exist|empty/i.test(msg)) return { entries: [], error: null };
    return { entries: null, error: msg };
  }
}

async function triggerRun(paths: string[]): Promise<{ error: string | null; text: string }> {
  let res: Response;
  try {
    res = await fetchOrThrow(
      "/api/jobs/default/run",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ params: { file_paths: paths.join(",") } }),
      },
      (r) => `Couldn't start processing (${r.status})`,
    );
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't start processing", text: "" };
  }
  const body = TriggerSchema.safeParse(await res.json().catch(() => null));
  const run = body.success ? ` (run ${body.data.runId})` : "";
  return { error: null, text: `Processing started${run}. Dashboards update a few minutes after it succeeds.` };
}

async function uploadOne(file: File, rel: string): Promise<string | null> {
  try {
    await fetchOrThrow(
      `/api/files/uploads/upload?${new URLSearchParams({ path: rel })}`,
      { method: "POST", body: file },
      (r) => `Upload of ${file.name} failed (${r.status})`,
    );
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : `Upload of ${file.name} failed`;
  }
}

async function uploadFiles(files: File[], folder: string): Promise<{ done: string[]; error: string | null }> {
  const done: string[] = [];
  for (const file of files) {
    const rel = `${folder}/${safeName(file.name)}`;
    const error = await uploadOne(file, rel);
    if (error) return { done, error };
    done.push(`${VOLUME_ROOT}/${rel}`);
  }
  return { done, error: null };
}

export function UploadPage() {
  const [period, setPeriod] = useState(currentPeriod());
  const [picked, setPicked] = useState<File[]>([]);
  const [busy, setBusy] = useState<"upload" | "run" | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [entriesError, setEntriesError] = useState<string | null>(null);
  const [lastUploaded, setLastUploaded] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const status = useAnalyticsQuery("pipeline_status", {});
  const s = status.data?.[0];
  const folder = `payslips/${period}`;

  const loadRuns = async () => {
    const r = await fetchRuns();
    setRuns(r.runs);
    setRunsError(r.error);
  };

  const loadEntries = async (path: string) => {
    const r = await fetchEntries(path);
    setEntries(r.entries);
    setEntriesError(r.error);
  };

  const anyActive = (runs ?? []).some((r) => ACTIVE.has(r.state?.life_cycle_state ?? ""));

  useEffect(() => {
    let alive = true;
    const tick = () =>
      void fetchRuns().then((r) => {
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

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(period)) return;
    let alive = true;
    void fetchEntries(`payslips/${period}`).then((r) => {
      if (!alive) return;
      setEntries(r.entries);
      setEntriesError(r.error);
    });
    return () => {
      alive = false;
    };
  }, [period]);

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    const tooBig = list.filter((f) => f.size > MAX_BYTES);
    setPicked(list.filter((f) => f.size <= MAX_BYTES));
    setMessage(tooBig.length ? { kind: "error", text: `${tooBig.length} file(s) over 50 MB were skipped.` } : null);
  };

  const startRun = async (paths: string[]) => {
    setBusy("run");
    const r = await triggerRun(paths);
    setMessage(r.error ? { kind: "error", text: r.error } : { kind: "ok", text: r.text });
    await loadRuns();
    setBusy(null);
  };

  const onUpload = async (andProcess: boolean) => {
    if (!picked.length || !/^\d{4}-\d{2}$/.test(period)) return;
    setBusy("upload");
    setMessage(null);
    const { done, error } = await uploadFiles(picked, folder);
    if (done.length) setLastUploaded(done);
    await loadEntries(folder);
    if (error) {
      const partial = done.length ? ` (${done.length} uploaded before the error)` : "";
      setMessage({ kind: "error", text: `${error}${partial}` });
      setBusy(null);
      return;
    }
    setPicked([]);
    if (inputRef.current) inputRef.current.value = "";
    setMessage({ kind: "ok", text: `Uploaded ${done.length} file(s) to ${folder}.` });
    if (andProcess) await startRun(done);
    setBusy(null);
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Upload Data"
        summary="Add payslip files to the raw volume, then run the processing job to refresh the dashboards."
      />

      {status.loading ? (
        <KpiSkeletons />
      ) : status.error ? (
        <ErrorState message={status.error} />
      ) : (
        <KpiRow>
          <KpiCard label="Files ingested (bronze)" value={fmt.count(s?.bronze_files)} summary={`Last: ${fmt.dateTime(s?.bronze_last)}`} />
          <KpiCard label="Payslips extracted (silver)" value={fmt.count(s?.silver_extracted)} summary={`Last: ${fmt.dateTime(s?.silver_last)}`} />
          <KpiCard label="Payslips in dashboards (gold)" value={fmt.count(s?.gold_payslips)} />
          <KpiCard label="Validation issues (gold)" value={fmt.count(s?.gold_exceptions)} />
        </KpiRow>
      )}

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="1. Choose files" description="PDF, CSV, Excel or image files, up to 50 MB each.">
          <Card className="space-y-4 p-5">
            <div className="space-y-1.5">
              <Label htmlFor="period">Pay period</Label>
              <Input
                id="period"
                type="month"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="w-48"
              />
              <p className="text-xs text-muted-foreground">
                Saved to <code className="break-all">{VOLUME_ROOT}/{folder}/</code>. A file with the same name is replaced.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="files">Files</Label>
              <Input id="files" ref={inputRef} type="file" multiple accept={ACCEPT} onChange={onPick} />
            </div>
            {picked.length > 0 && (
              <ul className="divide-y rounded-md border text-sm">
                {picked.map((f) => (
                  <li key={f.name + f.size} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="truncate">{f.name}</span>
                    <span className="flex shrink-0 items-center gap-2 text-muted-foreground tabular-nums">
                      {fmt.bytes(f.size)}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => setPicked((p) => p.filter((x) => x !== f))}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void onUpload(true)} disabled={!picked.length || busy !== null}>
                <FileUp className="h-4 w-4" aria-hidden />
                {busy === "upload" ? "Uploading…" : busy === "run" ? "Starting…" : "Upload and process"}
              </Button>
              <Button variant="outline" onClick={() => void onUpload(false)} disabled={!picked.length || busy !== null}>
                Upload only
              </Button>
            </div>
            {message && (
              <p role="status" className={`text-sm ${message.kind === "error" ? "text-destructive" : "text-foreground"}`}>
                {message.text}
              </p>
            )}
          </Card>
        </Section>

        <Section title={`Files in ${folder}`} description="What is already in the volume for this pay period.">
          <Card className="p-0">
            {entries === null && !entriesError ? (
              <div className="p-4">
                <TableSkeleton rows={4} />
              </div>
            ) : entriesError ? (
              <div className="p-4">
                <ErrorState message={entriesError} />
              </div>
            ) : (entries ?? []).length === 0 ? (
              <div className="p-4">
                <EmptyState title="No files yet" description="Files you upload for this pay period appear here." />
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>File</TableHead>
                      <TableHead className="text-right">Size</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(entries ?? []).map((e) => (
                      <TableRow key={e.path ?? e.name}>
                        <TableCell className="max-w-xs truncate">{e.name}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.bytes(e.file_size)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
          <p className="text-xs text-muted-foreground">{fmt.count(entries?.length ?? 0)} file(s)</p>
        </Section>
      </div>

      <Section title="2. Processing runs" description="Each run parses new files and refreshes bronze, silver and gold tables.">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void loadRuns()}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            Refresh
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null || anyActive}
            onClick={() => void startRun(lastUploaded)}
            title={lastUploaded.length ? "Process the files you just uploaded" : "Process every new file in the volume"}
          >
            <Play className="h-4 w-4" aria-hidden />
            {lastUploaded.length ? `Process ${lastUploaded.length} uploaded file(s)` : "Process all new files"}
          </Button>
        </div>
        {runs === null && !runsError ? (
          <TableSkeleton rows={3} />
        ) : runsError ? (
          <ErrorState message={runsError} />
        ) : (runs ?? []).length === 0 ? (
          <EmptyState title="No runs yet" description="Upload files and choose Upload and process to start the first run." />
        ) : (
          <Card className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Run</TableHead>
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
                        {r.run_page_url ? (
                          <a
                            href={r.run_page_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                          >
                            {r.run_id}
                            <ExternalLink className="h-3 w-3" aria-hidden />
                          </a>
                        ) : (
                          r.run_id
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </TableCell>
                      <TableCell>{fmt.dateTime(r.start_time)}</TableCell>
                      <TableCell className="text-right tabular-nums">{duration(r)}</TableCell>
                      <TableCell className="max-w-sm truncate text-muted-foreground">{r.state?.state_message || "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        )}
      </Section>
    </div>
  );
}
