# Excel → Google Drive → JSON → MongoDB Sync

A Node.js service that automatically fetches Excel/CSV files from a Google Drive folder, converts the data into JSON, stores the generated JSON in another location, and synchronizes the records into MongoDB using efficient upserts.

## Features

- Google Drive API integration
- OAuth 2.0 authentication
- Persistent Google authentication using `token.json`
- Fetch Excel/CSV files from a configured Drive folder
- Detect the latest modified data file
- Download the source file locally
- Parse Excel/CSV data into JSON
- Store generated JSON output
- MongoDB connection health check on application startup
- Insert new records and update existing records
- UUID generation for newly inserted records
- Compound matching using `Employee ID + Work Date`
- MongoDB unique compound index
- `bulkWrite()` batching for large files such as 50,000+ records
- Ready for scheduled daily synchronization

---

## Architecture

```text
                         Google Drive
                              │
                              │ OAuth 2.0
                              ▼
                    ┌────────────────────┐
                    │ Google Drive API   │
                    └─────────┬──────────┘
                              │
                     Find latest file
                              │
                              ▼
                    ┌────────────────────┐
                    │ Excel / CSV File   │
                    └─────────┬──────────┘
                              │
                         Download
                              │
                              ▼
                    ┌────────────────────┐
                    │ Local Downloads    │
                    └─────────┬──────────┘
                              │
                        Parse / Convert
                              │
                              ▼
                    ┌────────────────────┐
                    │ JSON Data          │
                    └─────────┬──────────┘
                              │
                              ├──────────────► JSON output/storage
                              │
                              ▼
                    ┌────────────────────┐
                    │ MongoDB            │
                    │ excel_sync DB      │
                    │ excel_data         │
                    └────────────────────┘
```

## Data Synchronization Logic

Each source record is matched using:

```text
Employee ID + Work Date
```

If the combination already exists:

```text
UPDATE existing MongoDB document
```

If it does not exist:

```text
INSERT new MongoDB document
+ generate UUID
```

The MongoDB `_id` remains MongoDB's internal identifier. The application-level `uuid` is generated only for newly inserted records.

---

# Prerequisites

Install the following:

- Node.js 18+
- npm
- MongoDB / MongoDB Atlas
- Google Cloud project
- Google Drive API enabled
- OAuth 2.0 credentials

Check Node.js:

```bash
node -v
npm -v
```

---

# Installation

Clone or create the project:

```bash
git clone <repository-url>
cd excel-mogodb-syns
```

Install dependencies:

```bash
npm install
```

Typical dependencies:

```json
{
  "dependencies": {
    "@google-cloud/local-auth": "^2.1.0",
    "dotenv": "^17.4.2",
    "googleapis": "^105.0.0",
    "mongodb": "^7.5.0",
    "node-cron": "^4.6.0",
    "uuid": "^11.0.0",
    "xlsx": "^0.18.5"
  }
}
```

---

# Project Structure

Recommended structure:

```text
excel-mogodb-syns/
│
├── credentials.json
├── token.json
├── .env
├── .gitignore
├── package.json
├── README.md
├── DEVELOPER.md
│
├── downloads/
│   └── sales.xlsx
│
├── output/
│   └── sales.json
│
└── src/
    ├── index.js
    ├── sync.js
    │
    ├── services/
    │   ├── googleDrive.service.js
    │   ├── mongo.service.js
    │   └── excel.service.js
    │
    └── utils/
        └── ...
```

---

# Environment Variables

Create `.env`:

```env
MONGODB_URI=mongodb+srv://USERNAME:PASSWORD@cluster.mongodb.net/
```

Do not commit `.env`.

---

# Google Drive Setup

## 1. Create Google Cloud Project

Open Google Cloud Console:

https://console.cloud.google.com/

Create/select your project.

## 2. Enable Google Drive API

Go to:

```text
APIs & Services
→ Library
→ Google Drive API
→ Enable
```

## 3. Configure OAuth

Create an OAuth client for a Desktop application.

Download the OAuth credentials JSON.

Rename it:

```text
credentials.json
```

Place it in the project root:

```text
excel-mogodb-syns/
└── credentials.json
```

## 4. Add Test User

If the OAuth application is in Testing mode:

```text
Google Cloud
→ Google Auth Platform
→ Audience
→ Test users
→ Add user
```

Add the Gmail account that will run the application.

## 5. First Authentication

Run:

```bash
npm start
```

The browser will open.

Authorize the application.

After successful authentication, save the OAuth token:

```text
token.json
```

Future application starts should reuse the saved token instead of asking the user to log in again.

Do not delete `token.json` unless you want to authenticate again.

---

# Google Drive Folder IDs

A Google Drive folder URL looks like:

```text
https://drive.google.com/drive/u/0/folders/1mBqLUND21TvIN86-7uKZKmhDV81Jvn51
```

The folder ID is:

```text
1mBqLUND21TvIN86-7uKZKmhDV81Jvn51
```

Keep source and output folder IDs configurable rather than hardcoding them.

