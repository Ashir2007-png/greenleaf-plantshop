import Offer from "../models/Offer.js";
import Product from "../models/Product.js";
import Category from "../models/Category.js";
import { catalogSearch, escapeRegex, parseIstEndDate, parseIstStartDate, queryText } from "../utils/catalog.js";
import { invalidateCatalogCache } from "./catalogCache.js";

export async function getOfferProductOptions({ page: rawPage = "1", q } = {}) {
  const limit = 20;
  const page = Number(rawPage);
  const offset = (page - 1) * limit;
  if (page < 1 || !Number.isSafeInteger(page) || !Number.isSafeInteger(offset)) {
    return { status: 400, body: { message: "Enter a valid product page" } };
  }

  try {
    const filter = { isDeleted: false };
    const search = queryText(q);
    if (search) filter.name = catalogSearch(search);

    const products = await Product.find(filter)
      .select("name price")
      .sort({ createdAt: -1, _id: -1 })
      .skip(offset)
      .limit(limit + 1)
      .lean();

    return {
      status: 200,
      body: { products: products.slice(0, limit), hasMore: products.length > limit },
    };
  } catch {
    return { status: 500, body: { message: "Could not load offer products" } };
  }
}

export async function getAdminOffers({ page: rawPage = 1, limit: rawLimit = 10, search: rawSearch = "", type } = {}) {
  try {
    const page = Math.max(1, parseInt(rawPage, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(rawLimit, 10) || 10));
    const search = typeof rawSearch === "string" ? rawSearch.trim().slice(0, 120) : "";

    const filter = { isDeleted: false };
    if (search) {
      filter.title = { $regex: escapeRegex(search), $options: "i" };
    }
    if (type && ["product", "category", "referral"].includes(type)) {
      filter.offerType = type;
    }

    const now = new Date();
    const [statsAgg, pageFacet] = await Promise.all([
      Offer.aggregate([
        { $match: { isDeleted: false } },
        {
          $group: {
            _id: null,
            totalOffers: { $sum: 1 },
            activeOffers: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ["$isActive", true] }, { $gte: ["$endDate", now] }] },
                  1,
                  0,
                ],
              },
            },
            productOffers: {
              $sum: { $cond: [{ $eq: ["$offerType", "product"] }, 1, 0] },
            },
            categoryOffers: {
              $sum: { $cond: [{ $eq: ["$offerType", "category"] }, 1, 0] },
            },
          },
        },
      ]),
      Offer.aggregate([
        { $match: filter },
        {
          $facet: {
            total: [{ $count: "count" }],
            offers: [
              { $sort: { createdAt: -1 } },
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $lookup: {
                  from: "products",
                  localField: "product",
                  foreignField: "_id",
                  pipeline: [{ $project: { name: 1, images: { $slice: [{ $ifNull: ["$images", []] }, 1] }, price: 1 } }],
                  as: "productDoc",
                },
              },
              {
                $lookup: {
                  from: "categories",
                  localField: "category",
                  foreignField: "_id",
                  pipeline: [{ $project: { name: 1 } }],
                  as: "categoryDoc",
                },
              },
              {
                $set: {
                  product: { $ifNull: [{ $first: "$productDoc" }, null] },
                  category: { $ifNull: [{ $first: "$categoryDoc" }, null] },
                },
              },
              { $unset: ["productDoc", "categoryDoc"] },
            ],
          },
        },
      ]),
    ]);

    const total = pageFacet?.[0]?.total?.[0]?.count || 0;
    const totalPages = Math.ceil(total / limit) || 1;
    const offers = pageFacet?.[0]?.offers || [];
    const statsDoc = statsAgg?.[0] || {};

    return {
      status: 200,
      body: {
        success: true,
        offers,
        stats: {
          totalOffers: statsDoc.totalOffers || 0,
          activeOffers: statsDoc.activeOffers || 0,
          productOffers: statsDoc.productOffers || 0,
          categoryOffers: statsDoc.categoryOffers || 0,
        },
        pagination: {
          page,
          limit,
          total,
          totalPages,
        },
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to fetch offers" } };
  }
}

