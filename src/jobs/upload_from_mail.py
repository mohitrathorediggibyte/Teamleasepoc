# Databricks notebook source
# DBTITLE 1,upload_from_mail overview
# MAGIC %md
# MAGIC # upload_from_mail: Outlook payslip attachments to the raw volume
# MAGIC
# MAGIC Started from the **Organisation Insights** app ("Fetch from email now") through job `teamlease_poc_upload_from_email`.
# MAGIC
# MAGIC **Flow**
# MAGIC 1. Sign in to Microsoft Graph with the Azure app registration stored in the secret scope (client credentials, application permission `Mail.Read`).
# MAGIC 2. List emails in the mailbox received in the last `lookback_days` that have attachments, **from an allowed sender** and with the **subject keyword**.
# MAGIC 3. Save each new file attachment to `raw/poc_data/user/email/<received-date>_<id>_<name>`. Attachments already in `raw.email_imports` are skipped, so re-running is safe.
# MAGIC 4. Start the processing job `teamlease_poc_upload` (`upload_parse`), which reads the employee and **pay month from each payslip** and files it under `payslips/<YYYY-MM>/`.
# MAGIC
# MAGIC **Job parameters** (set them on the job: Job, Parameters)
# MAGIC * `mailbox`: the mailbox to read, e.g. `payroll@company.com`
# MAGIC * `senders`: comma-separated allowed senders; an entry starting with `@` allows a whole domain, e.g. `hr@vendor.com,@teamlease.com`
# MAGIC * `subject_keyword`: text the subject must contain (case-insensitive), default `payslip`
# MAGIC * `lookback_days`: how far back to look, default `30`
# MAGIC * `secret_scope`: secret scope with `tenant-id`, `client-id`, `client-secret`, default `teamlease_email`
# MAGIC * `start_processing`: `true` to start the processing job after new files are saved
# MAGIC * `processing_job_id`: ID of `teamlease_poc_upload`; the bundle (`databricks.yml`) sets it

# COMMAND ----------

# DBTITLE 1,Configuration
import hashlib
import json
import os
import re
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import requests
from databricks.sdk import WorkspaceClient

dbutils.widgets.text("mailbox", "", "Mailbox to read")
dbutils.widgets.text("senders", "", "Allowed senders (comma separated)")
dbutils.widgets.text("subject_keyword", "payslip", "Subject keyword")
dbutils.widgets.text("lookback_days", "30", "Days to look back")
dbutils.widgets.text("secret_scope", "teamlease_email", "Secret scope")
dbutils.widgets.dropdown("start_processing", "true", ["true", "false"], "Start processing job")
dbutils.widgets.text("processing_job_id", "", "Processing job ID (teamlease_poc_upload)")

MAILBOX = dbutils.widgets.get("mailbox").strip()
SENDERS = [s.strip().lower() for s in dbutils.widgets.get("senders").split(",") if s.strip()]
KEYWORD = dbutils.widgets.get("subject_keyword").strip().lower()
LOOKBACK_DAYS = int(dbutils.widgets.get("lookback_days").strip() or "30")
SECRET_SCOPE = dbutils.widgets.get("secret_scope").strip()
START_PROCESSING = dbutils.widgets.get("start_processing") == "true"

if not MAILBOX:
    raise ValueError("Job parameter 'mailbox' is empty. Set it on the job (Job > Parameters).")
if not SENDERS:
    raise ValueError("Job parameter 'senders' is empty. Set at least one allowed sender on the job.")
if not KEYWORD:
    raise ValueError("Job parameter 'subject_keyword' is empty.")
if not SECRET_SCOPE:
    raise ValueError("Job parameter 'secret_scope' is empty.")

CATALOG = "teamlease_poc"
LEDGER = f"{CATALOG}.raw.email_imports"
INBOX_ROOT = f"/Volumes/{CATALOG}/raw/poc_data/user/email"   # upload_parse treats 'email' as the uploader
PROCESSING_JOB_ID = int(dbutils.widgets.get("processing_job_id").strip() or 0)  # teamlease_poc_upload, set by the bundle
if START_PROCESSING and not PROCESSING_JOB_ID:
    raise ValueError("Job parameter 'processing_job_id' is empty. Deploy with the bundle, or set it to the teamlease_poc_upload job ID.")
SUPPORTED_EXTENSIONS = {"pdf", "jpg", "jpeg", "png", "tif", "tiff", "doc", "docx", "ppt", "pptx"}
MAX_BYTES = 50_000_000
MAX_MESSAGES = 500
GRAPH = "https://graph.microsoft.com/v1.0"

try:
    RUN_ID = str(json.loads(dbutils.notebook.entry_point.getDbutils().notebook().getContext().safeToJson())["attributes"].get("multitaskParentRunId") or "")
except Exception:
    RUN_ID = ""

os.makedirs(INBOX_ROOT, exist_ok=True)
spark.sql(f"""
CREATE TABLE IF NOT EXISTS {LEDGER} (
  message_id STRING, attachment_id STRING, received_at TIMESTAMP, sender STRING, subject STRING,
  file_name STRING, file_path STRING, file_size_bytes BIGINT, status STRING, imported_at TIMESTAMP, import_run_id STRING)
COMMENT 'One row per Outlook attachment seen by the upload_from_mail job. Prevents re-importing the same attachment.'""")
print(f"mailbox={MAILBOX} senders={SENDERS} keyword={KEYWORD!r} lookback_days={LOOKBACK_DAYS}")

# COMMAND ----------

# DBTITLE 1,Sign in to Microsoft Graph
tenant_id = dbutils.secrets.get(SECRET_SCOPE, "tenant-id")
client_id = dbutils.secrets.get(SECRET_SCOPE, "client-id")
client_secret = dbutils.secrets.get(SECRET_SCOPE, "client-secret")

