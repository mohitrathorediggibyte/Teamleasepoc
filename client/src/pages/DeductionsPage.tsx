import { BarChart, Card, DonutChart, useAnalyticsQuery } from "@databricks/appkit-ui/react";
import { sql } from "@databricks/appkit-ui/js";
import { PageHeader } from "../components/PageHeader";
import { Section } from "../components/Section";
import { MonthSelect } from "../components/MonthSelect";
import { ErrorState, KpiCard, KpiRow, KpiSkeletons } from "../components/states";
import { change, chartCurrency, fmt } from "../lib/format";
import { useMonth } from "../lib/month";

export function DeductionsPage() {
  const { month } = useMonth();
  const p = { pay_month: sql.date(month) };
  const { data, loading, error } = useAnalyticsQuery("deduction_kpis", p);
  const k = data?.[0];
  const period = fmt.month(month);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Deductions"
        summary={`Provident fund, income tax and other deductions withheld from pay in ${period}. ESI is ₹0 for every employee.`}
        actions={<MonthSelect />}
      />

      {loading ? (
        <KpiSkeletons />
      ) : error ? (
        <ErrorState message={error} />
      ) : (
        <KpiRow>
          <KpiCard
            label={`Total deductions · ${period}`}
            value={fmt.currency(k?.total_deductions)}
            {...change(k?.total_deductions, k?.total_deductions_prev)}
          />
          <KpiCard
            label={`Deductions as share of gross · ${period}`}
            value={fmt.percent(k?.deduction_rate)}
            {...change(k?.deduction_rate, k?.deduction_rate_prev)}
          />
          <KpiCard label={`Provident fund · ${period}`} value={fmt.currency(k?.pf)} {...change(k?.pf, k?.pf_prev)} />
          <KpiCard
            label={`Income tax (TDS) · ${period}`}
            value={fmt.currency(k?.income_tax)}
            {...change(k?.income_tax, k?.income_tax_prev)}
          />
        </KpiRow>
      )}

      <div className="grid gap-8 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Section title="Deduction mix" description="Share of total deductions by type.">
            <Card className="p-4">
              <DonutChart
                queryKey="deduction_mix"
                parameters={p}
                xKey="deduction"
                yKey="amount"
                height={340}
                showLegend
                valueFormatter={chartCurrency}
                ariaLabel="Share of deductions by type"
              />
            </Card>
          </Section>
        </div>
        <div className="lg:col-span-3">
          <Section title="Deductions by department" description="Each bar is split by deduction type.">
            <Card className="p-4">
              <BarChart
                queryKey="deductions_by_department"
                parameters={p}
                xKey="department"
                yKey={["provident_fund", "income_tax", "professional_tax", "other"]}
                orientation="horizontal"
                stacked
                showLegend
                height={340}
                valueFormatter={chartCurrency}
                ariaLabel="Deductions by department and type"
              />
            </Card>
          </Section>
        </div>
      </div>
    </div>
  );
}
