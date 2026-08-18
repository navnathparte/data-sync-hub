const fs = require("fs");
const path = require("path");

const {
  listExcelFiles,
  downloadFile,
} = require("./services/googleDrive.service");

const { excelToJson } = require("./services/excel.service");

const { upsertData } = require("./services/mongo.service");

async function syncExcelData() {
  const folderId = process.env.GOOGLE_EXCEL_FOLDER_ID;

  // 1. Find Excel files
  const files = await listExcelFiles(folderId);

  if (!files.length) {
    console.log("No Excel file found");
    return;
  }

  // 2. Get latest Excel
  const latestFile = files[0];

  console.log("Latest file:", latestFile.name);

  // 3. Download Excel
  const downloadPath = path.join(process.cwd(), "downloads", latestFile.name);

  await downloadFile(latestFile.id, downloadPath);

  console.log("Excel downloaded");

  // 4. Convert Excel → JSON
  const data = excelToJson(downloadPath);

  console.log("Excel converted to JSON");

  // 5. Save JSON locally
  const jsonFileName = path.basename(latestFile.name, ".xlsx") + ".json";

  const jsonPath = path.join(process.cwd(), "output", jsonFileName);
  
  fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2));

  console.log("JSON created:", jsonPath);

  // 6. Insert / Update MongoDB
  await upsertData(data);

  console.log("MongoDB synchronization completed");
}

module.exports = {
  syncExcelData,
};
