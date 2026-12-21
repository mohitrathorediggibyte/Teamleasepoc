-- Employees by the year they joined, oldest first.
SELECT
  CAST(year(to_date(date_of_joining)) AS STRING) AS joined_year,
  COUNT(DISTINCT employee_id) AS employees
FROM teamlease_poc.raw.employee_master
WHERE to_date(date_of_joining) IS NOT NULL
GROUP BY 1
ORDER BY 1
