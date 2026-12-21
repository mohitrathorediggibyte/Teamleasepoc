-- @param file_path STRING
SELECT
  employee_id, employee_name, designation,
  COALESCE(NULLIF(department, ''), 'Unknown') AS department,
  COALESCE(NULLIF(location, ''), 'Unknown') AS city,
  pay_period, date_of_joining, pan, uan, bank_account, ifsc,
  CAST(days_in_month AS DOUBLE) AS days_in_month,
  CAST(paid_days AS DOUBLE) AS paid_days,
  CAST(lop_days AS DOUBLE) AS lop_days,
  CAST(basic AS DOUBLE) AS basic,
  CAST(hra AS DOUBLE) AS hra,
  CAST(conveyance AS DOUBLE) AS conveyance,
  CAST(special_allowance AS DOUBLE) AS special_allowance,
  CAST(gross_earnings AS DOUBLE) AS gross_earnings,
  CAST(pf AS DOUBLE) AS pf,
  CAST(esi AS DOUBLE) AS esi,
  CAST(professional_tax AS DOUBLE) AS professional_tax,
  CAST(income_tax AS DOUBLE) AS income_tax,
  CAST(other_deductions AS DOUBLE) AS other_deductions,
  CAST(total_deductions AS DOUBLE) AS total_deductions,
  CAST(net_pay AS DOUBLE) AS net_pay,
  CAST(min_confidence AS DOUBLE) AS min_confidence,
  file_name
FROM teamlease_poc.gold.payslips
WHERE file_path = :file_path
LIMIT 1
