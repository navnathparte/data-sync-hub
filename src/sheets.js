const { google } = require("googleapis");
const path = require("path");
const fs = require("fs");
const { authenticate } = require("@google-cloud/local-auth");

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

async function main() {
  console.log("Authenticating Google...");

  const auth = await authenticate({
    keyfilePath: path.join(__dirname, "../credentials.json"),
    scopes: SCOPES,
  });

  console.log("Google authentication successful");

  const sheets = google.sheets({
    version: "v4",
    auth,
  });

  // Create spreadsheet
  const response = await sheets.spreadsheets.create({
    requestBody: {
      properties: {
        title: "Data Sync Hub Report",
      },
    },
  });

  const spreadsheetId = response.data.spreadsheetId;
  const spreadsheetUrl = response.data.spreadsheetUrl;

  console.log("Spreadsheet created successfully!");
  console.log("Spreadsheet ID:", spreadsheetId);
  console.log("Spreadsheet URL:", spreadsheetUrl);

  //   const spreadsheetId = "1LnWNG_aNGCoW_ZkAmzJtBRWI3vvZBNq3isAYzGvqOhs";

  console.log("Reading Google Sheet...");

  const response1 = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Sheet1!A1:C10",
  });

  const rows = response1.data.values || [];

  console.log("Data from Google Sheet:");
  console.table(rows);

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "Sheet1!A:C",
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: {
      values: [
        ["EMP004", "Suresh", "Marketing"],
        ["EMP005", "Neha", "Finance"],
      ],
    },
  });

  console.log("Rows added successfully");

  // Read again to verify
  const response2 = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Sheet1!A1:C10",
  });

  console.table(response2.data.values || []);

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: "Sheet1!C2",
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [["Updated IT Department"]],
    },
  });

  console.log("Cell updated successfully");

  // Read to verify
  const response3 = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Sheet1!A1:C10",
  });

  console.table(response3.data.values || []);
}

main().catch((error) => {
  console.error("Google Sheets test failed:");
  console.error(error.message);
});