tok = requests.post(
    f"https://login.microsoftonline.com/{quote(tenant_id)}/oauth2/v2.0/token",
    data={
        "client_id": client_id,
        "client_secret": client_secret,
        "scope": "https://graph.microsoft.com/.default",
        "grant_type": "client_credentials",
    },
    timeout=30,
)
if tok.status_code != 200:
    detail = (tok.json() if tok.headers.get("content-type", "").startswith("application/json") else {}).get("error_description", "")
    raise RuntimeError(f"Microsoft sign-in failed ({tok.status_code}). {detail[:300]}")
session = requests.Session()
session.headers["Authorization"] = f"Bearer {tok.json()['access_token']}"
del client_secret


def graph_get(url, params=None, raw=False):
    """GET with retry on throttling (429) and transient 5xx."""
    for attempt in range(5):
        r = session.get(url, params=params, timeout=60)
        if r.status_code in (429, 500, 502, 503, 504):
            time.sleep(int(r.headers.get("Retry-After", 2 ** attempt)))
            continue
        if r.status_code == 403:
            raise RuntimeError(f"Graph refused access to mailbox {MAILBOX} (403). The app registration needs application permission Mail.Read with admin consent.")
        if r.status_code == 404:
            raise RuntimeError(f"Mailbox {MAILBOX} not found (404). Check the 'mailbox' job parameter.")
        r.raise_for_status()
        return r.content if raw else r.json()
    raise RuntimeError(f"Graph kept throttling or failing for {url}")

print("signed in to Microsoft Graph")

# COMMAND ----------

# DBTITLE 1,Find matching emails
def sender_allowed(addr):
    addr = (addr or "").lower()
    return any(addr == s or (s.startswith("@") and addr.endswith(s)) for s in SENDERS)

since = (datetime.now(timezone.utc) - timedelta(days=LOOKBACK_DAYS)).strftime("%Y-%m-%dT%H:%M:%SZ")
url = f"{GRAPH}/users/{quote(MAILBOX)}/messages"
params = {
    "$filter": f"receivedDateTime ge {since} and hasAttachments eq true",
    "$select": "id,subject,from,receivedDateTime",
    "$orderby": "receivedDateTime desc",
    "$top": "50",
}
messages = []
while url and len(messages) < MAX_MESSAGES:
    page = graph_get(url, params)
    messages.extend(page.get("value", []))
    url, params = page.get("@odata.nextLink"), None

matching = [
    m for m in messages
    if sender_allowed(((m.get("from") or {}).get("emailAddress") or {}).get("address"))
    and KEYWORD in (m.get("subject") or "").lower()
]
print(f"emails with attachments since {since}: {len(messages)}, matching sender and subject: {len(matching)}")

# COMMAND ----------

# DBTITLE 1,Save new attachments to the volume
seen = {(r.message_id, r.attachment_id) for r in spark.table(LEDGER).select("message_id", "attachment_id").collect()}


def safe_name(name):
    return re.sub(r"[^A-Za-z0-9._-]+", "_", name or "").strip("_") or "attachment"


rows, saved_paths = [], []
now = datetime.now(timezone.utc)
for m in matching:
    received = datetime.fromisoformat(m["receivedDateTime"].replace("Z", "+00:00"))
    sender = m["from"]["emailAddress"]["address"].lower()
    base = f"{GRAPH}/users/{quote(MAILBOX)}/messages/{quote(m['id'], safe='')}/attachments"
    for a in graph_get(base, {"$select": "id,name,size,isInline"}).get("value", []):
        if a.get("@odata.type") != "#microsoft.graph.fileAttachment" or a.get("isInline"):
            continue
        if (m["id"], a["id"]) in seen:
            continue
        name = a.get("name") or "attachment"
        ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
        size = int(a.get("size") or 0)
        status, path = "saved", None
        if ext not in SUPPORTED_EXTENSIONS:
            status = "skipped_unsupported_type"
        elif size > MAX_BYTES:
            status = "skipped_too_large"
        else:
            content = graph_get(f"{base}/{quote(a['id'], safe='')}/$value", raw=True)
            uid = hashlib.sha1(f"{m['id']}|{a['id']}".encode()).hexdigest()[:8]
            path = f"{INBOX_ROOT}/{received:%Y%m%d}_{uid}_{safe_name(name)}"
            with open(path, "wb") as fh:
                fh.write(content)
            size = len(content)
            saved_paths.append(path)
        rows.append((m["id"], a["id"], received, sender, (m.get("subject") or "")[:500], name, path, size, status, now, RUN_ID))
        print(f"  {status:26} {sender:30} {name}")

if rows:
    schema = ("message_id string, attachment_id string, received_at timestamp, sender string, subject string, "
              "file_name string, file_path string, file_size_bytes bigint, status string, imported_at timestamp, import_run_id string")
    spark.createDataFrame(rows, schema).write.mode("append").saveAsTable(LEDGER)
print(f"new attachments saved: {len(saved_paths)}, skipped: {len(rows) - len(saved_paths)}")

# COMMAND ----------

# DBTITLE 1,Start processing
processing_run_id = None
if saved_paths and START_PROCESSING:
    run = WorkspaceClient().jobs.run_now(job_id=PROCESSING_JOB_ID)
    processing_run_id = run.run_id
    print(f"started processing job {PROCESSING_JOB_ID}, run {processing_run_id}")
else:
    print("no new files, processing not started" if not saved_paths else "start_processing=false, processing not started")

dbutils.notebook.exit(json.dumps({
    "emails_checked": len(messages),
    "emails_matching": len(matching),
    "attachments_saved": len(saved_paths),
    "attachments_skipped": len(rows) - len(saved_paths),
    "processing_run_id": processing_run_id,
}))
