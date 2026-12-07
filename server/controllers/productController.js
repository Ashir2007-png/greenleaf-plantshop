import Product from "../models/Product.js";
import Category from "../models/Category.js";
import Offer from "../models/Offer.js";
import { isCloudinaryConfigured, uploadImageToCloudinary } from "../config/cloudinary.js";
import { isCloudinaryUrl, resolveLegacyImageToCloudinary } from "../utils/cloudinaryManifest.js";
import { broadcastCatalogChange } from "../utils/catalogEvents.js";
import {
  applyOfferToProduct,
  catalogSearch,
  isObjectId,
  isProductVisible,
  numericValue,
  queryText,
  visibleProducts,
} from "../utils/catalog.js";

let cachedCategoriesData = null;
let cachedCategoriesTime = 0;
let inFlightCategoriesPromise = null;
const publicProductsCache = new Map();
const inFlightProductsCache = new Map();
const publicProductDetailsCache = new Map();
const inFlightProductDetailsCache = new Map();
const CATALOG_CACHE_TTL = 60_000;
let catalogGeneration = 0;

export function invalidateCatalogCache() {
  catalogGeneration += 1;
  cachedCategoriesData = null;
  cachedCategoriesTime = 0;
  inFlightCategoriesPromise = null;
  publicProductsCache.clear();
  inFlightProductsCache.clear();
  publicProductDetailsCache.clear();
  inFlightProductDetailsCache.clear();
  broadcastCatalogChange();
}

async function fetchActiveCatalogOffers(nowDate = new Date()) {
  return Offer.find({
    isActive: true,
    isDeleted: false,
    offerType: { $in: ["product", "category"] },
    startDate: { $lte: nowDate },
    endDate: { $gte: nowDate },
  })
    .select("title offerType discountPercentage product category")
    .sort({ discountPercentage: -1 })
    .lean();
}

function indexCatalogOffers(offers) {
  const productOffers = new Map();
  const categoryOffers = new Map();
  for (const offer of offers) {
    if (offer.offerType === "product" && offer.product) {
      const pid = String(offer.product);
      if (!productOffers.has(pid)) {
        productOffers.set(pid, offer);
      }
    } else if (offer.offerType === "category" && offer.category) {
      const cid = String(offer.category);
      if (!categoryOffers.has(cid)) {
        categoryOffers.set(cid, offer);
      }
    }
  }
  return { productOffers, categoryOffers };
}

function pickBestIndexedOffer(product, offerIndex) {
  if (!product) return null;
  const prodOffer = product._id ? offerIndex.productOffers.get(String(product._id)) : null;
  const catId = product.category?._id || product.category;
  const catOffer = catId ? offerIndex.categoryOffers.get(String(catId)) : null;
  if (!prodOffer) return catOffer || null;
  if (!catOffer) return prodOffer;
  return prodOffer.discountPercentage >= catOffer.discountPercentage ? prodOffer : catOffer;
}

