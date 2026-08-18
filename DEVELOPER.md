# Developer Documentation

## 1. Purpose

This document explains the internal implementation of the Excel-to-MongoDB synchronization service.

The application is designed for a daily data pipeline:

```text
Google Drive
    ↓
Find latest Excel/CSV
    ↓
Download
    ↓
Parse
    ↓
JSON
    ↓
Store JSON
    ↓
MongoDB
    ↓
Insert / Update
```

---

# 2. Core Components

Recommended services:

```text
src/
├── index.js
├── sync.js
│
├── services/
│   ├── googleDrive.service.js
│   ├── excel.service.js
│   └── mongo.service.js
│
└── utils/
```

### `index.js`

Application entry point.

Responsibilities:

- Load environment variables
- Connect MongoDB
- Create indexes
- Start synchronization
- Start scheduler if enabled
- Handle fatal startup errors

### `sync.js`

Orchestration layer.

Responsibilities:

1. Find latest Google Drive file
2. Download file
3. Parse file
4. Save JSON
5. Synchronize records to MongoDB
6. Report sync statistics

It should not contain low-level Google or MongoDB implementation details.

### `googleDrive.service.js`

Responsibilities:

- OAuth authentication
- Token reuse
- Drive client creation
- List files
- Download files
- Upload JSON output

Keep all Google Drive API logic here.

### `excel.service.js`

Responsibilities:

- Detect file format
- Read `.xlsx`
- Read `.xls`
- Read `.csv`
- Convert worksheet rows to JSON
- Normalize data types

### `mongo.service.js`

Responsibilities:

- MongoDB connection
- MongoDB ping
- Collection access
- Index creation
- Bulk upsert
- Database error handling

---

# 3. Google Authentication Design

The application uses OAuth 2.0.

Files:

```text
credentials.json
token.json
```

`credentials.json` contains OAuth client configuration.

`token.json` contains the authorized user's OAuth credentials.

First execution:

```text
credentials.json
      ↓
OAuth browser
      ↓
User grants permission
      ↓
token.json
```

Later executions:

```text
token.json
      ↓
OAuth client
      ↓
Google Drive API
```

The user should not have to manually authenticate on every `npm start`.

## Important

Never commit OAuth files.

```gitignore
credentials.json
token.json
```

---

# 4. Drive File Discovery

The source folder is identified by:

```text
EXCEL_FOLDER_ID
```

The service should retrieve:

```text
id
name
mimeType
modifiedTime
size
```

Then filter supported extensions:

```javascript
["xlsx", "xls", "csv"]
```

Sort by:

```text
modifiedTime desc
```

The first item is treated as the latest source file.

---

# 5. Excel/CSV Processing

Input:

```text
sales.xlsx
```

or:

```text
sales.csv
```

Output:

```json
[
  {
    "Account": "Client A",
    "Business Unit": "Finance",
    "Department": "Recruitment",
    "Employee ID": "EMP12153"
  }
]
```

Do not assume that the file extension and Google Drive MIME type always agree.

For example:

```text
sales.xlsx
mimeType = text/csv
```

can occur when a file is uploaded with an incorrect extension.

The parser should be resilient and, where required, validate the actual content.

---

# 6. Data Normalization

The source contains Excel serial date values such as:

```text
46069.22928240741
```

This represents an Excel date/time serial value.

Before production use, normalize it.

Recommended storage:

```text
2026-02-??T??:??:??.???Z
```

or, if the business only cares about the work date:

```text
YYYY-MM-DD
```

For the synchronization key, a normalized date is safer than a raw floating-point Excel serial.

Example:

```javascript
{
  employeeId: "EMP12153",
  workDate: "2026-08-18"
}
```

Internally, source column names may contain spaces:

```javascript
record["Employee ID"]
record["Work Date"]
```

Do not change source field names unless a normalization layer is intentionally introduced.

---

# 7. MongoDB Data Model

Example:

```json
{
  "_id": "ObjectId(...)",
  "uuid": "generated UUID",
  "Account": "Client A",
  "Business Unit": "Finance",
  "Department": "Recruitment",
  "Employee ID": "EMP12153",
  "Employee Name": "Employee 2153",
  "Function": "Consultant",
  "Idle Hours": 1.07,
  "Location": "Mumbai",
  "Login Time": "09:00",
  "Logout Time": "17:51",
  "Manager": "Michael Brown",
  "Productive Hours": 7.78,
  "Productivity": 87.91,
  "Work Date": 46069.22928240741,
  "Working Hours": 8.85
}
```

`uuid` is generated only when a new record is inserted.

---

