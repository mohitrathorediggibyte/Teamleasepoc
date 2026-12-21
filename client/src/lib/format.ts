type Num = string | number | null | undefined;

const toNum = (v: Num): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const inrCompact = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  notation: "compact",
  maximumFractionDigits: 2,
});
const inrExact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const integer = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 });
const signedPercent = new Intl.NumberFormat("en-IN", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});
const monthFmt = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

const wrap = (f: (n: number) => string) => (v: Num) => {
  const n = toNum(v);
  return n === null ? "—" : f(n);
};

export const fmt = {
  /** ₹48.42L style, for KPI tiles and chart axes. */
  currency: wrap((n) => inrCompact.format(n)),
  /** ₹48,42,150 style, for tables and payslip detail. */
  currencyExact: wrap((n) => inrExact.format(n)),
  count: wrap((n) => integer.format(n)),
  integer: wrap((n) => integer.format(n)),
  decimal: wrap((n) => decimal.format(n)),
  /** 0.123 → 12.3% */
  percent: wrap((n) => percent.format(n)),
  /** 0.012 → +1.2% */
  signedPercent: wrap((n) => signedPercent.format(n)),
  /** "2026-12-01" → "December 2026" */
  month: (v: string | null | undefined) => {
    if (!v) return "—";
    const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? v : monthFmt.format(d);
  },
  dateTime: (v: string | number | null | undefined) => {
    if (v === null || v === undefined || v === "") return "—";
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? String(v) : dateTimeFmt.format(d);
  },
  bytes: wrap((n) => {
    if (n < 1024) return `${integer.format(n)} B`;
    if (n < 1024 * 1024) return `${decimal.format(n / 1024)} KB`;
    return `${decimal.format(n / 1024 / 1024)} MB`;
  }),
  /** Shows only the last 4 characters of an identifier such as a bank account. */
  masked: (v: string | null | undefined) => (v ? `•••• ${v.slice(-4)}` : "—"),
};

/** Month-over-month change for a KPI tile. */
export function change(current: Num, previous: Num): { change?: string; trend?: "up" | "down"; summary: string } {
  const c = toNum(current);
  const p = toNum(previous);
  if (c === null || p === null || p === 0) return { summary: "No previous month to compare" };
  const delta = (c - p) / p;
  return {
    change: fmt.signedPercent(delta),
    trend: delta > 0 ? "up" : delta < 0 ? "down" : undefined,
    summary: "vs previous month",
  };
}

export const chartCurrency = (value: string | number) => fmt.currency(value);
export const chartCount = (value: string | number) => fmt.count(value);