async function getCachedCategoryData(visibleFilter) {
  const now = Date.now();
  const generation = catalogGeneration;
  if (cachedCategoriesData && now - cachedCategoriesTime < CATALOG_CACHE_TTL) {
    return cachedCategoriesData;
  }

  if (inFlightCategoriesPromise) {
    return inFlightCategoriesPromise;
  }

  const promise = (async () => {
    const [activeCategories, counts] = await Promise.all([
      Category.find({ isDeleted: false })
        .select("_id name description image")
        .sort({ name: 1 })
        .lean(),
      Product.aggregate([
        { $match: visibleFilter },
        { $group: { _id: "$category", count: { $sum: 1 } } },
      ]),
    ]);

    const categoryIds = activeCategories.map((entry) => entry._id);
    const countMap = new Map(counts.map((entry) => [String(entry._id), entry.count]));
    const categoryMap = new Map(activeCategories.map((entry) => [String(entry._id), entry]));
    const availableCategories = activeCategories.map((entry) => ({
      ...entry,
      count: countMap.get(String(entry._id)) || 0,
    }));

    const result = { activeCategories, categoryIds, categoryMap, availableCategories };
    if (generation === catalogGeneration) {
      cachedCategoriesData = result;
      cachedCategoriesTime = Date.now();
    }
    return result;
  })();

  inFlightCategoriesPromise = promise;
  try {
    return await promise;
  } finally {
    if (inFlightCategoriesPromise === promise) {
      inFlightCategoriesPromise = null;
    }
  }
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

    const [total, allProductsCount, initialProducts] = await Promise.all([
      Product.countDocuments(filter),
      Product.countDocuments({}),
      requestedPage === 1
        ? Product.find(filter)
            .select("+costPrice")
            .populate("category", "name isDeleted")
            .sort({ createdAt: -1, _id: -1 })
            .limit(limit)
            .lean()
        : Promise.resolve(null),
    ]);
    const totalPages = Math.ceil(total / limit) || 1;
    const page = Math.min(requestedPage, totalPages);
    const skip = (page - 1) * limit;

    const products =
      initialProducts !== null && page === 1
        ? initialProducts
        : await Product.find(filter)
            .select("+costPrice")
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

const imageDataPattern = /^data:image\/(jpeg|jpg|png|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;
const MAX_PRODUCT_IMAGES = 12;

function isImageData(value) {
  if (typeof value !== "string" || value.length > 12_000_000) return false;
  return imageDataPattern.test(value);
}

function isProductImage(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return (
    /^https?:\/\/[^\s]+$/i.test(trimmed) ||
    Boolean(resolveLegacyImageToCloudinary(trimmed)) ||
    isImageData(trimmed)
  );
}

async function processProductImage(image) {
  if (typeof image !== "string") return null;
  const trimmed = image.trim();
  if (!trimmed) return null;

  const mapped = resolveLegacyImageToCloudinary(trimmed);
  if (mapped) return mapped;

  if (isCloudinaryUrl(trimmed)) return trimmed;

  if (!isImageData(trimmed) && !/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    throw new Error("Provide valid image data or URL");
  }

  if (!isCloudinaryConfigured()) {
    throw new Error("Cloudinary is not configured");
  }

  const result = await uploadImageToCloudinary(trimmed, {
    folder: "greenleaf_products",
    transformation: [
      { width: 1000, height: 1000, crop: "limit" },
      { quality: "auto", fetch_format: "auto" },
    ],
  });
  if (!result?.secure_url) {
    throw new Error("Could not upload product image to Cloudinary");
  }
  return result.secure_url;
}

async function applyProductFields(product, input, creating) {
  const { name, description, category, price, discountPrice, costPrice, stock, images, highlights, isPublished, isBlocked } = input;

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

  if (costPrice !== undefined) {
    const amount = costPrice === null || costPrice === "" ? null : numericValue(costPrice);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100)))) {
      return "Enter a valid non-negative product cost";
    }
    product.costPrice = amount === null ? null : Math.round(amount * 100) / 100;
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
  } catch (error) {
    return res.status(500).json({ message: error?.message || "Could not create product" });
  }
}

