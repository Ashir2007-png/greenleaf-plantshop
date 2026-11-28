import Product from "../models/Product.js";
import Category from "../models/Category.js";
import cloudinary from "../config/cloudinary.js";
import { saveBase64ImageLocally } from "../utils/localUpload.js";
import {
  applyOfferToProduct,
  catalogSearch,
  isObjectId,
  isProductVisible,
  numericValue,
  queryText,
  visibleProducts,
} from "../utils/catalog.js";
import {
  getBestActiveOfferForProduct,
  getBestActiveOffersForProducts,
} from "./offerController.js";

let cachedCategoriesData = null;
let cachedCategoriesTime = 0;
const publicProductsCache = new Map();
const publicProductDetailsCache = new Map();
const CATALOG_CACHE_TTL = 30_000;

export function invalidateCatalogCache() {
  cachedCategoriesData = null;
  cachedCategoriesTime = 0;
  publicProductsCache.clear();
  publicProductDetailsCache.clear();
}

async function getCachedCategoryData(visibleFilter) {
  const now = Date.now();
  if (cachedCategoriesData && now - cachedCategoriesTime < 30_000) {
    return cachedCategoriesData;
  }

  const activeCategories = await Category.find({ isDeleted: { $ne: true } })
    .select("_id name description image")
    .sort({ name: 1 })
    .lean();

  const categoryIds = activeCategories.map((entry) => entry._id);
  const activeVisibleFilter = { ...visibleFilter, category: { $in: categoryIds } };

  const counts = await Product.aggregate([
    { $match: activeVisibleFilter },
    { $group: { _id: "$category", count: { $sum: 1 } } },
  ]);

  const countMap = new Map(counts.map((entry) => [String(entry._id), entry.count]));
  const categoryMap = new Map(activeCategories.map((entry) => [String(entry._id), entry]));
  const availableCategories = activeCategories.map((entry) => ({
    ...entry,
    count: countMap.get(String(entry._id)) || 0,
  }));

  cachedCategoriesData = { activeCategories, categoryIds, categoryMap, availableCategories };
  cachedCategoriesTime = now;
  return cachedCategoriesData;
}

export async function getAdminProducts(req, res) {
  try {
    const requestedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const search = queryText(req.query.q);
    const category = queryText(req.query.category);
    const status = queryText(req.query.status);

    const filter = {};

    if (search) {
      filter.$or = [
        { name: catalogSearch(search) },
        { description: catalogSearch(search) },
      ];
    }

    if (category) {
      if (!isObjectId(category)) return res.status(400).json({ message: "Invalid category" });
      filter.category = category;
    }

    if (status === "published") {
      filter.isPublished = true;
      filter.isDeleted = false;
    } else if (status === "unpublished") {
      filter.isPublished = false;
      filter.isDeleted = false;
    } else if (status === "deleted") {
      filter.isDeleted = true;
    } else if (status === "low_stock") {
      filter.isDeleted = false;
      filter.stock = { $gt: 0, $lte: 5 };
    } else if (status === "out_of_stock") {
      filter.isDeleted = false;
      filter.stock = 0;
    }

    const [total, allProductsCount] = await Promise.all([
      Product.countDocuments(filter),
      Product.countDocuments({}),
    ]);
    const totalPages = Math.ceil(total / limit) || 1;
    const page = Math.min(requestedPage, totalPages);
    const skip = (page - 1) * limit;

    const products = await Product.find(filter)
      .populate("category", "name isDeleted")
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    return res.json({
      products,
      total,
      allProductsCount,
      page,
      totalPages,
      limit,
    });
  } catch {
    return res.status(500).json({ message: "Could not fetch products" });
  }
}

