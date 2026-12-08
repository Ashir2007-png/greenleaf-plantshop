import { destroyCloudinaryImage, isCloudinaryConfigured, uploadImageToCloudinary } from "../config/cloudinary.js";
import {
  CLOUDINARY_IMAGE_MANIFEST,
  isCloudinaryUrl,
  resolveLegacyImageToCloudinary,
} from "../utils/cloudinaryManifest.js";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 6000;
export const DEFAULT_CROPPED_MIN_DIMENSION = 200;

const PRODUCT_DATA_URL_PATTERN = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i;
const CATEGORY_DATA_URL_PATTERN = /^data:image\/(jpeg|jpg|png|webp|gif|svg\+xml);base64,([A-Za-z0-9+/=\s]+)$/i;

export class ImageValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function normalizeDeclaredMime(raw) {
  const lower = String(raw || "").toLowerCase();
  if (lower === "jpg") return "jpeg";
  return lower;
}

function detectBinaryMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "jpeg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  if (buf.length >= 6) {
    const header6 = buf.toString("ascii", 0, 6);
    if (header6 === "GIF87a" || header6 === "GIF89a") {
      return "gif";
    }
  }
  return null;
}

function parsePngDimensions(buf) {
  if (buf.length < 24 || buf.toString("ascii", 12, 16) !== "IHDR") return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width < 1 || height < 1) return null;
  return { width, height };
}

function parseJpegDimensions(buf) {
  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    while (offset < buf.length && buf[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 <= buf.length) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      if (width < 1 || height < 1) return null;
      return { width, height };
    }
    offset += segLen;
  }
  return null;
}

