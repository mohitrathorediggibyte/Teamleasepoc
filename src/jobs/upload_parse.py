# Databricks notebook source
# DBTITLE 1,upload_parse overview
# MAGIC %md
# MAGIC # upload_parse: candidate uploads to Gold (incremental)
# MAGIC
# MAGIC Re-runnable. Each run only processes files it has not seen before (Auto Loader checkpoints + anti-joins), so AI functions are called once per new file.
# MAGIC
# MAGIC **Folders** (volume `teamlease_poc.raw.poc_data`)
# MAGIC * `user/<candidate_username>/<file>` : anything a candidate uploads (PDF, JPG/JPEG, PNG, TIFF, DOC/DOCX, PPT/PPTX)
# MAGIC * `payslips/<YYYY-MM>/<file>.pdf` : payslip PDFs; Setup loaded Nov and Dec 2026 here, this notebook copies new payslips here
# MAGIC * `_checkpoints/` : Auto Loader state (do not edit)
# MAGIC
# MAGIC **Flow**
# MAGIC 1. Auto Loader on `user/` -> `bronze.user_documents` (one `ai_parse_document` per file)
# MAGIC 2. `ai_classify` the document type -> `silver.user_document_classification`; for payslip PDFs `ai_extract` the employee ID and pay month -> `silver.user_payslip_routing`
# MAGIC 3. Copy payslip PDFs to `payslips/<YYYY-MM>/<candidate>__<file>`
# MAGIC 4. Auto Loader on `payslips/` -> `bronze.payslip_documents` (new files only)
# MAGIC 5. `ai_extract` all payslip fields for new files only -> `silver.payslip_extraction` (append); `silver.payslips` is rebuilt (CREATE OR REPLACE)
# MAGIC 6. Validation rules -> `gold.payslip_exceptions`; Gold payroll tables rebuilt
# MAGIC 7. `gold.candidate_documents`: documents per candidate, one row per document
# MAGIC
# MAGIC **Limits shown in the app as disclaimers** (`APP_DISCLAIMERS` below): payslips must be PDF; unusual files (password-protected, several employees in one file, poor scans, non-English) are not supported; re-uploading a file with the same name is ignored.
# MAGIC
# MAGIC Run the whole notebook top to bottom, by hand or from a job (see the last cell).

# COMMAND ----------

# DBTITLE 1,Configuration
import os, json
from functools import reduce
from pyspark.sql import Column, Window, functions as F

dbutils.widgets.dropdown("full_refresh_extraction", "false", ["false", "true"], "Re-extract all payslips")
FULL_REFRESH = dbutils.widgets.get("full_refresh_extraction") == "true"   # true = re-run ai_extract on every payslip

CATALOG = "teamlease_poc"
RAW, BRONZE, SILVER, GOLD = (f"{CATALOG}.{s}" for s in ("raw", "bronze", "silver", "gold"))
VOLUME_ROOT = f"/Volumes/{CATALOG}/raw/poc_data"
USER_ROOT = f"{VOLUME_ROOT}/user"              # user/<candidate_username>/<any supported file>
PAYSLIP_ROOT = f"{VOLUME_ROOT}/payslips"       # payslips/<YYYY-MM>/<file>.pdf
CHECKPOINT_ROOT = f"{VOLUME_ROOT}/_checkpoints"

SUPPORTED_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "tif", "tiff", "doc", "docx", "ppt", "pptx"]   # what ai_parse_document reads
CONFIDENCE_THRESHOLD = 0.85
AMOUNT_TOLERANCE = 1.0
PF_RATE, PF_WAGE_CEILING = 0.12, 15000

# Shown in the ops app on the upload and candidate pages
APP_DISCLAIMERS = {
    "payslip_pdf_only": "Payslips must be uploaded as PDF files. Payslip photos, scans saved as images, Word or Excel files are stored but not processed.",
    "unusual_files": "Unusual files are not supported: password-protected or encrypted PDFs, several employees or months in one file, very poor scans, handwritten or non-English payslips. They may be rejected or extracted incorrectly; always check flagged fields.",
    "supported_types": "Supported upload types: PDF, JPG/JPEG, PNG, TIFF, DOC/DOCX, PPT/PPTX. Other files (for example Excel or CSV) are listed but not read.",
    "same_name_reupload": "Re-uploading a file with the same name to the same folder is ignored. Upload corrections with a new file name.",
}

for p in (USER_ROOT, PAYSLIP_ROOT, CHECKPOINT_ROOT):
    os.makedirs(p, exist_ok=True)
print(f"FULL_REFRESH={FULL_REFRESH}")

# COMMAND ----------

# DBTITLE 1,AI function prompts
# Document types for candidate uploads (ai_classify)
DOC_LABELS = json.dumps({
    "payslip": "Monthly salary slip / pay slip / pay advice / pay statement showing earnings, deductions and net pay for one employee and one month",
    "offer_letter": "Offer of employment or appointment letter from an employer to a candidate",
    "relieving_letter": "Relieving letter, experience letter or service certificate from a previous employer",
    "identity_proof": "Identity or KYC document such as PAN card, Aadhaar card, passport, voter ID or driving licence",
    "other": "Any other document",
})
CLASSIFY_INSTR = "Documents uploaded by job candidates and employees of an Indian staffing company. Pick the single best document type."

