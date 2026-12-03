import Offer from "../models/Offer.js";
import Product from "../models/Product.js";
import Category from "../models/Category.js";
import { parseIstEndDate, parseIstStartDate } from "../utils/catalog.js";
import { invalidateCatalogCache } from "./productController.js";

export async function getAdminOffers(req, res) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const search = (req.query.search || "").trim();
    const type = req.query.type;

    const filter = { isDeleted: false };
    if (search) {
      filter.title = { $regex: search, $options: "i" };
    }
    if (type && ["product", "category", "referral"].includes(type)) {
      filter.offerType = type;
    }

    const now = new Date();
    const [total, totalOffers, activeOffers, productOffers, categoryOffers] = await Promise.all([
      Offer.countDocuments(filter),
      Offer.countDocuments({ isDeleted: false }),
      Offer.countDocuments({ isDeleted: false, isActive: true, endDate: { $gte: now } }),
      Offer.countDocuments({ isDeleted: false, offerType: "product" }),
      Offer.countDocuments({ isDeleted: false, offerType: "category" }),
    ]);
    const offers = await Offer.find(filter)
      .populate("product", "name images price")
      .populate("category", "name")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    return res.json({
      success: true,
      offers,
      stats: {
        totalOffers,
        activeOffers,
        productOffers,
        categoryOffers,
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to fetch offers" });
  }
}

export async function createOffer(req, res) {
  try {
    const { title, offerType, discountPercentage, product, category, startDate, endDate } = req.body;

    if (!title || typeof title !== "string" || !title.trim()) {
      return res.status(400).json({ message: "Offer title is required" });
    }

    if (!["product", "category", "referral"].includes(offerType)) {
      return res.status(400).json({ message: "Offer type must be product, category, or referral" });
    }

    const discount = Number(discountPercentage);
    if (isNaN(discount) || discount < 1 || discount > 90) {
      return res.status(400).json({ message: "Discount percentage must be between 1% and 90%" });
    }

    if (offerType === "product") {
      if (!product) return res.status(400).json({ message: "Target product is required for product offer" });
      const prodExists = await Product.findOne({ _id: product, isDeleted: false });
      if (!prodExists) return res.status(404).json({ message: "Selected product does not exist" });
    }

    if (offerType === "category") {
      if (!category) return res.status(400).json({ message: "Target category is required for category offer" });
      const catExists = await Category.findOne({ _id: category, isDeleted: false });
      if (!catExists) return res.status(404).json({ message: "Selected category does not exist" });
    }

    if (!endDate) {
      return res.status(400).json({ message: "End date is required" });
    }
    const end = parseIstEndDate(endDate);
    if (isNaN(end.getTime()) || end <= new Date()) {
      return res.status(400).json({ message: "End date must be in the future" });
    }

    const parsedStart = startDate ? parseIstStartDate(startDate) : new Date();
    if (isNaN(parsedStart.getTime())) {
      return res.status(400).json({ message: "Invalid start date" });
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

    return res.status(201).json({
      success: true,
      message: "Offer created successfully",
      offer,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to create offer" });
  }
}

export async function updateOffer(req, res) {
  try {
    const { id } = req.params;
    const { title, discountPercentage, endDate, product, category, offerType } = req.body;

    const offer = await Offer.findOne({ _id: id, isDeleted: false });
    if (!offer) {
      return res.status(404).json({ message: "Offer not found" });
    }

    if (title !== undefined) offer.title = title.trim();

    if (discountPercentage !== undefined) {
      const discount = Number(discountPercentage);
      if (isNaN(discount) || discount < 1 || discount > 90) {
        return res.status(400).json({ message: "Discount percentage must be between 1% and 90%" });
      }
      offer.discountPercentage = discount;
    }

    if (endDate) {
      const end = parseIstEndDate(endDate);
      if (isNaN(end.getTime())) {
        return res.status(400).json({ message: "Invalid end date" });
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
          return res.status(400).json({ message: "Product is required for product offer" });
        }
        offer.product = prodId;
        offer.set("category", undefined);
      } else if (targetType === "category") {
        const catId = category || (previousType === "category" ? offer.category : undefined);
        if (!catId) {
          return res.status(400).json({ message: "Category is required for category offer" });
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

    return res.json({
      success: true,
      message: "Offer updated successfully",
      offer,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to update offer" });
  }
}

export async function toggleOfferStatus(req, res) {
  try {
    const { id } = req.params;
    const offer = await Offer.findOne({ _id: id, isDeleted: false });
    if (!offer) {
      return res.status(404).json({ message: "Offer not found" });
    }

    offer.isActive = !offer.isActive;
    await offer.save();
    invalidateCatalogCache();

    return res.json({
      success: true,
      message: `Offer ${offer.isActive ? "activated" : "deactivated"} successfully`,
      offer,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to toggle offer status" });
  }
}

export async function deleteOffer(req, res) {
  try {
    const { id } = req.params;
    const offer = await Offer.findOne({ _id: id, isDeleted: false });
    if (!offer) {
      return res.status(404).json({ message: "Offer not found" });
    }

    offer.isDeleted = true;
    await offer.save();
    invalidateCatalogCache();

    return res.json({
      success: true,
      message: "Offer deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to delete offer" });
  }
}

export async function getActiveOffers(req, res) {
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

    return res.json({
      success: true,
      offers,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to fetch active offers" });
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
