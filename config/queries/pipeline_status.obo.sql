SELECT
  (SELECT COUNT(*) FROM teamlease_poc.bronze.payslip_documents) AS bronze_files,
  (SELECT CAST(MAX(ingested_at) AS STRING) FROM teamlease_poc.bronze.payslip_documents) AS bronze_last,
  (SELECT COUNT(*) FROM teamlease_poc.silver.payslip_extraction) AS silver_extracted,
  (SELECT CAST(MAX(extracted_at) AS STRING) FROM teamlease_poc.silver.payslip_extraction) AS silver_last,
  (SELECT COUNT(*) FROM teamlease_poc.gold.payslips) AS gold_payslips,
  (SELECT COUNT(*) FROM teamlease_poc.gold.payslip_exceptions) AS gold_exceptions
