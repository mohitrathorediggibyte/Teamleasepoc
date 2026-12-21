import { useState } from "react";
import {
  Badge,
  BarChart,
  Card,
  Tabs,
  TabsList,
  TabsTrigger,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useAnalyticsQuery,
} from "@databricks/appkit-ui/react";
import { sql } from "@databricks/appkit-ui/js";
import { PageHeader } from "../components/PageHeader";
import { Section } from "../components/Section";
import { MonthSelect } from "../components/MonthSelect";
import { EmptyState, ErrorState, KpiCard, KpiRow, KpiSkeletons, TableSkeleton } from "../components/states";
import { chartCount, fmt } from "../lib/format";
import { useMonth } from "../lib/month";

type Severity = "all" | "HIGH" | "MEDIUM";

export function ValidationPage() {
  const { month } = useMonth();
  const p = { pay_month: sql.date(month) };
  const kpis = useAnalyticsQuery("validation_kpis", p);
  const list = useAnalyticsQuery("exceptions_list", p);
  const [severity, setSeverity] = useState<Severity>("all");
  const k = kpis.data?.[0];
  const period = fmt.month(month);
  const total = Number(k?.payslips ?? 0);
  const withIssues = Number(k?.payslips_with_issues ?? 0);
  const rows = (list.data ?? []).filter((r) => severity === "all" || r.severity === severity);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Validation"
        summary={`Checks run on every extracted payslip for ${period}: totals that don't add up, missing fields and low extraction confidence.`}
        actions={<MonthSelect />}
      />

      {kpis.loading ? (
        <KpiSkeletons />
      ) : kpis.error ? (
        <ErrorState message={kpis.error} />
      ) : (
        <KpiRow>
          <KpiCard label={`Payslips checked · ${period}`} value={fmt.count(total)} />
          <KpiCard
            label={`Payslips with issues · ${period}`}
            value={fmt.count(withIssues)}
            summary={total > 0 ? `${fmt.percent(withIssues / total)} of payslips` : undefined}
          />
          <KpiCard
            label={`High-severity payslips · ${period}`}
            value={fmt.count(k?.high_severity_payslips)}
            summary="Need review before payout"
          />
          <KpiCard
            label={`Average extraction confidence · ${period}`}
            value={fmt.percent(k?.avg_confidence)}
            summary="Lowest field confidence per payslip"
          />
        </KpiRow>
      )}

      <Section title="Issues by rule" description="How often each validation rule failed, split by severity.">
        <Card className="p-4">
          <BarChart
            queryKey="issues_by_rule"
            parameters={p}
            xKey="issue"
            yKey={["high", "medium"]}
            orientation="horizontal"
            stacked
            showLegend
            height={320}
            valueFormatter={chartCount}
            ariaLabel="Validation issues by rule and severity"
          />
        </Card>
      </Section>

      <Section title="Issue list" description="High-severity issues first.">
        <Tabs value={severity} onValueChange={(v) => setSeverity(v === "HIGH" || v === "MEDIUM" ? v : "all")}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="HIGH">High</TabsTrigger>
            <TabsTrigger value="MEDIUM">Medium</TabsTrigger>
          </TabsList>
        </Tabs>
        {list.loading ? (
          <TableSkeleton />
        ) : list.error ? (
          <ErrorState message={list.error} />
        ) : rows.length === 0 ? (
          <EmptyState title="No issues" description={`No validation issues match this filter for ${period}.`} />
        ) : (
          <Card className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Issue</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Field</TableHead>
                  <TableHead className="text-right">Expected</TableHead>
                  <TableHead className="text-right">Found</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.exception_id}>
                    <TableCell>
                      <div className="font-medium">{r.employee_name || "Unknown"}</div>
                      <div className="text-xs text-muted-foreground">{r.employee_id || r.file_name}</div>
                    </TableCell>
                    <TableCell className="max-w-xs">
                      <div>{r.issue}</div>
                      {r.details && <div className="line-clamp-2 text-xs text-muted-foreground">{r.details}</div>}
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.severity === "HIGH" ? "destructive" : "secondary"}>
                        {r.severity === "HIGH" ? "High" : "Medium"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.field_name || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.expected_value || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.actual_value || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{r.status ? r.status.charAt(0) + r.status.slice(1).toLowerCase() : "—"}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </Section>
    </div>
  );
}
