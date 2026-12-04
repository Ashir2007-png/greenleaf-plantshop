import fs from "fs/promises";
import path from "path";
import Category from "../models/Category.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import Order from "../models/Order.js";
import { isCloudinaryConfigured, uploadImageToCloudinary } from "../config/cloudinary.js";

export const CLOUDINARY_IMAGE_MANIFEST = {
  "/assets/change-password-plant.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_assets/change-password-plant.jpg",
  "/assets/hero-interior.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_assets/hero-interior.jpg",
  "/assets/profile-sanctuary.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_assets/profile-sanctuary.jpg",
  "/assets/recovery-leaves.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_assets/recovery-leaves.jpg",
  "/assets/register-leaves.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_assets/register-leaves.jpg",
  "/assets/verify-plant.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373231/greenleaf_assets/verify-plant.jpg",
  "/catalog/categories/indoor-plants.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/indoor-plants.jpg",
  "/catalog/categories/outdoor-plants.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/outdoor-plants.jpg",
  "/catalog/categories/pots-care-essentials.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373207/greenleaf_categories/pots-care-essentials.jpg",
  "/catalog/categories/succulents-cacti.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/succulents-cacti.jpg",
  "/catalog/products/aloe-vera-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373207/greenleaf_products/aloe-vera-detail.jpg",
  "/catalog/products/aloe-vera-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373209/greenleaf_products/aloe-vera-pot.jpg",
  "/catalog/products/aloe-vera-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373209/greenleaf_products/aloe-vera-room.jpg",
  "/catalog/products/aloe-vera.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373210/greenleaf_products/aloe-vera.jpg",
  "/catalog/products/bougainvillea-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373215/greenleaf_products/bougainvillea-detail.jpg",
  "/catalog/products/bougainvillea-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373216/greenleaf_products/bougainvillea-pot.jpg",
  "/catalog/products/bougainvillea-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373211/greenleaf_products/bougainvillea-room.jpg",
  "/catalog/products/bougainvillea.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373210/greenleaf_products/bougainvillea.jpg",
  "/catalog/products/brass-plant-mister-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373211/greenleaf_products/brass-plant-mister-detail.jpg",
  "/catalog/products/brass-plant-mister-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373211/greenleaf_products/brass-plant-mister-pot.jpg",
  "/catalog/products/brass-plant-mister-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373211/greenleaf_products/brass-plant-mister-room.jpg",
  "/catalog/products/brass-plant-mister.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373213/greenleaf_products/brass-plant-mister.jpg",
  "/catalog/products/calathea-orbifolia-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373212/greenleaf_products/calathea-orbifolia-detail.jpg",
  "/catalog/products/calathea-orbifolia-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373212/greenleaf_products/calathea-orbifolia-pot.jpg",
  "/catalog/products/calathea-orbifolia-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373217/greenleaf_products/calathea-orbifolia-room.jpg",
  "/catalog/products/calathea-orbifolia.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373214/greenleaf_products/calathea-orbifolia.jpg",
  "/catalog/products/fiddle-leaf-fig-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373215/greenleaf_products/fiddle-leaf-fig-detail.jpg",
  "/catalog/products/fiddle-leaf-fig-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373216/greenleaf_products/fiddle-leaf-fig-pot.jpg",
  "/catalog/products/fiddle-leaf-fig-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373216/greenleaf_products/fiddle-leaf-fig-room.jpg",
  "/catalog/products/fiddle-leaf-fig.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373217/greenleaf_products/fiddle-leaf-fig.jpg",
  "/catalog/products/golden-barrel-cactus-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373220/greenleaf_products/golden-barrel-cactus-detail.jpg",
  "/catalog/products/golden-barrel-cactus-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373218/greenleaf_products/golden-barrel-cactus-pot.jpg",
  "/catalog/products/golden-barrel-cactus-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373219/greenleaf_products/golden-barrel-cactus-room.jpg",
  "/catalog/products/golden-barrel-cactus.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/golden-barrel-cactus.jpg",
  "/catalog/products/japanese-maple-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373219/greenleaf_products/japanese-maple-detail.jpg",
  "/catalog/products/japanese-maple-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/japanese-maple-pot.jpg",
  "/catalog/products/japanese-maple-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/japanese-maple-room.jpg",
  "/catalog/products/japanese-maple.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/japanese-maple.jpg",
  "/catalog/products/monstera-deliciosa-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373220/greenleaf_products/monstera-deliciosa-detail.jpg",
  "/catalog/products/monstera-deliciosa-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/monstera-deliciosa-pot.jpg",
  "/catalog/products/monstera-deliciosa-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/monstera-deliciosa-room.jpg",
  "/catalog/products/monstera-deliciosa.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/monstera-deliciosa.jpg",
  "/catalog/products/olive-tree-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373224/greenleaf_products/olive-tree-detail.jpg",
  "/catalog/products/olive-tree-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/olive-tree-pot.jpg",
  "/catalog/products/olive-tree-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373223/greenleaf_products/olive-tree-room.jpg",
  "/catalog/products/olive-tree.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/olive-tree.jpg",
  "/catalog/products/pothos-golden.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373224/greenleaf_products/pothos-golden.jpg",
  "/catalog/products/pothos-totem-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373224/greenleaf_products/pothos-totem-detail.jpg",
  "/catalog/products/pothos-totem-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/pothos-totem-room.jpg",
  "/catalog/products/pothos-totem.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373225/greenleaf_products/pothos-totem.jpg",
  "/catalog/products/snake-plant-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373225/greenleaf_products/snake-plant-detail.jpg",
  "/catalog/products/snake-plant-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/snake-plant-pot.jpg",
  "/catalog/products/snake-plant-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/snake-plant-room.jpg",
  "/catalog/products/snake-plant.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/snake-plant.jpg",
  "/catalog/products/string-of-pearls-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/string-of-pearls-detail.jpg",
  "/catalog/products/string-of-pearls-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/string-of-pearls-pot.jpg",
  "/catalog/products/string-of-pearls-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373227/greenleaf_products/string-of-pearls-room.jpg",
  "/catalog/products/string-of-pearls.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373227/greenleaf_products/string-of-pearls.jpg",
  "/catalog/products/terracotta-planter-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/terracotta-planter-detail.jpg",
  "/catalog/products/terracotta-planter-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/terracotta-planter-pot.jpg",
  "/catalog/products/terracotta-planter-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/terracotta-planter-room.jpg",
  "/catalog/products/terracotta-planter.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/terracotta-planter.jpg",
  "/catalog/products/zz-plant-detail.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/zz-plant-detail.jpg",
  "/catalog/products/zz-plant-pot.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/zz-plant-pot.jpg",
  "/catalog/products/zz-plant-room.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_products/zz-plant-room.jpg",
  "/catalog/products/zz-plant.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/zz-plant.jpg",
  "/favicon.png": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373253/greenleaf_assets/favicon.png",
  "/favicon.svg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373254/greenleaf_assets/favicon.svg",
  "/models/greenleaf_model_a_nordic_zen_1794995423463.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373231/greenleaf_models/greenleaf_model_a_nordic_zen_1794995423463.jpg",
  "/models/greenleaf_model_b_obsidian_luxe_1794995451454.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373239/greenleaf_models/greenleaf_model_b_obsidian_luxe_1794995451454.jpg",
  "/models/greenleaf_model_c_editorial_atelier_1794995475437.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373231/greenleaf_models/greenleaf_model_c_editorial_atelier_1794995475437.jpg",
  "/models/greenleaf_model_d_wabi_sabi_1794995780775.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373232/greenleaf_models/greenleaf_model_d_wabi_sabi_1794995780775.jpg",
  "/models/greenleaf_model_e_neo_glass_1794995804879.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373233/greenleaf_models/greenleaf_model_e_neo_glass_1794995804879.jpg",
  "/models/greenleaf_model_f_heritage_orangerie_1794995847815.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373233/greenleaf_models/greenleaf_model_f_heritage_orangerie_1794995847815.jpg",
  "/models/greenleaf_model_g_mediterranean_villa_1794995875027.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373232/greenleaf_models/greenleaf_model_g_mediterranean_villa_1794995875027.jpg",
  "/uploads/profiles/profiles_1795070885005_896d6b5efd26.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373234/greenleaf_profiles/profiles_1795070885005_896d6b5efd26.jpg",
  "/uploads/profiles/profiles_1795070885068_8cedb6c8991f.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373233/greenleaf_profiles/profiles_1795070885068_8cedb6c8991f.jpg",
  "/uploads/profiles/profiles_1795070885119_2cbdea3100a8.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373233/greenleaf_profiles/profiles_1795070885119_2cbdea3100a8.jpg",
  "/uploads/profiles/profiles_1795070885186_ff3ef14a46c2.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373234/greenleaf_profiles/profiles_1795070885186_ff3ef14a46c2.jpg",
  "/uploads/profiles/profiles_1795070885242_c24ddc43f11e.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373233/greenleaf_profiles/profiles_1795070885242_c24ddc43f11e.jpg",
  "/uploads/profiles/profiles_1795070885297_0ad2cf866e00.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373234/greenleaf_profiles/profiles_1795070885297_0ad2cf866e00.jpg",
  "/uploads/profiles/profiles_1795070885346_af1e0f93eade.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373235/greenleaf_profiles/profiles_1795070885346_af1e0f93eade.jpg",
  "/uploads/profiles/profiles_1795070885395_a0755d30b986.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373234/greenleaf_profiles/profiles_1795070885395_a0755d30b986.jpg",
  "/uploads/profiles/profiles_1795070885447_eea281f13c07.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373235/greenleaf_profiles/profiles_1795070885447_eea281f13c07.jpg",
  "/uploads/profiles/profiles_1795082968248_a5e02fc2d422.jpg": "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373235/greenleaf_profiles/profiles_1795082968248_a5e02fc2d422.jpg"
};

