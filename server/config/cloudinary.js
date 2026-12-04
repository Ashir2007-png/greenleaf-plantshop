import path from "path";
import { fileURLToPath } from "url";
import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env"), quiet: true });
dotenv.config({ quiet: true });

function parseCloudinaryUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.startsWith("cloudinary://")) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    const cloudName = parsed.hostname || "";
    const apiKey = decodeURIComponent(parsed.username || "");
    const apiSecret = decodeURIComponent(parsed.password || "");
    if (!cloudName || !apiKey || !apiSecret) return null;
    return { cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret };
  } catch {
    return null;
  }
}

export function getCloudinaryCredentials() {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || "").trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || "").trim();
  if (cloudName && apiKey && apiSecret) {
    return { cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret };
  }
  return parseCloudinaryUrl(process.env.CLOUDINARY_URL || "");
}

export function isCloudinaryConfigured() {
  return Boolean(getCloudinaryCredentials());
}

function syncCloudinaryConfig() {
  const creds = getCloudinaryCredentials();
  if (!creds) return false;
  cloudinary.config({
    ...creds,
    secure: true,
  });
  return true;
}

syncCloudinaryConfig();

export async function uploadImageToCloudinary(source, options = {}) {
  if (!syncCloudinaryConfig()) {
    throw new Error("Cloudinary is not configured");
  }
  return cloudinary.uploader.upload(source, {
    resource_type: "image",
    ...options,
  });
}

export async function destroyCloudinaryImage(publicId) {
  if (!publicId || !syncCloudinaryConfig()) return null;
  return cloudinary.uploader.destroy(publicId);
}

export default cloudinary;
