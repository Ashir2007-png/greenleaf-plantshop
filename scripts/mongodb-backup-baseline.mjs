import { createHmac } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const env = process.env;
const financialCollections = ["orders", "wallets"];
const [action, first, second, third] = process.argv.slice(2);

async function readPrivate(file) {
  const info = await stat(file);
  if (!info.isFile() || (info.mode & 0o077)) throw new Error("Expected a private file");
  return readFile(file);
}

async function capture(database, output) {
  if (!/^(?:greenleaf|greenleaf_restore_[a-f0-9]{32})$/.test(database) || !output) {
    throw new Error("Invalid baseline database or output");
  }
  const driver = env.GREENLEAF_BASELINE_SERVER_DIR
    ? path.resolve(env.GREENLEAF_BASELINE_SERVER_DIR, "package.json")
    : new URL("../server/package.json", import.meta.url);
  const { BSON, MongoClient } = createRequire(driver)("mongoose").mongo;
  const { uri } = JSON.parse(await readPrivate(env.GREENLEAF_BASELINE_MONGO_CONFIG));
  const key = await readPrivate(env.GREENLEAF_BASELINE_HMAC_FILE);
  if (key.length !== 32) throw new Error("Invalid baseline HMAC key");
  if (database !== "greenleaf" && !/^mongodb:\/\/(?:[^/@]+@)?127\.0\.0\.1:\d+\//.test(uri)) {
    throw new Error("Restore verification must use the loopback recovery database");
  }

  const client = new MongoClient(uri, { readPreference: "primary", serverSelectionTimeoutMS: 8000 });
  try {
    await client.connect();
    const db = client.db(database);
    const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
      .filter(({ name }) => !name.startsWith("system."));
    if (collections.some(({ type }) => type !== "collection")) {
      throw new Error("This audit requires ordinary MongoDB collections");
    }
    const results = [];
    for (const name of collections.map(({ name }) => name).sort()) {
      const collection = db.collection(name);
      const indexes = await collection.listIndexes().toArray();
      indexes.sort((a, b) => a.name.localeCompare(b.name));
      const indexDefinitions = indexes.map((definition) => {
        return Object.fromEntries(Object.keys(definition).sort()
          .filter((field) => field !== "ns").map((field) => [field, definition[field]]));
      });
      const indexHash = createHmac("sha256", key)
        .update(BSON.EJSON.stringify(indexDefinitions, { relaxed: false })).digest("hex");
      const recordHash = createHmac("sha256", key);
      let records = 0;
      const documents = collection.find({}, {
        sort: { _id: 1 }, collation: { locale: "simple" }, promoteValues: false, batchSize: 128,
      });
      for await (const record of documents) {
        recordHash.update(BSON.EJSON.stringify(record, { relaxed: false }) + "\n");
        records += 1;
      }
      results.push({ name, records, indexes: indexes.length, indexHash, recordHash: recordHash.digest("hex") });
    }
    await writeFile(output, JSON.stringify(results), { mode: 0o600, flag: "wx" });
    console.log(JSON.stringify({ outcome: "baseline captured", collections: results.length }));
  } finally {
    key.fill(0);
    await client.close();
  }
}

async function verify(before, after, restored) {
  const reference = JSON.parse(await readPrivate(before));
  const current = JSON.parse(await readPrivate(after));
  const recovery = JSON.parse(await readPrivate(restored));
  if (JSON.stringify(reference) !== JSON.stringify(current)) {
    console.error("Source records or indexes changed during the backup window");
    return false;
  }
  if (JSON.stringify(reference) !== JSON.stringify(recovery)) {
    console.error("Restored records or indexes differ from the source baseline");
    return false;
  }
  const checked = financialCollections.map((name) => reference.find((row) => row.name === name));
  if (checked.some((row) => !row?.records)) {
    console.error("Source baseline lacks order or wallet records for monetary verification");
    return false;
  }
  console.log(JSON.stringify({
    outcome: "records and indexes match",
    collections: reference.length,
    financialRecords: Object.fromEntries(checked.map(({ name, records }) => [name, records])),
  }));
  return true;
}

try {
  if (action === "capture") await capture(first, second);
  else if (action === "verify") process.exitCode = await verify(first, second, third) ? 0 : 1;
  else throw new Error("Expected capture or verify");
} catch (error) {
  // MongoDB and parse errors can contain connection details or document values.
  console.error("GreenLeaf backup proof could not complete", error.code || error.name);
  process.exitCode = 1;
}
