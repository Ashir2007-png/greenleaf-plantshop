import mongoose from "mongoose";
import Wishlist from "../models/Wishlist.js";
import Product from "../models/Product.js";
import Category from "../models/Category.js";
import { isObjectId, isProductVisible, visibleProducts } from "../utils/catalog.js";
import { addCartProduct } from "./cartController.js";

async function readWishlist(user) {
  const wishlist = await Wishlist.findOne({ user }).populate({
    path: "products",
    match: visibleProducts,
    select: "name price discountPrice stock images isPublished category",
    populate: { path: "category", select: "name isDeleted" },
  });
  const items = (wishlist?.products ?? []).filter(isProductVisible);
  return { items, count: items.length };
}

async function addWishlistProduct(user, productId, toggle = false) {
  const product = await Product.findOne({ _id: productId, ...visibleProducts })
    .populate("category", "isDeleted");
  if (!isProductVisible(product)) return null;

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
