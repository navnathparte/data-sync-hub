const { google } = require("googleapis");
const path = require("path");
const fs = require("fs");
const { authenticate } = require("@google-cloud/local-auth");

const SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar",
];

async function main() {
  console.log("Authenticating Google...");

  const auth = await authenticate({
    keyfilePath: path.join(__dirname, "../credentials.json"),
    scopes: SCOPES,
  });

  console.log("Google authentication successful");
  return auth;
}

async function getSheets(auth) {
  return google.sheets({
    version: "v4",
    auth,
  });
}

async function readSheet(auth, spreadsheetId, range) {
  const sheets = await getSheets(auth);

  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range,
  });

  return response.data.values || [];
}

async function appendRows(auth, spreadsheetId, range, rows) {
  const sheets = await getSheets(auth);

  const response = await sheets.spreadsheets.values.append({
    spreadsheetId,
    range,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: {
      values: rows,
    },
  });

  return response.data;
}

async function createSheet(auth, spreadsheetId, range, rows) {
  const sheets = await getSheets(auth);

  const response = await sheets.spreadsheets.create({
    requestBody: {
      properties: {
        title: "Data Sync Hub Report",
      },
    },
  });

  const spreadsheetId = response.data.spreadsheetId;
  const spreadsheetUrl = response.data.spreadsheetUrl;
}

async function updateRows(auth, spreadsheetId, range, values) {
  const sheets = await getSheets(auth);

  const response = await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values,
    },
  });

  return response.data;
}

async function sheetToJson(auth, spreadsheetId, range) {
  const sheets = google.sheets({
    version: "v4",
    auth,
  });

  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range,
  });

  const rows = response.data.values || [];

  if (rows.length === 0) {
    return [];
  }

  const headers = rows[0];

  const json = rows.slice(1).map((row) => {
    const record = {};

    headers.forEach((header, index) => {
      record[header] = row[index] ?? null;
    });

    return record;
  });

  return json;
}

async function formatSpreadsheet(auth, spreadsheetId) {
  const sheets = google.sheets({
    version: "v4",
    auth,
  });

  // Get spreadsheet information
  const spreadsheet = await sheets.spreadsheets.get({
    spreadsheetId,
  });

  const sheet = spreadsheet.data.sheets[0];

  const sheetId = sheet.properties.sheetId;

  console.log("Sheet ID:", sheetId);

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,

    requestBody: {
      requests: [
        // 1. Bold header
        {
          repeatCell: {
            range: {
              sheetId,
              startRowIndex: 0,
              endRowIndex: 1,
              startColumnIndex: 0,
              endColumnIndex: 4,
            },
            cell: {
              userEnteredFormat: {
                textFormat: {
                  bold: true,
                },
              },
            },
            fields: "userEnteredFormat.textFormat.bold",
          },
        },

        // 2. Freeze first row
        {
          updateSheetProperties: {
            properties: {
              sheetId,
              gridProperties: {
                frozenRowCount: 1,
              },
            },
            fields: "gridProperties.frozenRowCount",
          },
        },

        // 3. Resize columns
        {
          autoResizeDimensions: {
            dimensions: {
              sheetId,
              dimension: "COLUMNS",
              startIndex: 0,
              endIndex: 4,
            },
          },
        },

        // 4. Add filter
        {
          setBasicFilter: {
            filter: {
              range: {
                sheetId,
                startRowIndex: 0,
                startColumnIndex: 0,
                endColumnIndex: 4,
              },
            },
          },
        },
      ],
    },
  });

  console.log("Spreadsheet formatted successfully");
}

async function mongoToSheets(auth, spreadsheetId, collection) {
  const sheets = google.sheets({
    version: "v4",
    auth,
  });

  console.log("Reading MongoDB...");

  const records = await collection.find({}).toArray();

  if (records.length === 0) {
    console.log("No MongoDB records found");
    return;
  }

  console.log(`${records.length} MongoDB records found`);

  // Remove MongoDB _id
  const cleanedRecords = records.map((record) => {
    const { _id, ...data } = record;

    return data;
  });

  // Get all headers
  const headers = [
    ...new Set(cleanedRecords.flatMap((record) => Object.keys(record))),
  ];

  // Convert objects to rows
  const rows = cleanedRecords.map((record) => {
    return headers.map((header) => {
      const value = record[header];

      if (value === null || value === undefined) {
        return "";
      }

      if (typeof value === "object") {
        return JSON.stringify(value);
      }

      return value;
    });
  });

  // Header + data
  const values = [headers, ...rows];

  console.log(`Writing ${values.length} rows to Google Sheets...`);

  // Clear existing data
  await sheets.spreadsheets.values.clear({
    spreadsheetId,
    range: "Sheet1",
  });

  // Write data
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Sheet1!A1:${columnLetter(headers.length)}${values.length}`,
    valueInputOption: "RAW",
    requestBody: {
      values,
    },
  });

  console.log("MongoDB → Google Sheets completed");
}

function columnLetter(columnNumber) {
  let result = "";

  while (columnNumber > 0) {
    const remainder = (columnNumber - 1) % 26;

    result = String.fromCharCode(65 + remainder) + result;

    columnNumber = Math.floor((columnNumber - 1) / 26);
  }

  return result;
}

module.exports = {
  getSheets,
  readSheet,
  appendRows,
  updateRows,
  sheetToJson,
  mongoToSheets,
};
