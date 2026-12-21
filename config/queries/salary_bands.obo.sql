-- @param pay_month DATE
-- Rows run highest band first: the horizontal bar chart draws the last row at the top,
-- so the lowest band ("1. Below 25K") ends up on top.
SELECT salary_band, employees FROM (
  SELECT
    salary_band AS band_key,
    regexp_replace(salary_band, '^[0-9]+\\. ', '') AS salary_band,
    COUNT(*) AS employees
  FROM teamlease_poc.gold.payslips
  WHERE pay_month = :pay_month AND salary_band IS NOT NULL
  GROUP BY 1, 2
) b
ORDER BY band_key DESC