function parseWebpDimensions(buf) {
  if (buf.length < 30) return null;
  const chunkType = buf.toString("ascii", 12, 16);
  if (chunkType === "VP8 ") {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunkType === "VP8L") {
    if (buf.length < 25 || buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunkType === "VP8X") {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

function parseGifDimensions(buf) {
  if (buf.length < 10) return null;
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  return width > 0 && height > 0 ? { width, height } : null;
}

export function parseImageDimensions(buf, mime) {
  if (mime === "png") return parsePngDimensions(buf);
  if (mime === "jpeg") return parseJpegDimensions(buf);
  if (mime === "webp") return parseWebpDimensions(buf);
  if (mime === "gif") return parseGifDimensions(buf);
  return null;
}

export function validateProductBase64Image(
  dataUrl,
  {
    maxBytes = MAX_IMAGE_BYTES,
    minWidth = 1,
    minHeight = 1,
    maxWidth = MAX_IMAGE_DIMENSION,
    maxHeight = MAX_IMAGE_DIMENSION,
    requireSquare = false,
  } = {}
) {
  if (typeof dataUrl !== "string") {
    return { valid: false, message: "Provide valid image data (JPEG, PNG, WebP) under 10 MB" };
  }
  const trimmed = dataUrl.trim();
  const match = trimmed.match(PRODUCT_DATA_URL_PATTERN);
  if (!match) {
    return { valid: false, message: "Only JPEG, PNG, and WebP product images are allowed" };
  }

  const declaredMime = normalizeDeclaredMime(match[1]);
  const cleanB64 = match[2].replace(/\s+/g, "");
  if (!cleanB64) {
    return { valid: false, message: "Image payload is empty" };
  }

  const buffer = Buffer.from(cleanB64, "base64");
  if (!buffer.length || buffer.length > maxBytes) {
    return { valid: false, message: "Each product image must be between 1 byte and 10 MB" };
  }

  const detectedMime = detectBinaryMime(buffer);
  if (!detectedMime || !["jpeg", "png", "webp"].includes(detectedMime)) {
    return { valid: false, message: "Image file signature must be valid JPEG, PNG, or WebP data" };
  }
  if (detectedMime !== declaredMime) {
    return { valid: false, message: "Image content does not match the declared file type" };
  }

  const dims = parseImageDimensions(buffer, detectedMime);
  if (!dims) {
    return { valid: false, message: "Could not read valid pixel dimensions from the image" };
  }

  if (dims.width < minWidth || dims.height < minHeight) {
    return {
      valid: false,
      message: `Product image dimensions must be at least ${minWidth}x${minHeight}px (got ${dims.width}x${dims.height}px)`,
    };
  }
  if (dims.width > maxWidth || dims.height > maxHeight) {
    return {
      valid: false,
      message: `Product image dimensions cannot exceed ${maxWidth}x${maxHeight}px (got ${dims.width}x${dims.height}px)`,
    };
  }
  if (requireSquare && Math.abs(dims.width - dims.height) > Math.max(2, Math.round(dims.width * 0.02))) {
    return {
      valid: false,
      message: `Cropped product image must use a 1:1 square aspect ratio (got ${dims.width}x${dims.height}px)`,
    };
  }

  return {
    valid: true,
    value: `data:image/${declaredMime};base64,${cleanB64}`,
    mime: detectedMime,
    bytes: buffer.length,
    width: dims.width,
    height: dims.height,
  };
}

export function isProductImageValue(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return true;
  if (resolveLegacyImageToCloudinary(trimmed)) return true;
  if (trimmed.length > 15_000_000) return false;
  return PRODUCT_DATA_URL_PATTERN.test(trimmed);
}

export function isCategoryImageData(value) {
  if (typeof value !== "string" || value.length > 15_000_000) return false;
  return CATEGORY_DATA_URL_PATTERN.test(value.trim());
}

export function isValidCategoryImageValue(url) {
  if (typeof url !== "string") return false;
  const clean = url.trim();
  if (!clean) return true;
  return (
    /^https?:\/\/[^\s]+$/i.test(clean) ||
    Boolean(resolveLegacyImageToCloudinary(clean)) ||
    isCategoryImageData(clean)
  );
}

async function prepareProductImage(image, validationOptions, uploadedIds) {
  if (typeof image !== "string") return null;
  const trimmed = image.trim();
  if (!trimmed) return null;

  const mapped = resolveLegacyImageToCloudinary(trimmed);
  if (mapped) return mapped;

  if (isCloudinaryUrl(trimmed)) return trimmed;

  let payloadToUpload = trimmed;
  if (/^data:/i.test(trimmed)) {
    const check = validateProductBase64Image(trimmed, validationOptions);
    if (!check.valid) {
      throw new ImageValidationError(check.message, 400);
    }
    payloadToUpload = check.value;
  } else if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    throw new ImageValidationError("Provide valid image data (JPEG, PNG, WebP) under 10 MB or a valid image URL", 400);
  }

  if (!isCloudinaryConfigured()) {
    throw new ImageValidationError("Cloudinary is not configured", 500);
  }

  const result = await uploadImageToCloudinary(payloadToUpload, {
    folder: "greenleaf_products",
    overwrite: false,
    transformation: [
      { width: 1000, height: 1000, crop: "limit" },
      { quality: "auto", fetch_format: "auto" },
    ],
  });
  if (result?.public_id && !result.existing) uploadedIds.push(result.public_id);
  if (!result?.secure_url) {
    throw new ImageValidationError("Could not upload product image to Cloudinary", 500);
  }
  return result.secure_url;
}

export async function processProductImages(images, validationOptions = {}) {
  const uploadedIds = [];
  const results = await Promise.allSettled(
    images.map((image) => prepareProductImage(image, validationOptions, uploadedIds))
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed) {
    await Promise.all(uploadedIds.map(async (publicId) => {
      const cleanup = await destroyCloudinaryImage(publicId).catch(() => null);
      if (!["ok", "not found"].includes(cleanup?.result)) {
        console.error("Could not clean up failed product image batch", { publicId });
      }
    }));
    throw failed.reason;
  }
  return results.map((result) => result.value).filter(Boolean);
}

export async function uploadProductImages({ image, images, cropped, minWidth, minHeight, requireSquare } = {}) {
  const itemsToUpload = Array.isArray(images) ? images : image ? [image] : [];
  if (!itemsToUpload.length) {
    return { status: 400, body: { message: "No image data provided" } };
  }
  if (itemsToUpload.length > 12) {
    return { status: 400, body: { message: "Maximum 12 product images can be uploaded at once" } };
  }

  const parsedMinWidth = Number.isFinite(Number(minWidth)) && Number(minWidth) >= 1
    ? Math.min(MAX_IMAGE_DIMENSION, Math.floor(Number(minWidth)))
    : cropped
      ? DEFAULT_CROPPED_MIN_DIMENSION
      : 1;
  const parsedMinHeight = Number.isFinite(Number(minHeight)) && Number(minHeight) >= 1
    ? Math.min(MAX_IMAGE_DIMENSION, Math.floor(Number(minHeight)))
    : cropped
      ? DEFAULT_CROPPED_MIN_DIMENSION
      : 1;

  const validationOptions = {
    minWidth: parsedMinWidth,
    minHeight: parsedMinHeight,
    requireSquare: Boolean(requireSquare || cropped),
  };

  for (const item of itemsToUpload) {
    if (typeof item !== "string" || !item.trim()) {
      return { status: 400, body: { message: "Provide valid image data (JPEG, PNG, WebP) under 10 MB or a valid image URL" } };
    }
    const trimmed = item.trim();
    if (/^data:/i.test(trimmed)) {
      const check = validateProductBase64Image(trimmed, validationOptions);
      if (!check.valid) {
        return { status: 400, body: { message: check.message } };
      }
    } else if (!/^https?:\/\/[^\s]+$/i.test(trimmed) && !resolveLegacyImageToCloudinary(trimmed)) {
      return { status: 400, body: { message: "Provide valid image data (JPEG, PNG, WebP) under 10 MB or a valid image URL" } };
    }
  }

  try {
    const uploadedUrls = await processProductImages(itemsToUpload, validationOptions);

    if (!uploadedUrls.length) {
      return { status: 500, body: { message: "Could not upload images to Cloudinary" } };
    }

    if (Array.isArray(images)) {
      return { status: 200, body: { urls: uploadedUrls } };
    }
    return { status: 200, body: { url: uploadedUrls[0], urls: uploadedUrls } };
  } catch (err) {
    return {
      status: err instanceof ImageValidationError ? err.status : 500,
      body: { message: err?.message || "Could not upload image to Cloudinary" },
    };
  }
}

export async function processCategoryImageUrl(image) {
  if (!image || typeof image !== "string") return "";
  const trimmed = image.trim();
  if (!trimmed) return "";

  const mapped = resolveLegacyImageToCloudinary(trimmed);
  if (mapped) return mapped;

  if (isCloudinaryUrl(trimmed)) return trimmed;

  if (/^data:/i.test(trimmed)) {
    if (!isCategoryImageData(trimmed)) {
      throw new ImageValidationError("Provide a valid category image URL or uploaded image", 400);
    }
    if (PRODUCT_DATA_URL_PATTERN.test(trimmed)) {
      const check = validateProductBase64Image(trimmed, { minWidth: 1, minHeight: 1 });
      if (!check.valid) {
        throw new ImageValidationError(check.message, 400);
      }
    }
  } else if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    throw new ImageValidationError("Provide a valid category image URL or uploaded image", 400);
  }

  if (!isCloudinaryConfigured()) {
    throw new ImageValidationError("Cloudinary is not configured", 500);
  }

  const uploadRes = await uploadImageToCloudinary(trimmed, {
    folder: "greenleaf_categories",
    transformation: [
      { width: 1200, height: 800, crop: "limit" },
      { quality: "auto", fetch_format: "auto" },
    ],
  });
  if (!uploadRes?.secure_url) {
    throw new ImageValidationError("Could not upload category image to Cloudinary", 500);
  }
  return uploadRes.secure_url;
}

export async function uploadCategoryImageData({ image } = {}) {
  try {
    const trimmed = typeof image === "string" ? image.trim() : "";

    if (
      !trimmed ||
      (!isCategoryImageData(trimmed) &&
        !/^https?:\/\/[^\s]+$/i.test(trimmed) &&
        !resolveLegacyImageToCloudinary(trimmed))
    ) {
      return { status: 400, body: { message: "Upload a valid image file or URL" } };
    }

    const uploadedUrl = await processCategoryImageUrl(trimmed);
    if (!uploadedUrl || uploadedUrl.startsWith("data:image/")) {
      return { status: 500, body: { message: "Could not upload category image to Cloudinary" } };
    }

    return { status: 200, body: { url: uploadedUrl } };
  } catch (err) {
    return {
      status: err instanceof ImageValidationError ? err.status : 500,
      body: { message: err?.message || "Could not upload category image to Cloudinary" },
    };
  }
}

const MANIFEST_URLS = new Set(Object.values(CLOUDINARY_IMAGE_MANIFEST));

export function extractCloudinaryFolderPublicId(url, folder = "greenleaf_products") {
  if (typeof url !== "string") return null;
  const escapedFolder = folder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = url
    .trim()
    .match(new RegExp(`/image/upload/(?:[^/]+/)*?(?:v\\d+/)?(${escapedFolder}/[a-z0-9_/-]+)\\.[a-z0-9]+(?:[?#]|$)`, "i"));
  return match ? match[1] : null;
}

export async function cleanupOrphanedProductImages({
  removedUrls = [],
  excludeProductId = null,
  ProductModel = null,
  OrderModel = null,
} = {}) {
  if (!Array.isArray(removedUrls) || !removedUrls.length || !isCloudinaryConfigured()) {
    return [];
  }
  const uniqueRemoved = [...new Set(removedUrls.map((u) => String(u || "").trim()).filter(Boolean))];
  const deletedPublicIds = [];
  for (const url of uniqueRemoved) {
    if (MANIFEST_URLS.has(url)) continue;
    const publicId = extractCloudinaryFolderPublicId(url, "greenleaf_products");
    if (!publicId) continue;
    if (ProductModel) {
      const stillOnProduct = await ProductModel.exists({
        ...(excludeProductId ? { _id: { $ne: excludeProductId } } : {}),
        images: url,
      }).catch(() => true);
      if (stillOnProduct) continue;
    }
    if (OrderModel) {
      const stillOnOrder = await OrderModel.exists({ "items.image": url }).catch(() => true);
      if (stillOnOrder) continue;
    }
    const res = await destroyCloudinaryImage(publicId).catch(() => null);
    if (res?.result === "ok") {
      deletedPublicIds.push(publicId);
    }
  }
  return deletedPublicIds;
}
