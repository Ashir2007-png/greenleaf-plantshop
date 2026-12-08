import * as productService from "../services/productService.js";

export const { invalidateCatalogCache, warmCatalogCache } = productService;

function sendResult(res, result) {
  if (result.headers) {
    Object.entries(result.headers).forEach(([key, val]) => res.set(key, val));
  }
  return res.status(result.status).json(result.body);
}

export async function getAdminProducts(req, res) {
  const result = await productService.getAdminProducts({
    page: req.query?.page,
    limit: req.query?.limit,
    q: req.query?.q,
    category: req.query?.category,
    status: req.query?.status,
  });
  return sendResult(res, result);
}

export async function createProduct(req, res) {
  const result = await productService.createProduct(req.body ?? {});
  return sendResult(res, result);
}

export async function updateProduct(req, res) {
  const result = await productService.updateProduct({
    ...req.body,
    id: req.params.id,
  });
  return sendResult(res, result);
}

export async function softDeleteProduct(req, res) {
  const result = await productService.softDeleteProduct({ id: req.params.id });
  return sendResult(res, result);
}

export async function restoreProduct(req, res) {
  const result = await productService.restoreProduct({ id: req.params.id });
  return sendResult(res, result);
}

export async function updateProductStock(req, res) {
  const result = await productService.updateProductStock({
    id: req.params.id,
    expectedVersion: req.body?.expectedVersion,
    delta: req.body?.delta,
    stock: req.body?.stock,
  });
  return sendResult(res, result);
}

export async function togglePublishProduct(req, res) {
  const result = await productService.togglePublishProduct({ id: req.params.id });
  return sendResult(res, result);
}

export async function uploadProductImage(req, res) {
  const result = await productService.uploadProductImage({
    image: req.body?.image,
    images: req.body?.images,
    cropped: req.body?.cropped,
    minWidth: req.body?.minWidth,
    minHeight: req.body?.minHeight,
    requireSquare: req.body?.requireSquare,
  });
  return sendResult(res, result);
}

export async function getPublicProducts(req, res) {
  const result = await productService.getPublicProducts(req.query ?? {});
  return sendResult(res, result);
}

export async function getPublicProductDetails(req, res) {
  const result = await productService.getPublicProductDetails({ id: req.params.id });
  return sendResult(res, result);
}
