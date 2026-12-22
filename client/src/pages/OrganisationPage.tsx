import {
  Badge,
  BarChart,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useAnalyticsQuery,
} from "@databricks/appkit-ui/react";
import { UserPlus } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { Section } from "../components/Section";
import { EmptyState, ErrorState, KpiCard, KpiRow, KpiSkeletons, TableSkeleton } from "../components/states";
import { chartCount, fmt } from "../lib/format";

const ORG_NAME = "TeamLease";

const isTrue = (v: unknown) => v === true || v === "true";

function RecentUploads() {
  const { data, loading, error } = useAnalyticsQuery("recent_uploads", {});
  const rows = [...(data ?? [])].sort((a, b) => {
    const rank = (r: typeof a) => (!isTrue(r.processed) ? 1 : isTrue(r.in_master) ? 2 : 0);
    return rank(a) - rank(b);
  });
  // One entry per person: a new joiner can arrive with payslips for several months.
  const newOnes = rows
    .filter((r) => isTrue(r.processed) && !isTrue(r.in_master))
    .filter((r, i, all) => all.findIndex((x) => x.employee_id === r.employee_id) === i);
  const uploadedAt = rows[0]?.ingested_at;

  return (
    <Card className="overflow-hidden border-l-4 border-l-primary p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 rounded-md bg-primary/10 p-2 text-primary">
            <UserPlus className="h-5 w-5" aria-hidden />
          </span>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">Latest upload</h2>
            <p className="text-sm text-muted-foreground">
              {loading
                ? "Loading the most recent upload…"
                : rows.length === 0
                  ? "No payslips have been uploaded yet."
                  : `${fmt.count(rows.length)} payslips uploaded on ${fmt.dateTime(uploadedAt)}.`}
            </p>
          </div>
        </div>
        {!loading && rows.length > 0 && (
          <div className="text-right">
            <p className="text-2xl font-semibold tabular-nums text-foreground">{fmt.count(newOnes.length)}</p>
            <p className="text-xs text-muted-foreground">{newOnes.length === 1 ? "new employee" : "new employees"}</p>
          </div>
        )}
      </div>

      {newOnes.length > 0 && (
        <div className="flex flex-wrap gap-2 px-5 pb-4">
          {newOnes.map((r) => (
            <Badge key={`${r.file_name}-${r.employee_id}`} className="gap-1">
              <UserPlus className="h-3 w-3" aria-hidden />
              {r.employee_name}
            </Badge>
          ))}
        </div>
      )}

      {loading ? (
        <div className="px-5 pb-5">
          <TableSkeleton rows={4} />
        </div>
      ) : error ? (
        <div className="px-5 pb-5">
          <ErrorState message={error} />
        </div>
      ) : rows.length === 0 ? null : (
        <div className="overflow-x-auto border-t">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>City</TableHead>
                <TableHead>Pay period</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={`${r.file_name}-${r.ingested_at}`}>
                  <TableCell>
                    <div className="font-medium">{r.employee_name ?? r.file_name}</div>
                    <div className="text-xs text-muted-foreground">{r.employee_id ?? "Not read yet"}</div>
                  </TableCell>
                  <TableCell>{r.department ?? "—"}</TableCell>
                  <TableCell className="max-w-48 truncate" title={r.designation ?? undefined}>
                    {r.designation ?? "—"}
                  </TableCell>
                  <TableCell>{r.location ?? "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">{fmt.month(r.pay_period ? `${r.pay_period}-01` : null)}</TableCell>
                  <TableCell>
                    {!isTrue(r.processed) ? (
                      <Badge variant="outline">Processing</Badge>
                    ) : !isTrue(r.in_master) ? (
                      <Badge>New employee</Badge>
                    ) : (
                      <Badge variant="secondary">Existing</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Card>
  );
}

function DepartmentTable() {
  const { data, loading, error } = useAnalyticsQuery("org_departments", {});
  const rows = [...(data ?? [])].sort((a, b) => Number(b.employees) - Number(a.employees));
  if (loading) return <TableSkeleton />;
  if (error) return <ErrorState message={error} />;
  if (rows.length === 0) return <EmptyState title="No departments" description="The employee master has no records yet." />;
  return (
    <Card className="overflow-x-auto p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Department</TableHead>
            <TableHead className="text-right">Employees</TableHead>
            <TableHead className="text-right">Cities</TableHead>
            <TableHead className="text-right">Roles</TableHead>
            <TableHead className="text-right">Avg tenure (yrs)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.department}>
              <TableCell className="font-medium">{r.department}</TableCell>
              <TableCell className="text-right tabular-nums">{fmt.count(r.employees)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmt.count(r.locations)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmt.count(r.roles)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmt.decimal(r.avg_tenure_years)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

export function OrganisationPage() {
  const { data, loading, error } = useAnalyticsQuery("org_summary", {});
  const k = data?.[0];

  return (
    <div className="space-y-8">
      <PageHeader
        title={`${ORG_NAME} · Organisation overview`}
        summary="Who works here, how teams are organised, and who arrived in the latest upload."
      />

      {loading ? (
        <KpiSkeletons />
      ) : error ? (
        <ErrorState message={error} />
      ) : (
        <KpiRow>
          <KpiCard
            label="Employees on record"
            value={fmt.count(k?.employees)}
            summary={`${fmt.count(k?.joined_last_year)} joined in the last 12 months`}
          />
          <KpiCard label="Departments" value={fmt.count(k?.departments)} summary={`${fmt.count(k?.designations)} distinct roles`} />
          <KpiCard label="Cities" value={fmt.count(k?.locations)} summary="Office locations with staff" />
          <KpiCard label="Average tenure" value={`${fmt.decimal(k?.avg_tenure_years)} yrs`} summary="Since date of joining" />
        </KpiRow>
      )}

      <RecentUploads />

      <div className="grid gap-8 lg:grid-cols-5">
        <Section title="Department size" description="Employees per department." className="lg:col-span-3">
          <Card className="p-4">
            <BarChart
              queryKey="org_departments"
              parameters={{}}
              xKey="department"
              yKey="employees"
              orientation="horizontal"
              height={300}
              valueFormatter={chartCount}
              ariaLabel="Employees per department"
            />
          </Card>
        </Section>
        <Section title="Headcount by city" description="Employees per office location." className="lg:col-span-2">
          <Card className="p-4">
            <BarChart
              queryKey="org_locations"
              parameters={{}}
              xKey="city"
              yKey="employees"
              orientation="horizontal"
              height={300}
              valueFormatter={chartCount}
              ariaLabel="Employees per city"
            />
          </Card>
        </Section>
      </div>

      <Section title="Hiring by year" description="Employees still on record, by the year they joined.">
        <Card className="p-4">
          <BarChart
            queryKey="org_joining_years"
            parameters={{}}
            xKey="joined_year"
            yKey="employees"
            orientation="vertical"
            height={240}
            valueFormatter={chartCount}
            ariaLabel="Employees by joining year"
          />
        </Card>
      </Section>

      <Section title="Departments" description="Largest first.">
        <DepartmentTable />
      </Section>
    </div>
  );
}
