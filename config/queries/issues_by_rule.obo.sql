-- @param pay_month DATE
SELECT issue, high, medium FROM (
  SELECT
    initcap(replace(rule_code, '_', ' ')) AS issue,
    SUM(CASE WHEN severity = 'HIGH' THEN 1 ELSE 0 END) AS high,
    SUM(CASE WHEN severity <> 'HIGH' THEN 1 ELSE 0 END) AS medium,
    COUNT(*) AS total
  FROM teamlease_poc.gold.payslip_exceptions
  WHERE pay_period = date_format(:pay_month, 'yyyy-MM')
  GROUP BY 1
) r
ORDER BY total ASC
