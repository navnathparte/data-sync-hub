const { google } = require("googleapis");
const fs = require("fs");
const path = require("path");
const { authenticate } = require("@google-cloud/local-auth");

const SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar",
];

const CREDENTIALS_PATH = path.join(process.cwd(), "credentials.json");

const TOKEN_PATH = path.join(process.cwd(), "token.json");

let driveClient = null;

async function getDrive() {
  // Already authenticated during this server run
  if (driveClient) {
    return driveClient;
  }

  let auth;

  // 1. Try existing token

  if (fs.existsSync(TOKEN_PATH)) {
    const credentials = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf8"));

    const { client_secret, client_id, redirect_uris } =
      credentials.installed || credentials.web;

    auth = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);

    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf8"));

    auth.setCredentials(token);

    console.log("Google Drive authentication loaded from token");
  } else {
    // 2. First-time authentication

    auth = await authenticate({
      scopes: SCOPES,
      keyfilePath: CREDENTIALS_PATH,
    });

    console.log("Google Drive authentication successful");

    // Save credentials for next startup
    const credentials = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8"));

    const installed = credentials.installed || credentials.web;

    const token = auth.credentials;

    fs.writeFileSync(TOKEN_PATH, JSON.stringify(token, null, 2));

    console.log("Google Drive token saved");
  }

  driveClient = google.drive({
    version: "v3",
    auth,
  });

  return driveClient;
}

async function listExcelFiles(folderId) {
  const drive = await getDrive();

  console.log("Searching folder:", folderId);

  const response = await drive.files.list({
    q: `'${folderId}' in parents and trashed = false`,
    fields: "files(id,name,mimeType,modifiedTime,size)",
    orderBy: "modifiedTime desc",
  });

  const files = response.data.files || [];

  console.table(files);

  const excelFiles = files.filter((file) => {
    const extension = file.name.split(".").pop().toLowerCase();

    return ["xlsx", "xls", "csv"].includes(extension);
  });

  return excelFiles;
}

async function downloadFile(fileId, outputPath) {
  const drive = await getDrive();

  console.log("Downloading file:", fileId);

  const response = await drive.files.get(
    {
      fileId,
      alt: "media",
    },
    {
      responseType: "stream",
    },
  );

  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(outputPath);

    response.data.pipe(file).on("finish", resolve).on("error", reject);
  });
}

module.exports = {
  getDrive,
  listExcelFiles,
  downloadFile,
};