const imageDataPattern = /^data:image\/(jpeg|jpg|png|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const MAX_PRODUCT_IMAGES = 12;

function isImageData(value) {
  if (typeof value !== "string" || value.length > 12_000_000) return false;
  return imageDataPattern.test(value);
}

function isProductImage(value) {
  return typeof value === "string" && (
    /^https?:\/\/[^\s]+$/i.test(value) ||
    /^\/catalog\/products\/[a-z0-9-]+\.jpg$/.test(value) ||
    /^\/uploads\/[^\s]+$/.test(value) ||
    value.startsWith("data:image/")
  );
}

async function processProductImage(image) {
  if (typeof image !== "string") return null;
  if (!image.startsWith("data:image/")) return image;

  const hasCloudinary =
    Boolean(process.env.CLOUDINARY_CLOUD_NAME) &&
    Boolean(process.env.CLOUDINARY_API_KEY) &&
    Boolean(process.env.CLOUDINARY_API_SECRET);

  if (hasCloudinary) {
    try {
      const result = await cloudinary.uploader.upload(image, {
        folder: "greenleaf_products",
        resource_type: "image",
        transformation: [
          { width: 1000, height: 1000, crop: "limit" },
          { quality: "auto", fetch_format: "auto" },
        ],
      });
      if (result?.secure_url) {
        return result.secure_url;
      }
    } catch (err) {
      console.error("Cloudinary product upload failed:", err?.message || err);
    }
  }

  const localUrl = await saveBase64ImageLocally(image, "products");
  return localUrl || null;
}

async function applyProductFields(product, input, creating) {
  const { name, description, category, price, discountPrice, stock, images, highlights, isPublished, isBlocked } = input;

  if (creating || name !== undefined) {
    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 120) {
      return "Product name must be between 2 and 120 characters";
    }
    product.name = name.trim();
  }

  if (creating || description !== undefined) {
    if (typeof description !== "string" || description.trim().length < 5) {
      return "Product description must be at least 5 characters long";
    }
    product.description = description.trim();
  }

  if (creating || category !== undefined) {
    if (!isObjectId(category) || !await Category.exists({ _id: category, isDeleted: { $ne: true } })) {
      return "Select an active category";
    }
    product.category = category;
  }

  if (creating || price !== undefined) {
    const amount = numericValue(price);
    if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100))) {
      return "Enter a valid non-negative price";
    }
    product.price = Math.round(amount * 100) / 100;
  }

  if (discountPrice !== undefined) {
    const amount = discountPrice === "" || discountPrice === null ? 0 : numericValue(discountPrice);
    if (!Number.isFinite(amount) || amount < 0 || amount > product.price) {
      return "Discount price must be between zero and the regular price";
    }
    product.discountPrice = Math.round(amount * 100) / 100;
  }
  if (product.discountPrice > product.price) {
    return "Update the discount price so it does not exceed the regular price";
  }

  if (creating || stock !== undefined) {
    const amount = numericValue(stock);
    if (!Number.isSafeInteger(amount) || amount < 0) {
      return "Stock quantity must be a non-negative whole number";
    }
    product.stock = amount;
  }

  if (creating || images !== undefined) {
    if (!Array.isArray(images) || !images.length || images.length > MAX_PRODUCT_IMAGES || !images.every(isProductImage)) {
      return `Provide between 1 and ${MAX_PRODUCT_IMAGES} valid product images`;
    }
    const processedList = await Promise.all(images.map((img) => processProductImage(img)));
    const processedImages = processedList.filter(Boolean);
    if (!processedImages.length) {
      return "Could not process product images";
    }
    product.images = processedImages;
  }

  if (highlights !== undefined) {
    if (!Array.isArray(highlights) || highlights.some((highlight) => typeof highlight !== "string")) {
      return "Highlights must be a list of text values";
    }
    product.highlights = highlights.map((highlight) => highlight.trim()).filter(Boolean);
  }

  if (isPublished !== undefined) {
    if (typeof isPublished !== "boolean") return "Publication status must be true or false";
    product.isPublished = isPublished;
  }

  if (isBlocked !== undefined) {
    if (typeof isBlocked !== "boolean") return "Blocked status must be true or false";
    product.isBlocked = isBlocked;
  }
}

