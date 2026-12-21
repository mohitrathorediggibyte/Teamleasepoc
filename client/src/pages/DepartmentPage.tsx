import {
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
import { sql } from "@databricks/appkit-ui/js";
import { PageHeader } from "../components/PageHeader";
import { Section } from "../components/Section";
import { MonthSelect } from "../components/MonthSelect";
import { EmptyState, ErrorState, TableSkeleton } from "../components/states";
import { chartCurrency, fmt } from "../lib/format";
import { useMonth } from "../lib/month";

export function DepartmentPage() {
  const { month } = useMonth();
  const p = { pay_month: sql.date(month) };
  const { data, loading, error } = useAnalyticsQuery("department_payroll", p);
  const rows = [...(data ?? [])].sort((a, b) => Number(b.payroll_cost) - Number(a.payroll_cost));
  const period = fmt.month(month);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Department analysis"
        summary={`Payroll cost, headcount and average salary for each department in ${period}.`}
        actions={<MonthSelect />}
      />

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Payroll cost by department">
          <Card className="p-4">
            <BarChart
              queryKey="department_payroll"
              parameters={p}
              xKey="department"
              yKey="payroll_cost"
              orientation="horizontal"
              height={320}
              valueFormatter={chartCurrency}
              ariaLabel="Payroll cost by department"
            />
          </Card>
        </Section>
        <Section title="Average gross salary by department">
          <Card className="p-4">
            <BarChart
              queryKey="department_payroll"
              parameters={p}
              xKey="department"
              yKey="avg_salary"
              orientation="horizontal"
              height={320}
              valueFormatter={chartCurrency}
              ariaLabel="Average gross salary by department"
            />
          </Card>
        </Section>
      </div>

      <Section title="Department breakdown" description="Sorted by payroll cost, highest first.">
        {loading ? (
          <TableSkeleton />
        ) : error ? (
          <ErrorState message={error} />
        ) : rows.length === 0 ? (
          <EmptyState title="No departments" description={`No payroll was processed for ${period}.`} />
        ) : (
          <Card className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Department</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead className="text-right">Payroll cost</TableHead>
                  <TableHead className="text-right">Average salary</TableHead>
                  <TableHead className="text-right">Deductions</TableHead>
                  <TableHead className="text-right">Net pay</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.department}>
                    <TableCell className="font-medium">{r.department}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.count(r.employees)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.payroll_cost)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.avg_salary)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.deductions)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.net_pay)}</TableCell>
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
