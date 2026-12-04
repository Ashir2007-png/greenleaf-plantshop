import Category from "../models/Category.js";
import Product from "../models/Product.js";
import { isCloudinaryConfigured, uploadImageToCloudinary } from "../config/cloudinary.js";
import { isCloudinaryUrl, resolveLegacyImageToCloudinary } from "../utils/cloudinaryManifest.js";
import { catalogSearch, escapeRegex, isObjectId, queryText } from "../utils/catalog.js";
import { invalidateCatalogCache } from "./productController.js";

let publicCategoriesCache = null;
let publicCategoriesCacheTime = 0;
let inFlightPublicCategories = null;
let categoryCacheGeneration = 0;

export function invalidateCategoryCache() {
  categoryCacheGeneration += 1;
  publicCategoriesCache = null;
  publicCategoriesCacheTime = 0;
  inFlightPublicCategories = null;
  invalidateCatalogCache();
}

const categoryImageDataPattern = /^data:image\/(jpeg|jpg|png|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

function isCategoryImageData(value) {
  if (typeof value !== "string" || value.length > 12_000_000) return false;
  return categoryImageDataPattern.test(value);
}

function isValidCategoryImageUrl(url) {
  if (typeof url !== "string") return false;
  const clean = url.trim();
  if (!clean) return true;
  return (
    /^https?:\/\/[^\s]+$/i.test(clean) ||
    Boolean(resolveLegacyImageToCloudinary(clean)) ||
    isCategoryImageData(clean)
  );
}

async function processCategoryImageUrl(image) {
  if (!image || typeof image !== "string") return "";
  const trimmed = image.trim();
  if (!trimmed) return "";

  const mapped = resolveLegacyImageToCloudinary(trimmed);
  if (mapped) return mapped;

  if (isCloudinaryUrl(trimmed)) return trimmed;

  if (!isCategoryImageData(trimmed) && !/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    throw new Error("Provide a valid category image URL or uploaded image");
  }

  if (!isCloudinaryConfigured()) {
    throw new Error("Cloudinary is not configured");
  }

  const uploadRes = await uploadImageToCloudinary(trimmed, {
    folder: "greenleaf_categories",
    transformation: [
      { width: 1200, height: 800, crop: "limit" },
      { quality: "auto", fetch_format: "auto" },
    ],
  });
  if (!uploadRes?.secure_url) {
    throw new Error("Could not upload category image to Cloudinary");
  }
  return uploadRes.secure_url;
}

export async function uploadCategoryImage(req, res) {
  try {
    const { image } = req.body ?? {};
    const trimmed = typeof image === "string" ? image.trim() : "";

    if (
      !trimmed ||
      (!isCategoryImageData(trimmed) &&
        !/^https?:\/\/[^\s]+$/i.test(trimmed) &&
        !resolveLegacyImageToCloudinary(trimmed))
    ) {
      return res.status(400).json({ message: "Upload a valid image file or URL" });
    }

    const uploadedUrl = await processCategoryImageUrl(trimmed);
    if (!uploadedUrl || uploadedUrl.startsWith("data:image/")) {
      return res.status(500).json({ message: "Could not upload category image to Cloudinary" });
    }

    return res.json({ url: uploadedUrl });
  } catch (err) {
    return res.status(500).json({ message: err?.message || "Could not upload category image to Cloudinary" });
  }
}

export async function getAdminCategories(req, res) {
  try {
    const requestedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const search = queryText(req.query.q);
    const status = queryText(req.query.status);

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

    const [total, allCategoriesCount, initialCategories] = await Promise.all([
      Category.countDocuments(filter),
      Category.countDocuments({}),
      requestedPage === 1
        ? Category.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .limit(limit)
            .lean()
        : Promise.resolve(null),
    ]);
    const totalPages = Math.ceil(total / limit) || 1;
    const page = Math.min(requestedPage, totalPages);
    const skip = (page - 1) * limit;

    const categories =
      initialCategories !== null && page === 1
        ? initialCategories
        : await Category.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean();

    const categoryIds = categories.map((c) => c._id);
    const counts = await Product.aggregate([
      { $match: { category: { $in: categoryIds }, isDeleted: false } },
      { $group: { _id: "$category", count: { $sum: 1 } } },
    ]);

    const countMap = {};
    for (const item of counts) {
      countMap[String(item._id)] = item.count;
    }

    const categoriesWithCount = categories.map((cat) => ({
      ...cat,
      productCount: countMap[String(cat._id)] || 0,
    }));

    return res.json({
      categories: categoriesWithCount,
      total,
      allCategoriesCount,
      page,
      totalPages,
      limit,
    });
  } catch {
    return res.status(500).json({ message: "Could not fetch categories" });
  }
}

export async function createCategory(req, res) {
  try {
    const { name, description, image } = req.body ?? {};

    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 60) {
      return res.status(400).json({
        message: "Category name must be between 2 and 60 characters",
      });
    }

    if (image !== undefined && image !== null && image !== "") {
      if (typeof image !== "string" || !isValidCategoryImageUrl(image)) {
        return res.status(400).json({ message: "Enter a valid category image URL or upload an image" });
      }
    }
    const cleanName = name.trim();

    const existing = await Category.findOne({
      name: new RegExp(`^${escapeRegex(cleanName)}$`, "i"),
    });

    if (existing) {
      return res.status(409).json({
        message: "A category with this name already exists",
      });
    }

    const finalImage = await processCategoryImageUrl(image);

    const newCategory = await Category.create({
      name: cleanName,
      description: typeof description === "string" ? description.trim() : "",
      image: finalImage,
      isDeleted: false,
    });

    invalidateCategoryCache();
    return res.status(201).json({
      message: "Category created successfully",
      category: newCategory,
    });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "A category with this name already exists" });
    return res.status(500).json({ message: error?.message || "Could not create category" });
  }
}

