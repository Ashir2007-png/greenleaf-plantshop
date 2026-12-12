import mongoose from "mongoose";
import Wishlist from "../models/Wishlist.js";
import Product from "../models/Product.js";
import "../models/Category.js";
import { activeProducts, applyOfferToProduct, isObjectId, isProductActive } from "../utils/catalog.js";
import { addCartProduct } from "./cartService.js";
import { getBestActiveOffersForProducts } from "./offerService.js";

async function readActiveWishlistProducts(user, fields = "name price discountPrice stock images") {
  const wishlist = await Wishlist.findOne({ user })
    .populate({
      path: "products",
      match: activeProducts,
      select: `${fields} isPublished isDeleted isBlocked category`,
      populate: { path: "category", select: "name isDeleted" },
    })
    .lean();
  return (wishlist?.products ?? []).filter(isProductActive);
}

export async function readWishlist(user) {
  const activeItems = await readActiveWishlistProducts(user);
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
    ? [
        {
          $set: {
            products: {
              $cond: [
                { $in: [id, products] },
                { $filter: { input: products, cond: { $ne: ["$$this", id] } } },
                { $concatArrays: [products, [id]] },
              ],
            },
          },
        },
      ]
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
  return { isWishlisted, message, ...(await readWishlist(user)) };
}

export async function getWishlist({ user, countOnly = false } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators do not have a wishlist" } };
    }
    if (countOnly) {
      const products = await readActiveWishlistProducts(user._id, "_id");
      return { status: 200, body: { count: products.length } };
    }
    return { status: 200, body: await readWishlist(user._id) };
  } catch {
    return { status: 500, body: { message: "Could not fetch wishlist" } };
  }
}

export async function saveWishlist({ user, productId, toggle = false } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot modify wishlists" } };
    }
    if (!isObjectId(productId)) return { status: 400, body: { message: "Invalid product ID" } };
    const result = await addWishlistProduct(user._id, productId, toggle);
    if (!result) return { status: 404, body: { message: "This product is currently unavailable" } };
    return { status: 200, body: result };
  } catch {
    return { status: 500, body: { message: "Could not update wishlist" } };
  }
}

export async function removeFromWishlist({ user, productId } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot modify wishlists" } };
    }
    if (!isObjectId(productId)) return { status: 400, body: { message: "Invalid product ID" } };

    await Wishlist.updateOne({ user: user._id }, { $pull: { products: new mongoose.Types.ObjectId(productId) } });
    return { status: 200, body: { message: "Removed from wishlist", ...(await readWishlist(user._id)) } };
  } catch {
    return { status: 500, body: { message: "Could not remove from wishlist" } };
  }
}

export async function moveToCart({ user, productId } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot perform cart actions" } };
    }
    const product = await addCartProduct(user._id, productId);
    return { status: 200, body: { message: `${product.name} moved to cart`, ...(await readWishlist(user._id)) } };
  } catch (error) {
    return {
      status: error.status || 500,
      body: { message: error.status ? error.message : "Could not move item to cart" },
    };
  }
}

export async function clearWishlist({ user } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot modify wishlists" } };
    }
    await Wishlist.updateOne({ user: user._id }, { $set: { products: [] } });
    return { status: 200, body: { message: "Wishlist cleared", items: [], count: 0 } };
  } catch {
    return { status: 500, body: { message: "Could not clear wishlist" } };
  }
}

export async function moveAllToCart({ user } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot perform cart actions" } };
    }
    const wishlistData = await readWishlist(user._id);
    const inStock = wishlistData.items.filter((p) => p.stock > 0);
    if (!inStock.length) {
      return { status: 400, body: { message: "No in-stock specimens found to move" } };
    }
    let movedCount = 0;
    for (const item of inStock) {
      try {
        await addCartProduct(user._id, item._id);
        movedCount += 1;
      } catch {}
    }
    if (movedCount === 0) {
      return { status: 400, body: { message: "Could not move wishlisted items to cart" } };
    }
    return {
      status: 200,
      body: {
        message: `Moved ${movedCount} specimen${movedCount > 1 ? "s" : ""} to cart`,
        ...(await readWishlist(user._id)),
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not move all items to cart" } };
  }
}
