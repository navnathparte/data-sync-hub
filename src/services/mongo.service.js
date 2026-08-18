const { MongoClient } = require("mongodb");
const { v4: uuidv4 } = require("uuid");

const client = new MongoClient(process.env.MONGODB_URI);

let db;

async function connectMongoDB() {
  try {
    await client.connect();

    await client.db("admin").command({ ping: 1 });

    db = client.db("excel_sync");

    console.log("MongoDB connected successfully");

    return db;
  } catch (error) {
    console.error("MongoDB connection failed:", error);
    throw error;
  }
}

function getCollection() {
  if (!db) {
    throw new Error("MongoDB is not connected");
  }

  return db.collection("excel_data");
}

async function createIndexes() {
  const collection = getCollection();

  await collection.createIndex(
    {
      "Employee ID": 1,
      "Work Date": 1,
    },
    {
      unique: true,
    },
  );

  console.log("MongoDB indexes created");
}

async function upsertData(data) {
  const collection = getCollection();

  const BATCH_SIZE = 1000;

  for (let i = 0; i < data.length; i += BATCH_SIZE) {
    const batch = data.slice(i, i + BATCH_SIZE);

    const operations = batch.map((record) => ({
      updateOne: {
        filter: {
          "Employee ID": record["Employee ID"],
          "Work Date": record["Work Date"],
        },

        update: {
          $set: record,

          $setOnInsert: {
            uuid: uuidv4(),
          },
        },

        upsert: true,
      },
    }));

    await collection.bulkWrite(operations, {
      ordered: false,
    });

    console.log(
      `Processed ${Math.min(i + BATCH_SIZE, data.length)} / ${data.length}`,
    );
  }

  console.log(`${data.length} records processed`);
}

module.exports = {
  connectMongoDB,
  getCollection,
  upsertData,
  createIndexes,
};
