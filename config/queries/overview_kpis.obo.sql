-- @param pay_month DATE
SELECT
  CAST(MAX(CASE WHEN pay_month = :pay_month THEN total_payroll_cost END) AS DOUBLE) AS total_payroll,
  CAST(MAX(CASE WHEN pay_month = add_months(:pay_month, -1) THEN total_payroll_cost END) AS DOUBLE) AS total_payroll_prev,
  CAST(MAX(CASE WHEN pay_month = :pay_month THEN avg_gross_salary END) AS DOUBLE) AS avg_salary,
  CAST(MAX(CASE WHEN pay_month = add_months(:pay_month, -1) THEN avg_gross_salary END) AS DOUBLE) AS avg_salary_prev,
  CAST(MAX(CASE WHEN pay_month = :pay_month THEN employee_count END) AS DOUBLE) AS employees,
  CAST(MAX(CASE WHEN pay_month = add_months(:pay_month, -1) THEN employee_count END) AS DOUBLE) AS employees_prev,
  CAST(MAX(CASE WHEN pay_month = :pay_month THEN total_net_pay END) AS DOUBLE) AS net_pay,
  CAST(MAX(CASE WHEN pay_month = add_months(:pay_month, -1) THEN total_net_pay END) AS DOUBLE) AS net_pay_prev
FROM teamlease_poc.gold.payroll_monthly_summary