export async function createProduct(req, res) {
  try {
    const product = new Product();
    const message = await applyProductFields(product, req.body ?? {}, true);
    if (message) return res.status(400).json({ message });
    await product.save();
    await product.populate("category", "name");
    invalidateCatalogCache();
    return res.status(201).json({ message: "Product created successfully", product });
  } catch {
    return res.status(500).json({ message: "Could not create product" });
  }
}

export async function updateProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid product ID" });
    const product = await Product.findById(id);
    if (!product) return res.status(404).json({ message: "Product not found" });

    const message = await applyProductFields(product, req.body ?? {}, false);
    if (message) return res.status(400).json({ message });
    await product.save();
    await product.populate("category", "name");
    invalidateCatalogCache();
    return res.json({ message: "Product updated successfully", product });
  } catch (error) {
    if (error.name === "VersionError") {
      return res.status(409).json({ message: "This product changed. Refresh and try again." });
    }
    return res.status(500).json({ message: "Could not update product" });
  }
}

export async function softDeleteProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid product ID" });

    const product = await Product.findByIdAndUpdate(
      id,
      { $set: { isDeleted: true } },
      { returnDocument: "after" }
    );

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    invalidateCatalogCache();
    return res.json({
      message: "Product soft-deleted successfully",
      product,
    });
  } catch {
    return res.status(500).json({ message: "Could not delete product" });
  }
}

export async function restoreProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid product ID" });

    const product = await Product.findByIdAndUpdate(
      id,
      { $set: { isDeleted: false } },
      { returnDocument: "after" }
    );

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    invalidateCatalogCache();
    return res.json({
      message: "Product restored successfully",
      product,
    });
  } catch {
    return res.status(500).json({ message: "Could not restore product" });
  }
}

export async function updateProductStock(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid product ID" });

    const amount = numericValue(req.body?.stock);
    if (!Number.isSafeInteger(amount) || amount < 0) {
      return res.status(400).json({ message: "Stock quantity must be a non-negative whole number" });
    }

    const product = await Product.findOneAndUpdate(
      { _id: id, isDeleted: { $ne: true } },
      { $set: { stock: amount }, $inc: { __v: 1 } },
      { returnDocument: "after" }
    ).populate("category", "name");

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    invalidateCatalogCache();
    return res.json({
      message: `Stock updated to ${product.stock} unit(s)`,
      product,
    });
  } catch {
    return res.status(500).json({ message: "Could not update product stock" });
  }
}

export async function togglePublishProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid product ID" });

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    if (product.isDeleted) {
      return res.status(409).json({ message: "Restore the product before changing publication" });
    }
    if (!product.isPublished && !await Category.exists({ _id: product.category, isDeleted: { $ne: true } })) {
      return res.status(400).json({ message: "Select an active category before publishing" });
    }
    product.isPublished = !product.isPublished;
    await product.save();

    invalidateCatalogCache();
    return res.json({
      message: product.isPublished ? "Product published" : "Product unpublished",
      product,
    });
  } catch (error) {
    if (error.name === "VersionError") {
      return res.status(409).json({ message: "This product changed. Refresh and try again." });
    }
    return res.status(500).json({ message: "Could not toggle publication status" });
  }
}

export async function uploadProductImage(req, res) {
  try {
    const { image, images } = req.body ?? {};

    const itemsToUpload = Array.isArray(images) ? images : image ? [image] : [];
    if (!itemsToUpload.length) {
      return res.status(400).json({ message: "No image data provided" });
    }

    for (const item of itemsToUpload) {
      if (typeof item !== "string" || (!item.startsWith("data:image/") && !/^https?:\/\/[^\s]+$/i.test(item))) {
        return res.status(400).json({ message: "Provide valid image data (JPEG, PNG, WebP) under 10 MB" });
      }
    }

    const uploadedUrls = (
      await Promise.all(itemsToUpload.map((item) => processProductImage(item)))
    ).filter(Boolean);

    if (!uploadedUrls.length) {
      return res.status(500).json({ message: "Could not upload images" });
    }

    if (Array.isArray(images)) {
      return res.json({ urls: uploadedUrls });
    }

    return res.json({ url: uploadedUrls[0], urls: uploadedUrls });
  } catch {
    return res.status(500).json({ message: "Could not upload image" });
  }
}

