-- @param pay_month DATE
SELECT
  exception_id,
  employee_id,
  employee_name,
  initcap(replace(rule_code, '_', ' ')) AS issue,
  severity,
  status,
  field_name,
  expected_value,
  actual_value,
  details,
  file_name
FROM (
  SELECT e.*, regexp_extract(e.file_path, '[^/]+$', 0) AS file_name
  FROM teamlease_poc.gold.payslip_exceptions e
  WHERE e.pay_period = date_format(:pay_month, 'yyyy-MM')
) x
ORDER BY CASE severity WHEN 'HIGH' THEN 0 ELSE 1 END, employee_name, rule_code
