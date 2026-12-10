import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";

const env = process.env;
const database = env.GREENLEAF_BACKUP_DB;
const openssl = env.GREENLEAF_OPENSSL || "openssl";

function isPrivateFile(info) {
  return info.isFile() && (info.mode & 0o077) === 0;
}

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
  if (!source || !certificate || !isPrivateFile(await stat(source))) {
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
}

function uploadDestination() {
  const destination = /^s3:\/\/([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])\/(greenleaf\/backups\/daily)\/?$/.exec(env.GREENLEAF_BACKUP_S3 || "");
  const owner = env.GREENLEAF_BACKUP_BUCKET_OWNER;
  const region = env.AWS_REGION;
  if (!destination || !/^\d{12}$/.test(owner || "") || !/^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(region || "")) {
    throw new Error("An approved S3 bucket, daily backup prefix, owner and region are required");
  }
  const [, bucket, prefix] = destination;
  return { bucket, prefix, owner, region };
}

async function uploadArchive(file, name, { bucket, prefix, owner, region }) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  const checksum = hash.digest("base64");
  const { done } = run("S3 upload", "aws", [
    "s3api", "put-object", "--region", region, "--bucket", bucket, "--key", prefix + "/" + name, "--body", file,
    "--expected-bucket-owner", owner, "--server-side-encryption", "AES256",
    "--if-none-match", "*",
    "--checksum-algorithm", "SHA256", "--checksum-sha256", checksum,
    "--query", "ChecksumSHA256", "--output", "text", "--no-cli-pager",
  ], { capture: true });
  if (await done !== checksum) throw new Error("S3 did not confirm the archive checksum");
}

async function restoreLocal(archive, work) {
  const port = Number(env.GREENLEAF_RESTORE_PORT);
  const certificate = env.GREENLEAF_BACKUP_CERT;
  const privateKey = env.GREENLEAF_BACKUP_PRIVATE_KEY;
  const username = env.GREENLEAF_RESTORE_USER;
  const passwordFile = env.GREENLEAF_RESTORE_PASSWORD_FILE;
  if (!archive || !Number.isInteger(port) || port < 1024 || port > 65535 || !certificate || !privateKey ||
      !username || !passwordFile || !isPrivateFile(await stat(passwordFile))) {
    throw new Error("Set an isolated localhost port, encrypted archive, recovery key and private database credentials");
  }
  const password = (await readFile(passwordFile, "utf8")).replace(/\r?\n$/, "");
  if (!password) throw new Error("The isolated MongoDB password is empty");
  const plain = path.join(work, "recovery.archive.gz");
  const decryptArgs = [
    "cms", "-decrypt", "-binary", "-inform", "DER", "-in", archive,
    "-recip", certificate, "-inkey", privateKey, "-out", plain,
  ];
  const passphraseFile = env.GREENLEAF_BACKUP_KEY_PASSPHRASE_FILE;
  const passphrase = passphraseFile ? await open(passphraseFile, "r") : null;
  try {
    if (passphrase && !isPrivateFile(await passphrase.stat())) {
      throw new Error("Use a private recovery-key passphrase file");
    }
    if (passphrase) decryptArgs.push("-passin", "stdin");
    await run("Archive authentication", openssl, decryptArgs, { input: passphrase?.fd ?? "ignore" }).done;
  } finally {
    await passphrase?.close();
  }
  const isolated = "greenleaf_restore_" + randomUUID().replaceAll("-", "");
  const config = path.join(work, "mongorestore.yml");
  await writeFile(config, "password: " + JSON.stringify(password) + "\n", { mode: 0o600 });
  const restoreArgs = [
    "--host", "127.0.0.1", "--port", String(port), "--archive=" + plain, "--gzip",
    "--nsInclude", database + ".*", "--nsFrom", database + ".*", "--nsTo", isolated + ".*",
    "--stopOnError", "--numParallelCollections", "1",
    "--username", username, "--authenticationDatabase", "admin", "--config", config,
  ];
  await run("Isolated MongoDB restore", "mongorestore", restoreArgs).done;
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
    const destination = action === "backup" ? uploadDestination() : null;
    const maxBytes = Number(env.GREENLEAF_BACKUP_MAX_BYTES ?? 104857600);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 5 * 1024 ** 3) {
      throw new Error("Set a valid maximum encrypted archive size in bytes");
    }
    const name = database + "-" + new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID().slice(0, 8) + ".archive.gz.cms";
    const encrypted = path.join(work, name);
    await encryptArchive(encrypted);
    const { size } = await stat(encrypted);
    if (!size || size > maxBytes) throw new Error("Encrypted archive is empty or exceeds the configured size limit");
    if (destination) await uploadArchive(encrypted, name, destination);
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
