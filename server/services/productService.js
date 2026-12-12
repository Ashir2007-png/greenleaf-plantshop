import mongoose, { Types } from "mongoose";
import Product from "../models/Product.js";
import Category from "../models/Category.js";
import Offer from "../models/Offer.js";
import Order from "../models/Order.js";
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
  deleteInFlightProductDetailsPromise,
  deleteInFlightProductsPromise,
  getCachedActiveOffersEntry,
  getCachedProductCategoryData,
  getCatalogGeneration,
  getInFlightActiveOffers,
  getInFlightProductCategories,
  getInFlightProductDetailsPromise,
  getInFlightProductsPromise,
  getPublicProductDetailsCacheEntry,
  getPublicProductsCacheEntry,
  invalidateCatalogCache,
  setCachedActiveOffersEntry,
  setCachedProductCategoryData,
  setInFlightActiveOffers,
  setInFlightProductCategories,
  setInFlightProductDetailsPromise,
  setInFlightProductsPromise,
  setPublicProductDetailsCacheEntry,
  setPublicProductsCacheEntry,
} from "./catalogCache.js";
import {
  ImageValidationError,
  cleanupOrphanedProductImages,
  isProductImageValue,
  processProductImages,
  uploadProductImages,
} from "./imageService.js";

export { invalidateCatalogCache };

const MAX_PRODUCT_IMAGES = 12;
const PRODUCT_NAME_COLLATION = { locale: "en", strength: 2 };
const HAS_BASE_DISCOUNT = { $and: [{ $gt: ["$discountPrice", 0] }, { $lt: ["$discountPrice", "$price"] }] };
const BASE_EFFECTIVE_PRICE = { $cond: [HAS_BASE_DISCOUNT, "$discountPrice", "$price"] };

function publicProductResponse(payload, cacheStatus, maxAge, staleWindow) {
  const { data, offerTransitionAt } = payload;
  const headers = { "X-Cache": cacheStatus };
  if (Number.isFinite(offerTransitionAt)) {
    const secondsUntilTransition = Math.max(0, Math.floor((offerTransitionAt - Date.now()) / 1000));
    maxAge = Math.min(maxAge, secondsUntilTransition);
    staleWindow = Math.min(staleWindow, secondsUntilTransition - maxAge);
    headers.Expires = new Date(offerTransitionAt).toUTCString();
  }
  headers["Cache-Control"] = `public, max-age=${maxAge}`;
  if (staleWindow > 0) headers["Cache-Control"] += `, stale-while-revalidate=${staleWindow}`;
  return { status: 200, headers, body: data };
}

async function fetchActiveCatalogOffers(nowDate = new Date()) {
  const nowMs = nowDate.getTime();
  const dbName = mongoose.connection?.db?.databaseName || "default";
  const cached = getCachedActiveOffersEntry(dbName, nowMs);
  if (cached) {
    return cached;
  }

  const generation = getCatalogGeneration();
  const inFlightKey = `${dbName}:${generation}`;
  let pending = getInFlightActiveOffers(inFlightKey);
  if (!pending) {
    pending = (async () => {
      const candidates = await Offer.find({
        isActive: true,
        isDeleted: false,
        offerType: { $in: ["product", "category"] },
        endDate: { $gte: nowDate },
      })
        .select("title offerType discountPercentage product category startDate endDate")
        .sort({ discountPercentage: -1 })
        .lean();

      const active = [];
      let nextTransitionMs = Infinity;
      for (const offer of candidates) {
        const startMs = offer.startDate ? new Date(offer.startDate).getTime() : 0;
        const endMs = offer.endDate ? new Date(offer.endDate).getTime() : Infinity;
        if (startMs <= nowMs && endMs >= nowMs) {
          active.push(offer);
          if (Number.isFinite(endMs)) nextTransitionMs = Math.min(nextTransitionMs, endMs + 1);
        } else if (startMs > nowMs) {
          nextTransitionMs = Math.min(nextTransitionMs, startMs);
        }
      }

      const snapshot = { offers: active, offerTransitionAt: nextTransitionMs };
      setCachedActiveOffersEntry({ snapshot, dbName, generation });
      return snapshot;
    })();
    setInFlightActiveOffers(inFlightKey, pending);
    const clear = () => {
      if (getInFlightActiveOffers(inFlightKey) === pending) {
        setInFlightActiveOffers(null, null);
      }
    };
    void pending.then(clear, clear);
  }

  return pending;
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
  const cached = getCachedProductCategoryData();
  if (cached) {
    return cached;
  }

  const inFlight = getInFlightProductCategories();
  if (inFlight) {
    return inFlight;
  }

  const generation = getCatalogGeneration();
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
    setCachedProductCategoryData(result, generation);
    return result;
  })();

  setInFlightProductCategories(promise);
  try {
    return await promise;
  } finally {
    if (getInFlightProductCategories() === promise) {
      setInFlightProductCategories(null);
    }
  }
}

