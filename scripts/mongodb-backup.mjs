import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";

const env = process.env;
const database = env.GREENLEAF_BACKUP_DB;
const openssl = env.GREENLEAF_OPENSSL || "openssl";

function run(stage, command, args, { input = "ignore", capture = false } = {}) {
  const child = spawn(command, args, {
    stdio: [input, capture ? "pipe" : "ignore", "ignore"],
    signal: AbortSignal.timeout(20 * 60 * 1000),
  });
  let output = "";
  if (capture) child.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  const done = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error(stage + " could not run")));
    child.once("close", (code) => {
      if (code === 0) resolve(output.trim());
      else reject(new Error(stage + " failed with exit status " + (code ?? "signal")));
    });
  });
  return { child, done };
}

async function encryptArchive(output) {
  const source = env.GREENLEAF_BACKUP_MONGO_CONFIG;
  const certificate = env.GREENLEAF_BACKUP_CERT;
  if (!source || !certificate || ((await stat(source)).mode & 0o077)) {
    throw new Error("Configure a private MongoDB tool file and a recovery certificate");
  }
  const dump = spawn("mongodump", ["--config", source, "--db", database, "--archive", "--gzip", "--numParallelCollections", "1"], {
    stdio: ["ignore", "pipe", "ignore"],
    signal: AbortSignal.timeout(20 * 60 * 1000),
  });
  const dumped = new Promise((resolve, reject) => {
    dump.once("error", () => reject(new Error("MongoDB dump could not run")));
    dump.once("close", (code) => code === 0 ? resolve() : reject(new Error("MongoDB dump failed")));
  });
  const { child, done } = run("Archive encryption", openssl, [
    "cms", "-encrypt", "-binary", "-aes-256-gcm", "-stream", "-outform", "DER", "-out", output, certificate,
  ], { input: "pipe" });
  const outcomes = await Promise.allSettled([dumped, done, pipeline(dump.stdout, child.stdin)]);
  for (const outcome of outcomes) if (outcome.status === "rejected") throw outcome.reason;
  if (!(await stat(output)).size) throw new Error("Encrypted archive is empty");
}

async function uploadArchive(file, name) {
  const destination = /^s3:\/\/([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])\/(greenleaf\/backups\/[a-zA-Z0-9/_-]*)$/.exec(env.GREENLEAF_BACKUP_S3 || "");
  const owner = env.GREENLEAF_BACKUP_BUCKET_OWNER;
  if (!destination || !/^\d{12}$/.test(owner || "")) throw new Error("An approved backup bucket, prefix and owner are required");
  const [, bucket, prefix] = destination;
  const key = prefix.replace(/\/$/, "") + "/" + name;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  const checksum = hash.digest("base64");
  const { done } = run("S3 upload", "aws", [
    "s3api", "put-object", "--bucket", bucket, "--key", key, "--body", file,
    "--expected-bucket-owner", owner, "--server-side-encryption", "AES256",
    "--checksum-algorithm", "SHA256", "--checksum-sha256", checksum,
    "--query", "ChecksumSHA256", "--output", "text", "--no-cli-pager",
  ], { capture: true });
  if (await done !== checksum) throw new Error("S3 did not confirm the archive checksum");
}

async function restoreLocal(archive, work) {
  const port = Number(env.GREENLEAF_RESTORE_PORT);
  const certificate = env.GREENLEAF_BACKUP_CERT;
  const privateKey = env.GREENLEAF_BACKUP_PRIVATE_KEY;
  if (!archive || !Number.isInteger(port) || port < 1024 || port > 65535 || !certificate || !privateKey) {
    throw new Error("Set an isolated localhost port, encrypted archive and recovery credentials");
  }
  const plain = path.join(work, "recovery.archive.gz");
  await run("Archive authentication", openssl, [
    "cms", "-decrypt", "-binary", "-inform", "DER", "-in", archive,
    "-recip", certificate, "-inkey", privateKey, "-out", plain,
  ]).done;
  const isolated = "greenleaf_restore_" + randomUUID().replaceAll("-", "");
  await run("Isolated MongoDB restore", "mongorestore", [
    "--host", "127.0.0.1", "--port", String(port), "--archive=" + plain, "--gzip",
    "--nsInclude", database + ".*", "--nsFrom", database + ".*", "--nsTo", isolated + ".*",
    "--stopOnError", "--numParallelCollections", "1",
  ]).done;
  console.log(JSON.stringify({ outcome: "restored", database: isolated }));
}

async function main() {
  const [action, file] = process.argv.slice(2);
  if (!["backup", "archive", "restore-local"].includes(action)) throw new Error("Expected backup, archive or restore-local");
  if (!/^[a-z][a-z0-9_-]{1,62}$/.test(database || "") || ["admin", "local", "config"].includes(database)) {
    throw new Error("Set the application database name explicitly");
  }
  if (action === "archive" && !file) throw new Error("An encrypted archive path is required");
  process.umask(0o077);
  const work = await mkdtemp(path.join(tmpdir(), "greenleaf-backup-"));
  try {
    if (action === "restore-local") {
      await restoreLocal(file, work);
      return;
    }
    if (action === "backup" && (!env.GREENLEAF_BACKUP_S3 || !env.GREENLEAF_BACKUP_BUCKET_OWNER)) {
      throw new Error("Off-server storage must be configured before running a daily backup");
    }
    const name = database + "-" + new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID().slice(0, 8) + ".archive.gz.cms";
    const encrypted = path.join(work, name);
    await encryptArchive(encrypted);
    if (action === "backup") await uploadArchive(encrypted, name);
    else await rename(encrypted, file);
    console.log(JSON.stringify({ outcome: "backup complete", destination: action === "backup" ? "S3" : "encrypted file", name }));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("GreenLeaf backup failed:", error.code || error.message);
  process.exitCode = 1;
});
