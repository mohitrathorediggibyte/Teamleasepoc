-- Files in the most recent upload batch (files ingested on the same day as the latest file),
-- with the employee each one belongs to once it has been processed into gold.
WITH last_upload AS (
  SELECT max(ingested_at) AS at FROM teamlease_poc.bronze.payslip_documents
),
b AS (
  SELECT d.file_path, d.file_name, d.pay_period_folder, d.ingested_at
  FROM teamlease_poc.bronze.payslip_documents d, last_upload
  WHERE to_date(d.ingested_at) = to_date(last_upload.at)
)
SELECT
  b.file_name,
  b.pay_period_folder AS pay_period,
  b.ingested_at,
  p.employee_id,
  p.employee_name,
  p.department,
  p.designation,
  p.location,
  (m.employee_id IS NOT NULL) AS in_master,
  (p.file_path IS NOT NULL) AS processed
FROM b
LEFT JOIN teamlease_poc.gold.payslips p ON p.file_path = b.file_path
LEFT JOIN teamlease_poc.raw.employee_master m ON m.employee_id = p.employee_id
ORDER BY b.ingested_at DESC, p.employee_name
LIMIT 500