export async function getAdminProducts({ page: rawPage, limit: rawLimit, q, category: rawCategory, status: rawStatus } = {}) {
  try {
    const requestedPage = Math.max(1, parseInt(rawPage, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(rawLimit, 10) || 10));
    const search = queryText(q);
    const category = queryText(rawCategory);
    const status = queryText(rawStatus);

    const filter = {};
    if (search) {
      filter.$or = [
        { name: catalogSearch(search) },
        { description: catalogSearch(search) },
      ];
    }

    if (category) {
      if (!isObjectId(category)) return { status: 400, body: { message: "Invalid category" } };
      filter.category = new Types.ObjectId(category);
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

    const hasFilter = Object.keys(filter).length > 0;
    const findPage = (page) => Product.aggregate([
      { $match: filter },
      { $sort: { createdAt: -1, _id: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      {
        $lookup: {
          from: "categories",
          localField: "category",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, isDeleted: 1 } }],
          as: "category",
        },
      },
      { $set: { category: { $ifNull: [{ $first: "$category" }, null] } } },
    ]);
    const [allProductsCount, filteredCount, initialProducts] = await Promise.all([
      Product.estimatedDocumentCount(),
      hasFilter ? Product.countDocuments(filter) : Promise.resolve(null),
      Number.isSafeInteger((requestedPage - 1) * limit) ? findPage(requestedPage) : [],
    ]);

    const total = hasFilter ? filteredCount : allProductsCount;
    const totalPages = Math.ceil(total / limit) || 1;
    const page = Math.min(requestedPage, totalPages);
    const products = page === requestedPage || total === 0 ? initialProducts : await findPage(page);

    return {
      status: 200,
      body: {
        products,
        total,
        allProductsCount,
        page,
        totalPages,
        limit,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not fetch products" } };
  }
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
    if (!Array.isArray(images) || !images.length || images.length > MAX_PRODUCT_IMAGES || !images.every(isProductImageValue)) {
      return `Provide between 1 and ${MAX_PRODUCT_IMAGES} valid product images`;
    }
    const processedImages = await processProductImages(images);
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

export async function createProduct(input = {}) {
  try {
    const product = new Product();
    const message = await applyProductFields(product, input, true);
    if (message) return { status: 400, body: { message } };
    await product.save();
    await product.populate("category", "name");
    invalidateCatalogCache();
    return { status: 201, body: { message: "Product created successfully", product } };
  } catch (error) {
    return {
      status: error instanceof ImageValidationError ? error.status : 500,
      body: { message: error?.message || "Could not create product" },
    };
  }
}

export async function updateProduct({ id, expectedVersion, ...fields } = {}) {
  try {
    if (!isObjectId(id)) return { status: 400, body: { message: "Invalid product ID" } };
    const product = await Product.findById(id).select("+costPrice");
    if (!product) return { status: 404, body: { message: "Product not found" } };

    if (
      fields.stock !== undefined &&
      expectedVersion !== undefined &&
      Number(expectedVersion) !== product.__v
    ) {
      return {
        status: 409,
        body: { message: "This product's stock changed due to recent orders. Refresh and try again." },
      };
    }

    const previousImages = Array.isArray(product.images) ? [...product.images] : [];
    const message = await applyProductFields(product, fields, false);
    if (message) return { status: 400, body: { message } };
    await product.save();
    await product.populate("category", "name");
    invalidateCatalogCache();
    const removedUrls = previousImages.filter((url) => !product.images.includes(url));
    if (removedUrls.length) {
      void cleanupOrphanedProductImages({
        removedUrls,
        excludeProductId: product._id,
        ProductModel: Product,
        OrderModel: Order,
      }).catch(() => {});
    }
    return { status: 200, body: { message: "Product updated successfully", product } };
  } catch (error) {
    if (error.name === "VersionError") {
      return { status: 409, body: { message: "This product changed. Refresh and try again." } };
    }
    return {
      status: error instanceof ImageValidationError ? error.status : 500,
      body: { message: error?.message || "Could not update product" },
    };
  }
}

export async function softDeleteProduct({ id } = {}) {
  try {
    if (!isObjectId(id)) return { status: 400, body: { message: "Invalid product ID" } };

    const product = await Product.findByIdAndUpdate(
      id,
      { $set: { isDeleted: true } },
      { returnDocument: "after" }
    );

    if (!product) {
      return { status: 404, body: { message: "Product not found" } };
    }

    invalidateCatalogCache();
    return {
      status: 200,
      body: {
        message: "Product soft-deleted successfully",
        product,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not delete product" } };
  }
}

export async function restoreProduct({ id } = {}) {
  try {
    if (!isObjectId(id)) return { status: 400, body: { message: "Invalid product ID" } };

    const product = await Product.findByIdAndUpdate(
      id,
      { $set: { isDeleted: false } },
      { returnDocument: "after" }
    );

    if (!product) {
      return { status: 404, body: { message: "Product not found" } };
    }

    invalidateCatalogCache();
    return {
      status: 200,
      body: {
        message: "Product restored successfully",
        product,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not restore product" } };
  }
}

export async function updateProductStock({ id, expectedVersion: rawExpectedVersion, delta: rawDelta, stock: rawStock } = {}) {
  try {
    if (!isObjectId(id)) return { status: 400, body: { message: "Invalid product ID" } };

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
      return { status: 400, body: { message: "Invalid expected product version" } };
    }
    const hasExpectedVersion = !isBlankExpectedVersion;

    const hasDelta = rawDelta !== undefined && rawDelta !== null;
    let product;

    if (hasDelta) {
      if (!hasExpectedVersion) {
        return {
          status: 400,
          body: { message: "Expected product version (expectedVersion) is required for stock adjustments" },
        };
      }
      const delta = numericValue(rawDelta);
      if (!Number.isSafeInteger(delta)) {
        return { status: 400, body: { message: "Stock adjustment must be a whole number" } };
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
          return { status: 404, body: { message: "Product not found" } };
        }
        if (hasExpectedVersion && existing.__v !== expectedVersion) {
          return {
            status: 409,
            body: { message: "Product stock changed concurrently (e.g., a recent order). Refresh and try again." },
          };
        }
        return { status: 400, body: { message: "Stock cannot become negative" } };
      }
    } else {
      const amount = numericValue(rawStock);
      if (!Number.isSafeInteger(amount) || amount < 0) {
        return { status: 400, body: { message: "Stock quantity must be a non-negative whole number" } };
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
          return {
            status: 409,
            body: { message: "Product stock changed concurrently (e.g., a recent order). Refresh and try again." },
          };
        }
        return { status: 404, body: { message: "Product not found" } };
      }
    }

    invalidateCatalogCache();
    return {
      status: 200,
      body: {
        message: `Stock updated to ${product.stock} unit(s)`,
        product,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not update product stock" } };
  }
}

export async function togglePublishProduct({ id } = {}) {
  try {
    if (!isObjectId(id)) return { status: 400, body: { message: "Invalid product ID" } };

    const product = await Product.findById(id);
    if (!product) {
      return { status: 404, body: { message: "Product not found" } };
    }

    if (product.isDeleted) {
      return { status: 409, body: { message: "Restore the product before changing publication" } };
    }
    if (!product.isPublished && !await Category.exists({ _id: product.category, isDeleted: { $ne: true } })) {
      return { status: 400, body: { message: "Select an active category before publishing" } };
    }
    product.isPublished = !product.isPublished;
    await product.save();

    invalidateCatalogCache();
    return {
      status: 200,
      body: {
        message: product.isPublished ? "Product published" : "Product unpublished",
        product,
      },
    };
  } catch (error) {
    if (error.name === "VersionError") {
      return { status: 409, body: { message: "This product changed. Refresh and try again." } };
    }
    return { status: 500, body: { message: "Could not toggle publication status" } };
  }
}

export async function uploadProductImage(input = {}) {
  return uploadProductImages(input);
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
  const priceSort = ["price-low", "price_asc", "price-high", "price_desc"].includes(sort);
  const isNameSort = ["name-asc", "name_asc", "name-desc", "name_desc"].includes(sort);
  const priceRange = {};
  if (Number.isFinite(minPrice)) priceRange.$gte = minPrice;
  if (Number.isFinite(maxPrice)) priceRange.$lte = maxPrice;
  const hasPriceRange = Object.keys(priceRange).length > 0;
  const needsPriceQuery = priceSort || hasPriceRange;
  const [categoryData, { offers: activeOffers, offerTransitionAt }, discountedProduct] = await Promise.all([
    getCachedCategoryData(visibleProducts),
    fetchActiveCatalogOffers(nowDate),
    needsPriceQuery ? Product.exists({ ...visibleProducts, discountPrice: { $gt: 0 } }) : null,
  ]);

  const { categoryIds, categoryMap, availableCategories } = categoryData;
  const emptyPage = { data: { products: [], total: 0, page: 1, totalPages: 1, limit, availableCategories }, offerTransitionAt };
  const offerIndex = indexCatalogOffers(activeOffers);

  let matchedCategoryId = null;
  if (category) {
    matchedCategoryId = categoryIds.find((id) => String(id) === category.toLowerCase()) || null;
    if (!matchedCategoryId) {
      return emptyPage;
    }
  } else if (!categoryIds.length) {
    return emptyPage;
  }

  const filter = {
    ...visibleProducts,
    category: matchedCategoryId ? matchedCategoryId : { $in: categoryIds },
  };

  if (search) {
    const pattern = catalogSearch(search);
    filter.$or = [{ name: pattern }, { description: pattern }];
  }

  // A normal index can serve price filters and sorting when effective price equals list price.
  const needsComputedPrice = needsPriceQuery && (activeOffers.length > 0 || Boolean(discountedProduct));
  if (hasPriceRange && !needsComputedPrice) filter.price = priceRange;

  let sortOptions = { createdAt: -1, _id: -1 };
  if (priceSort) {
    const priceField = needsComputedPrice ? "effectivePrice" : "price";
    sortOptions = { [priceField]: ["price-low", "price_asc"].includes(sort) ? 1 : -1, ...sortOptions };
  } else if (isNameSort) {
    sortOptions = { name: ["name-asc", "name_asc"].includes(sort) ? 1 : -1, ...sortOptions };
  }

  let total = 0;
  let totalPages = 1;
  let page = 1;
  let results = [];

  if (!needsComputedPrice) {
    const findPage = (pageNumber) => {
      const listQuery = Product.find(filter, { images: { $slice: 4 } })
        .sort(sortOptions)
        .skip((pageNumber - 1) * limit)
        .limit(limit)
        .lean();
      return isNameSort ? listQuery.collation(PRODUCT_NAME_COLLATION) : listQuery;
    };

    const [docCount, initialList] = await Promise.all([
      Product.countDocuments(filter),
      findPage(requestedPage),
    ]);
    total = docCount;
    totalPages = Math.max(1, Math.ceil(total / limit));
    page = Math.min(requestedPage, totalPages);

    results = total > 0 && requestedPage > totalPages ? await findPage(page) : initialList;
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
            baseEffectivePrice: BASE_EFFECTIVE_PRICE,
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
          baseEffectivePrice: BASE_EFFECTIVE_PRICE,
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

    if (hasPriceRange) {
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
      aggQuery = aggQuery.collation(PRODUCT_NAME_COLLATION);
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
        clampedQuery = clampedQuery.collation(PRODUCT_NAME_COLLATION);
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

  return { data: { products, total, page, totalPages, limit, availableCategories }, offerTransitionAt };
}

export async function getPublicProducts(query = {}) {
  try {
    const generation = getCatalogGeneration();
    const requestedPage = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 12));
    const search = queryText(query.q ?? query.search);
    const category = queryText(query.category);
    const minPrice = numericValue(query.minPrice);
    const maxPrice = numericValue(query.maxPrice);
    const sort = queryText(query.sort ?? query.sortBy);

    if (category && !isObjectId(category)) {
      return { status: 400, body: { message: "Invalid category" } };
    }

    const bounds = [query.minPrice, query.maxPrice];
    if (
      bounds.some((value) => value !== undefined && (!Number.isFinite(numericValue(value)) || numericValue(value) < 0)) ||
      minPrice > maxPrice
    ) {
      return { status: 400, body: { message: "Enter a valid price range" } };
    }

    const cacheKey = `${requestedPage}:${limit}:${search}:${category}:${Number.isFinite(minPrice) ? minPrice : ""}:${Number.isFinite(maxPrice) ? maxPrice : ""}:${sort}`;
    const cachedData = getPublicProductsCacheEntry(cacheKey);
    if (cachedData) {
      return publicProductResponse(cachedData, "HIT", 15, 60);
    }

    const inFlightKey = `${generation}:${cacheKey}`;
    let pending = getInFlightProductsPromise(inFlightKey);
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
      setInFlightProductsPromise(inFlightKey, pending);
      const clearPending = () => deleteInFlightProductsPromise(inFlightKey, pending);
      void pending.then(clearPending, clearPending);
    }

    const responsePayload = await pending;
    if (Date.now() >= responsePayload.offerTransitionAt) return getPublicProducts(query);
    setPublicProductsCacheEntry(cacheKey, responsePayload, generation);
    return publicProductResponse(responsePayload, "MISS", 15, 60);
  } catch {
    return { status: 500, body: { message: "Could not fetch products" } };
  }
}

export async function getPublicProductDetails({ id } = {}) {
  try {
    const generation = getCatalogGeneration();
    if (!isObjectId(id)) {
      return { status: 400, body: { message: "Invalid product ID" } };
    }

    const cachedData = getPublicProductDetailsCacheEntry(id);
    if (cachedData) {
      return publicProductResponse(cachedData, "HIT", 30, 120);
    }

    const inFlightKey = `${generation}:${id}`;
    let pending = getInFlightProductDetailsPromise(inFlightKey);
    if (!pending) {
      pending = (async () => {
        const nowDate = new Date();
        const [productDocs, { offers: activeOffers, offerTransitionAt }] = await Promise.all([
          Product.aggregate([
            { $match: { _id: new Types.ObjectId(id), ...visibleProducts } },
            { $limit: 1 },
            { $unset: "costPrice" },
            {
              $lookup: {
                from: "categories",
                localField: "category",
                foreignField: "_id",
                pipeline: [{ $project: { name: 1, isDeleted: 1 } }],
                as: "categoryDoc",
              },
            },
            { $set: { category: { $first: "$categoryDoc" } } },
            { $unset: "categoryDoc" },
            {
              $lookup: {
                from: "products",
                let: { catId: "$category._id", prodId: "$_id" },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $and: [
                          { $eq: ["$category", "$$catId"] },
                          { $ne: ["$_id", "$$prodId"] },
                          { $eq: ["$isDeleted", false] },
                          { $eq: ["$isPublished", true] },
                          { $eq: ["$isBlocked", false] },
                          { $gt: ["$stock", 0] },
                        ],
                      },
                    },
                  },
                  { $sort: { createdAt: -1, _id: -1 } },
                  { $limit: 4 },
                  { $unset: "costPrice" },
                  { $set: { images: { $slice: [{ $ifNull: ["$images", []] }, 4] } } },
                ],
                as: "relatedProductsRaw",
              },
            },
          ]),
          fetchActiveCatalogOffers(nowDate),
        ]);

        const productWithRelated = productDocs?.[0] || null;
        if (!productWithRelated) {
          return null;
        }
        const { relatedProductsRaw = [], ...product } = productWithRelated;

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

        return { data: { product, relatedProducts }, offerTransitionAt };
      })();

      setInFlightProductDetailsPromise(inFlightKey, pending);
      const clearPending = () => deleteInFlightProductDetailsPromise(inFlightKey, pending);
      void pending.then(clearPending, clearPending);
    }

    const responsePayload = await pending;
    if (!responsePayload) {
      return { status: 404, body: { message: "Product is currently unavailable or does not exist" } };
    }

    if (Date.now() >= responsePayload.offerTransitionAt) return getPublicProductDetails({ id });
    setPublicProductDetailsCacheEntry(id, responsePayload, generation);
    return publicProductResponse(responsePayload, "MISS", 30, 120);
  } catch {
    return { status: 500, body: { message: "Could not load product details" } };
  }
}

export async function warmCatalogCache() {
  try {
    const generation = getCatalogGeneration();
    const warmSpecs = [
      { requestedPage: 1, limit: 24, search: "", category: "", minPrice: NaN, maxPrice: NaN, sort: "newest" },
      { requestedPage: 1, limit: 12, search: "", category: "", minPrice: NaN, maxPrice: NaN, sort: "newest" },
    ];
    await Promise.all(
      warmSpecs.map(async (spec) => {
        const cacheKey = `${spec.requestedPage}:${spec.limit}:::::${spec.sort}`;
        const data = await computePublicProductsPayload(spec);
        setPublicProductsCacheEntry(cacheKey, data, generation);
      })
    );
  } catch {}
}
