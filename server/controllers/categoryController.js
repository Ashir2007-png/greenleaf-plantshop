import * as categoryService from "../services/categoryService.js";

export const { warmCategoryCache, invalidateCategoryCache } = categoryService;

function sendResult(res, result) {
  if (result.headers) {
    Object.entries(result.headers).forEach(([key, val]) => res.set(key, val));
  }
  return res.status(result.status).json(result.body);
}

export async function uploadCategoryImage(req, res) {
  const result = await categoryService.uploadCategoryImage({ image: req.body?.image });
  return sendResult(res, result);
}

export async function getAdminCategories(req, res) {
  const result = await categoryService.getAdminCategories({
    page: req.query?.page,
    limit: req.query?.limit,
    q: req.query?.q,
    status: req.query?.status,
  });
  return sendResult(res, result);
}

export async function createCategory(req, res) {
  const result = await categoryService.createCategory({
    name: req.body?.name,
    description: req.body?.description,
    image: req.body?.image,
  });
  return sendResult(res, result);
}

export async function updateCategory(req, res) {
  const result = await categoryService.updateCategory({
    id: req.params.id,
    name: req.body?.name,
    description: req.body?.description,
    image: req.body?.image,
  });
  return sendResult(res, result);
}

export async function softDeleteCategory(req, res) {
  const result = await categoryService.softDeleteCategory({ id: req.params.id });
  return sendResult(res, result);
}

export async function restoreCategory(req, res) {
  const result = await categoryService.restoreCategory({ id: req.params.id });
  return sendResult(res, result);
}

export async function getPublicCategories(_req, res) {
  const result = await categoryService.getPublicCategories();
  return sendResult(res, result);
}
