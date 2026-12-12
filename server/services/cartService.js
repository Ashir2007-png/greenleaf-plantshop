import Cart from "../models/Cart.js";
import Product from "../models/Product.js";
import "../models/Category.js";
import Wishlist from "../models/Wishlist.js";
import {
  MAX_QUANTITY_PER_ITEM,
  FREE_SHIPPING_THRESHOLD,
  STANDARD_SHIPPING_FEE,
  applyOfferToProduct,
  calculateOrderBreakdown,
  isObjectId,
  isProductVisible,
  numericValue,
} from "../utils/catalog.js";
import {
  getBestActiveOfferForProduct,
  getBestActiveOffersForProducts,
} from "./offerService.js";

const cartProducts = {
  path: "items.product",
  select: "name price discountPrice stock images isPublished isDeleted isBlocked category",
  populate: { path: "category", select: "name isDeleted" },
  transform: (product, id) => product ?? { _id: id, name: "Unavailable product", stock: 0 },
};

export class CartError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function errorResponse(error, fallbackMessage) {
  return {
    status: error instanceof CartError ? error.status : 500,
    body: { message: error instanceof CartError ? error.message : fallbackMessage },
  };
}

export async function calculateCartTotals(cart, session = null) {
  const products = (cart?.items || []).map((item) => item.product).filter(Boolean);
  const offerMap = await getBestActiveOffersForProducts(products, session);

  const items = (cart?.items || []).map(({ product, quantity }) => {
    const isAvailable = isProductVisible(product);
    const hasSufficientStock = isAvailable && product.stock >= quantity;
    const offer = product?._id ? offerMap.get(String(product._id)) : null;
    const { effectivePrice: unitPrice, activeOffer } = applyOfferToProduct(product, offer);
    const validPrice = Number.isFinite(unitPrice) && unitPrice >= 0;
    let validationMessage = null;

    if (!isAvailable) {
      validationMessage = "This product is no longer available";
    } else if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_ITEM) {
      validationMessage = `Maximum ${MAX_QUANTITY_PER_ITEM} units per item`;
    } else if (!hasSufficientStock) {
      validationMessage = `Only ${product.stock} items in stock`;
    } else if (!validPrice) {
      validationMessage = "Price is currently unavailable";
    }

    return {
      product: {
        _id: product._id,
        name: product.name,
        price: product.price,
        discountPrice: unitPrice < product.price ? unitPrice : product.discountPrice,
        effectivePrice: validPrice && isAvailable ? unitPrice : null,
        activeOffer,
        stock: product.stock,
        images: product.images,
        category: product.category ? { _id: product.category._id, name: product.category.name } : null,
      },
      quantity,
      itemTotal: validPrice && isAvailable ? (Math.round(unitPrice * 100) * quantity) / 100 : null,
      isAvailable,
      hasSufficientStock,
      validationMessage,
    };
  });

  const subtotal = items.reduce(
    (sum, item) => (item.validationMessage ? sum : sum + Math.round(item.itemTotal * 100)),
    0
  ) / 100;
  const breakdown = calculateOrderBreakdown(subtotal);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const outOfStockIssues = items.filter((item) => item.validationMessage);

  return {
    items,
    itemCount,
    itemsCount: itemCount,
    subtotal: breakdown.subtotal,
    shipping: breakdown.shipping,
    shippingFee: breakdown.shipping,
    tax: breakdown.tax,
    taxRate: breakdown.taxRate,
    total: breakdown.total,
    freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
    standardShippingFee: STANDARD_SHIPPING_FEE,
    maxQuantityPerItem: MAX_QUANTITY_PER_ITEM,
    canCheckout: items.length > 0 && !outOfStockIssues.length,
    outOfStockIssues,
  };
}

export async function readCart(user) {
  const cart = await Cart.findOne({ user }).populate(cartProducts).lean();
  return calculateCartTotals(cart ?? { items: [] });
}

export async function readCheckoutCart(user, session, selectedProductIds) {
  if (
    selectedProductIds !== undefined &&
    (
      !Array.isArray(selectedProductIds) ||
      selectedProductIds.length === 0 ||
      selectedProductIds.some((id) => typeof id !== "string" || !isObjectId(id)) ||
      new Set(selectedProductIds.map((id) => id.toLowerCase())).size !== selectedProductIds.length
    )
  ) {
    throw new CartError(400, "Select at least one valid cart item");
  }
  const cart = await Cart.findOne({ user }).session(session).populate(cartProducts);
  let items = cart?.items || [];
  if (selectedProductIds !== undefined) {
    const selected = new Set(selectedProductIds.map((id) => id.toLowerCase()));
    items = items.filter((item) => selected.has(String(item.product?._id).toLowerCase()));
    if (items.length !== selected.size) {
      throw new CartError(409, "Your cart changed. Please select your items again.");
    }
  }
  const totals = await calculateCartTotals({ items }, session);
  return { cart, totals };
}

async function changeCart(user, mutate, create = false) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const cart = (await Cart.findOne({ user })) ?? (create ? new Cart({ user }) : null);
    if (!cart) throw new CartError(404, "Cart not found");

    const result = await mutate(cart);
    try {
      await cart.save();
      return result;
    } catch (error) {
      if (error.name !== "VersionError" && error.code !== 11000) throw error;
    }
  }
  throw new CartError(409, "Your cart changed. Try again.");
}