export async function updateCategory(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid category ID" });
    const { name, description, image } = req.body ?? {};

    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 60) {
      return res.status(400).json({
        message: "Category name must be between 2 and 60 characters",
      });
    }

    if (image !== undefined && image !== null && image !== "") {
      if (typeof image !== "string" || !isValidCategoryImageUrl(image)) {
        return res.status(400).json({ message: "Enter a valid category image URL or upload an image" });
      }
    }
    const cleanName = name.trim();

    const existing = await Category.findOne({
      _id: { $ne: id },
      name: new RegExp(`^${escapeRegex(cleanName)}$`, "i"),
    });

    if (existing) {
      return res.status(409).json({
        message: "Another category with this name already exists",
      });
    }

    const updateData = {
      name: cleanName,
    };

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
      return res.status(404).json({ message: "Category not found" });
    }

    invalidateCategoryCache();
    return res.json({
      message: "Category updated successfully",
      category: updated,
    });
  } catch (error) {
    return res.status(500).json({ message: error?.message || "Could not update category" });
  }
}

export async function softDeleteCategory(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid category ID" });

    const category = await Category.findByIdAndUpdate(
      id,
      { $set: { isDeleted: true } },
      { returnDocument: "after" }
    );

    if (!category) {
      return res.status(404).json({ message: "Category not found" });
    }

    invalidateCategoryCache();
    return res.json({
      message: "Category soft-deleted successfully",
      category,
    });
  } catch {
    return res.status(500).json({ message: "Could not delete category" });
  }
}

export async function restoreCategory(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid category ID" });

    const category = await Category.findByIdAndUpdate(
      id,
      { $set: { isDeleted: false } },
      { returnDocument: "after" }
    );

    if (!category) {
      return res.status(404).json({ message: "Category not found" });
    }

    invalidateCategoryCache();
    return res.json({
      message: "Category restored successfully",
      category,
    });
  } catch {
    return res.status(500).json({ message: "Could not restore category" });
  }
}

async function loadPublicCategoriesPayload() {
  const generation = categoryCacheGeneration;
  if (inFlightPublicCategories) {
    return inFlightPublicCategories;
  }

  const promise = (async () => {
    const categories = await Category.find({ isDeleted: false })
      .select("_id name description image isDeleted")
      .sort({ name: 1 })
      .lean();
    const payload = { categories };
    if (generation === categoryCacheGeneration) {
      publicCategoriesCache = payload;
      publicCategoriesCacheTime = Date.now();
    }
    return payload;
  })();

  inFlightPublicCategories = promise;
  try {
    return await promise;
  } finally {
    if (inFlightPublicCategories === promise) {
      inFlightPublicCategories = null;
    }
  }
}

export async function warmCategoryCache() {
  try {
    await loadPublicCategoriesPayload();
  } catch {}
}

export async function getPublicCategories(req, res) {
  try {
    const now = Date.now();
    if (publicCategoriesCache && now - publicCategoriesCacheTime < 60_000) {
      res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      res.set("X-Cache", "HIT");
      return res.json(publicCategoriesCache);
    }

    const payload = await loadPublicCategoriesPayload();

    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.set("X-Cache", "MISS");
    return res.json(payload);
  } catch {
    return res.status(500).json({ message: "Could not load categories" });
  }
}