require("dotenv").config();

const { connectMongoDB, createIndexes } = require("./services/mongo.service");
const { syncExcelData } = require("./sync");

async function main() {
  try {
    console.log("Starting application...");

    // 1. Connect MongoDB
    await connectMongoDB();
    await createIndexes();

    // 2. Start Excel sync
    await syncExcelData();

    console.log("Excel sync completed successfully");
  } catch (error) {
    console.error("Application startup failed:", error);
    process.exit(1);
  }
}

main();
