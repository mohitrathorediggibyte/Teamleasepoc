-- @param pay_month DATE
SELECT deduction, amount FROM (
  SELECT stack(4,
    'Provident fund', CAST(total_pf AS DOUBLE),
    'Income tax (TDS)', CAST(total_income_tax AS DOUBLE),
    'Professional tax', CAST(total_professional_tax AS DOUBLE),
    'Other', CAST(total_other_deductions AS DOUBLE) + CAST(total_esi AS DOUBLE)
  ) AS (deduction, amount)
  FROM teamlease_poc.gold.payroll_monthly_summary
  WHERE pay_month = :pay_month
) s
ORDER BY amount DESC