export async function updateProduct(req, res) {
  try {
    const { id } = req.params;
    if (!isObjectId(id)) return res.status(400).json({ message: "Invalid product ID" });
    const product = await Product.findById(id).select("+costPrice");
    if (!product) return res.status(404).json({ message: "Product not found" });

    if (
      req.body?.stock !== undefined &&
      req.body?.expectedVersion !== undefined &&
      Number(req.body.expectedVersion) !== product.__v
    ) {
      return res.status(409).json({
        message: "This product's stock changed due to recent orders. Refresh and try again.",
      });
    }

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
    return res.status(500).json({ message: error?.message || "Could not update product" });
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

    const rawExpectedVersion = req.body?.expectedVersion;
    const isBlankExpectedVersion =
      rawExpectedVersion === undefined ||
      rawExpectedVersion === null ||
      (typeof rawExpectedVersion === "string" && rawExpectedVersion.trim() === "");
    const isValidVersionInputType =
      typeof rawExpectedVersion === "number" || typeof rawExpectedVersion === "string";
    const expectedVersion = !isBlankExpectedVersion && isValidVersionInputType
      ? Number(rawExpectedVersion)
      : undefined;
    if (!isBlankExpectedVersion && (!isValidVersionInputType || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0)) {
      return res.status(400).json({ message: "Invalid expected product version" });
    }
    const hasExpectedVersion = !isBlankExpectedVersion;

    const hasDelta = req.body?.delta !== undefined && req.body?.delta !== null;
    let product;

    if (hasDelta) {
      if (!hasExpectedVersion) {
        return res.status(400).json({
          message: "Expected product version (expectedVersion) is required for stock adjustments",
        });
      }
      const delta = numericValue(req.body.delta);
      if (!Number.isSafeInteger(delta)) {
        return res.status(400).json({ message: "Stock adjustment must be a whole number" });
      }
      const filter = {
        _id: id,
        isDeleted: { $ne: true },
        ...(delta < 0 ? { stock: { $gte: Math.abs(delta) } } : {}),
        ...(hasExpectedVersion ? { __v: expectedVersion } : {}),
      };
      product = await Product.findOneAndUpdate(
        filter,
        { $inc: { stock: delta, __v: 1 } },
        { returnDocument: "after" }
      ).populate("category", "name");

      if (!product) {
        const existing = await Product.findOne({ _id: id, isDeleted: { $ne: true } }).lean();
        if (!existing) {
          return res.status(404).json({ message: "Product not found" });
        }
        if (hasExpectedVersion && existing.__v !== expectedVersion) {
          return res.status(409).json({
            message: "Product stock changed concurrently (e.g., a recent order). Refresh and try again.",
          });
        }
        return res.status(400).json({ message: "Stock cannot become negative" });
      }
    } else {
      const amount = numericValue(req.body?.stock);
      if (!Number.isSafeInteger(amount) || amount < 0) {
        return res.status(400).json({ message: "Stock quantity must be a non-negative whole number" });
      }

      const filter = {
        _id: id,
        isDeleted: { $ne: true },
        ...(hasExpectedVersion ? { __v: expectedVersion } : {}),
      };

      product = await Product.findOneAndUpdate(
        filter,
        { $set: { stock: amount }, $inc: { __v: 1 } },
        { returnDocument: "after" }
      ).populate("category", "name");

      if (!product) {
        if (hasExpectedVersion && await Product.exists({ _id: id, isDeleted: { $ne: true } })) {
          return res.status(409).json({
            message: "Product stock changed concurrently (e.g., a recent order). Refresh and try again.",
          });
        }
        return res.status(404).json({ message: "Product not found" });
      }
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
      if (!isProductImage(item)) {
        return res.status(400).json({ message: "Provide valid image data (JPEG, PNG, WebP) under 10 MB or a valid image URL" });
      }
    }

    const uploadedUrls = (
      await Promise.all(itemsToUpload.map((item) => processProductImage(item)))
    ).filter(Boolean);

    if (!uploadedUrls.length) {
      return res.status(500).json({ message: "Could not upload images to Cloudinary" });
    }

    if (Array.isArray(images)) {
      return res.json({ urls: uploadedUrls });
    }

    return res.json({ url: uploadedUrls[0], urls: uploadedUrls });
  } catch (err) {
    return res.status(500).json({ message: err?.message || "Could not upload image to Cloudinary" });
  }
}

function buildSwitchExpression(fieldPath, entries, idField) {
  if (!entries.length) return 0;
  return {
    $switch: {
      branches: entries.map((entry) => ({
        case: { $eq: [fieldPath, entry[idField]] },
        then: entry.discountPercentage,
      })),
      default: 0,
    },
  };
}