Example:

```env
EXCEL_FOLDER_ID=your-source-folder-id
JSON_FOLDER_ID=your-output-folder-id
```

---

# MongoDB

Database:

```text
excel_sync
```

Collection:

```text
excel_data
```

Example document:

```json
{
  "_id": "MongoDB ObjectId",
  "uuid": "550e8400-e29b-41d4-a716-446655440000",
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

## Unique Record Strategy

The source Excel does not provide a reliable `id`, so the synchronization key is:

```text
Employee ID + Work Date
```

Create a compound unique index:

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

This prevents duplicate records.

---

# MongoDB Upsert

For a small dataset:

```javascript
await collection.updateOne(
  {
    "Employee ID": record["Employee ID"],
    "Work Date": record["Work Date"]
  },
  {
    $set: record,
    $setOnInsert: {
      uuid: uuidv4()
    }
  },
  {
    upsert: true
  }
);
```

For large files, use `bulkWrite()`.

Example:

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
1000 records
```

For 50,000 records:

```text
50,000 individual requests  ❌

approximately 50 bulk operations  ✅
```

---

# Application Startup

Recommended startup sequence:

```text
npm start
   │
   ▼
Load environment variables
   │
   ▼
Connect MongoDB
   │
   ▼
Ping MongoDB
   │
   ▼
Create/verify indexes
   │
   ▼
Authenticate Google Drive
   │
   ▼
Find latest source file
   │
   ▼
Download file
   │
   ▼
Convert Excel/CSV → JSON
   │
   ▼
Save JSON
   │
   ▼
bulkWrite() → MongoDB
   │
   ▼
Sync completed
```

If MongoDB connection fails, the application should stop rather than attempting the synchronization.

---

# Running the Application

Start:

```bash
npm start
```

Development output should look similar to:

```text
Starting Excel sync...

MongoDB connected successfully

Authenticating Google Drive...
Google Drive authentication loaded from token

Searching folder: <folder-id>

Latest file: sales.xlsx

Downloading file: <file-id>

Excel downloaded

Excel converted to JSON

Processed 1000 / 50000
Processed 2000 / 50000
...
Processed 50000 / 50000

50000 records processed

Excel sync completed successfully
```

---

# File Format Handling

Google Drive may report a file such as:

```text
sales.xlsx
```

with:

```text
mimeType: text/csv
```

Therefore, the application should not depend exclusively on MIME type.

Use the file extension:

```javascript
const extension = file.name
  .split(".")
  .pop()
  .toLowerCase();

const supported = ["xlsx", "xls", "csv"];

return supported.includes(extension);
```

The parser should then select the appropriate parser based on the actual file format/content.

---

# Daily Scheduling

The project includes `node-cron` for scheduled execution.

Example:

```javascript
const cron = require("node-cron");

cron.schedule("0 1 * * *", async () => {
  console.log("Starting daily Excel sync...");

  try {
    await syncExcelData();
    console.log("Daily sync completed");
  } catch (error) {
    console.error("Daily sync failed:", error);
  }
});
```

The example runs at:

```text
01:00 every day
```

For production, configure the schedule using an environment variable or deployment scheduler.

---

# Security

Never commit:

```text
.env
credentials.json
token.json
```

`.gitignore`:

```gitignore
node_modules/
.env
credentials.json
token.json
downloads/*
output/*
*.log
.DS_Store
```

Use the smallest Google OAuth scope required by the application.

For production, avoid broad Drive permissions unless they are genuinely required.

---

# Error Handling

The application should handle:

### Google authentication failure

```text
Google authentication failed
```

Check:

- OAuth credentials
- Test user
- Drive API enabled
- token.json
- Google account permissions

### Folder not found

Check:

- Folder ID
- Google account has access
- OAuth account owns or can access the folder

### File not found

Check:

- File is inside the configured source folder
- File extension
- File permissions

### MongoDB connection failure

Check:

- `MONGODB_URI`
- MongoDB Atlas network access
- username/password
- database availability

### Duplicate record

The compound unique index should prevent duplicate:

```text
Employee ID + Work Date
```

---

# Performance

The initial implementation used:

```javascript
for (const record of data) {
  await collection.updateOne(...);
}
```

This creates one network operation per record.

For 50,000 records this is slow.

The production implementation should use:

```javascript
bulkWrite()
```

with batches:

```text
1000 records / batch
```

Recommended:

```text
50,000 records
       ↓
50 bulkWrite operations
       ↓
MongoDB
```

Also ensure the matching fields have an index:

```text
Employee ID
Work Date
```

---

# Future Improvements

- Convert Excel serial dates into ISO dates
- Upload generated JSON directly back to Google Drive
- Store sync history
- Track inserted/updated/skipped counts
- Add structured logging
- Add retry handling for Google Drive API
- Add MongoDB retry handling
- Add scheduled daily synchronization
- Add file checksum/change detection
- Process only newly changed files
- Add configuration validation
- Add unit/integration tests
- Add Docker support
- Add CI/CD
- Add monitoring and alerts
