-- @param pay_month DATE
SELECT
  COALESCE(NULLIF(department, ''), 'Unknown') AS department,
  CAST(employee_count AS DOUBLE) AS employees,
  CAST(total_payroll_cost AS DOUBLE) AS payroll_cost,
  CAST(avg_gross_salary AS DOUBLE) AS avg_salary,
  CAST(total_net_pay AS DOUBLE) AS net_pay,
  CAST(total_deductions AS DOUBLE) AS deductions
FROM teamlease_poc.gold.payroll_by_department
WHERE pay_month = :pay_month
ORDER BY payroll_cost ASC