# Payslip fields: (type, description with common label variants, mandatory)
FIELDS = {
    "employee_id":       ("string",  "Employee ID. Labels may be Employee ID, Emp Code, Employee No., Staff ID", True),
    "employee_name":     ("string",  "Full employee name. Labels may be Employee Name, Name, Employee", True),
    "designation":       ("string",  "Job title. Labels may be Designation, Role, Position", True),
    "department":        ("string",  "Department. Labels may be Department, Dept., Function", True),
    "location":          ("string",  "Work location city. Labels may be Location, Base Location, City, Work Location", True),
    "pay_period":        ("string",  "Pay month in YYYY-MM format. Convert forms like 'Oct 2026', 'October, 2026', '10/2026' or a date range '01/10/2026 - 31/10/2026' (dates are DD/MM/YYYY)", True),
    "date_of_joining":   ("string",  "Date of joining in YYYY-MM-DD format. Labels may be Date of Joining, DOJ, Joined On", False),
    "pan":               ("string",  "PAN, 10 characters. Labels may be PAN, PAN No., Permanent Account Number", True),
    "uan":               ("string",  "UAN. Labels may be UAN, Universal Account Number", False),
    "bank_account":      ("string",  "Bank account number exactly as printed, may be masked. Labels may be Bank Account, A/c No., Bank A/c, Salary Credited To A/c", True),
    "ifsc":              ("string",  "Bank IFSC code. Labels may be IFSC, IFSC Code, Bank IFSC", True),
    "days_in_month":     ("integer", "Days in the month. Labels may be Days in Month, Working Days, Calendar Days", False),
    "paid_days":         ("number",  "Paid days. Labels may be Paid Days, Days Paid, Payable Days, Days Worked", True),
    "lop_days":          ("number",  "Loss of pay days. Labels may be LOP, LOP Days, Loss of Pay, LWP, Leave Without Pay", False),
    "basic":             ("number",  "Basic salary. Labels may be Basic, Basic Pay, Basic Salary", True),
    "hra":               ("number",  "House rent allowance. Labels may be HRA, House Rent Allowance, House Rent Allow.", False),
    "conveyance":        ("number",  "Conveyance allowance. Labels may be Conveyance, Conveyance Allowance, Transport Allowance", False),
    "special_allowance": ("number",  "Special allowance. Labels may be Special Allowance, Special Pay, Flexi Allowance", False),
    "other_earnings":    ("number",  "Sum of all OTHER earnings lines not listed above, e.g. bonus, shift allowance, overtime, arrears. 0 if there are none", False),
    "gross_earnings":    ("number",  "Gross earnings total as printed. Labels may be Gross Earnings, Gross, Gross Salary, Total Earnings", True),
    "pf":                ("number",  "Employee provident fund deduction. Labels may be PF, EPF, Provident Fund", True),
    "esi":               ("number",  "ESI deduction. Labels may be ESI, ESIC", False),
    "professional_tax":  ("number",  "Professional tax. Labels may be Professional Tax, Prof. Tax, PT", False),
    "income_tax":        ("number",  "Income tax. Labels may be Income Tax, TDS, Income Tax (TDS), Tax Deducted at Source", False),
    "other_deductions":  ("number",  "Sum of all OTHER deduction lines not listed above, e.g. loan recovery, canteen, advance. 0 if there are none", False),
    "total_deductions":  ("number",  "Total deductions as printed. Labels may be Total Deductions, Deductions Total, Total Ded.", True),
    "net_pay":           ("number",  "Net pay as printed. Labels may be Net Pay, Take Home Pay, Net Salary Payable, Net Amount Credited", True),
}
MANDATORY = [f for f, (_, _, m) in FIELDS.items() if m]

def to_schema(fields):
    return json.dumps({f: {"type": t, "description": f"{d}. Return null if the value is blank or not printed."} for f, (t, d, _) in fields.items()})

PAYSLIP_SCHEMA = to_schema(FIELDS)
ROUTING_SCHEMA = to_schema({k: FIELDS[k] for k in ("employee_id", "pay_period")})   # small schema to decide the target folder
EXTRACT_INSTR = ("These are Indian employee payslips from different employers, so labels and layouts vary; use the label hints in each field description. "
                 "Amounts are in INR; return plain numbers without commas, Rs., INR or currency symbols. Copy values exactly as printed. "
                 "Only other_earnings and other_deductions may be summed from several lines. If a field is blank, return null; never calculate or infer other missing values.")
# Prompts contain quotes, so they are passed to SQL as named parameters (:labels, :schema, :instr), never pasted into the SQL text.

# COMMAND ----------

# DBTITLE 1,Step 1 header
# MAGIC %md
# MAGIC ## Step 1: Ingest new candidate uploads (Auto Loader)
# MAGIC Picks up only files added under `user/` since the last run. Unsupported file types are recorded without parsing.

# COMMAND ----------

# DBTITLE 1,Auto Loader: user folders to bronze.user_documents
ext = F.lower(F.regexp_extract("path", r"\.([^./]+)$", 1))

user_docs = (spark.readStream.format("cloudFiles")
    .option("cloudFiles.format", "binaryFile")
    .load(USER_ROOT)
    .withColumn("file_extension", ext)
    .select(
        F.col("path").alias("file_path"),
        F.regexp_extract("path", r"/poc_data/user/([^/]+)/", 1).alias("candidate_username"),
        F.regexp_extract("path", r"([^/]+)$", 1).alias("file_name"),
        "file_extension",
        F.col("length").alias("file_size_bytes"),
        F.col("modificationTime").alias("uploaded_at"),
        F.when(F.col("file_extension").isin(SUPPORTED_EXTENSIONS),
               F.expr("ai_parse_document(content, map('version', '2.0'))")).alias("parsed_content"),
        F.current_timestamp().alias("ingested_at"),
    ))

q_user = (user_docs.writeStream
    .option("checkpointLocation", f"{CHECKPOINT_ROOT}/user_documents")
    .trigger(availableNow=True)
    .toTable(f"{BRONZE}.user_documents"))
q_user.awaitTermination()

spark.sql(f"COMMENT ON TABLE {BRONZE}.user_documents IS 'One row per file uploaded to raw/poc_data/user/<candidate_username>/, with ai_parse_document output (NULL for unsupported types)'")
print("new candidate files:", (q_user.lastProgress or {}).get("numInputRows", 0))
display(spark.table(f"{BRONZE}.user_documents").groupBy("candidate_username").count().orderBy("candidate_username"))

# COMMAND ----------

