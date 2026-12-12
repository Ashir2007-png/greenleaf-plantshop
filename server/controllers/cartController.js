import * as cartService from "../services/cartService.js";

export const { CartError, readCheckoutCart, addCartProduct } = cartService;

export async function getCart(req, res) {
  const result = await cartService.getCart({ user: req.user });
  return res.status(result.status).json(result.body);
}

export async function getCartCount(req, res) {
  const result = await cartService.getCart({ user: req.user, countOnly: true });
  return res.set("Cache-Control", "private, no-store").status(result.status).json(result.body);
}

export async function addToCart(req, res) {
  const result = await cartService.addToCart({
    user: req.user,
    productId: req.body?.productId,
    quantity: req.body?.quantity,
  });
  return res.status(result.status).json(result.body);
}

export async function updateCartItemQuantity(req, res) {
  const result = await cartService.updateCartItemQuantity({
    user: req.user,
    productId: req.params.productId,
    quantity: req.body?.quantity,
  });
  return res.status(result.status).json(result.body);
}

export async function removeFromCart(req, res) {
  const result = await cartService.removeFromCart({
    user: req.user,
    productId: req.params.productId,
  });
  return res.status(result.status).json(result.body);
}

export async function clearCart(req, res) {
  const result = await cartService.clearCart({ user: req.user });
  return res.status(result.status).json(result.body);
}

export async function validateCheckoutCart(req, res) {
  const result = await cartService.validateCheckoutCart({
    user: req.user,
    selectedProductIds: req.body?.selectedProductIds,
  });
  return res.status(result.status).json(result.body);
}
