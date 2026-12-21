-- Department size and make-up from the employee master, smallest first (the chart lists bottom-up).
SELECT
  COALESCE(NULLIF(trim(department), ''), 'Unassigned') AS department,
  COUNT(DISTINCT employee_id) AS employees,
  COUNT(DISTINCT NULLIF(trim(location), '')) AS locations,
  COUNT(DISTINCT NULLIF(trim(designation), '')) AS roles,
  ROUND(AVG(months_between(current_date(), to_date(date_of_joining))) / 12, 1) AS avg_tenure_years
FROM teamlease_poc.raw.employee_master
GROUP BY 1
ORDER BY employees ASC, department DESC