export async function getPublicProducts(req, res) {
  try {
    const requestedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 12));
    const search = queryText(req.query.q ?? req.query.search);
    const category = queryText(req.query.category);
    const minPrice = numericValue(req.query.minPrice);
    const maxPrice = numericValue(req.query.maxPrice);
    const sort = queryText(req.query.sort ?? req.query.sortBy);

    if (category && !isObjectId(category)) {
      return res.status(400).json({ message: "Invalid category" });
    }

    const bounds = [req.query.minPrice, req.query.maxPrice];
    if (bounds.some((value) => value !== undefined &&
      (!Number.isFinite(numericValue(value)) || numericValue(value) < 0)) || minPrice > maxPrice) {
      return res.status(400).json({ message: "Enter a valid price range" });
    }

    const cacheKey = `${requestedPage}:${limit}:${search}:${category}:${Number.isFinite(minPrice) ? minPrice : ""}:${Number.isFinite(maxPrice) ? maxPrice : ""}:${sort}`;
    const now = Date.now();
    const cached = publicProductsCache.get(cacheKey);
    if (cached && now - cached.time < CATALOG_CACHE_TTL) {
      res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
      res.set("X-Cache", "HIT");
      return res.json(cached.data);
    }

    const { categoryIds, categoryMap, availableCategories } =
      await getCachedCategoryData(visibleProducts);

    const filter = { ...visibleProducts, category: { $in: categoryIds } };

    if (category) {
      filter.category = { $in: categoryIds.filter((id) => String(id) === category.toLowerCase()) };
    }

    if (search) {
      const pattern = catalogSearch(search);
      filter.$or = [{ name: pattern }, { description: pattern }];
    }

    const priceSort = ["price-low", "price_asc", "price-high", "price_desc"].includes(sort);
    let sortOptions = { createdAt: -1, _id: -1 };
    if (priceSort) {
      sortOptions = { effectivePrice: ["price-low", "price_asc"].includes(sort) ? 1 : -1, ...sortOptions };
    } else if (["name-asc", "name_asc", "name-desc", "name_desc"].includes(sort)) {
      sortOptions = { name: ["name-asc", "name_asc"].includes(sort) ? 1 : -1, ...sortOptions };
    }

    const nowDate = new Date();
    const pipeline = [
      { $match: filter },
      {
        $lookup: {
          from: "offers",
          let: { prodId: "$_id", catId: "$category" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$isActive", true] },
                    { $eq: ["$isDeleted", false] },
                    { $lte: ["$startDate", nowDate] },
                    { $gte: ["$endDate", nowDate] },
                    {
                      $or: [
                        { $and: [{ $eq: ["$offerType", "product"] }, { $eq: ["$product", "$$prodId"] }] },
                        { $and: [{ $eq: ["$offerType", "category"] }, { $eq: ["$category", "$$catId"] }] },
                      ],
                    },
                  ],
                },
              },
            },
            { $sort: { discountPercentage: -1 } },
            { $limit: 1 },
          ],
          as: "matchedOffer",
        },
      },
      {
        $set: {
          baseEffectivePrice: {
            $cond: [
              { $and: [{ $gt: ["$discountPrice", 0] }, { $lt: ["$discountPrice", "$price"] }] },
              "$discountPrice",
              "$price",
            ],
          },
          offerDiscountPct: {
            $ifNull: [{ $arrayElemAt: ["$matchedOffer.discountPercentage", 0] }, 0],
          },
        },
      },
      {
        $set: {
          offerPrice: {
            $round: [
              {
                $multiply: [
                  "$price",
                  { $subtract: [1, { $divide: ["$offerDiscountPct", 100] }] },
                ],
              },
              0,
            ],
          },
        },
      },
      {
        $set: {
          effectivePrice: {
            $cond: [
              { $gt: ["$offerDiscountPct", 0] },
              { $min: ["$baseEffectivePrice", "$offerPrice"] },
              "$baseEffectivePrice",
            ],
          },
        },
      },
    ];

    const priceRange = {};
    if (Number.isFinite(minPrice)) priceRange.$gte = minPrice;
    if (Number.isFinite(maxPrice)) priceRange.$lte = maxPrice;
    if (Object.keys(priceRange).length) pipeline.push({ $match: { effectivePrice: priceRange } });

    const facetStages = {
      total: [{ $count: "count" }],
      products: [
        { $sort: sortOptions },
        { $skip: (requestedPage - 1) * limit },
        { $limit: limit },
        { $set: { images: { $slice: [{ $ifNull: ["$images", []] }, 4] } } },
      ],
    };

    let aggQuery = Product.aggregate([...pipeline, { $facet: facetStages }]);
    if (["name-asc", "name_asc", "name-desc", "name_desc"].includes(sort)) {
      aggQuery = aggQuery.collation({ locale: "en", strength: 2 });
    }

    const [aggResult] = await aggQuery;
    const total = aggResult?.total?.[0]?.count || 0;
    const results = aggResult?.products || [];

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, totalPages);

    const categoryMapped = results.map((product) => ({ ...product, category: categoryMap.get(String(product.category)) }));
    const offerMap = await getBestActiveOffersForProducts(categoryMapped);
    const products = categoryMapped.map((product) => {
      const offer = offerMap.get(String(product._id));
      const { effectivePrice: resolvedPrice, activeOffer } = applyOfferToProduct(product, offer);
      return {
        ...product,
        activeOffer,
        effectivePrice: resolvedPrice,
        discountPrice: resolvedPrice < product.price ? resolvedPrice : product.discountPrice,
      };
    });

    const responsePayload = { products, total, page, totalPages, limit, availableCategories };
    publicProductsCache.set(cacheKey, { time: now, data: responsePayload });
    if (publicProductsCache.size > 100) {
      const oldest = publicProductsCache.keys().next().value;
      publicProductsCache.delete(oldest);
    }

    res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
    res.set("X-Cache", "MISS");
    return res.json(responsePayload);
  } catch {
    return res.status(500).json({ message: "Could not fetch products" });
  }
}

