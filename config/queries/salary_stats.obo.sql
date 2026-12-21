-- @param pay_month DATE
SELECT
  CAST(MIN(gross_earnings) AS DOUBLE) AS min_salary,
  CAST(percentile_approx(gross_earnings, 0.5) AS DOUBLE) AS median_salary,
  CAST(AVG(gross_earnings) AS DOUBLE) AS avg_salary,
  CAST(MAX(gross_earnings) AS DOUBLE) AS max_salary
FROM teamlease_poc.gold.payslips
WHERE pay_month = :pay_month
