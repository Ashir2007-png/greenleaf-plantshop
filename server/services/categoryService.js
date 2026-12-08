import Category from "../models/Category.js";
import { catalogSearch, escapeRegex, isObjectId, queryText } from "../utils/catalog.js";
import {
  getCategoryCacheGeneration,
  getInFlightPublicCategories,
  getPublicCategoriesCacheEntry,
  invalidateCategoryCache,
  setInFlightPublicCategories,
  setPublicCategoriesCacheEntry,
} from "./catalogCache.js";
import {
  ImageValidationError,
  isValidCategoryImageValue,
  processCategoryImageUrl,
  uploadCategoryImageData,
} from "./imageService.js";

export { invalidateCategoryCache };

export async function uploadCategoryImage({ image } = {}) {
  return uploadCategoryImageData({ image });
}

export async function getAdminCategories({ page: rawPage, limit: rawLimit, q, status: rawStatus } = {}) {
  try {
    const requestedPage = Math.max(1, parseInt(rawPage, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(rawLimit, 10) || 10));
    const search = queryText(q);
    const status = queryText(rawStatus);

    const filter = {};
    if (search) {
      filter.$or = [
        { name: catalogSearch(search) },
        { description: catalogSearch(search) },
      ];
    }

    if (status === "active") {
      filter.isDeleted = false;
    } else if (status === "deleted") {
      filter.isDeleted = true;
    }

    const hasFilter = Object.keys(filter).length > 0;
    const findPage = (page) => Category.aggregate([
      { $match: filter },
      { $sort: { createdAt: -1, _id: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      {
        $lookup: {
          from: "products",
          localField: "_id",
          foreignField: "category",
          pipeline: [{ $match: { isDeleted: false } }, { $count: "total" }],
          as: "matchingProducts",
        },
      },
      { $set: { productCount: { $ifNull: [{ $first: "$matchingProducts.total" }, 0] } } },
      { $unset: "matchingProducts" },
    ]);
    const [allCategoriesCount, filteredCount, initialCategories] = await Promise.all([
      Category.estimatedDocumentCount(),
      hasFilter ? Category.countDocuments(filter) : Category.countDocuments().hint("_id_"),
      Number.isSafeInteger((requestedPage - 1) * limit) ? findPage(requestedPage) : [],
    ]);

    const total = filteredCount;
    const totalPages = Math.ceil(total / limit) || 1;
    const page = Math.min(requestedPage, totalPages);
    const categories = page === requestedPage || total === 0 ? initialCategories : await findPage(page);

    return {
      status: 200,
      body: {
        categories,
        total,
        allCategoriesCount,
        page,
        totalPages,
        limit,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not fetch categories" } };
  }
}

export async function createCategory({ name, description, image } = {}) {
  try {
    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 60) {
      return {
        status: 400,
        body: { message: "Category name must be between 2 and 60 characters" },
      };
    }

    if (image !== undefined && image !== null && image !== "") {
      if (typeof image !== "string" || !isValidCategoryImageValue(image)) {
        return { status: 400, body: { message: "Enter a valid category image URL or upload an image" } };
      }
    }
    const cleanName = name.trim();

    const existing = await Category.findOne({
      name: new RegExp(`^${escapeRegex(cleanName)}$`, "i"),
    });

    if (existing) {
      return {
        status: 409,
        body: { message: "A category with this name already exists" },
      };
    }

    const finalImage = await processCategoryImageUrl(image);

    const newCategory = await Category.create({
      name: cleanName,
      description: typeof description === "string" ? description.trim() : "",
      image: finalImage,
      isDeleted: false,
    });

    invalidateCategoryCache();
    return {
      status: 201,
      body: {
        message: "Category created successfully",
        category: newCategory,
      },
    };
  } catch (error) {
    if (error.code === 11000) {
      return { status: 409, body: { message: "A category with this name already exists" } };
    }
    return {
      status: error instanceof ImageValidationError ? error.status : 500,
      body: { message: error?.message || "Could not create category" },
    };
  }
}

export async function updateCategory({ id, name, description, image } = {}) {
  try {
    if (!isObjectId(id)) return { status: 400, body: { message: "Invalid category ID" } };

    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 60) {
      return {
        status: 400,
        body: { message: "Category name must be between 2 and 60 characters" },
      };
    }

    if (image !== undefined && image !== null && image !== "") {
      if (typeof image !== "string" || !isValidCategoryImageValue(image)) {
        return { status: 400, body: { message: "Enter a valid category image URL or upload an image" } };
      }
    }
    const cleanName = name.trim();

    const existing = await Category.findOne({
      _id: { $ne: id },
      name: new RegExp(`^${escapeRegex(cleanName)}$`, "i"),
    });

    if (existing) {
      return {
        status: 409,
        body: { message: "Another category with this name already exists" },
      };
    }

    const updateData = { name: cleanName };
    if (typeof description === "string") {
      updateData.description = description.trim();
    }
    if (typeof image === "string") {
      updateData.image = await processCategoryImageUrl(image);
    }

    const updated = await Category.findByIdAndUpdate(
      id,
      { $set: updateData },
      { returnDocument: "after", runValidators: true }
    );

    if (!updated) {
      return { status: 404, body: { message: "Category not found" } };
    }

    invalidateCategoryCache();
    return {
      status: 200,
      body: {
        message: "Category updated successfully",
        category: updated,
      },
    };
  } catch (error) {
    return {
      status: error instanceof ImageValidationError ? error.status : 500,
      body: { message: error?.message || "Could not update category" },
    };
  }
}

export async function softDeleteCategory({ id } = {}) {
  try {
    if (!isObjectId(id)) return { status: 400, body: { message: "Invalid category ID" } };

    const category = await Category.findByIdAndUpdate(
      id,
      { $set: { isDeleted: true } },
      { returnDocument: "after" }
    );

    if (!category) {
      return { status: 404, body: { message: "Category not found" } };
    }

    invalidateCategoryCache();
    return {
      status: 200,
      body: {
        message: "Category soft-deleted successfully",
        category,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not delete category" } };
  }
}

export async function restoreCategory({ id } = {}) {
  try {
    if (!isObjectId(id)) return { status: 400, body: { message: "Invalid category ID" } };

    const category = await Category.findByIdAndUpdate(
      id,
      { $set: { isDeleted: false } },
      { returnDocument: "after" }
    );

    if (!category) {
      return { status: 404, body: { message: "Category not found" } };
    }

    invalidateCategoryCache();
    return {
      status: 200,
      body: {
        message: "Category restored successfully",
        category,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not restore category" } };
  }
}

async function loadPublicCategoriesPayload() {
  const generation = getCategoryCacheGeneration();
  const existingInFlight = getInFlightPublicCategories();
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    const categories = await Category.find({ isDeleted: false })
      .select("_id name description image isDeleted")
      .sort({ name: 1 })
      .lean();
    const payload = { categories };
    setPublicCategoriesCacheEntry(payload, generation);
    return payload;
  })();

  setInFlightPublicCategories(promise);
  try {
    return await promise;
  } finally {
    if (getInFlightPublicCategories() === promise) {
      setInFlightPublicCategories(null);
    }
  }
}

export async function warmCategoryCache() {
  try {
    await loadPublicCategoriesPayload();
  } catch {}
}

export async function getPublicCategories() {
  try {
    const cached = getPublicCategoriesCacheEntry();
    if (cached) {
      return {
        status: 200,
        headers: {
          "Cache-Control": "public, max-age=30, stale-while-revalidate=120",
          "X-Cache": "HIT",
        },
        body: cached,
      };
    }

    const payload = await loadPublicCategoriesPayload();
    return {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=30, stale-while-revalidate=120",
        "X-Cache": "MISS",
      },
      body: payload,
    };
  } catch {
    return { status: 500, body: { message: "Could not load categories" } };
  }
}
