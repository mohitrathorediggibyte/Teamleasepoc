-- Organisation headline figures from the employee master, plus the latest upload batch.
WITH m AS (
  SELECT
    employee_id,
    NULLIF(trim(department), '') AS department,
    NULLIF(trim(location), '') AS location,
    NULLIF(trim(designation), '') AS designation,
    to_date(date_of_joining) AS joined
  FROM teamlease_poc.raw.employee_master
),
last_upload AS (
  SELECT max(ingested_at) AS at FROM teamlease_poc.bronze.payslip_documents
)
SELECT
  (SELECT COUNT(DISTINCT employee_id) FROM m) AS employees,
  (SELECT COUNT(DISTINCT department) FROM m) AS departments,
  (SELECT COUNT(DISTINCT location) FROM m) AS locations,
  (SELECT COUNT(DISTINCT designation) FROM m) AS designations,
  (SELECT ROUND(AVG(months_between(current_date(), joined)) / 12, 1) FROM m WHERE joined IS NOT NULL) AS avg_tenure_years,
  (SELECT COUNT(*) FROM m WHERE joined >= add_months(current_date(), -12)) AS joined_last_year,
  (SELECT at FROM last_upload) AS last_upload_at,
  (SELECT COUNT(*) FROM teamlease_poc.bronze.payslip_documents, last_upload
     WHERE to_date(ingested_at) = to_date(last_upload.at)) AS last_upload_files,
  (SELECT COUNT(DISTINCT p.employee_id)
     FROM teamlease_poc.gold.payslips p
     LEFT ANTI JOIN teamlease_poc.raw.employee_master m ON m.employee_id = p.employee_id) AS new_employees
