import { BarChart, Card, useAnalyticsQuery } from "@databricks/appkit-ui/react";
import { sql } from "@databricks/appkit-ui/js";
import { PageHeader } from "../components/PageHeader";
import { Section } from "../components/Section";
import { MonthSelect } from "../components/MonthSelect";
import { ErrorState, KpiCard, KpiRow, KpiSkeletons } from "../components/states";
import { chartCount, chartCurrency, fmt } from "../lib/format";
import { useMonth } from "../lib/month";

export function DistributionPage() {
  const { month } = useMonth();
  const p = { pay_month: sql.date(month) };
  const { data, loading, error } = useAnalyticsQuery("salary_stats", p);
  const s = data?.[0];
  const period = fmt.month(month);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Salary distribution"
        summary={`How gross monthly salaries are spread across employees in ${period}.`}
        actions={<MonthSelect />}
      />

      {loading ? (
        <KpiSkeletons />
      ) : error ? (
        <ErrorState message={error} />
      ) : (
        <KpiRow>
          <KpiCard label={`Lowest gross salary · ${period}`} value={fmt.currencyExact(s?.min_salary)} />
          <KpiCard label={`Median gross salary · ${period}`} value={fmt.currencyExact(s?.median_salary)} />
          <KpiCard label={`Average gross salary · ${period}`} value={fmt.currencyExact(s?.avg_salary)} />
          <KpiCard label={`Highest gross salary · ${period}`} value={fmt.currencyExact(s?.max_salary)} />
        </KpiRow>
      )}

      <Section title="Employees by salary band" description="Gross monthly salary bands, lowest to highest.">
        <Card className="p-4">
          <BarChart
            queryKey="salary_bands"
            parameters={p}
            xKey="salary_band"
            yKey="employees"
            height={340}
            showValues
            valueFormatter={chartCount}
            ariaLabel="Number of employees in each salary band"
          />
        </Card>
      </Section>

      <Section title="Average gross salary by designation" description={period}>
        <Card className="p-4">
          <BarChart
            queryKey="salary_by_designation"
            parameters={p}
            xKey="designation"
            yKey="avg_salary"
            orientation="horizontal"
            height={420}
            valueFormatter={chartCurrency}
            ariaLabel="Average gross salary by designation"
          />
        </Card>
      </Section>
    </div>
  );
}
