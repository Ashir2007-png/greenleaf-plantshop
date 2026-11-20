import Category from "../models/Category.js";
import Product from "../models/Product.js";
import { catalogSearch, escapeRegex, isObjectId, queryText } from "../utils/catalog.js";
import { invalidateCatalogCache } from "./productController.js";

let publicCategoriesCache = null;
let publicCategoriesCacheTime = 0;

export function invalidateCategoryCache() {
  publicCategoriesCache = null;
  publicCategoriesCacheTime = 0;
  invalidateCatalogCache();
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

    const total = await Category.countDocuments(filter);
    const totalPages = Math.ceil(total / limit) || 1;
    const page = Math.min(requestedPage, totalPages);
    const skip = (page - 1) * limit;

    const categories = await Category.find(filter)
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

    if (image !== undefined && (typeof image !== "string" || (image.trim() && !/^https?:\/\/[^\s]+$/i.test(image.trim()) && !/^\/catalog\/categories\/[a-z0-9-]+\.jpg$/.test(image.trim())))) {
      return res.status(400).json({ message: "Enter a valid category image URL" });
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

    const newCategory = await Category.create({
      name: cleanName,
      description: typeof description === "string" ? description.trim() : "",
      image: typeof image === "string" ? image.trim() : "",
      isDeleted: false,
    });

    invalidateCategoryCache();
    return res.status(201).json({
      message: "Category created successfully",
      category: newCategory,
    });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "A category with this name already exists" });
    return res.status(500).json({ message: "Could not create category" });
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

    if (image !== undefined && (typeof image !== "string" || (image.trim() && !/^https?:\/\/[^\s]+$/i.test(image.trim()) && !/^\/catalog\/categories\/[a-z0-9-]+\.jpg$/.test(image.trim())))) {
      return res.status(400).json({ message: "Enter a valid category image URL" });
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
      updateData.image = image.trim();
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
  } catch {
    return res.status(500).json({ message: "Could not update category" });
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

export async function getPublicCategories(req, res) {
  try {
    const now = Date.now();
    if (publicCategoriesCache && now - publicCategoriesCacheTime < 60_000) {
      res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      res.set("X-Cache", "HIT");
      return res.json(publicCategoriesCache);
    }

    const categories = await Category.find({ isDeleted: false })
      .sort({ name: 1 })
      .lean();

    const payload = { categories };
    publicCategoriesCache = payload;
    publicCategoriesCacheTime = now;

    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.set("X-Cache", "MISS");
    return res.json(payload);
  } catch {
    return res.status(500).json({ message: "Could not load categories" });
  }
}
