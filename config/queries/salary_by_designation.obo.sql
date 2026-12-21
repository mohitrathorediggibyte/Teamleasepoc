-- @param pay_month DATE
SELECT designation, avg_salary FROM (
  SELECT COALESCE(NULLIF(designation, ''), 'Unknown') AS designation,
         CAST(AVG(gross_earnings) AS DOUBLE) AS avg_salary
  FROM teamlease_poc.gold.payslips
  WHERE pay_month = :pay_month
  GROUP BY 1
) d
ORDER BY avg_salary ASC
