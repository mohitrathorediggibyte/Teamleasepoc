SELECT DISTINCT CAST(pay_month AS STRING) AS pay_month
FROM teamlease_poc.gold.payroll_monthly_summary
ORDER BY pay_month DESC