# DBTITLE 1,Step 2 header
# MAGIC %md
# MAGIC ## Step 2: Identify payslips and their month
# MAGIC `ai_classify` runs once per newly parsed document. For payslip PDFs only, a small `ai_extract` reads the employee ID and pay month from the content (not the file name). Payslips that are not PDF are left out here and shown with a disclaimer in `gold.candidate_documents`.

# COMMAND ----------

# DBTITLE 1,Classify documents and read payslip month
spark.sql(f"""
CREATE TABLE IF NOT EXISTS {SILVER}.user_document_classification (
  file_path STRING, classification VARIANT, classified_at TIMESTAMP)
COMMENT 'ai_classify output (document type) per readable candidate upload'""")

spark.sql(f"""
CREATE TABLE IF NOT EXISTS {SILVER}.user_payslip_routing (
  file_path STRING, period_extraction VARIANT, extracted_at TIMESTAMP, routed_path STRING, routed_at TIMESTAMP)
COMMENT 'Employee ID and pay month read from candidate payslip PDFs, and where each was copied under payslips/<YYYY-MM>/'""")

# 2a. Document type, once per new readable file
n_cls = spark.sql(f"""
INSERT INTO {SILVER}.user_document_classification
SELECT b.file_path,
       ai_classify(b.parsed_content, :labels, MAP('version', '2.1', 'instructions', :instr, 'enableConfidenceScores', 'true')),
       current_timestamp()
FROM {BRONZE}.user_documents b
LEFT ANTI JOIN {SILVER}.user_document_classification c ON c.file_path = b.file_path
WHERE b.parsed_content IS NOT NULL AND is_variant_null(b.parsed_content:error_status)
""", args={"labels": DOC_LABELS, "instr": CLASSIFY_INSTR}).first()["num_inserted_rows"]

# 2b. Employee ID and pay month, once per new payslip PDF
n_route = spark.sql(f"""
INSERT INTO {SILVER}.user_payslip_routing
SELECT n.file_path,
       ai_extract(n.parsed_content, :schema, MAP('version', '2.1', 'instructions', :instr, 'enableConfidenceScores', 'true')),
       current_timestamp(), CAST(NULL AS STRING), CAST(NULL AS TIMESTAMP)
FROM (
  SELECT b.file_path, b.parsed_content
  FROM {BRONZE}.user_documents b
  JOIN {SILVER}.user_document_classification c ON c.file_path = b.file_path
  WHERE c.classification:response[0].value::string = 'payslip' AND b.file_extension = 'pdf'
) n
LEFT ANTI JOIN {SILVER}.user_payslip_routing r ON r.file_path = n.file_path
""", args={"schema": ROUTING_SCHEMA, "instr": EXTRACT_INSTR}).first()["num_inserted_rows"]

print(f"classified: {n_cls} new documents, payslip PDFs read for month: {n_route}")
display(spark.sql(f"""
SELECT b.candidate_username, b.file_name, c.classification:response[0].value::string AS document_type,
       r.period_extraction:response.employee_id.value::string AS employee_id,
       r.period_extraction:response.pay_period.value::string AS pay_period
FROM {BRONZE}.user_documents b
LEFT JOIN {SILVER}.user_document_classification c ON c.file_path = b.file_path
LEFT JOIN {SILVER}.user_payslip_routing r ON r.file_path = b.file_path
ORDER BY 1, 2"""))

# COMMAND ----------

# DBTITLE 1,Step 3 header
# MAGIC %md
# MAGIC ## Step 3: Copy payslip PDFs to `payslips/<YYYY-MM>/`
# MAGIC Target name `<candidate_username>__<original file name>` keeps every upload unique and traceable. Payslips whose month could not be read stay in the candidate folder (status `PAYSLIP_MONTH_NOT_FOUND`).

# COMMAND ----------

# DBTITLE 1,Copy payslips to month folders
pending = spark.sql(f"""
SELECT r.file_path, b.candidate_username, b.file_name,
       r.period_extraction:response.pay_period.value::string AS pay_period
FROM {SILVER}.user_payslip_routing r
JOIN {BRONZE}.user_documents b ON b.file_path = r.file_path
WHERE r.routed_at IS NULL
  AND r.period_extraction:response.pay_period.value::string RLIKE '^20[0-9][0-9]-(0[1-9]|1[0-2])$'
""").collect()

copied = []
for row in pending:
    dest = f"{PAYSLIP_ROOT}/{row.pay_period}/{row.candidate_username or 'unknown'}__{row.file_name}"
    dbutils.fs.cp(row.file_path, dest)
    copied.append((row.file_path, f"dbfs:{dest}"))   # same path format Auto Loader uses

if copied:
    spark.createDataFrame(copied, "file_path string, routed_path string").createOrReplaceTempView("copied_payslips")
    spark.sql(f"""
    MERGE INTO {SILVER}.user_payslip_routing t
    USING copied_payslips s ON t.file_path = s.file_path
    WHEN MATCHED THEN UPDATE SET t.routed_path = s.routed_path, t.routed_at = current_timestamp()""")
print(f"copied {len(copied)} payslip(s)")
for src, dest in copied:
    print(" ", src.split("/poc_data/")[1], "->", dest.split("/poc_data/")[1])

# COMMAND ----------

# DBTITLE 1,Step 4 header
# MAGIC %md
# MAGIC ## Step 4: Ingest new payslip PDFs (Auto Loader)
# MAGIC On the first run Auto Loader lists the 120 Setup files too; the anti-join against `bronze.payslip_documents` skips them, so only new PDFs are parsed. Any earlier parse failures are retried once per run.

# COMMAND ----------

