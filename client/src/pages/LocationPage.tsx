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

export function LocationPage() {
  const { month } = useMonth();
  const p = { pay_month: sql.date(month) };
  const { data, loading, error } = useAnalyticsQuery("location_payroll", p);
  const rows = [...(data ?? [])].sort((a, b) => Number(b.payroll_cost) - Number(a.payroll_cost));
  const period = fmt.month(month);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Location analysis"
        summary={`Payroll cost and statutory contributions for each city in ${period}.`}
        actions={<MonthSelect />}
      />

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Payroll cost by location">
          <Card className="p-4">
            <BarChart
              queryKey="location_payroll"
              parameters={p}
              xKey="city"
              yKey="payroll_cost"
              orientation="horizontal"
              height={320}
              valueFormatter={chartCurrency}
              ariaLabel="Payroll cost by location"
            />
          </Card>
        </Section>
        <Section title="Cost per employee by location">
          <Card className="p-4">
            <BarChart
              queryKey="location_payroll"
              parameters={p}
              xKey="city"
              yKey="cost_per_employee"
              orientation="horizontal"
              height={320}
              valueFormatter={chartCurrency}
              ariaLabel="Payroll cost per employee by location"
            />
          </Card>
        </Section>
      </div>

      <Section title="Location breakdown" description="Sorted by payroll cost, highest first.">
        {loading ? (
          <TableSkeleton />
        ) : error ? (
          <ErrorState message={error} />
        ) : rows.length === 0 ? (
          <EmptyState title="No locations" description={`No payroll was processed for ${period}.`} />
        ) : (
          <Card className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead className="text-right">Payroll cost</TableHead>
                  <TableHead className="text-right">Net pay</TableHead>
                  <TableHead className="text-right">Provident fund</TableHead>
                  <TableHead className="text-right">Income tax</TableHead>
                  <TableHead className="text-right">Professional tax</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.city}>
                    <TableCell className="font-medium">{r.city}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.count(r.employees)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.payroll_cost)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.net_pay)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.pf)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.income_tax)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.currencyExact(r.professional_tax)}</TableCell>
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
