import Coupon from "../models/Coupon.js";
import { calculateOrderBreakdown, escapeRegex, numericValue, parseIstEndDate, parseIstStartDate } from "../utils/catalog.js";

export async function getAdminCoupons({ page: rawPage = 1, limit: rawLimit = 10, search: rawSearch = "", status } = {}) {
  try {
    const page = Math.max(1, parseInt(rawPage, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(rawLimit, 10) || 10));
    const search = typeof rawSearch === "string" ? rawSearch.trim().slice(0, 120) : "";

    const filter = { isDeleted: false };
    if (search) {
      const safeSearch = escapeRegex(search);
      filter.$or = [
        { code: { $regex: safeSearch, $options: "i" } },
        { description: { $regex: safeSearch, $options: "i" } },
      ];
    }
    const now = new Date();
    if (status === "active") {
      filter.isActive = true;
      filter.expiryDate = { $gte: now };
    } else if (status === "expired") {
      filter.expiryDate = { $lt: now };
    } else if (status === "disabled") {
      filter.isActive = false;
    }

    const [statsAgg, pageFacet] = await Promise.all([
      Coupon.aggregate([
        { $match: { isDeleted: false } },
        {
          $group: {
            _id: null,
            totalCoupons: { $sum: 1 },
            activeCoupons: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ["$isActive", true] }, { $gte: ["$expiryDate", now] }] },
                  1,
                  0,
                ],
              },
            },
            totalRedeemed: { $sum: { $ifNull: ["$usedCount", 0] } },
          },
        },
      ]),
      Coupon.aggregate([
        { $match: filter },
        {
          $facet: {
            total: [{ $count: "count" }],
            coupons: [
              { $sort: { createdAt: -1 } },
              { $skip: (page - 1) * limit },
              { $limit: limit },
            ],
          },
        },
      ]),
    ]);

    const total = pageFacet?.[0]?.total?.[0]?.count || 0;
    const coupons = pageFacet?.[0]?.coupons || [];
    const statsDoc = statsAgg?.[0] || {};

    return {
      status: 200,
      body: {
        success: true,
        coupons,
        stats: {
          totalCoupons: statsDoc.totalCoupons || 0,
          activeCoupons: statsDoc.activeCoupons || 0,
          totalRedeemed: statsDoc.totalRedeemed || 0,
        },
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit) || 1,
        },
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to fetch coupons" } };
  }
}

function validateCouponRules({
  discountType,
  discountValue,
  minOrderAmount,
  maxDiscountAmount,
  usageLimit,
  userUsageLimit,
}) {
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return "Valid discount value is required";
  }
  if (discountType === "percentage" && discountValue > 90) {
    return "Percentage discount cannot exceed 90%";
  }
  if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) {
    return "Minimum purchase amount must be a valid non-negative number";
  }
  if (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount < 0) {
    return "Maximum discount cap must be a valid non-negative number";
  }
  if (discountType === "flat" && minOrderAmount <= discountValue) {
    return "Minimum purchase amount must be greater than the discount amount";
  }
  if (discountType === "percentage" && maxDiscountAmount > 0 && minOrderAmount <= maxDiscountAmount) {
    return "Minimum purchase amount must be greater than the maximum discount amount";
  }
  if (!Number.isSafeInteger(usageLimit) || usageLimit < 1) {
    return "Total usage limit must be a whole number of at least 1";
  }
  if (!Number.isSafeInteger(userUsageLimit) || userUsageLimit < 1) {
    return "Limit per customer must be a whole number of at least 1";
  }
  if (userUsageLimit > usageLimit) {
    return "Limit per customer cannot exceed total usage limit";
  }
  return null;
}

