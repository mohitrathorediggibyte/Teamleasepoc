-- @param pay_month DATE
-- @param search STRING
SELECT
  employee_id,
  employee_name,
  COALESCE(NULLIF(department, ''), 'Unknown') AS department,
  COALESCE(NULLIF(location, ''), 'Unknown') AS city,
  designation,
  CAST(gross_earnings AS DOUBLE) AS gross_pay,
  CAST(total_deductions AS DOUBLE) AS deductions,
  CAST(net_pay AS DOUBLE) AS net_pay,
  CAST(exception_count AS DOUBLE) AS issues,
  file_path
FROM teamlease_poc.gold.payslips
WHERE pay_month = :pay_month
  AND (:search = ''
    OR LOWER(employee_name) LIKE CONCAT('%', LOWER(:search), '%')
    OR LOWER(employee_id) LIKE CONCAT('%', LOWER(:search), '%')
    OR LOWER(department) LIKE CONCAT('%', LOWER(:search), '%')
    OR LOWER(location) LIKE CONCAT('%', LOWER(:search), '%'))
ORDER BY employee_name
LIMIT 200