# DBTITLE 1,Auto Loader: payslip folders to bronze.payslip_documents
def load_new_payslips(batch_df, batch_id):
    # The target table is read inside the batch, not as a streaming join, so the stream never conflicts with its own writes
    already_loaded = spark.table(f"{BRONZE}.payslip_documents").select("file_path")
    (batch_df.join(already_loaded, "file_path", "left_anti")
    .select(
        "file_path",
        F.regexp_extract("file_path", r"([^/]+)$", 1).alias("file_name"),
        F.regexp_extract("file_path", r"/poc_data/payslips/([0-9]{4}-[0-9]{2})/", 1).alias("pay_period_folder"),
        F.col("length").alias("file_size_bytes"),
        F.col("modificationTime").alias("file_modified_at"),
        F.expr("ai_parse_document(content, map('version', '2.0'))").alias("parsed_content"),
        F.current_timestamp().alias("ingested_at"),
    ).write.mode("append").saveAsTable(f"{BRONZE}.payslip_documents"))

q_pay = (spark.readStream.format("cloudFiles")
    .option("cloudFiles.format", "binaryFile")
    .load(PAYSLIP_ROOT)
    .where(F.lower("path").endswith(".pdf"))
    .withColumnRenamed("path", "file_path")
    .writeStream
    .foreachBatch(load_new_payslips)
    .option("checkpointLocation", f"{CHECKPOINT_ROOT}/payslip_documents_v2")   # v2: the earlier checkpoint belonged to the failed run
    .trigger(availableNow=True)
    .start())
q_pay.awaitTermination()

# Retry earlier parse failures (for example EMP10001_2026-11.pdf from Setup)
failed = [r.file_path for r in spark.sql(
    f"SELECT file_path FROM {BRONZE}.payslip_documents WHERE NOT is_variant_null(parsed_content:error_status)").collect()]
if failed:
    (spark.read.format("binaryFile").load(failed)
        .select(F.col("path").alias("file_path"), F.expr("ai_parse_document(content, map('version', '2.0'))").alias("parsed_content"))
        .write.mode("overwrite").saveAsTable(f"{BRONZE}._payslip_parse_retry"))
    spark.sql(f"""
    MERGE INTO {BRONZE}.payslip_documents t
    USING (SELECT * FROM {BRONZE}._payslip_parse_retry WHERE is_variant_null(parsed_content:error_status)) s
    ON t.file_path = s.file_path
    WHEN MATCHED THEN UPDATE SET t.parsed_content = s.parsed_content, t.ingested_at = current_timestamp()""")
    spark.sql(f"DROP TABLE {BRONZE}._payslip_parse_retry")

display(spark.sql(f"""
SELECT pay_period_folder, count(*) AS files, count_if(NOT is_variant_null(parsed_content:error_status)) AS parse_errors
FROM {BRONZE}.payslip_documents GROUP BY 1 ORDER BY 1"""))

# COMMAND ----------

# DBTITLE 1,Step 5 header
# MAGIC %md
# MAGIC ## Step 5: Extract payslip fields (new files only) and rebuild Silver
# MAGIC `silver.payslip_extraction` is appended for files not extracted yet (set the widget `full_refresh_extraction = true` to re-extract everything with the current prompt). `silver.payslips` is CREATE OR REPLACE from it, which is cheap because it has no AI calls.

# COMMAND ----------

# DBTITLE 1,Incremental ai_extract to silver.payslip_extraction
if FULL_REFRESH:
    write, anti = f"INSERT OVERWRITE {SILVER}.payslip_extraction", ""
else:
    write, anti = f"INSERT INTO {SILVER}.payslip_extraction", f"LEFT ANTI JOIN {SILVER}.payslip_extraction s ON s.file_path = b.file_path"

n_extracted = spark.sql(f"""
{write}
SELECT b.file_path, b.file_name, b.pay_period_folder,
       ai_extract(b.parsed_content, :schema, MAP('version', '2.1', 'instructions', :instr,
                  'enableCitations', 'true', 'enableConfidenceScores', 'true')) AS extraction,
       current_timestamp() AS extracted_at
FROM {BRONZE}.payslip_documents b
{anti}
WHERE is_variant_null(b.parsed_content:error_status)
""", args={"schema": PAYSLIP_SCHEMA, "instr": EXTRACT_INSTR}).first()["num_inserted_rows"]
print(f"extracted {n_extracted} payslip(s)")

# COMMAND ----------

# DBTITLE 1,Rebuild silver.payslips
SQL_TYPE = {"string": "string", "integer": "int", "number": "decimal(12,2)"}

def value_expr(f, t):
    e = f"try_variant_get(extraction, '$.response.{f}.value', '{SQL_TYPE[t]}')"
    return f"nullif(trim({e}), '') AS {f}" if t == "string" else f"{e} AS {f}"

value_cols = ",\n  ".join(value_expr(f, t) for f, (t, _, _) in FIELDS.items())
# other_earnings did not exist in the Setup prompt, so its confidence is ignored when missing (array_min skips NULLs)
conf_map = ", ".join(f"'{f}', try_variant_get(extraction, '$.response.{f}.confidence_score', 'double')" for f in FIELDS)

spark.sql(f"""
CREATE OR REPLACE TABLE {SILVER}.payslips
COMMENT 'One row per payslip with typed extracted fields, per-field confidence and the lowest confidence'
AS
SELECT
  file_path,
  file_name,
  {value_cols},
  map({conf_map})                          AS field_confidence,
  array_min(map_values(map({conf_map})))   AS min_confidence,
  extraction:error_message::string         AS extraction_error,
  extracted_at
FROM {SILVER}.payslip_extraction
""")
display(spark.sql(f"SELECT pay_period, count(*) AS payslips FROM {SILVER}.payslips GROUP BY 1 ORDER BY 1"))

# COMMAND ----------

# DBTITLE 1,Step 6 header
# MAGIC %md
# MAGIC ## Step 6: Validation rules and Gold payroll tables
# MAGIC Same rules as Setup; gross now includes `other_earnings`. Exception `status` set from the app (ASSIGNED/RESOLVED) is kept across runs by `exception_id`.

# COMMAND ----------

# DBTITLE 1,Validation rules to gold.payslip_exceptions
s = spark.table(f"{SILVER}.payslips")
KEY = ["file_path", "employee_id", "employee_name", "pay_period"]
TOL = F.lit(AMOUNT_TOLERANCE)

