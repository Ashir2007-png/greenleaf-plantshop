import mongoose from "mongoose";
import Wishlist from "../models/Wishlist.js";
import Product from "../models/Product.js";
import "../models/Category.js";
import { activeProducts, applyOfferToProduct, isObjectId, isProductActive } from "../utils/catalog.js";
import { addCartProduct } from "./cartController.js";
import { getBestActiveOffersForProducts } from "./offerController.js";

async function readWishlist(user) {
  const wishlist = await Wishlist.findOne({ user })
    .populate({
      path: "products",
      match: activeProducts,
      select: "name price discountPrice stock images isPublished isDeleted isBlocked category",
      populate: { path: "category", select: "name isDeleted" },
    })
    .lean();
  const activeItems = (wishlist?.products ?? []).filter(isProductActive);
  const offerMap = await getBestActiveOffersForProducts(activeItems);
  const items = activeItems.map((product) => {
    const offer = offerMap.get(String(product._id));
    const { effectivePrice: resolvedPrice, activeOffer } = applyOfferToProduct(product, offer);
    return {
      ...product,
      activeOffer,
      effectivePrice: resolvedPrice,
      discountPrice: resolvedPrice < product.price ? resolvedPrice : product.discountPrice,
    };
  });
  return { items, count: items.length };
}

async function addWishlistProduct(user, productId, toggle = false) {
  const product = await Product.findOne({ _id: productId, ...activeProducts })
    .populate("category", "isDeleted");
  if (!isProductActive(product)) return null;

  const id = product._id;
  const products = { $ifNull: ["$products", []] };
  const update = toggle
    ? [{ $set: { products: { $cond: [
      { $in: [id, products] },
      { $filter: { input: products, cond: { $ne: ["$$this", id] } } },
      { $concatArrays: [products, [id]] },
    ] } } }]
    : { $addToSet: { products: id } };

  const options = { upsert: true, returnDocument: "after" };
  if (toggle) options.updatePipeline = true;
  let updated;
  try {
    updated = await Wishlist.findOneAndUpdate({ user }, update, options);
  } catch (error) {
    if (error.code !== 11000) throw error;
    updated = await Wishlist.findOneAndUpdate({ user }, update, { ...options, upsert: false });
  }

  const isWishlisted = updated.products.some((entry) => entry.equals(id));
  const message = isWishlisted ? "Added to wishlist" : "Removed from wishlist";
  return { isWishlisted, message, ...await readWishlist(user) };
}

export async function getWishlist(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators do not have a wishlist" });
    }
    return res.json(await readWishlist(req.user._id));
  } catch {
    return res.status(500).json({ message: "Could not fetch wishlist" });
  }
}

async function saveWishlist(req, res, toggle) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot modify wishlists" });
    }
    const productId = req.body?.productId;
    if (!isObjectId(productId)) return res.status(400).json({ message: "Invalid product ID" });
    const result = await addWishlistProduct(req.user._id, productId, toggle);
    if (!result) return res.status(404).json({ message: "This product is currently unavailable" });
    return res.json(result);
  } catch {
    return res.status(500).json({ message: "Could not update wishlist" });
  }
}

export function toggleWishlist(req, res) {
  return saveWishlist(req, res, true);
}

export function addToWishlist(req, res) {
  return saveWishlist(req, res, false);
}

export async function removeFromWishlist(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot modify wishlists" });
    }
    const { productId } = req.params;
    const user = req.user._id;
    if (!isObjectId(productId)) return res.status(400).json({ message: "Invalid product ID" });

    await Wishlist.updateOne({ user }, { $pull: { products: new mongoose.Types.ObjectId(productId) } });
    return res.json({ message: "Removed from wishlist", ...await readWishlist(user) });
  } catch {
    return res.status(500).json({ message: "Could not remove from wishlist" });
  }
}

export async function moveToCart(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot perform cart actions" });
    }
    const user = req.user._id;
    const product = await addCartProduct(user, req.params.productId);
    return res.json({ message: `${product.name} moved to cart`, ...await readWishlist(user) });
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.status ? error.message : "Could not move item to cart",
    });
  }
}

export async function clearWishlist(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot modify wishlists" });
    }
    const user = req.user._id;
    await Wishlist.updateOne({ user }, { $set: { products: [] } });
    return res.json({ message: "Wishlist cleared", items: [], count: 0 });
  } catch {
    return res.status(500).json({ message: "Could not clear wishlist" });
  }
}

export async function moveAllToCart(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot perform cart actions" });
    }
    const user = req.user._id;
    const wishlistData = await readWishlist(user);
    const inStock = wishlistData.items.filter((p) => p.stock > 0);
    if (!inStock.length) {
      return res.status(400).json({ message: "No in-stock specimens found to move" });
    }
    for (const item of inStock) {
      try {
        await addCartProduct(user, item._id);
      } catch {}
    }
    return res.json({
      message: `Moved ${inStock.length} specimen${inStock.length > 1 ? "s" : ""} to cart`,
      ...await readWishlist(user),
    });
  } catch {
    return res.status(500).json({ message: "Could not move all items to cart" });
  }
}
