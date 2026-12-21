-- @param file_path STRING
SELECT
  exception_id,
  initcap(replace(rule_code, '_', ' ')) AS issue,
  severity,
  field_name,
  expected_value,
  actual_value,
  details
FROM teamlease_poc.gold.payslip_exceptions
WHERE file_path = :file_path
ORDER BY CASE severity WHEN 'HIGH' THEN 0 ELSE 1 END, rule_code
