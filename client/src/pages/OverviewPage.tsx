import { BarChart, Card, useAnalyticsQuery } from "@databricks/appkit-ui/react";
import { sql } from "@databricks/appkit-ui/js";
import { PageHeader } from "../components/PageHeader";
import { Section } from "../components/Section";
import { MonthSelect } from "../components/MonthSelect";
import { ErrorState, KpiCard, KpiRow, KpiSkeletons } from "../components/states";
import { change, chartCurrency, fmt } from "../lib/format";
import { useMonth } from "../lib/month";

export function OverviewPage() {
  const { month } = useMonth();
  const p = { pay_month: sql.date(month) };
  const { data, loading, error } = useAnalyticsQuery("overview_kpis", p);
  const k = data?.[0];
  const period = fmt.month(month);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Payroll overview"
        summary={`Headline payroll figures for ${period}, compared with the month before.`}
        actions={<MonthSelect />}
      />

      {loading ? (
        <KpiSkeletons />
      ) : error ? (
        <ErrorState message={error} />
      ) : (
        <KpiRow>
          <KpiCard
            label={`Total payroll cost · ${period}`}
            value={fmt.currency(k?.total_payroll)}
            {...change(k?.total_payroll, k?.total_payroll_prev)}
          />
          <KpiCard
            label={`Employees paid · ${period}`}
            value={fmt.count(k?.employees)}
            {...change(k?.employees, k?.employees_prev)}
          />
          <KpiCard
            label={`Average gross salary · ${period}`}
            value={fmt.currency(k?.avg_salary)}
            {...change(k?.avg_salary, k?.avg_salary_prev)}
          />
          <KpiCard
            label={`Total net pay · ${period}`}
            value={fmt.currency(k?.net_pay)}
            {...change(k?.net_pay, k?.net_pay_prev)}
          />
        </KpiRow>
      )}

      <Section title="Payroll cost by month" description="Gross payroll split into what employees take home and what is deducted.">
        <Card className="p-4">
          <BarChart
            queryKey="monthly_trend"
            parameters={{}}
            xKey="month"
            yKey={["net_pay", "deductions"]}
            stacked
            height={320}
            showLegend
            valueFormatter={chartCurrency}
            ariaLabel="Net pay and deductions by pay month"
          />
        </Card>
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Payroll cost by department" description={period}>
          <Card className="p-4">
            <BarChart
              queryKey="department_payroll"
              parameters={p}
              xKey="department"
              yKey="payroll_cost"
              orientation="horizontal"
              height={300}
              valueFormatter={chartCurrency}
              ariaLabel="Payroll cost by department"
            />
          </Card>
        </Section>
        <Section title="Payroll cost by location" description={period}>
          <Card className="p-4">
            <BarChart
              queryKey="location_payroll"
              parameters={p}
              xKey="city"
              yKey="payroll_cost"
              orientation="horizontal"
              height={300}
              valueFormatter={chartCurrency}
              ariaLabel="Payroll cost by location"
            />
          </Card>
        </Section>
      </div>
    </div>
  );
}
