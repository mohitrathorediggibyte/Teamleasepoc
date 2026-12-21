-- @param pay_month DATE
SELECT department, provident_fund, income_tax, professional_tax, other FROM (
  SELECT
    COALESCE(NULLIF(department, ''), 'Unknown') AS department,
    CAST(SUM(pf) AS DOUBLE) AS provident_fund,
    CAST(SUM(income_tax) AS DOUBLE) AS income_tax,
    CAST(SUM(professional_tax) AS DOUBLE) AS professional_tax,
    CAST(SUM(COALESCE(other_deductions, 0) + COALESCE(esi, 0)) AS DOUBLE) AS other,
    SUM(total_deductions) AS total
  FROM teamlease_poc.gold.payslips
  WHERE pay_month = :pay_month
  GROUP BY 1
) d
ORDER BY total ASC
