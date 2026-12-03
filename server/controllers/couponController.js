import Coupon from "../models/Coupon.js";
import { calculateOrderBreakdown, parseIstEndDate, parseIstStartDate } from "../utils/catalog.js";

export async function getAdminCoupons(req, res) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const search = (req.query.search || "").trim();
    const status = req.query.status;

    const filter = { isDeleted: false };
    if (search) {
      filter.$or = [
        { code: { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
      ];
    }
    if (status === "active") {
      filter.isActive = true;
      filter.expiryDate = { $gte: new Date() };
    } else if (status === "expired") {
      filter.expiryDate = { $lt: new Date() };
    } else if (status === "disabled") {
      filter.isActive = false;
    }

    const [total, allCouponsCount, activeNowCount, redemptionAgg] = await Promise.all([
      Coupon.countDocuments(filter),
      Coupon.countDocuments({ isDeleted: false }),
      Coupon.countDocuments({ isDeleted: false, isActive: true, expiryDate: { $gte: new Date() } }),
      Coupon.aggregate([
        { $match: { isDeleted: false } },
        { $group: { _id: null, totalRedeemed: { $sum: { $ifNull: ["$usedCount", 0] } } } },
      ]),
    ]);
    const coupons = await Coupon.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    return res.json({
      success: true,
      coupons,
      stats: {
        totalCoupons: allCouponsCount,
        activeCoupons: activeNowCount,
        totalRedeemed: redemptionAgg[0]?.totalRedeemed || 0,
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to fetch coupons" });
  }
}

export async function createCoupon(req, res) {
  try {
    const {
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
    } = req.body;

    if (!code || typeof code !== "string" || !code.trim()) {
      return res.status(400).json({ message: "Coupon code is required" });
    }
    const cleanCode = code.trim().toUpperCase();

    const existing = await Coupon.findOne({ code: cleanCode, isDeleted: false });
    if (existing) {
      return res.status(409).json({ message: "A coupon with this code already exists" });
    }

    const parsedDiscountValue = Number(discountValue);
    if (isNaN(parsedDiscountValue) || parsedDiscountValue <= 0) {
      return res.status(400).json({ message: "Valid discount value is required" });
    }
    if (discountType === "percentage" && parsedDiscountValue > 90) {
      return res.status(400).json({ message: "Percentage discount cannot exceed 90%" });
    }

    if (!expiryDate) {
      return res.status(400).json({ message: "Expiry date is required" });
    }
    const expiry = parseIstEndDate(expiryDate);
    if (isNaN(expiry.getTime()) || expiry <= new Date()) {
      return res.status(400).json({ message: "Expiry date must be in the future" });
    }

    const parsedStartDate = startDate ? parseIstStartDate(startDate) : new Date();
    if (isNaN(parsedStartDate.getTime())) {
      return res.status(400).json({ message: "Invalid start date" });
    }

    const coupon = await Coupon.create({
      code: cleanCode,
      description: (description || "").trim(),
      discountType: discountType === "flat" ? "flat" : "percentage",
      discountValue: parsedDiscountValue,
      minOrderAmount: Math.max(0, Number(minOrderAmount) || 0),
      maxDiscountAmount: Math.max(0, Number(maxDiscountAmount) || 0),
      startDate: parsedStartDate,
      expiryDate: expiry,
      usageLimit: Math.max(1, Number(usageLimit) || 100),
      userUsageLimit: Math.max(1, Number(userUsageLimit) || 1),
    });

    return res.status(201).json({
      success: true,
      message: "Coupon created successfully",
      coupon,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "A coupon with this code already exists" });
    }
    return res.status(500).json({ message: error.message || "Failed to create coupon" });
  }
}

export async function updateCoupon(req, res) {
  try {
    const { id } = req.params;
    const {
      description,
      discountType,
      discountValue,
      minOrderAmount,
      maxDiscountAmount,
      expiryDate,
      usageLimit,
      userUsageLimit,
    } = req.body;

    const coupon = await Coupon.findOne({ _id: id, isDeleted: false });
    if (!coupon) {
      return res.status(404).json({ message: "Coupon not found" });
    }

    if (discountValue !== undefined) {
      const parsed = Number(discountValue);
      if (isNaN(parsed) || parsed <= 0) {
        return res.status(400).json({ message: "Valid discount value is required" });
      }
      if (discountType === "percentage" && parsed > 90) {
        return res.status(400).json({ message: "Percentage discount cannot exceed 90%" });
      }
      coupon.discountValue = parsed;
    }

    if (discountType) coupon.discountType = discountType === "flat" ? "flat" : "percentage";
    if (description !== undefined) coupon.description = description.trim();
    if (minOrderAmount !== undefined) coupon.minOrderAmount = Math.max(0, Number(minOrderAmount) || 0);
    if (maxDiscountAmount !== undefined) coupon.maxDiscountAmount = Math.max(0, Number(maxDiscountAmount) || 0);
    if (usageLimit !== undefined) coupon.usageLimit = Math.max(1, Number(usageLimit) || 1);
    if (userUsageLimit !== undefined) coupon.userUsageLimit = Math.max(1, Number(userUsageLimit) || 1);

    if (expiryDate) {
      const expiry = parseIstEndDate(expiryDate);
      if (isNaN(expiry.getTime())) {
        return res.status(400).json({ message: "Invalid expiry date" });
      }
      coupon.expiryDate = expiry;
    }

    await coupon.save();
    return res.json({
      success: true,
      message: "Coupon updated successfully",
      coupon,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to update coupon" });
  }
}

export async function toggleCouponStatus(req, res) {
  try {
    const { id } = req.params;
    const coupon = await Coupon.findOne({ _id: id, isDeleted: false });
    if (!coupon) {
      return res.status(404).json({ message: "Coupon not found" });
    }

    coupon.isActive = !coupon.isActive;
    await coupon.save();

    return res.json({
      success: true,
      message: `Coupon ${coupon.isActive ? "activated" : "deactivated"} successfully`,
      coupon,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to toggle coupon status" });
  }
}

export async function deleteCoupon(req, res) {
  try {
    const { id } = req.params;
    const coupon = await Coupon.findOne({ _id: id, isDeleted: false });
    if (!coupon) {
      return res.status(404).json({ message: "Coupon not found" });
    }

    coupon.isDeleted = true;
    await coupon.save();

    return res.json({
      success: true,
      message: "Coupon deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to delete coupon" });
  }
}

export async function getActiveCoupons(req, res) {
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

    return res.json({
      success: true,
      coupons,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to fetch active coupons" });
  }
}

export async function validateCoupon(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const code = (req.body.code || "").trim().toUpperCase();
    const subtotal = Math.round(Math.max(0, Number(req.body.subtotal) || 0) * 100) / 100;

    if (!code) {
      return res.status(400).json({ message: "Enter a coupon code" });
    }

    const now = new Date();
    const coupon = await Coupon.findOne({
      code,
      isActive: true,
      isDeleted: false,
    });

    if (!coupon) {
      return res.status(404).json({ message: "Invalid or inactive coupon code" });
    }

    if (coupon.startDate && coupon.startDate > now) {
      return res.status(400).json({ message: "This coupon promotion has not started yet" });
    }

    if (coupon.expiryDate < now) {
      return res.status(400).json({ message: "This coupon has expired" });
    }

    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      return res.status(400).json({ message: "This coupon has reached its total usage limit" });
    }

    if (userId) {
      const userUses = (coupon.usedBy || []).filter((u) => u.user.toString() === userId.toString()).length;
      if (userUses >= coupon.userUsageLimit) {
        return res.status(400).json({
          message: `You have already used this coupon maximum allowed times (${coupon.userUsageLimit})`,
        });
      }
    }

    const subtotalPaise = Math.round(subtotal * 100);
    const minOrderPaise = Math.round((Number(coupon.minOrderAmount) || 0) * 100);
    if (subtotalPaise < minOrderPaise) {
      return res.status(400).json({
        message: `Minimum order amount of ₹${coupon.minOrderAmount.toFixed(2)} required for this coupon`,
      });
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

    return res.json({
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
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to validate coupon" });
  }
}