# 8. Record Identity

The Excel file has:

```text
id = null
```

Therefore `id` must not be used as the upsert key.

Current business key:

```text
Employee ID + Work Date
```

MongoDB filter:

```javascript
{
  "Employee ID": record["Employee ID"],
  "Work Date": record["Work Date"]
}
```

This means:

```text
same employee + same work date
        ↓
same MongoDB document
```

---

# 9. UUID Strategy

Generate UUID only during insertion:

```javascript
$setOnInsert: {
  uuid: uuidv4()
}
```

Do not do:

```javascript
$set: {
  uuid: uuidv4()
}
```

because that would change the UUID every time the same record is synchronized.

Correct behavior:

```text
First sync
    ↓
INSERT
    ↓
uuid generated

Second sync
    ↓
same business key found
    ↓
UPDATE
    ↓
same uuid preserved
```

---

# 10. MongoDB Index

Create:

```javascript
await collection.createIndex(
  {
    "Employee ID": 1,
    "Work Date": 1
  },
  {
    unique: true
  }
);
```

Purpose:

- Faster lookups
- Prevent duplicate records
- Support upsert performance

The index is critical for large datasets.

---

# 11. Bulk Upsert

Never perform 50,000 sequential network requests if the dataset can be processed in batches.

Bad:

```javascript
for (const record of data) {
  await collection.updateOne(...);
}
```

Recommended:

```javascript
const operations = batch.map((record) => ({
  updateOne: {
    filter: {
      "Employee ID": record["Employee ID"],
      "Work Date": record["Work Date"]
    },
    update: {
      $set: record,
      $setOnInsert: {
        uuid: uuidv4()
      }
    },
    upsert: true
  }
}));

await collection.bulkWrite(operations, {
  ordered: false
});
```

Recommended batch size:

```text
1000
```

Adjust based on document size and MongoDB performance.

---

# 12. Sync Statistics

The synchronization layer should ideally report:

```text
total records
inserted
updated
failed
skipped
duration
source file
```

Example:

```text
--------------------------------
Excel Sync Result
--------------------------------
File: sales.xlsx
Total: 50,000
Inserted: 1,250
Updated: 48,700
Skipped: 30
Failed: 20
Duration: 42 seconds
--------------------------------
```

For exact inserted/updated counts, inspect the `bulkWrite()` result:

```javascript
result.upsertedCount
result.modifiedCount
```

Also consider tracking matched records separately if the business needs a precise report.

---

# 13. Error Handling

Use fail-fast behavior for startup dependencies.

MongoDB:

```javascript
await connectMongoDB();
```

If connection fails:

```javascript
process.exit(1);
```

For scheduled syncs, a failed daily job should normally log the error and allow the scheduler to continue.

Example:

```javascript
try {
  await syncExcelData();
} catch (error) {
  console.error("Daily sync failed:", error);
}
```

---

# 14. Idempotency

The synchronization must be idempotent.

Running the same file twice should not create duplicate documents.

Example:

```text
Run 1
EMP12153 + 2026-08-18
→ INSERT

Run 2
EMP12153 + 2026-08-18
→ UPDATE

Run 3
EMP12153 + 2026-08-18
→ UPDATE
```

The document count should remain stable.

This is one of the most important properties of the system.

---

# 15. Daily Scheduling

Possible cron:

```javascript
cron.schedule("0 1 * * *", async () => {
  await syncExcelData();
});
```

Before enabling production scheduling, ensure:

- Authentication is persisted
- MongoDB connection is reliable
- Duplicate prevention works
- Failed jobs are logged
- File selection is deterministic
- Date/timezone behavior is correct

For production, an external scheduler such as a cloud scheduler can also invoke a job rather than keeping a Node process running continuously.

---

# 16. JSON Storage

The pipeline can create:

```text
downloads/
    sales.xlsx

output/
    sales.json
```

For the final production version, upload the generated JSON to the configured Google Drive output folder.

Recommended process:

```text
Download Excel
      ↓
Parse
      ↓
JSON
      ↓
Upload JSON to output Drive folder
      ↓
MongoDB synchronization
```

The output filename should contain enough information to identify the source/date, for example:

```text
sales_2026-08-18.json
```

Avoid overwriting previous daily files unless versioning is intentionally required.

---

# 17. Recommended Environment Configuration

Example:

```env
MONGODB_URI=mongodb+srv://...

EXCEL_FOLDER_ID=...
JSON_FOLDER_ID=...

SYNC_BATCH_SIZE=1000

CRON_SCHEDULE=0 1 * * *
```

Never store secrets in source code.

---

# 18. Testing Checklist

