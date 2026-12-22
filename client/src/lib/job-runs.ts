import { z } from "zod";
import { fetchJson, fetchOrThrow } from "./fetch-or-throw";

const StateSchema = z.object({
  life_cycle_state: z.string().optional(),
  lifeCycleState: z.string().optional(),
  result_state: z.string().optional(),
  resultState: z.string().optional(),
  state_message: z.string().optional(),
  stateMessage: z.string().optional(),
});

// The jobs plugin returns camelCase (runId, startTime…); older versions returned snake_case.
export const RunSchema = z
  .object({
    run_id: z.number().optional(),
    runId: z.number().optional(),
    start_time: z.number().optional(),
    startTime: z.number().optional(),
    end_time: z.number().optional(),
    endTime: z.number().optional(),
    run_page_url: z.string().optional(),
    runPageUrl: z.string().optional(),
    state: StateSchema.optional(),
  })
  .transform((r) => ({
    run_id: r.runId ?? r.run_id ?? 0,
    start_time: r.startTime ?? r.start_time,
    end_time: r.endTime ?? r.end_time,
    run_page_url: r.runPageUrl ?? r.run_page_url,
    state: {
      life_cycle_state: r.state?.lifeCycleState ?? r.state?.life_cycle_state,
      result_state: r.state?.resultState ?? r.state?.result_state,
      state_message: r.state?.stateMessage ?? r.state?.state_message,
    },
  }));
export type Run = z.output<typeof RunSchema>;
const RunsSchema = z.object({ runs: z.array(RunSchema).optional() });
const TriggerSchema = z.object({ runId: z.number() });

export const ACTIVE = new Set(["QUEUED", "PENDING", "RUNNING", "TERMINATING", "BLOCKED", "WAITING_FOR_RETRY"]);

export type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

export function runStatus(r: Run): { label: string; variant: BadgeVariant } {
  const life = r.state?.life_cycle_state ?? "";
  const result = r.state?.result_state ?? "";
  if (ACTIVE.has(life)) return { label: life === "RUNNING" ? "Running" : "Queued", variant: "secondary" };
  if (result === "SUCCESS") return { label: "Succeeded", variant: "default" };
  if (result === "CANCELED") return { label: "Cancelled", variant: "outline" };
  if (result) return { label: "Failed", variant: "destructive" };
  return { label: life ? life.charAt(0) + life.slice(1).toLowerCase() : "Unknown", variant: "outline" };
}

export function duration(r: Run) {
  if (!r.start_time) return "—";
  const end = r.end_time && r.end_time > 0 ? r.end_time : Date.now();
  const s = Math.max(0, Math.round((end - r.start_time) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** Recent runs of the job registered under `key` in the server's jobs plugin. */
export async function fetchRuns(key: string, limit = 10): Promise<{ runs: Run[] | null; error: string | null }> {
  try {
    const body = await fetchJson(
      `/api/jobs/${key}/runs?limit=${limit}`,
      undefined,
      RunsSchema,
      (r) => `Couldn't load runs (${r.status})`,
    );
    return { runs: body.runs ?? [], error: null };
  } catch (e) {
    return { runs: null, error: e instanceof Error ? e.message : "Couldn't load runs" };
  }
}

/** Starts the job registered under `key`; returns the new run id. */
export async function startJob(
  key: string,
  params: Record<string, string>,
): Promise<{ runId: number | null; error: string | null }> {
  let res: Response;
  try {
    res = await fetchOrThrow(
      `/api/jobs/${key}/run`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ params }) },
      (r) => `Couldn't start the job (${r.status})`,
    );
  } catch (e) {
    return { runId: null, error: e instanceof Error ? e.message : "Couldn't start the job" };
  }
  const body = TriggerSchema.safeParse(await res.json().catch(() => null));
  return { runId: body.success ? body.data.runId : null, error: null };
}