async function computePublicProductsPayload({ requestedPage, limit, search, category, minPrice, maxPrice, sort }) {
  const nowDate = new Date();
  const [categoryData, activeOffers] = await Promise.all([
    getCachedCategoryData(visibleProducts),
    fetchActiveCatalogOffers(nowDate),
  ]);

  const { categoryIds, categoryMap, availableCategories } = categoryData;
  const offerIndex = indexCatalogOffers(activeOffers);

  let matchedCategoryId = null;
  if (category) {
    matchedCategoryId = categoryIds.find((id) => String(id) === category.toLowerCase()) || null;
    if (!matchedCategoryId) {
      return { products: [], total: 0, page: 1, totalPages: 1, limit, availableCategories };
    }
  } else if (!categoryIds.length) {
    return { products: [], total: 0, page: 1, totalPages: 1, limit, availableCategories };
  }

  const filter = {
    ...visibleProducts,
    category: matchedCategoryId ? matchedCategoryId : { $in: categoryIds },
  };

  if (search) {
    const pattern = catalogSearch(search);
    filter.$or = [{ name: pattern }, { description: pattern }];
  }

  const priceSort = ["price-low", "price_asc", "price-high", "price_desc"].includes(sort);
  const isNameSort = ["name-asc", "name_asc", "name-desc", "name_desc"].includes(sort);
  const hasPriceRange = Number.isFinite(minPrice) || Number.isFinite(maxPrice);

  let sortOptions = { createdAt: -1, _id: -1 };
  if (priceSort) {
    sortOptions = { effectivePrice: ["price-low", "price_asc"].includes(sort) ? 1 : -1, ...sortOptions };
  } else if (isNameSort) {
    sortOptions = { name: ["name-asc", "name_asc"].includes(sort) ? 1 : -1, ...sortOptions };
  }

  let total = 0;
  let totalPages = 1;
  let page = 1;
  let results = [];

  if (!priceSort && !hasPriceRange) {
    const findSkip = (requestedPage - 1) * limit;
    let listQuery = Product.find(filter, { images: { $slice: 4 } })
      .sort(sortOptions)
      .skip(findSkip)
      .limit(limit)
      .lean();
    if (isNameSort) {
      listQuery = listQuery.collation({ locale: "en", strength: 2 });
    }

    const [docCount, initialList] = await Promise.all([
      Product.countDocuments(filter),
      listQuery,
    ]);
    total = docCount;
    totalPages = Math.max(1, Math.ceil(total / limit));
    page = Math.min(requestedPage, totalPages);

    if (total > 0 && requestedPage > totalPages) {
      let clampedListQuery = Product.find(filter, { images: { $slice: 4 } })
        .sort(sortOptions)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean();
      if (isNameSort) {
        clampedListQuery = clampedListQuery.collation({ locale: "en", strength: 2 });
      }
      results = await clampedListQuery;
    } else {
      results = initialList;
    }
  } else {
    const pipeline = [{ $match: filter }, { $unset: "costPrice" }];
    if (activeOffers.length > 100) {
      pipeline.push(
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
        }
      );
    } else {
      const prodList = Array.from(offerIndex.productOffers.values());
      const catList = Array.from(offerIndex.categoryOffers.values());
      const prodPctExpr = buildSwitchExpression("$_id", prodList, "product");
      const catPctExpr = buildSwitchExpression("$category", catList, "category");
      const offerDiscountPctExpr =
        prodList.length && catList.length
          ? { $max: [prodPctExpr, catPctExpr] }
          : prodList.length
          ? prodPctExpr
          : catList.length
          ? catPctExpr
          : 0;

      pipeline.push({
        $set: {
          baseEffectivePrice: {
            $cond: [
              { $and: [{ $gt: ["$discountPrice", 0] }, { $lt: ["$discountPrice", "$price"] }] },
              "$discountPrice",
              "$price",
            ],
          },
          offerDiscountPct: offerDiscountPctExpr,
        },
      });
    }

    pipeline.push(
      {
        $set: {
          offerPrice: {
            $max: [
              0,
              {
                $floor: {
                  $add: [
                    {
                      $divide: [
                        { $multiply: ["$price", { $subtract: [100, "$offerDiscountPct"] }] },
                        100,
                      ],
                    },
                    0.5,
                  ],
                },
              },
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
      }
    );

    const priceRange = {};
    if (Number.isFinite(minPrice)) priceRange.$gte = minPrice;
    if (Number.isFinite(maxPrice)) priceRange.$lte = maxPrice;
    if (Object.keys(priceRange).length) {
      pipeline.push({ $match: { effectivePrice: priceRange } });
    }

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
    if (isNameSort) {
      aggQuery = aggQuery.collation({ locale: "en", strength: 2 });
    }

    const [aggResult] = await aggQuery;
    total = aggResult?.total?.[0]?.count || 0;
    totalPages = Math.max(1, Math.ceil(total / limit));
    page = Math.min(requestedPage, totalPages);

    results = aggResult?.products || [];
    if (total > 0 && requestedPage > totalPages) {
      let clampedQuery = Product.aggregate([
        ...pipeline,
        { $sort: sortOptions },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $set: { images: { $slice: [{ $ifNull: ["$images", []] }, 4] } } },
      ]);
      if (isNameSort) {
        clampedQuery = clampedQuery.collation({ locale: "en", strength: 2 });
      }
      results = await clampedQuery;
    }
  }

  const products = results.map((product) => {
    const mapped = {
      ...product,
      category: categoryMap.get(String(product.category)),
    };
    const offer = pickBestIndexedOffer(mapped, offerIndex);
    const { effectivePrice: resolvedPrice, activeOffer } = applyOfferToProduct(mapped, offer);
    return {
      ...mapped,
      activeOffer,
      effectivePrice: resolvedPrice,
      discountPrice: resolvedPrice < mapped.price ? resolvedPrice : mapped.discountPrice,
    };
  });

  return { products, total, page, totalPages, limit, availableCategories };
}

export async function getPublicProducts(req, res) {
  try {
    const generation = catalogGeneration;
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

    const inFlightKey = `${generation}:${cacheKey}`;
    let pending = inFlightProductsCache.get(inFlightKey);
    if (!pending) {
      pending = computePublicProductsPayload({
        requestedPage,
        limit,
        search,
        category,
        minPrice,
        maxPrice,
        sort,
      });
      inFlightProductsCache.set(inFlightKey, pending);
      pending.finally(() => {
        if (inFlightProductsCache.get(inFlightKey) === pending) {
          inFlightProductsCache.delete(inFlightKey);
        }
      });
    }

    const responsePayload = await pending;
    if (generation === catalogGeneration) {
      publicProductsCache.set(cacheKey, { time: Date.now(), data: responsePayload });
    }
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
    const generation = catalogGeneration;
    const { id } = req.params;
    if (!isObjectId(id)) {
      return res.status(400).json({ message: "Invalid product ID" });
    }

    const now = Date.now();
    const cached = publicProductDetailsCache.get(id);
    if (cached && now - cached.time < CATALOG_CACHE_TTL) {
      res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      res.set("X-Cache", "HIT");
      return res.json(cached.data);
    }

    const inFlightKey = `${generation}:${id}`;
    let pending = inFlightProductDetailsCache.get(inFlightKey);
    if (!pending) {
      pending = (async () => {
        const nowDate = new Date();
        const [product, activeOffers] = await Promise.all([
          Product.findOne({ _id: id, ...visibleProducts })
            .populate("category", "name isDeleted")
            .lean(),
          fetchActiveCatalogOffers(nowDate),
        ]);

        if (!isProductVisible(product)) {
          return null;
        }

        const offerIndex = indexCatalogOffers(activeOffers);
        const offer = pickBestIndexedOffer(product, offerIndex);
        const { effectivePrice: resolvedPrice, activeOffer } = applyOfferToProduct(product, offer);
        product.activeOffer = activeOffer;
        product.effectivePrice = resolvedPrice;
        if (resolvedPrice < product.price) {
          product.discountPrice = resolvedPrice;
        }

        const relatedProductsRaw = await Product.find(
          {
            ...visibleProducts,
            category: product.category._id,
            _id: { $ne: product._id },
          },
          { images: { $slice: 4 } }
        )
          .sort({ createdAt: -1, _id: -1 })
          .limit(4)
          .lean();

        const categorySummary = { _id: product.category._id, name: product.category.name };
        const relatedProducts = relatedProductsRaw.map((rp) => {
          const withCategory = { ...rp, category: categorySummary };
          const rpOffer = pickBestIndexedOffer(withCategory, offerIndex);
          const { effectivePrice: rpResolved, activeOffer: rpActiveOffer } = applyOfferToProduct(
            withCategory,
            rpOffer
          );
          return {
            ...withCategory,
            activeOffer: rpActiveOffer,
            effectivePrice: rpResolved,
            discountPrice: rpResolved < withCategory.price ? rpResolved : withCategory.discountPrice,
          };
        });

        return { product, relatedProducts };
      })();

      inFlightProductDetailsCache.set(inFlightKey, pending);
      pending.finally(() => {
        if (inFlightProductDetailsCache.get(inFlightKey) === pending) {
          inFlightProductDetailsCache.delete(inFlightKey);
        }
      });
    }

    const responsePayload = await pending;
    if (!responsePayload) {
      return res.status(404).json({ message: "Product is currently unavailable or does not exist" });
    }

    if (generation === catalogGeneration) {
      publicProductDetailsCache.set(id, { time: Date.now(), data: responsePayload });
    }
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

export async function warmCatalogCache() {
  try {
    const generation = catalogGeneration;
    const warmSpecs = [
      { requestedPage: 1, limit: 24, search: "", category: "", minPrice: NaN, maxPrice: NaN, sort: "newest" },
      { requestedPage: 1, limit: 12, search: "", category: "", minPrice: NaN, maxPrice: NaN, sort: "newest" },
    ];
    await Promise.all(
      warmSpecs.map(async (spec) => {
        const cacheKey = `${spec.requestedPage}:${spec.limit}:::::${spec.sort}`;
        const data = await computePublicProductsPayload(spec);
        if (generation === catalogGeneration) {
          publicProductsCache.set(cacheKey, { time: Date.now(), data });
        }
      })
    );
  } catch {}
}
