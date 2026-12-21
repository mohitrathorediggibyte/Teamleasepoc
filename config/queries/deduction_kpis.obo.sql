-- @param pay_month DATE
SELECT
  CAST(MAX(CASE WHEN pay_month = :pay_month THEN total_deductions END) AS DOUBLE) AS total_deductions,
  CAST(MAX(CASE WHEN pay_month = add_months(:pay_month, -1) THEN total_deductions END) AS DOUBLE) AS total_deductions_prev,
  CAST(MAX(CASE WHEN pay_month = :pay_month THEN total_pf END) AS DOUBLE) AS pf,
  CAST(MAX(CASE WHEN pay_month = add_months(:pay_month, -1) THEN total_pf END) AS DOUBLE) AS pf_prev,
  CAST(MAX(CASE WHEN pay_month = :pay_month THEN total_income_tax END) AS DOUBLE) AS income_tax,
  CAST(MAX(CASE WHEN pay_month = add_months(:pay_month, -1) THEN total_income_tax END) AS DOUBLE) AS income_tax_prev,
  CAST(MAX(CASE WHEN pay_month = :pay_month THEN total_deductions / NULLIF(total_payroll_cost, 0) END) AS DOUBLE) AS deduction_rate,
  CAST(MAX(CASE WHEN pay_month = add_months(:pay_month, -1) THEN total_deductions / NULLIF(total_payroll_cost, 0) END) AS DOUBLE) AS deduction_rate_prev
FROM teamlease_poc.gold.payroll_monthly_summary
