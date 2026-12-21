import { useState, type FormEvent } from "react";
import {
  Badge,
  Button,
  Card,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useAnalyticsQuery,
} from "@databricks/appkit-ui/react";
import { sql } from "@databricks/appkit-ui/js";
import { Search } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { Section } from "../components/Section";
import { MonthSelect } from "../components/MonthSelect";
import { EmptyState, ErrorState, TableSkeleton } from "../components/states";
import { fmt } from "../lib/format";
import { useMonth } from "../lib/month";

export function ExplorerPage() {
  const { month } = useMonth();
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const { data, loading, error } = useAnalyticsQuery("employees", {
    pay_month: sql.date(month),
    search: sql.string(search),
  });
  const rows = data ?? [];
  const period = fmt.month(month);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSearch(draft.trim());
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Employee explorer"
        summary={`Find an employee and open their ${period} payslip as it was extracted.`}
        actions={<MonthSelect />}
      />

      <Section title="Employees" description="Search by name, employee ID, department or city. Select a row to see the payslip.">
        <form onSubmit={onSubmit} className="flex max-w-lg gap-2">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="e.g. Priya, EMP1023, Finance, Pune"
            aria-label="Search employees"
          />
          <Button type="submit">
            <Search className="h-4 w-4" aria-hidden />
            Search
          </Button>
          {search && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft("");
                setSearch("");
              }}
            >
              Clear
            </Button>
          )}
        </form>

        {loading ? (
          <TableSkeleton rows={10} />
        ) : error ? (
          <ErrorState message={error} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No employees found"
            description={search ? `Nobody matches "${search}" in ${period}.` : `No payslips for ${period}.`}
          />
        ) : (
          <Card className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Gross pay</TableHead>
                  <TableHead className="text-right">Deductions</TableHead>
                  <TableHead className="text-right">Net pay</TableHead>
                  <TableHead className="text-right">Issues</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow
                    key={r.file_path}
                    className="cursor-pointer"
                    tabIndex={0}
                    onClick={() => setSelected(r.file_path)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelected(r.file_path);
                      }
                    }}
                  >
                    <TableCell>
                      <div className="font-medium">{r.employee_name || "Unknown"}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.employee_id || "No ID"} · {r.designation || "—"}
                      </div>
                    </TableCell>
                    <TableCell>{r.department}</TableCell>
                    <TableCell>{r.city}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.gross_pay)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.deductions)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{fmt.currencyExact(r.net_pay)}</TableCell>
                    <TableCell className="text-right">
                      {Number(r.issues) > 0 ? (
                        <Badge variant="destructive">{fmt.count(r.issues)}</Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
        {rows.length === 200 && (
          <p className="text-xs text-muted-foreground">Showing the first 200 matches. Narrow the search to see others.</p>
        )}
      </Section>

      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          {selected && <PayslipDetail filePath={selected} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-1.5 text-sm ${strong ? "border-t font-semibold" : ""}`}>
      <span className={strong ? "text-foreground" : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function PayslipDetail({ filePath }: { filePath: string }) {
  const detail = useAnalyticsQuery("payslip_detail", { file_path: sql.string(filePath) });
  const issues = useAnalyticsQuery("payslip_issues", { file_path: sql.string(filePath) });
  const d = detail.data?.[0];

  const hiddenHeader = (
    <SheetHeader className="sr-only">
      <SheetTitle>Payslip</SheetTitle>
      <SheetDescription>Payslip details for the selected employee</SheetDescription>
    </SheetHeader>
  );
  if (detail.loading) {
    return (
      <div className="space-y-4 p-4">
        {hiddenHeader}
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (detail.error) return <div className="p-4">{hiddenHeader}<ErrorState message={detail.error} /></div>;
  if (!d) return <div className="p-4">{hiddenHeader}<EmptyState title="Payslip not found" description="It may have been reprocessed." /></div>;

  return (
    <>
      <SheetHeader>
        <SheetTitle>{d.employee_name || "Unknown employee"}</SheetTitle>
        <SheetDescription>
          {d.employee_id || "No ID"} · {d.designation || "—"} · {d.department}, {d.city} · {fmt.month(`${d.pay_period}-01`)}
        </SheetDescription>
      </SheetHeader>
      <div className="space-y-6 px-4 pb-6">
        <div className="rounded-md bg-muted p-4">
          <p className="text-xs text-muted-foreground">Net pay</p>
          <p className="text-2xl font-semibold tabular-nums">{fmt.currencyExact(d.net_pay)}</p>
          <p className="text-xs text-muted-foreground">
            Paid {fmt.decimal(d.paid_days)} of {fmt.integer(d.days_in_month)} days
            {Number(d.lop_days) > 0 ? ` · ${fmt.decimal(d.lop_days)} loss-of-pay days` : ""}
          </p>
        </div>

        <div>
          <h3 className="mb-1 text-sm font-semibold">Earnings</h3>
          <Line label="Basic" value={fmt.currencyExact(d.basic)} />
          <Line label="House rent allowance" value={fmt.currencyExact(d.hra)} />
          <Line label="Conveyance" value={fmt.currencyExact(d.conveyance)} />
          <Line label="Special allowance" value={fmt.currencyExact(d.special_allowance)} />
          <Line label="Gross earnings" value={fmt.currencyExact(d.gross_earnings)} strong />
        </div>

        <div>
          <h3 className="mb-1 text-sm font-semibold">Deductions</h3>
          <Line label="Provident fund" value={fmt.currencyExact(d.pf)} />
          <Line label="ESI" value={fmt.currencyExact(d.esi)} />
          <Line label="Professional tax" value={fmt.currencyExact(d.professional_tax)} />
          <Line label="Income tax (TDS)" value={fmt.currencyExact(d.income_tax)} />
          <Line label="Other" value={fmt.currencyExact(d.other_deductions)} />
          <Line label="Total deductions" value={fmt.currencyExact(d.total_deductions)} strong />
        </div>

        <div>
          <h3 className="mb-1 text-sm font-semibold">Employee details</h3>
          <Line label="Date of joining" value={d.date_of_joining || "—"} />
          <Line label="PAN" value={fmt.masked(d.pan)} />
          <Line label="UAN" value={fmt.masked(d.uan)} />
          <Line label="Bank account" value={fmt.masked(d.bank_account)} />
          <Line label="Extraction confidence (lowest field)" value={fmt.percent(d.min_confidence)} />
          <Line label="Source file" value={d.file_name || "—"} />
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold">Validation issues</h3>
          {issues.loading ? (
            <Skeleton className="h-16 w-full" />
          ) : issues.error ? (
            <ErrorState message={issues.error} />
          ) : (issues.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No issues found on this payslip.</p>
          ) : (
            <ul className="space-y-2">
              {(issues.data ?? []).map((i) => (
                <li key={i.exception_id} className="rounded-md border p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{i.issue}</span>
                    <Badge variant={i.severity === "HIGH" ? "destructive" : "secondary"}>
                      {i.severity === "HIGH" ? "High" : "Medium"}
                    </Badge>
                  </div>
                  {i.details && <p className="mt-1 text-muted-foreground">{i.details}</p>}
                  {(i.expected_value || i.actual_value) && (
                    <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                      Expected {i.expected_value || "—"} · found {i.actual_value || "—"}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
