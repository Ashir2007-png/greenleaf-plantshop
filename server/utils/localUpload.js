import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");

/**
 * Saves a base64 encoded image to the local filesystem
 * and returns the static URL to serve it.
 *
 * @param {string} base64Data - Data URI (e.g. data:image/jpeg;base64,...)
 * @param {string} subfolder - Subdirectory inside uploads (e.g. "products", "profiles")
 * @returns {Promise<string|null>} The accessible URL or null if invalid base64
 */
export async function saveBase64ImageLocally(base64Data, subfolder = "general") {
  if (typeof base64Data !== "string") return null;

  const match = base64Data.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
  if (!match) return null;

  let ext = match[1].toLowerCase();
  if (ext === "jpeg") ext = "jpg";

  const buffer = Buffer.from(match[2], "base64");
  const randomSuffix = crypto.randomBytes(6).toString("hex");
  const fileName = `${subfolder}_${Date.now()}_${randomSuffix}.${ext}`;

  const targetDir = path.join(UPLOADS_DIR, subfolder);
  await fs.mkdir(targetDir, { recursive: true });

  const filePath = path.join(targetDir, fileName);
  await fs.writeFile(filePath, buffer);

  const port = process.env.PORT || 5001;
  const baseUrl = (process.env.SERVER_BASE_URL || `http://localhost:${port}`).replace(/\/$/, "");
  return `${baseUrl}/uploads/${subfolder}/${fileName}`;
}