def z(c):
    return F.coalesce(F.col(c), F.lit(0))

earnings_sum = z("basic") + z("hra") + z("conveyance") + z("special_allowance") + z("other_earnings")
deduction_sum = z("pf") + z("esi") + z("professional_tax") + z("income_tax") + z("other_deductions")
expected_net = F.col("gross_earnings") - F.col("total_deductions")
expected_pf = F.round(F.lit(PF_RATE) * F.least(F.col("basic"), F.lit(PF_WAGE_CEILING)), 0)

def rule(df, code, severity, field, expected, actual, details):
    return df.select(
        *KEY,
        F.lit(code).alias("rule_code"),
        F.lit(severity).alias("severity"),
        (field if isinstance(field, Column) else F.lit(field)).alias("field_name"),
        expected.cast("string").alias("expected_value"),
        actual.cast("string").alias("actual_value"),
        details.alias("details"),
    )

missing = (s.select(*KEY, F.explode(F.array(*[
                F.struct(F.lit(f).alias("f"), F.col(f).isNull().alias("is_missing")) for f in MANDATORY
            ])).alias("m"))
            .where("m.is_missing"))
r_missing = rule(missing, "MISSING_FIELD", "HIGH", F.col("m.f"), F.lit("a value"), F.lit(None),
                 F.concat(F.lit("Mandatory field missing: "), F.col("m.f")))
r_net = rule(s.where(F.abs(F.col("net_pay") - expected_net) > TOL), "NET_PAY_MISMATCH", "HIGH", "net_pay",
             expected_net, F.col("net_pay"), F.lit("Net pay does not equal gross earnings minus total deductions"))
r_gross = rule(s.where(F.abs(F.col("gross_earnings") - earnings_sum) > TOL), "GROSS_MISMATCH", "HIGH", "gross_earnings",
               earnings_sum, F.col("gross_earnings"), F.lit("Gross earnings do not equal the sum of earnings lines"))
r_ded = rule(s.where(F.abs(F.col("total_deductions") - deduction_sum) > TOL), "DEDUCTION_TOTAL_MISMATCH", "HIGH", "total_deductions",
             deduction_sum, F.col("total_deductions"), F.lit("Total deductions do not equal the sum of deduction lines"))
r_pf = rule(s.where(F.abs(F.col("pf") - expected_pf) > TOL), "PF_MISMATCH", "MEDIUM", "pf",
            expected_pf, F.col("pf"), F.lit(f"PF should be {int(PF_RATE*100)}% of basic capped at {PF_WAGE_CEILING}"))
low = (s.select(*KEY, F.explode("field_confidence").alias("f", "conf"))
        .where(F.col("conf") < CONFIDENCE_THRESHOLD))
r_low = rule(low, "LOW_CONFIDENCE", "MEDIUM", F.col("f"), F.lit(f">= {CONFIDENCE_THRESHOLD}"), F.round("conf", 3),
             F.concat(F.lit("Extraction confidence below threshold for "), F.col("f")))
master = spark.table(f"{RAW}.employee_master").select("employee_id")
r_master = rule(s.join(master, "employee_id", "left_anti"), "EMPLOYEE_NOT_IN_MASTER", "HIGH", "employee_id",
                F.lit("present in employee master"), F.col("employee_id"), F.lit("Employee ID not found in employee master"))
w = Window.partitionBy("employee_id", "pay_period")
dup = s.withColumn("n", F.count("*").over(w)).where("n > 1")
r_dup = rule(dup, "DUPLICATE_PAYSLIP", "HIGH", "employee_id", F.lit(1), F.col("n"),
             F.lit("More than one payslip for this employee and pay period"))
r_err = rule(s.where(F.col("extraction_error").isNotNull()), "EXTRACTION_ERROR", "HIGH", F.lit(None),
             F.lit(None), F.col("extraction_error"), F.lit("ai_extract returned an error"))

exceptions = (reduce(lambda a, b: a.unionByName(b), [r_missing, r_net, r_gross, r_ded, r_pf, r_low, r_master, r_dup, r_err])
    .withColumn("exception_id", F.sha2(F.concat_ws("|", "file_path", "rule_code", F.coalesce("field_name", F.lit(""))), 256)))

# Keep status and first-detected time from earlier runs
if spark.catalog.tableExists(f"{GOLD}.payslip_exceptions"):
    prev = (spark.table(f"{GOLD}.payslip_exceptions")
            .select("exception_id", F.col("status").alias("prev_status"), F.col("detected_at").alias("prev_detected_at")))
    exceptions = exceptions.join(prev, "exception_id", "left")
else:
    exceptions = exceptions.withColumn("prev_status", F.lit(None).cast("string")).withColumn("prev_detected_at", F.lit(None).cast("timestamp"))
exceptions = (exceptions
    .withColumn("status", F.coalesce("prev_status", F.lit("OPEN")))
    .withColumn("detected_at", F.coalesce("prev_detected_at", F.current_timestamp()))
    .drop("prev_status", "prev_detected_at")
    .select(*KEY, "rule_code", "severity", "field_name", "expected_value", "actual_value", "details", "exception_id", "status", "detected_at"))