export async function createOffer({ title, offerType, discountPercentage, product, category, startDate, endDate } = {}) {
  try {
    if (!title || typeof title !== "string" || !title.trim()) {
      return { status: 400, body: { message: "Offer title is required" } };
    }

    if (!["product", "category", "referral"].includes(offerType)) {
      return { status: 400, body: { message: "Offer type must be product, category, or referral" } };
    }

    const discount = Number(discountPercentage);
    if (isNaN(discount) || discount < 1 || discount > 90) {
      return { status: 400, body: { message: "Discount percentage must be between 1% and 90%" } };
    }

    if (offerType === "product") {
      if (!product) return { status: 400, body: { message: "Target product is required for product offer" } };
      const prodExists = await Product.findOne({ _id: product, isDeleted: false }).select("_id").lean();
      if (!prodExists) return { status: 404, body: { message: "Selected product does not exist" } };
    }

    if (offerType === "category") {
      if (!category) return { status: 400, body: { message: "Target category is required for category offer" } };
      const catExists = await Category.findOne({ _id: category, isDeleted: false }).select("_id").lean();
      if (!catExists) return { status: 404, body: { message: "Selected category does not exist" } };
    }

    if (!endDate) {
      return { status: 400, body: { message: "End date is required" } };
    }
    const end = parseIstEndDate(endDate);
    if (isNaN(end.getTime()) || end <= new Date()) {
      return { status: 400, body: { message: "End date must be in the future" } };
    }

    const parsedStart = startDate ? parseIstStartDate(startDate) : new Date();
    if (isNaN(parsedStart.getTime())) {
      return { status: 400, body: { message: "Invalid start date" } };
    }

    const offer = await Offer.create({
      title: title.trim(),
      offerType,
      discountPercentage: discount,
      product: offerType === "product" ? product : undefined,
      category: offerType === "category" ? category : undefined,
      startDate: parsedStart,
      endDate: end,
    });

    invalidateCatalogCache();

    return {
      status: 201,
      body: {
        success: true,
        message: "Offer created successfully",
        offer,
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to create offer" } };
  }
}

export async function updateOffer({ id, title, discountPercentage, endDate, product, category, offerType } = {}) {
  try {
    const offer = await Offer.findOne({ _id: id, isDeleted: false });
    if (!offer) {
      return { status: 404, body: { message: "Offer not found" } };
    }

    if (title !== undefined) offer.title = String(title).trim();

    if (discountPercentage !== undefined) {
      const discount = Number(discountPercentage);
      if (isNaN(discount) || discount < 1 || discount > 90) {
        return { status: 400, body: { message: "Discount percentage must be between 1% and 90%" } };
      }
      offer.discountPercentage = discount;
    }

    if (endDate) {
      const end = parseIstEndDate(endDate);
      if (isNaN(end.getTime())) {
        return { status: 400, body: { message: "Invalid end date" } };
      }
      offer.endDate = end;
    }

    const previousType = offer.offerType;
    const targetType = offerType || previousType;
    if (["product", "category", "referral"].includes(targetType)) {
      offer.offerType = targetType;
      if (targetType === "product") {
        const prodId = product || (previousType === "product" ? offer.product : undefined);
        if (!prodId) {
          return { status: 400, body: { message: "Product is required for product offer" } };
        }
        offer.product = prodId;
        offer.set("category", undefined);
      } else if (targetType === "category") {
        const catId = category || (previousType === "category" ? offer.category : undefined);
        if (!catId) {
          return { status: 400, body: { message: "Category is required for category offer" } };
        }
        offer.category = catId;
        offer.set("product", undefined);
      } else if (targetType === "referral") {
        offer.set("product", undefined);
        offer.set("category", undefined);
      }
    }

    await offer.save();
    invalidateCatalogCache();

    return {
      status: 200,
      body: {
        success: true,
        message: "Offer updated successfully",
        offer,
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to update offer" } };
  }
}

export async function toggleOfferStatus({ id } = {}) {
  try {
    const offer = await Offer.findOne({ _id: id, isDeleted: false });
    if (!offer) {
      return { status: 404, body: { message: "Offer not found" } };
    }

    offer.isActive = !offer.isActive;
    await offer.save();
    invalidateCatalogCache();

    return {
      status: 200,
      body: {
        success: true,
        message: `Offer ${offer.isActive ? "activated" : "deactivated"} successfully`,
        offer,
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to toggle offer status" } };
  }
}

export async function deleteOffer({ id } = {}) {
  try {
    const offer = await Offer.findOne({ _id: id, isDeleted: false });
    if (!offer) {
      return { status: 404, body: { message: "Offer not found" } };
    }

    offer.isDeleted = true;
    await offer.save();
    invalidateCatalogCache();

    return {
      status: 200,
      body: {
        success: true,
        message: "Offer deleted successfully",
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to delete offer" } };
  }
}

export async function getActiveOffers() {
  try {
    const now = new Date();
    const offers = await Offer.find({
      isActive: true,
      isDeleted: false,
      startDate: { $lte: now },
      endDate: { $gte: now },
    })
      .populate("product", "name images price")
      .populate("category", "name")
      .sort({ discountPercentage: -1 })
      .lean();

    return {
      status: 200,
      body: {
        success: true,
        offers,
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to fetch active offers" } };
  }
}

export async function getBestActiveOfferForProduct(productId, categoryId, session = null) {
  try {
    if (!productId) return null;
    const now = new Date();
    const rawCategoryId = categoryId?._id ? categoryId._id : categoryId;
    const orConditions = [{ offerType: "product", product: productId }];
    if (rawCategoryId) {
      orConditions.push({ offerType: "category", category: rawCategoryId });
    }

    let query = Offer.find({
      isActive: true,
      isDeleted: false,
      startDate: { $lte: now },
      endDate: { $gte: now },
      $or: orConditions,
    }).sort({ discountPercentage: -1 });

    if (session) {
      query = query.session(session);
    }

    const offers = await query.lean();
    return offers.length ? offers[0] : null;
  } catch {
    return null;
  }
}

export async function getBestActiveOffersForProducts(products, session = null) {
  try {
    if (!Array.isArray(products) || !products.length) return new Map();
    const now = new Date();
    const productIds = [];
    const categoryIds = [];

    for (const p of products) {
      if (!p) continue;
      if (p._id) productIds.push(p._id);
      const catId = p.category?._id || p.category;
      if (catId) categoryIds.push(catId);
    }

    if (!productIds.length && !categoryIds.length) return new Map();

    const orConditions = [];
    if (productIds.length) {
      orConditions.push({ offerType: "product", product: { $in: productIds } });
    }
    if (categoryIds.length) {
      orConditions.push({ offerType: "category", category: { $in: categoryIds } });
    }

    let query = Offer.find({
      isActive: true,
      isDeleted: false,
      startDate: { $lte: now },
      endDate: { $gte: now },
      $or: orConditions,
    }).sort({ discountPercentage: -1 });

    if (session) {
      query = query.session(session);
    }

    const activeOffers = await query.lean();

    const resultMap = new Map();
    for (const p of products) {
      if (!p || !p._id) continue;
      const pidStr = String(p._id);
      const catIdStr = p.category ? String(p.category._id || p.category) : null;

      const best = activeOffers.find((o) => {
        if (o.offerType === "product" && String(o.product) === pidStr) return true;
        if (o.offerType === "category" && catIdStr && String(o.category) === catIdStr) return true;
        return false;
      });
      if (best) {
        resultMap.set(pidStr, best);
      }
    }
    return resultMap;
  } catch {
    return new Map();
  }
}
