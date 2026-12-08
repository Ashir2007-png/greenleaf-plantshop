import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cwdEnvPath = path.resolve(process.cwd(), ".env");
const serverEnvPath = path.resolve(__dirname, "../.env");
const resolvedEnvPath = fs.existsSync(cwdEnvPath) ? cwdEnvPath : serverEnvPath;

// Tests receive explicit fixture settings and must not use local service credentials.
if (process.env.NODE_ENV !== "test") {
  dotenv.config({ path: resolvedEnvPath, quiet: true });
}
