export const PRODUCT_CROP_OUTPUT_SIZE = 1000;
export const PRODUCT_CROP_PREVIEW_SIZE = 360;
export const PRODUCT_MIN_IMAGE_DIMENSION = 200;
export const PRODUCT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const ALLOWED_PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

export function validateSelectedProductFile(file) {
  if (!file) {
    return { valid: false, message: "No image file selected" };
  }
  const type = String(file.type || "").toLowerCase();
  if (!ALLOWED_PRODUCT_IMAGE_TYPES.includes(type)) {
    return {
      valid: false,
      message: `Unsupported file type for "${file.name || "image"}". Only JPEG, PNG, and WebP images are allowed.`,
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > PRODUCT_MAX_IMAGE_BYTES) {
    return {
      valid: false,
      message: `"${file.name || "Image"}" must be under 10 MB.`,
    };
  }
  return { valid: true };
}

export function validateDecodedImageDimensions(width, height, fileName = "Image") {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < PRODUCT_MIN_IMAGE_DIMENSION ||
    height < PRODUCT_MIN_IMAGE_DIMENSION
  ) {
    return {
      valid: false,
      message: `"${fileName}" is too small (${width || 0}×${height || 0}px). Minimum required size is ${PRODUCT_MIN_IMAGE_DIMENSION}×${PRODUCT_MIN_IMAGE_DIMENSION}px.`,
    };
  }
  return { valid: true };
}

export function getMaxCropOffset({
  imgWidth,
  imgHeight,
  zoom = 1,
  previewSize = PRODUCT_CROP_PREVIEW_SIZE,
}) {
  const safeWidth = Math.max(1, Number(imgWidth) || 1);
  const safeHeight = Math.max(1, Number(imgHeight) || 1);
  const safePreview = Math.max(1, Number(previewSize) || PRODUCT_CROP_PREVIEW_SIZE);
  const safeZoom = Math.min(3, Math.max(1, Number(zoom) || 1));

  const scale = Math.max(safePreview / safeWidth, safePreview / safeHeight) * safeZoom;
  const drawW = safeWidth * scale;
  const drawH = safeHeight * scale;

  return {
    maxX: Math.max(0, Math.ceil((drawW - safePreview) / 2)),
    maxY: Math.max(0, Math.ceil((drawH - safePreview) / 2)),
  };
}

export function computeCropPlacement({
  imgWidth,
  imgHeight,
  targetSize,
  zoom = 1,
  offsetX = 0,
  offsetY = 0,
  previewSize = PRODUCT_CROP_PREVIEW_SIZE,
}) {
  const safeWidth = Math.max(1, Number(imgWidth) || 1);
  const safeHeight = Math.max(1, Number(imgHeight) || 1);
  const safeTarget = Math.max(1, Number(targetSize) || PRODUCT_CROP_OUTPUT_SIZE);
  const safeZoom = Math.min(3, Math.max(1, Number(zoom) || 1));
  const scaleRatio = safeTarget / Math.max(1, Number(previewSize) || PRODUCT_CROP_PREVIEW_SIZE);

  const scale = Math.max(safeTarget / safeWidth, safeTarget / safeHeight) * safeZoom;
  const drawW = safeWidth * scale;
  const drawH = safeHeight * scale;

  const rawX = (safeTarget - drawW) / 2 + (Number(offsetX) || 0) * scaleRatio;
  const rawY = (safeTarget - drawH) / 2 + (Number(offsetY) || 0) * scaleRatio;

  const minX = Math.min(0, safeTarget - drawW);
  const maxX = Math.max(0, safeTarget - drawW);
  const minY = Math.min(0, safeTarget - drawH);
  const maxY = Math.max(0, safeTarget - drawH);

  return {
    drawW,
    drawH,
    drawX: Math.min(maxX, Math.max(minX, rawX)),
    drawY: Math.min(maxY, Math.max(minY, rawY)),
  };
}