async function purchasableProduct(productId) {
  const product = await Product.findById(productId).populate("category", "isDeleted").lean();
  if (!isProductVisible(product)) {
    throw new CartError(400, "This product is currently unavailable");
  }
  const offer = await getBestActiveOfferForProduct(
    product._id,
    product.category?._id || product.category
  );
  const { effectivePrice: price } = applyOfferToProduct(product, offer);
  if (!Number.isFinite(price) || price < 0) {
    throw new CartError(400, "Price is currently unavailable");
  }
  return product;
}

function validateQuantity(product, quantity) {
  if (quantity > MAX_QUANTITY_PER_ITEM) {
    throw new CartError(400, `Maximum ${MAX_QUANTITY_PER_ITEM} units per item`);
  }
  if (quantity > product.stock) {
    throw new CartError(400, `Only ${product.stock} units available in stock`);
  }
}

export async function addCartProduct(user, productId, quantity = 1) {
  const amount = numericValue(quantity);
  if (!isObjectId(productId) || !Number.isSafeInteger(amount) || amount < 1) {
    throw new CartError(400, "Select a valid product and a positive whole quantity");
  }

  const product = await changeCart(user, async (cart) => {
    const resolvedProduct = await purchasableProduct(productId);
    const item = cart.items.find((entry) => entry.product.equals(resolvedProduct._id));
    if (item) {
      throw new CartError(400, `${resolvedProduct.name} is already in your cart`);
    }
    validateQuantity(resolvedProduct, amount);
    cart.items.push({ product: resolvedProduct._id, quantity: amount });
    return resolvedProduct;
  }, true);

  await Wishlist.updateOne({ user }, { $pull: { products: product._id } });
  return product;
}

export async function getCart({ user, countOnly = false } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators do not have a shopping cart" } };
    }
    if (countOnly) {
      const cart = await Cart.findOne({ user: user._id }).select("items.quantity -_id").lean();
      const itemsCount = (cart?.items || []).reduce((sum, item) => sum + item.quantity, 0);
      return { status: 200, body: { itemsCount } };
    }
    return { status: 200, body: await readCart(user._id) };
  } catch {
    return { status: 500, body: { message: "Could not load shopping cart" } };
  }
}

export async function addToCart({ user, productId, quantity } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot add items to cart" } };
    }
    const product = await addCartProduct(user._id, productId, quantity);
    return { status: 200, body: { message: `${product.name} added to cart`, ...(await readCart(user._id)) } };
  } catch (error) {
    return errorResponse(error, "Could not add item to cart");
  }
}

export async function updateCartItemQuantity({ user, productId, quantity } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators do not have a shopping cart" } };
    }
    const amount = numericValue(quantity);
    if (!isObjectId(productId) || !Number.isSafeInteger(amount) || amount < 0) {
      throw new CartError(400, "Select a valid product and whole quantity");
    }

    await changeCart(user._id, async (cart) => {
      const index = cart.items.findIndex((entry) => entry.product.equals(productId));
      if (index === -1) throw new CartError(404, "Item not found in cart");
      if (amount === 0) {
        cart.items.splice(index, 1);
        return;
      }

      const product = await purchasableProduct(productId);
      const currentQty = cart.items[index].quantity;
      if (amount > product.stock) {
        if (amount < currentQty && product.stock > 0) {
          cart.items[index].quantity = Math.min(product.stock, MAX_QUANTITY_PER_ITEM);
          return;
        }
        validateQuantity(product, amount);
      }
      validateQuantity(product, amount);
      cart.items[index].quantity = amount;
    });

    return { status: 200, body: { message: "Cart updated", ...(await readCart(user._id)) } };
  } catch (error) {
    return errorResponse(error, "Could not update cart quantity");
  }
}

export async function removeFromCart({ user, productId } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators do not have a shopping cart" } };
    }
    if (!isObjectId(productId)) throw new CartError(400, "Invalid product ID");

    await Cart.updateOne(
      { user: user._id },
      {
        $pull: { items: { product: productId } },
        $inc: { __v: 1 },
      }
    );

    return { status: 200, body: { message: "Item removed from cart", ...(await readCart(user._id)) } };
  } catch (error) {
    return errorResponse(error, "Could not remove item from cart");
  }
}

export async function clearCart({ user } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators do not have a shopping cart" } };
    }
    await Cart.updateOne({ user: user._id }, { $set: { items: [] }, $inc: { __v: 1 } });
    return { status: 200, body: { message: "Cart cleared", ...(await calculateCartTotals({ items: [] })) } };
  } catch {
    return { status: 500, body: { message: "Could not clear cart" } };
  }
}

export async function validateCheckoutCart({ user, selectedProductIds } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot checkout customer carts" } };
    }
    const { totals } = await readCheckoutCart(user._id, null, selectedProductIds);
    if (!totals.canCheckout) {
      const message = totals.items.length
        ? "Resolve unavailable items or quantity limits before checkout"
        : "Your cart is empty";
      return { status: 400, body: { ...totals, isValid: false, message } };
    }
    return { status: 200, body: { ...totals, isValid: true, message: "Cart prices and stock verified" } };
  } catch (error) {
    return errorResponse(error, "Could not validate cart for checkout");
  }
}
