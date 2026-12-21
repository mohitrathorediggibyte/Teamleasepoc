-- @param pay_month DATE
SELECT
  COALESCE(NULLIF(location, ''), 'Unknown') AS city,
  CAST(employee_count AS DOUBLE) AS employees,
  CAST(total_payroll_cost AS DOUBLE) AS payroll_cost,
  CAST(total_payroll_cost / NULLIF(employee_count, 0) AS DOUBLE) AS cost_per_employee,
  CAST(total_net_pay AS DOUBLE) AS net_pay,
  CAST(total_pf AS DOUBLE) AS pf,
  CAST(total_income_tax AS DOUBLE) AS income_tax,
  CAST(total_professional_tax AS DOUBLE) AS professional_tax
FROM teamlease_poc.gold.payroll_by_location
WHERE pay_month = :pay_month
ORDER BY payroll_cost ASC
