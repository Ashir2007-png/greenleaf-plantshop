import * as wishlistService from "../services/wishlistService.js";

export async function getWishlist(req, res) {
  const result = await wishlistService.getWishlist({ user: req.user });
  return res.status(result.status).json(result.body);
}

export async function getWishlistCount(req, res) {
  const result = await wishlistService.getWishlist({ user: req.user, countOnly: true });
  return res.set("Cache-Control", "private, no-store").status(result.status).json(result.body);
}

export async function toggleWishlist(req, res) {
  const result = await wishlistService.saveWishlist({
    user: req.user,
    productId: req.body?.productId,
    toggle: true,
  });
  return res.status(result.status).json(result.body);
}

export async function addToWishlist(req, res) {
  const result = await wishlistService.saveWishlist({
    user: req.user,
    productId: req.body?.productId,
    toggle: false,
  });
  return res.status(result.status).json(result.body);
}

export async function removeFromWishlist(req, res) {
  const result = await wishlistService.removeFromWishlist({
    user: req.user,
    productId: req.params.productId,
  });
  return res.status(result.status).json(result.body);
}

export async function moveToCart(req, res) {
  const result = await wishlistService.moveToCart({
    user: req.user,
    productId: req.params.productId,
  });
  return res.status(result.status).json(result.body);
}

export async function clearWishlist(req, res) {
  const result = await wishlistService.clearWishlist({ user: req.user });
  return res.status(result.status).json(result.body);
}

export async function moveAllToCart(req, res) {
  const result = await wishlistService.moveAllToCart({ user: req.user });
  return res.status(result.status).json(result.body);
}
