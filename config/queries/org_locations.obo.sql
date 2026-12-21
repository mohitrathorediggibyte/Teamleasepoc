-- Headcount per city from the employee master, smallest first so the largest bar sits on top.
SELECT
  COALESCE(NULLIF(trim(location), ''), 'Unassigned') AS city,
  COUNT(DISTINCT employee_id) AS employees
FROM teamlease_poc.raw.employee_master
GROUP BY 1
ORDER BY employees ASC, city DESC
