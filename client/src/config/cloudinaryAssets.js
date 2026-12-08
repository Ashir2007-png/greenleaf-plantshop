export const CLOUDINARY_ASSETS = {
  heroInterior: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_assets/hero-interior.jpg",
  registerLeaves: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_assets/register-leaves.jpg",
  recoveryLeaves: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_assets/recovery-leaves.jpg",
  verifyPlant: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373231/greenleaf_assets/verify-plant.jpg",
  profileSanctuary: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_assets/profile-sanctuary.jpg",
  changePasswordPlant: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_assets/change-password-plant.jpg",
  faviconPng: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373253/greenleaf_assets/favicon.png",
  faviconSvg: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373254/greenleaf_assets/favicon.svg",
};

export const CLOUDINARY_CATEGORY_FALLBACKS = [
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/indoor-plants.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/outdoor-plants.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/succulents-cacti.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373207/greenleaf_categories/pots-care-essentials.jpg",
];

export const CLOUDINARY_PRODUCT_FALLBACKS = [
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/monstera-deliciosa.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373217/greenleaf_products/fiddle-leaf-fig.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/snake-plant.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373214/greenleaf_products/calathea-orbifolia.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/zz-plant.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/olive-tree.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373224/greenleaf_products/pothos-golden.jpg",
  "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373227/greenleaf_products/string-of-pearls.jpg",
];

export const DEFAULT_PRODUCT_IMAGE = "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/monstera-deliciosa.jpg";
export const DEFAULT_CATEGORY_IMAGE = "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/indoor-plants.jpg";

export function optimizeCloudinaryUrl(url, { width = 0, crop = "limit" } = {}) {
  if (typeof url !== "string" || !url) return url;
  if (!url.startsWith("https://res.cloudinary.com/") || url.endsWith(".svg")) return url;
  const uploadMarker = "/image/upload/";
  const idx = url.indexOf(uploadMarker);
  if (idx === -1) return url;
  const after = url.slice(idx + uploadMarker.length);
  if (after.startsWith("f_auto") || after.startsWith("q_auto")) return url;
  const parts = ["f_auto", "q_auto"];
  if (Number.isInteger(width) && width > 0) {
    parts.push(`w_${width}`, `c_${crop}`);
  }
  return `${url.slice(0, idx + uploadMarker.length)}${parts.join(",")}/${after}`;
}

export const HOME_HERO_IMAGE = {
  mobileMedia: "(max-width: 640px)",
  mobile: optimizeCloudinaryUrl(CLOUDINARY_ASSETS.heroInterior, { width: 720 }),
  desktop: optimizeCloudinaryUrl(CLOUDINARY_ASSETS.heroInterior, { width: 1280 }),
};
