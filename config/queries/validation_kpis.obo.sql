-- @param pay_month DATE
SELECT
  COUNT(*) AS payslips,
  SUM(CASE WHEN has_exception THEN 1 ELSE 0 END) AS payslips_with_issues,
  SUM(CASE WHEN has_high_severity_exception THEN 1 ELSE 0 END) AS high_severity_payslips,
  CAST(AVG(min_confidence) AS DOUBLE) AS avg_confidence
FROM teamlease_poc.gold.payslips
WHERE pay_month = :pay_month