(exceptions.write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{GOLD}.payslip_exceptions"))
display(spark.table(f"{GOLD}.payslip_exceptions").groupBy("rule_code", "severity").count().orderBy("rule_code"))

# COMMAND ----------

# DBTITLE 1,Rebuild gold payroll tables
# MAGIC %sql
# MAGIC CREATE OR REPLACE TABLE teamlease_poc.gold.payslips
# MAGIC COMMENT 'One row per extracted payslip with validation flags. Payroll cost = gross_earnings.'
# MAGIC AS
# MAGIC WITH exc AS (
# MAGIC   SELECT
# MAGIC     file_path,
# MAGIC     count(*)                                  AS exception_count,
# MAGIC     array_sort(collect_set(rule_code))        AS exception_codes,
# MAGIC     max(severity = 'HIGH')                    AS has_high_severity_exception
# MAGIC   FROM teamlease_poc.gold.payslip_exceptions
# MAGIC   GROUP BY file_path
# MAGIC )
# MAGIC SELECT
# MAGIC   p.employee_id, p.employee_name, p.designation, p.department, p.location,
# MAGIC   p.pay_period,
# MAGIC   try_to_date(concat(p.pay_period, '-01'))    AS pay_month,
# MAGIC   p.date_of_joining, p.pan, p.uan, p.bank_account, p.ifsc,
# MAGIC   p.days_in_month, p.paid_days, p.lop_days,
# MAGIC   p.basic, p.hra, p.conveyance, p.special_allowance, p.other_earnings, p.gross_earnings,
# MAGIC   p.pf, p.esi, p.professional_tax, p.income_tax, p.other_deductions, p.total_deductions,
# MAGIC   p.net_pay,
# MAGIC   CASE
# MAGIC     WHEN p.gross_earnings < 25000  THEN '1. Below 25K'
# MAGIC     WHEN p.gross_earnings < 50000  THEN '2. 25K-50K'
# MAGIC     WHEN p.gross_earnings < 100000 THEN '3. 50K-1L'
# MAGIC     WHEN p.gross_earnings < 200000 THEN '4. 1L-2L'
# MAGIC     ELSE '5. 2L and above'
# MAGIC   END                                          AS salary_band,
# MAGIC   coalesce(e.exception_count, 0)               AS exception_count,
# MAGIC   coalesce(e.exception_count, 0) > 0           AS has_exception,
# MAGIC   coalesce(e.has_high_severity_exception, false) AS has_high_severity_exception,
# MAGIC   e.exception_codes,
# MAGIC   p.min_confidence,
# MAGIC   p.field_confidence,
# MAGIC   p.file_path,
# MAGIC   p.file_name
# MAGIC FROM teamlease_poc.silver.payslips p
# MAGIC LEFT JOIN exc e USING (file_path);
# MAGIC
# MAGIC CREATE OR REPLACE TABLE teamlease_poc.gold.payroll_monthly_summary
# MAGIC COMMENT 'Payroll totals per pay month'
# MAGIC AS
# MAGIC SELECT
# MAGIC   pay_month,
# MAGIC   count(DISTINCT employee_id)  AS employee_count,
# MAGIC   sum(gross_earnings)          AS total_payroll_cost,
# MAGIC   avg(gross_earnings)          AS avg_gross_salary,
# MAGIC   sum(net_pay)                 AS total_net_pay,
# MAGIC   sum(total_deductions)        AS total_deductions,
# MAGIC   sum(pf)                      AS total_pf,
# MAGIC   sum(esi)                     AS total_esi,
# MAGIC   sum(professional_tax)        AS total_professional_tax,
# MAGIC   sum(income_tax)              AS total_income_tax,
# MAGIC   sum(other_deductions)        AS total_other_deductions,
# MAGIC   count_if(has_exception)      AS payslips_with_exceptions
# MAGIC FROM teamlease_poc.gold.payslips
# MAGIC GROUP BY pay_month;
# MAGIC
# MAGIC CREATE OR REPLACE TABLE teamlease_poc.gold.payroll_by_department
# MAGIC COMMENT 'Payroll cost per department and pay month; NULL department shown as Unknown'
# MAGIC AS
# MAGIC SELECT
# MAGIC   pay_month,
# MAGIC   coalesce(department, 'Unknown') AS department,
# MAGIC   count(DISTINCT employee_id)     AS employee_count,
# MAGIC   sum(gross_earnings)             AS total_payroll_cost,
# MAGIC   avg(gross_earnings)             AS avg_gross_salary,
# MAGIC   sum(net_pay)                    AS total_net_pay,
# MAGIC   sum(total_deductions)           AS total_deductions
# MAGIC FROM teamlease_poc.gold.payslips
# MAGIC GROUP BY pay_month, coalesce(department, 'Unknown');
# MAGIC
# MAGIC CREATE OR REPLACE TABLE teamlease_poc.gold.payroll_by_location
# MAGIC COMMENT 'Payroll cost and deductions per city and pay month'
# MAGIC AS
# MAGIC SELECT
# MAGIC   pay_month,
# MAGIC   coalesce(location, 'Unknown') AS location,
# MAGIC   count(DISTINCT employee_id)   AS employee_count,
# MAGIC   sum(gross_earnings)           AS total_payroll_cost,
# MAGIC   sum(net_pay)                  AS total_net_pay,
# MAGIC   sum(pf)                       AS total_pf,
# MAGIC   sum(esi)                      AS total_esi,
# MAGIC   sum(professional_tax)         AS total_professional_tax,
# MAGIC   sum(income_tax)               AS total_income_tax
# MAGIC FROM teamlease_poc.gold.payslips
# MAGIC GROUP BY pay_month, coalesce(location, 'Unknown');
# MAGIC
# MAGIC -- CREATE OR REPLACE drops column comments, so re-apply them (used by Genie)
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN pay_month        COMMENT 'First day of the pay month. "This month" = the latest pay_month in the table';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN gross_earnings   COMMENT 'Gross earnings in INR as printed; this is the payroll cost per employee';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN other_earnings   COMMENT 'Sum of earnings lines other than basic, HRA, conveyance and special allowance (bonus, shift allowance, etc.)';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN total_deductions COMMENT 'Total deductions in INR as printed';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN net_pay          COMMENT 'Net pay in INR as printed; should equal gross_earnings - total_deductions';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN pf               COMMENT 'Employee provident fund (PF) deduction in INR';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN location         COMMENT 'Work location city';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN has_exception    COMMENT 'True if any validation rule failed for this payslip';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN exception_codes  COMMENT 'Validation rules that failed, see gold.payslip_exceptions';
# MAGIC ALTER TABLE teamlease_poc.gold.payslips ALTER COLUMN min_confidence   COMMENT 'Lowest ai_extract confidence score across fields (0-1)';
# MAGIC COMMENT ON TABLE teamlease_poc.gold.payslip_exceptions IS
# MAGIC   'One row per validation issue. rule_code values: MISSING_FIELD, NET_PAY_MISMATCH, GROSS_MISMATCH, DEDUCTION_TOTAL_MISMATCH, PF_MISMATCH, LOW_CONFIDENCE, EMPLOYEE_NOT_IN_MASTER, DUPLICATE_PAYSLIP, EXTRACTION_ERROR';
# MAGIC ALTER TABLE teamlease_poc.gold.payslip_exceptions ALTER COLUMN field_name     COMMENT 'Payslip field the rule applies to';
# MAGIC ALTER TABLE teamlease_poc.gold.payslip_exceptions ALTER COLUMN expected_value COMMENT 'Value the rule expected (computed)';
# MAGIC ALTER TABLE teamlease_poc.gold.payslip_exceptions ALTER COLUMN actual_value   COMMENT 'Value extracted from the payslip';
# MAGIC ALTER TABLE teamlease_poc.gold.payslip_exceptions ALTER COLUMN status         COMMENT 'OPEN, ASSIGNED or RESOLVED (updated from the app)';

# COMMAND ----------

# DBTITLE 1,Step 7 header
# MAGIC %md
# MAGIC ## Step 7: Candidate documents
# MAGIC `gold.candidate_documents`: one row per uploaded document, with `documents_uploaded` (count per candidate), document type, processing status and a message the app can show next to the file.

# COMMAND ----------

# DBTITLE 1,Create gold.candidate_documents
# MAGIC %sql
# MAGIC CREATE OR REPLACE TABLE teamlease_poc.gold.candidate_documents
# MAGIC COMMENT 'One row per document a candidate uploaded to raw/poc_data/user/<candidate_username>/; documents_uploaded = documents per candidate'
# MAGIC AS
# MAGIC WITH d AS (
# MAGIC   SELECT
# MAGIC     b.candidate_username, b.file_name, b.file_extension, b.file_size_bytes, b.uploaded_at, b.file_path,
# MAGIC     b.parsed_content IS NOT NULL AND is_variant_null(b.parsed_content:error_status) AS parsed_ok,
# MAGIC     c.classification:response[0].value::string             AS document_type,
# MAGIC     c.classification:response[0].confidence_score::double  AS document_type_confidence,
# MAGIC     r.file_path IS NOT NULL                                AS month_checked,
# MAGIC     r.period_extraction:response.pay_period.value::string  AS pay_period,
# MAGIC     r.period_extraction:response.employee_id.value::string AS employee_id,
# MAGIC     r.routed_path, r.routed_at,
# MAGIC     g.exception_codes                                      AS payslip_exception_codes
# MAGIC   FROM teamlease_poc.bronze.user_documents b
# MAGIC   LEFT JOIN teamlease_poc.silver.user_document_classification c ON c.file_path = b.file_path
# MAGIC   LEFT JOIN teamlease_poc.silver.user_payslip_routing r          ON r.file_path = b.file_path
# MAGIC   LEFT JOIN teamlease_poc.gold.payslips g                        ON g.file_path = r.routed_path
# MAGIC ),
# MAGIC s AS (
# MAGIC   SELECT *,
# MAGIC     CASE
# MAGIC       WHEN NOT array_contains(array('pdf','jpg','jpeg','png','tif','tiff','doc','docx','ppt','pptx'), file_extension) THEN 'UNSUPPORTED_FILE_TYPE'
# MAGIC       WHEN NOT parsed_ok                                          THEN 'UNREADABLE'
# MAGIC       WHEN document_type IS NULL                                  THEN 'PENDING'
# MAGIC       WHEN document_type = 'payslip' AND file_extension <> 'pdf'  THEN 'PAYSLIP_NOT_PDF'
# MAGIC       WHEN document_type = 'payslip' AND routed_at IS NOT NULL    THEN 'PAYSLIP_PROCESSED'
# MAGIC       WHEN document_type = 'payslip' AND month_checked            THEN 'PAYSLIP_MONTH_NOT_FOUND'
# MAGIC       WHEN document_type = 'payslip'                              THEN 'PENDING'
# MAGIC       ELSE 'STORED'
# MAGIC     END AS processing_status
# MAGIC   FROM d
# MAGIC )
# MAGIC SELECT
# MAGIC   candidate_username,
# MAGIC   count(*) OVER (PARTITION BY candidate_username)                                   AS documents_uploaded,
# MAGIC   row_number() OVER (PARTITION BY candidate_username ORDER BY uploaded_at, file_name) AS document_number,
# MAGIC   file_name,
# MAGIC   file_extension,
# MAGIC   document_type,
# MAGIC   round(document_type_confidence, 2) AS document_type_confidence,
# MAGIC   employee_id,
# MAGIC   pay_period,
# MAGIC   processing_status,
# MAGIC   CASE processing_status
# MAGIC     WHEN 'UNSUPPORTED_FILE_TYPE'   THEN concat('File type .', file_extension, ' is not supported. Upload PDF, JPG, PNG, TIFF, DOC/DOCX or PPT/PPTX.')
# MAGIC     WHEN 'UNREADABLE'              THEN 'The file could not be read. Upload a clearer copy or an unprotected PDF.'
# MAGIC     WHEN 'PAYSLIP_NOT_PDF'         THEN 'Payslips must be uploaded as PDF. This file is stored but not processed.'
# MAGIC     WHEN 'PAYSLIP_MONTH_NOT_FOUND' THEN 'Pay month could not be read from this payslip, so it was not processed. Check the file.'
# MAGIC     WHEN 'PAYSLIP_PROCESSED'       THEN concat('Loaded to payroll for ', pay_period,
# MAGIC                                           CASE WHEN size(payslip_exception_codes) > 0
# MAGIC                                                THEN concat('; needs review: ', array_join(payslip_exception_codes, ', ')) ELSE '' END)
# MAGIC     WHEN 'PENDING'                 THEN 'Waiting for the next processing run.'
# MAGIC     ELSE 'Stored.'
# MAGIC   END AS status_message,
# MAGIC   payslip_exception_codes,
# MAGIC   uploaded_at,
# MAGIC   file_size_bytes,
# MAGIC   file_path,
# MAGIC   routed_path
# MAGIC FROM s;
# MAGIC
# MAGIC SELECT candidate_username, documents_uploaded, document_number, file_name, document_type, processing_status, status_message
# MAGIC FROM teamlease_poc.gold.candidate_documents
# MAGIC ORDER BY candidate_username, document_number;

# COMMAND ----------

# DBTITLE 1,Step 8 header
# MAGIC %md
# MAGIC ## Step 8: Checks

# COMMAND ----------

# DBTITLE 1,Run checks
# MAGIC %sql
# MAGIC -- Row counts per layer and pay period: bronze, silver and gold should agree (minus parse errors)
# MAGIC SELECT 'bronze.payslip_documents' AS layer, pay_period_folder AS pay_period, count(*) AS n FROM teamlease_poc.bronze.payslip_documents GROUP BY 2
# MAGIC UNION ALL SELECT 'silver.payslips', pay_period, count(*) FROM teamlease_poc.silver.payslips GROUP BY 2
# MAGIC UNION ALL SELECT 'gold.payslips', pay_period, count(*) FROM teamlease_poc.gold.payslips GROUP BY 2
# MAGIC ORDER BY pay_period, layer;
# MAGIC
# MAGIC -- Candidate upload outcomes
# MAGIC SELECT processing_status, document_type, count(*) AS documents
# MAGIC FROM teamlease_poc.gold.candidate_documents GROUP BY ALL ORDER BY 1, 2;

# COMMAND ----------

# DBTITLE 1,Accuracy on variant layouts
# MAGIC %sql
# MAGIC -- Field accuracy for the Setup Step 10 variant payslips (raw.payslip_variant_truth). Amounts within 1 INR count as a match.
# MAGIC WITH j AS (
# MAGIC   SELECT t.layout, t.flaw_type, p.*, t.employee_id AS t_id, t.pan AS t_pan, t.pay_period AS t_period,
# MAGIC          t.gross_earnings AS t_gross, t.other_earnings AS t_oe, t.total_deductions AS t_ded, t.other_deductions AS t_od,
# MAGIC          t.income_tax AS t_tds, t.pf AS t_pf, t.net_pay AS t_net, t.paid_days AS t_paid
# MAGIC   FROM teamlease_poc.raw.payslip_variant_truth t
# MAGIC   JOIN teamlease_poc.gold.candidate_documents c ON c.candidate_username = t.candidate_username AND c.file_name = t.uploaded_file_name
# MAGIC   JOIN teamlease_poc.gold.payslips p ON p.file_path = c.routed_path
# MAGIC )
# MAGIC SELECT layout, count(*) AS payslips,
# MAGIC   avg(CASE WHEN employee_id = t_id THEN 1 ELSE 0 END)                                     AS employee_id_acc,
# MAGIC   avg(CASE WHEN pay_period = t_period THEN 1 ELSE 0 END)                                  AS pay_period_acc,
# MAGIC   avg(CASE WHEN pan <=> t_pan THEN 1 ELSE 0 END)                                          AS pan_acc,
# MAGIC   avg(CASE WHEN abs(gross_earnings - t_gross) <= 1 THEN 1 ELSE 0 END)                     AS gross_acc,
# MAGIC   avg(CASE WHEN abs(coalesce(other_earnings, 0) - t_oe) <= 1 THEN 1 ELSE 0 END)           AS other_earnings_acc,
# MAGIC   avg(CASE WHEN abs(pf - t_pf) <= 1 THEN 1 ELSE 0 END)                                    AS pf_acc,
# MAGIC   avg(CASE WHEN abs(coalesce(income_tax, 0) - t_tds) <= 1 THEN 1 ELSE 0 END)              AS tds_acc,
# MAGIC   avg(CASE WHEN abs(coalesce(other_deductions, 0) - t_od) <= 1 THEN 1 ELSE 0 END)         AS other_deductions_acc,
# MAGIC   avg(CASE WHEN abs(total_deductions - t_ded) <= 1 THEN 1 ELSE 0 END)                     AS total_deductions_acc,
# MAGIC   avg(CASE WHEN abs(net_pay - t_net) <= 1 THEN 1 ELSE 0 END)                              AS net_pay_acc,
# MAGIC   avg(CASE WHEN paid_days = t_paid THEN 1 ELSE 0 END)                                     AS paid_days_acc,
# MAGIC   collect_list(concat(employee_id, ': ', coalesce(flaw_type, 'clean'), ' -> ', coalesce(array_join(exception_codes, ','), 'no exceptions'))) AS flaw_vs_exceptions
# MAGIC FROM j GROUP BY layout ORDER BY layout;

# COMMAND ----------

# DBTITLE 1,Running this as a job
# MAGIC %md
# MAGIC ## Running this automatically
# MAGIC
# MAGIC Both Auto Loader streams use `trigger(availableNow=True)`: they process everything new since the last checkpoint and stop, so something has to start the notebook. Options:
# MAGIC * **Job with a file arrival trigger** on `/Volumes/teamlease_poc/raw/poc_data/user/` (recommended): runs within about a minute of an upload, no cost when idle.
# MAGIC * **Job on a schedule** (for example every 15 minutes).
# MAGIC * **From the app**: after an upload, call `jobs run-now` for the same job.
# MAGIC
# MAGIC Only the candidate folder needs the trigger: payslip copies are processed in the same run (Step 4). A continuous stream is possible but keeps compute running and isn't worth it for this volume.
# MAGIC
# MAGIC To reprocess from scratch: delete `_checkpoints/<stream>`, then run with `full_refresh_extraction = true`.