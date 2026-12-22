-- Attachments imported from Outlook by the upload_from_mail job, newest first.
-- upload_parse copies each payslip it recognises to payslips/<YYYY-MM>/email__<file name>,
-- so a matching row in bronze.payslip_documents means the file reached payroll.
-- :as_of is "now" in the browser; changing it after an import refreshes the cached result.
WITH l AS (
  SELECT *, concat('email__', element_at(split(file_path, '/'), -1)) AS routed_name
  FROM teamlease_poc.raw.email_imports
  WHERE imported_at <= CAST(:as_of AS TIMESTAMP)
)
SELECT
  l.received_at,
  l.sender,
  l.subject,
  l.file_name,
  l.file_size_bytes,
  l.imported_at,
  d.pay_period_folder AS pay_period,
  CASE
    WHEN l.status = 'skipped_unsupported_type' THEN 'Unsupported file type'
    WHEN l.status = 'skipped_too_large' THEN 'Too large'
    WHEN d.file_name IS NOT NULL THEN 'In payroll'
    ELSE 'Waiting for processing'
  END AS stage
FROM l
LEFT JOIN teamlease_poc.bronze.payslip_documents d ON d.file_name = l.routed_name
ORDER BY l.received_at DESC, l.file_name
LIMIT 200