export async function getPublicProductDetails(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) {
      return res.status(400).json({ message: "Invalid product ID" });
    }

    const now = Date.now();
    const cached = publicProductDetailsCache.get(id);
    if (cached && now - cached.time < 60_000) {
      res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      res.set("X-Cache", "HIT");
      return res.json(cached.data);
    }

    const product = await Product.findOne({ _id: id, ...visibleProducts })
      .populate("category", "name isDeleted")
      .lean();

    if (!isProductVisible(product)) {
      return res.status(404).json({ message: "Product is currently unavailable or does not exist" });
    }

    const offer = await getBestActiveOfferForProduct(product._id, product.category?._id || product.category);
    const { effectivePrice: resolvedPrice, activeOffer } = applyOfferToProduct(product, offer);
    product.activeOffer = activeOffer;
    product.effectivePrice = resolvedPrice;
    if (resolvedPrice < product.price) {
      product.discountPrice = resolvedPrice;
    }

    const relatedProducts = await Product.find({
      ...visibleProducts,
      category: product.category._id,
      _id: { $ne: product._id },
    })
      .populate("category", "name")
      .sort({ createdAt: -1, _id: -1 })
      .limit(4)
      .lean();

    const responsePayload = { product, relatedProducts };
    publicProductDetailsCache.set(id, { time: now, data: responsePayload });
    if (publicProductDetailsCache.size > 200) {
      const oldest = publicProductDetailsCache.keys().next().value;
      publicProductDetailsCache.delete(oldest);
    }

    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.set("X-Cache", "MISS");
    return res.json(responsePayload);
  } catch {
    return res.status(500).json({ message: "Could not load product details" });
  }
}