## Google Drive

- [ ] OAuth login works
- [ ] Token is saved
- [ ] Second startup does not require login
- [ ] Source folder can be listed
- [ ] Latest file is selected
- [ ] File downloads successfully
- [ ] JSON can be uploaded

## Excel

- [ ] XLSX parsing works
- [ ] XLS parsing works
- [ ] CSV parsing works
- [ ] Headers are preserved
- [ ] Empty rows handled
- [ ] Date values normalized

## MongoDB

- [ ] Connection works
- [ ] Ping works
- [ ] Index exists
- [ ] New record inserts
- [ ] Existing record updates
- [ ] UUID remains unchanged on update
- [ ] Duplicate business key cannot create duplicates
- [ ] 50K records process successfully

## Scheduling

- [ ] Daily job runs
- [ ] Failed job is logged
- [ ] Same file can safely be processed twice
- [ ] Previous JSON output is not accidentally overwritten

---

# 19. Production Checklist

Before production deployment:

```text
[ ] Move secrets to secret manager
[ ] Use minimum OAuth scopes
[ ] Verify Google OAuth requirements
[ ] Normalize Work Date
[ ] Create MongoDB compound unique index
[ ] Use bulkWrite
[ ] Add retry logic
[ ] Add structured logging
[ ] Add sync statistics
[ ] Add monitoring
[ ] Add alerting
[ ] Add automated tests
[ ] Add CI/CD
[ ] Test 50K+ records
[ ] Test duplicate execution
[ ] Test partial failure
[ ] Test expired OAuth token
```

---

# 20. Troubleshooting

### `private_key and client_email are required`

The application was using service-account authentication without valid service-account credentials.

For user Drive access, use OAuth credentials and `@google-cloud/local-auth`.

### `Error 403: access_denied`

The Google account is not an approved OAuth test user.

Add it under:

```text
Google Auth Platform
→ Audience
→ Test users
```

### `Google hasn't verified this app`

Expected for an OAuth application in testing mode.

For private development/testing, use an approved test account.

### `No Excel file found`

Check:

- Folder ID
- File location
- File extension
- Google account permissions
- MIME type

Do not rely only on MIME type.

### `ENOENT downloads/sales.xlsx`

The destination directory does not exist.

Create:

```bash
mkdir -p downloads output
```

and resolve paths from the project root.

### MongoDB is slow

Check:

- Are you using `bulkWrite()`?
- Does the compound index exist?
- Are operations using `ordered: false`?
- Are you connecting once rather than per record?

---

# 21. Coding Standards

Use:

- `async/await`
- Small service modules
- Environment variables for configuration
- Explicit error handling
- Meaningful function names
- No credentials in source code
- No unnecessary repeated connections
- Batch database operations
- Idempotent synchronization

Avoid:

```javascript
await client.connect();
```

inside loops.

Avoid:

```javascript
await collection.updateOne();
```

50,000 times sequentially when `bulkWrite()` is appropriate.

---

# 22. Future Architecture

For a larger production system:

```text
Google Drive
      ↓
Cloud Scheduler
      ↓
Node.js Sync Worker
      ↓
File Validation
      ↓
Excel Parser
      ↓
JSON Archive
      ↓
MongoDB Bulk Upsert
      ↓
Sync Audit Log
      ↓
Monitoring / Alerting
```

Potential additions:

- Redis for job state
- Queue such as RabbitMQ/SQS
- Cloud Run
- Cloud Scheduler
- MongoDB Atlas
- Centralized logging
- Retry/dead-letter processing
- Sync audit collection

---

# 23. Developer Ownership Rules

### Google Drive service owns

```text
Authentication
File listing
File downloading
File uploading
```

### Excel service owns

```text
Parsing
Validation
Normalization
```

### Mongo service owns

```text
Connection
Indexes
Upsert
Bulk operations
```

### Sync service owns

```text
Workflow orchestration
```

Do not mix all of these responsibilities in `index.js`.

---

# 24. Example End-to-End Flow

```javascript
async function syncExcelData() {
  const files = await listExcelFiles(EXCEL_FOLDER_ID);

  if (!files.length) {
    console.log("No source file found");
    return;
  }

  const latestFile = files[0];

  const localPath = await downloadFile(
    latestFile.id,
    getDownloadPath(latestFile.name)
  );

  const data = await parseExcel(localPath);

  const jsonPath = await saveJson(data, latestFile.name);

  await uploadJsonToDrive(jsonPath);

  await upsertData(data);

  console.log("Sync completed");
}
```

The orchestration should remain easy to understand while implementation details stay inside services.