export function isCloudinaryUrl(value) {
  return typeof value === "string" && /^https:\/\/res\.cloudinary\.com\//i.test(value.trim());
}

export function extractLegacyAssetPath(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const stripQueryHash = (rawPath) => rawPath.split(/[?#]/)[0];
  if (trimmed.startsWith("/")) return stripQueryHash(trimmed);
  if (/^(?:catalog|uploads|models|assets)\//i.test(trimmed) || /^favicon\.(?:png|svg)$/i.test(trimmed)) {
    return `/${stripQueryHash(trimmed)}`;
  }
  try {
    const parsed = new URL(trimmed);
    const cleanPath = stripQueryHash(parsed.pathname);
    if (
      cleanPath.startsWith("/catalog/") ||
      cleanPath.startsWith("/uploads/") ||
      cleanPath.startsWith("/models/") ||
      cleanPath.startsWith("/assets/") ||
      cleanPath === "/favicon.png" ||
      cleanPath === "/favicon.svg"
    ) {
      return cleanPath;
    }
  } catch {}
  return "";
}

export function resolveLegacyImageToCloudinary(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (CLOUDINARY_IMAGE_MANIFEST[trimmed]) {
    return CLOUDINARY_IMAGE_MANIFEST[trimmed];
  }
  const legacyPath = extractLegacyAssetPath(trimmed);
  if (legacyPath && CLOUDINARY_IMAGE_MANIFEST[legacyPath]) {
    return CLOUDINARY_IMAGE_MANIFEST[legacyPath];
  }
  return null;
}

async function resolveDiskUploadPath(legacyPath) {
  if (!legacyPath || !legacyPath.startsWith("/uploads/")) return null;
  const uploadsRoot = path.resolve(process.cwd(), "uploads");
  const relative = legacyPath.replace(/^\/uploads\//, "");
  const resolved = path.resolve(uploadsRoot, relative);
  if (!resolved.startsWith(uploadsRoot + path.sep)) return null;
  try {
    await fs.access(resolved);
    return resolved;
  } catch {
    return null;
  }
}

async function migrateSingleValue(value, folder, options = {}) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (isCloudinaryUrl(trimmed)) return trimmed;

  const mapped = resolveLegacyImageToCloudinary(trimmed);
  if (mapped) return mapped;

  if (!isCloudinaryConfigured()) {
    return value;
  }

  const { migrateExternalUrl = false, ...uploadOptions } = options;

  const legacyPath = extractLegacyAssetPath(trimmed);
  if (legacyPath && legacyPath.startsWith("/uploads/")) {
    const diskPath = await resolveDiskUploadPath(legacyPath);
    if (diskPath) {
      const publicId = path.basename(diskPath, path.extname(diskPath));
      const res = await uploadImageToCloudinary(diskPath, {
        folder,
        public_id: publicId,
        overwrite: true,
        unique_filename: false,
        ...uploadOptions,
      });
      if (res?.secure_url) return res.secure_url;
    }
    return value;
  }

  if (trimmed.startsWith("data:image/")) {
    const res = await uploadImageToCloudinary(trimmed, {
      folder,
      ...uploadOptions,
    });
    if (res?.secure_url) return res.secure_url;
  }

  if (/^https?:\/\//i.test(trimmed) && migrateExternalUrl) {
    const res = await uploadImageToCloudinary(trimmed, {
      folder,
      overwrite: true,
      ...(uploadOptions.public_id ? { invalidate: true } : {}),
      ...uploadOptions,
    });
    if (res?.secure_url) return res.secure_url;
  }

  return value;
}

export async function migrateDatabaseImagesToCloudinary() {
  const summary = {
    categoriesUpdated: 0,
    productsUpdated: 0,
    usersUpdated: 0,
    ordersUpdated: 0,
  };

  try {
    const categories = await Category.find({
      image: { $type: "string", $ne: "", $not: /^https:\/\/res\.cloudinary\.com\//i },
    }).lean();

    for (const cat of categories) {
      if (isCloudinaryUrl(cat.image)) continue;
      try {
        const nextUrl = await migrateSingleValue(cat.image, "greenleaf_categories", {
          migrateExternalUrl: true,
          transformation: [
            { width: 1200, height: 800, crop: "limit" },
            { quality: "auto", fetch_format: "auto" },
          ],
        });
        if (nextUrl && nextUrl !== cat.image) {
          await Category.updateOne({ _id: cat._id }, { $set: { image: nextUrl } });
          summary.categoriesUpdated += 1;
        }
      } catch (err) {
        console.error("Category image migration warning:", cat._id, err?.message || err);
      }
    }

    const products = await Product.find({
      images: {
        $elemMatch: { $type: "string", $ne: "", $not: /^https:\/\/res\.cloudinary\.com\//i },
      },
    }).lean();

    for (const prod of products) {
      const list = Array.isArray(prod.images) ? prod.images : [];
      if (!list.length || list.every((img) => isCloudinaryUrl(img))) continue;
      try {
        let changed = false;
        const nextImages = [];
        for (const img of list) {
          const nextUrl = await migrateSingleValue(img, "greenleaf_products", {
            migrateExternalUrl: true,
            transformation: [
              { width: 1000, height: 1000, crop: "limit" },
              { quality: "auto", fetch_format: "auto" },
            ],
          });
          if (nextUrl !== img) changed = true;
          nextImages.push(nextUrl);
        }
        if (changed) {
          await Product.updateOne({ _id: prod._id }, { $set: { images: nextImages } });
          summary.productsUpdated += 1;
        }
      } catch (err) {
        console.error("Product image migration warning:", prod._id, err?.message || err);
      }
    }

    const users = await User.find({
      profileImage: { $type: "string", $ne: "", $not: /^https:\/\/res\.cloudinary\.com\//i },
    })
      .select("_id profileImage")
      .lean();

    for (const user of users) {
      if (isCloudinaryUrl(user.profileImage)) continue;
      try {
        const nextUrl = await migrateSingleValue(user.profileImage, "greenleaf_profiles", {
          public_id: `user_${user._id}`,
          migrateExternalUrl: true,
          transformation: [
            { width: 400, height: 400, crop: "fill", gravity: "face" },
            { quality: "auto", fetch_format: "auto" },
          ],
        });
        if (nextUrl && nextUrl !== user.profileImage) {
          await User.updateOne({ _id: user._id }, { $set: { profileImage: nextUrl } });
          summary.usersUpdated += 1;
        }
      } catch (err) {
        console.error("User profile image migration warning:", user._id, err?.message || err);
      }
    }

    const orders = await Order.find({
      items: {
        $elemMatch: {
          image: { $type: "string", $ne: "", $not: /^https:\/\/res\.cloudinary\.com\//i },
        },
      },
    })
      .select("_id items")
      .lean();

    for (const order of orders) {
      const items = Array.isArray(order.items) ? order.items : [];
      if (!items.some((item) => item?.image && !isCloudinaryUrl(item.image))) continue;
      try {
        let changed = false;
        const nextItems = [];
        for (const item of items) {
          if (!item?.image || isCloudinaryUrl(item.image)) {
            nextItems.push(item);
            continue;
          }
          const nextUrl = await migrateSingleValue(item.image, "greenleaf_products", {
            migrateExternalUrl: true,
            transformation: [
              { width: 1000, height: 1000, crop: "limit" },
              { quality: "auto", fetch_format: "auto" },
            ],
          });
          if (nextUrl !== item.image) changed = true;
          nextItems.push({ ...item, image: nextUrl });
        }
        if (changed) {
          await Order.updateOne({ _id: order._id }, { $set: { items: nextItems } });
          summary.ordersUpdated += 1;
        }
      } catch (err) {
        console.error("Order image migration warning:", order._id, err?.message || err);
      }
    }
  } catch (err) {
    console.error("Cloudinary database migration warning:", err?.message || err);
  }

  return summary;
}
