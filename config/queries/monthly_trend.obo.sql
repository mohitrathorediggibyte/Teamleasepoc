SELECT
  date_format(pay_month, 'MMM yyyy') AS month,
  CAST(total_net_pay AS DOUBLE) AS net_pay,
  CAST(total_deductions AS DOUBLE) AS deductions
FROM teamlease_poc.gold.payroll_monthly_summary
ORDER BY pay_month