export async function createCoupon({
  code,
  description,
  discountType,
  discountValue,
  minOrderAmount,
  maxDiscountAmount,
  startDate,
  expiryDate,
  usageLimit,
  userUsageLimit,
} = {}) {
  try {
    if (!code || typeof code !== "string" || !code.trim()) {
      return { status: 400, body: { message: "Coupon code is required" } };
    }
    const cleanCode = code.trim().toUpperCase();

    const existing = await Coupon.findOne({ code: cleanCode, isDeleted: false }).select("_id").lean();
    if (existing) {
      return { status: 409, body: { message: "A coupon with this code already exists" } };
    }

    const normalizedType = discountType === "flat" ? "flat" : "percentage";
    const parsedDiscountValue = Number(discountValue);
    const parsedMinOrderAmount =
      minOrderAmount === undefined || minOrderAmount === "" ? 0 : Number(minOrderAmount);
    const parsedMaxDiscountAmount =
      maxDiscountAmount === undefined || maxDiscountAmount === "" ? 0 : Number(maxDiscountAmount);
    const parsedUsageLimit =
      usageLimit === undefined || usageLimit === "" ? 100 : numericValue(usageLimit);
    const parsedUserUsageLimit =
      userUsageLimit === undefined || userUsageLimit === "" ? 1 : numericValue(userUsageLimit);

    const validationError = validateCouponRules({
      discountType: normalizedType,
      discountValue: parsedDiscountValue,
      minOrderAmount: parsedMinOrderAmount,
      maxDiscountAmount: parsedMaxDiscountAmount,
      usageLimit: parsedUsageLimit,
      userUsageLimit: parsedUserUsageLimit,
    });
    if (validationError) {
      return { status: 400, body: { message: validationError } };
    }

    if (!expiryDate) {
      return { status: 400, body: { message: "Expiry date is required" } };
    }
    const expiry = parseIstEndDate(expiryDate);
    if (isNaN(expiry.getTime()) || expiry <= new Date()) {
      return { status: 400, body: { message: "Expiry date must be in the future" } };
    }

    const parsedStartDate = startDate ? parseIstStartDate(startDate) : new Date();
    if (isNaN(parsedStartDate.getTime())) {
      return { status: 400, body: { message: "Invalid start date" } };
    }

    const coupon = await Coupon.create({
      code: cleanCode,
      description: (description || "").trim(),
      discountType: normalizedType,
      discountValue: parsedDiscountValue,
      minOrderAmount: parsedMinOrderAmount,
      maxDiscountAmount: normalizedType === "percentage" ? parsedMaxDiscountAmount : 0,
      startDate: parsedStartDate,
      expiryDate: expiry,
      usageLimit: parsedUsageLimit,
      userUsageLimit: parsedUserUsageLimit,
    });

    return {
      status: 201,
      body: {
        success: true,
        message: "Coupon created successfully",
        coupon,
      },
    };
  } catch (error) {
    if (error.code === 11000) {
      return { status: 409, body: { message: "A coupon with this code already exists" } };
    }
    return { status: 500, body: { message: error.message || "Failed to create coupon" } };
  }
}

