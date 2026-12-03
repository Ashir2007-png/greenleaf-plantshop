import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");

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

  const configuredBaseUrl = (process.env.SERVER_BASE_URL || "").trim().replace(/\/$/, "");
  return configuredBaseUrl
    ? `${configuredBaseUrl}/uploads/${subfolder}/${fileName}`
    : `/uploads/${subfolder}/${fileName}`;
}