export async function updateCoupon({
  id,
  description,
  discountType,
  discountValue,
  minOrderAmount,
  maxDiscountAmount,
  expiryDate,
  usageLimit,
  userUsageLimit,
} = {}) {
  try {
    const coupon = await Coupon.findOne({ _id: id, isDeleted: false });
    if (!coupon) {
      return { status: 404, body: { message: "Coupon not found" } };
    }

    const nextType = discountType ? (discountType === "flat" ? "flat" : "percentage") : coupon.discountType;
    const nextDiscountValue = discountValue !== undefined ? Number(discountValue) : coupon.discountValue;
    const nextMinOrderAmount =
      minOrderAmount !== undefined
        ? minOrderAmount === "" ? 0 : Number(minOrderAmount)
        : Number(coupon.minOrderAmount || 0);
    const nextMaxDiscountAmount =
      maxDiscountAmount !== undefined
        ? maxDiscountAmount === "" ? 0 : Number(maxDiscountAmount)
        : Number(coupon.maxDiscountAmount || 0);
    const nextUsageLimit =
      usageLimit !== undefined ? numericValue(usageLimit) : Number(coupon.usageLimit || 1);
    const nextUserUsageLimit =
      userUsageLimit !== undefined ? numericValue(userUsageLimit) : Number(coupon.userUsageLimit || 1);

    const validationError = validateCouponRules({
      discountType: nextType,
      discountValue: nextDiscountValue,
      minOrderAmount: nextMinOrderAmount,
      maxDiscountAmount: nextMaxDiscountAmount,
      usageLimit: nextUsageLimit,
      userUsageLimit: nextUserUsageLimit,
    });
    if (validationError) {
      return { status: 400, body: { message: validationError } };
    }

    coupon.discountType = nextType;
    coupon.discountValue = nextDiscountValue;
    coupon.minOrderAmount = nextMinOrderAmount;
    coupon.maxDiscountAmount = nextType === "percentage" ? nextMaxDiscountAmount : 0;
    coupon.usageLimit = nextUsageLimit;
    coupon.userUsageLimit = nextUserUsageLimit;
    if (description !== undefined) coupon.description = String(description).trim();

    if (expiryDate) {
      const expiry = parseIstEndDate(expiryDate);
      if (isNaN(expiry.getTime())) {
        return { status: 400, body: { message: "Invalid expiry date" } };
      }
      coupon.expiryDate = expiry;
    }

    await coupon.save();
    return {
      status: 200,
      body: {
        success: true,
        message: "Coupon updated successfully",
        coupon,
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to update coupon" } };
  }
}

export async function toggleCouponStatus({ id } = {}) {
  try {
    const coupon = await Coupon.findOne({ _id: id, isDeleted: false });
    if (!coupon) {
      return { status: 404, body: { message: "Coupon not found" } };
    }

    coupon.isActive = !coupon.isActive;
    await coupon.save();

    return {
      status: 200,
      body: {
        success: true,
        message: `Coupon ${coupon.isActive ? "activated" : "deactivated"} successfully`,
        coupon,
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to toggle coupon status" } };
  }
}

export async function deleteCoupon({ id } = {}) {
  try {
    const coupon = await Coupon.findOne({ _id: id, isDeleted: false });
    if (!coupon) {
      return { status: 404, body: { message: "Coupon not found" } };
    }

    coupon.isDeleted = true;
    await coupon.save();

    return {
      status: 200,
      body: {
        success: true,
        message: "Coupon deleted successfully",
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to delete coupon" } };
  }
}

export async function getActiveCoupons() {
  try {
    const now = new Date();
    const coupons = await Coupon.find({
      isActive: true,
      isDeleted: false,
      startDate: { $lte: now },
      expiryDate: { $gte: now },
      $expr: {
        $or: [
          { $lte: ["$usageLimit", 0] },
          { $lt: ["$usedCount", "$usageLimit"] },
        ],
      },
    })
      .select("code description discountType discountValue minOrderAmount maxDiscountAmount expiryDate")
      .sort({ discountValue: -1 })
      .lean();

    return {
      status: 200,
      body: {
        success: true,
        coupons,
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to fetch active coupons" } };
  }
}

export async function validateCoupon({ userId, code: rawCode, subtotal: rawSubtotal } = {}) {
  try {
    const code = (rawCode || "").trim().toUpperCase();
    const subtotal = Math.round(Math.max(0, Number(rawSubtotal) || 0) * 100) / 100;

    if (!code) {
      return { status: 400, body: { message: "Enter a coupon code" } };
    }

    const now = new Date();
    const coupon = await Coupon.findOne({
      code,
      isActive: true,
      isDeleted: false,
    });

    if (!coupon) {
      return { status: 404, body: { message: "Invalid or inactive coupon code" } };
    }

    if (coupon.startDate && coupon.startDate > now) {
      return { status: 400, body: { message: "This coupon promotion has not started yet" } };
    }

    if (coupon.expiryDate < now) {
      return { status: 400, body: { message: "This coupon has expired" } };
    }

    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      return { status: 400, body: { message: "This coupon has reached its total usage limit" } };
    }

    if (userId) {
      const userUses = (coupon.usedBy || []).filter((u) => u.user.toString() === userId.toString()).length;
      if (userUses >= coupon.userUsageLimit) {
        return {
          status: 400,
          body: {
            message: `You have already used this coupon maximum allowed times (${coupon.userUsageLimit})`,
          },
        };
      }
    }

    const subtotalPaise = Math.round(subtotal * 100);
    const minOrderPaise = Math.round((Number(coupon.minOrderAmount) || 0) * 100);
    if (subtotalPaise < minOrderPaise) {
      return {
        status: 400,
        body: {
          message: `Minimum order amount of ₹${coupon.minOrderAmount.toFixed(2)} required for this coupon`,
        },
      };
    }

    let discountAmount = 0;
    if (coupon.discountType === "percentage") {
      discountAmount = Math.round((subtotal * coupon.discountValue) / 100);
      if (coupon.maxDiscountAmount > 0 && discountAmount > coupon.maxDiscountAmount) {
        discountAmount = coupon.maxDiscountAmount;
      }
    } else {
      discountAmount = Number(coupon.discountValue) || 0;
    }

    discountAmount = Math.round(Math.min(discountAmount, subtotal) * 100) / 100;

    return {
      status: 200,
      body: {
        success: true,
        valid: true,
        coupon: {
          id: coupon._id,
          code: coupon.code,
          description: coupon.description,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          minOrderAmount: coupon.minOrderAmount,
          maxDiscountAmount: coupon.maxDiscountAmount,
        },
        discountAmount,
        subtotal,
        discountedSubtotal: Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100),
        breakdown: calculateOrderBreakdown(subtotal, discountAmount),
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to validate coupon" } };
  }
}
