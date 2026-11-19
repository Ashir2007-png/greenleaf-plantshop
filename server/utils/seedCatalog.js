import Category from "../models/Category.js";
import Product from "../models/Product.js";

const initialCategories = [
  {
    name: "Indoor Plants",
    description: "Lush tropical houseplants curated for interior spaces, apartments, and modern homes.",
    image: "/catalog/categories/indoor-plants.jpg",
  },
  {
    name: "Outdoor Botanicals",
    description: "Hardy specimen trees, balcony shrubs, and architectural foliage for outdoor sanctuaries.",
    image: "/catalog/categories/outdoor-plants.jpg",
  },
  {
    name: "Succulents & Cacti",
    description: "Drought-tolerant architectural specimens requiring minimal watering and bright ambient light.",
    image: "/catalog/categories/succulents-cacti.jpg",
  },
  {
    name: "Pots & Care Essentials",
    description: "Handcrafted terracotta planters, organic potting substrates, and premium brass misting tools.",
    image: "/catalog/categories/pots-care-essentials.jpg",
  },
];

const initialProducts = [
  {
    name: "Monstera Deliciosa",
    categoryName: "Indoor Plants",
    description: "Iconic split-leaf philodendron featuring dramatic fenestrated foliage. Naturally purifies indoor air and thrives in medium to bright indirect sunlight. Ships in a sustainable grower pot.",
    price: 1899,
    discountPrice: 1499,
    stock: 24,
    images: ["/catalog/products/monstera-deliciosa.jpg", "/catalog/products/monstera-deliciosa-detail.jpg"],
    highlights: ["Air Purifying", "Medium Light", "Water Weekly", "Pet Caution"],
    isPublished: true,
  },
  {
    name: "Fiddle Leaf Fig",
    categoryName: "Indoor Plants",
    description: "Architectural statement houseplant with broad violin-shaped leaves and deep forest veins. Perfect focal point for living rooms, corridors, and bright office sanctuaries.",
    price: 2499,
    discountPrice: 2199,
    stock: 15,
    images: ["/catalog/products/fiddle-leaf-fig.jpg", "/catalog/products/fiddle-leaf-fig-detail.jpg"],
    highlights: ["Bright Indirect Light", "Statement Foliage", "Bi-Weekly Wipe"],
    isPublished: true,
  },
  {
    name: "Sansevieria Trifasciata (Snake Plant)",
    categoryName: "Indoor Plants",
    description: "Virtually indestructible upright succulent foliage with variegated golden margins. Exceptional overnight oxygen producer, making it the premier choice for bedroom sanctuaries.",
    price: 999,
    discountPrice: 799,
    stock: 35,
    images: ["/catalog/products/snake-plant.jpg", "/catalog/products/snake-plant-detail.jpg"],
    highlights: ["Low Light Tolerant", "NASA Top Purifier", "Drought Resistant"],
    isPublished: true,
  },
  {
    name: "Zamioculcas Zamiifolia (ZZ Plant)",
    categoryName: "Indoor Plants",
    description: "Glossy, emerald-waxed leaflets that store moisture in rhizome reserves. Thrives in fluorescent lighting and low humidity, resilient against inconsistent watering routines.",
    price: 1299,
    discountPrice: 1099,
    stock: 20,
    images: ["/catalog/products/zz-plant.jpg", "/catalog/products/zz-plant-detail.jpg"],
    highlights: ["Low Light Champion", "Glossy Foliage", "Low Maintenance"],
    isPublished: true,
  },
  {
    name: "Calathea Orbifolia",
    categoryName: "Indoor Plants",
    description: "Celebrated botanical beauty featuring designer silver-striped round leaves. Known as the prayer plant due to its diurnal movement, leaves fold vertically at nightfall.",
    price: 1599,
    discountPrice: 1399,
    stock: 12,
    images: ["/catalog/products/calathea-orbifolia.jpg", "/catalog/products/calathea-orbifolia-detail.jpg"],
    highlights: ["Pet Friendly", "Prayer Foliage", "High Humidity"],
    isPublished: true,
  },
  {
    name: "Golden Pothos Totem",
    categoryName: "Indoor Plants",
    description: "Heart-shaped variegated trailing vine trained along a natural coconut coir pole. Extremely vigorous grower capable of cascading downward or climbing upward.",
    price: 899,
    discountPrice: 699,
    stock: 30,
    images: ["/catalog/products/pothos-totem.jpg", "/catalog/products/pothos-totem-detail.jpg"],
    highlights: ["Fast Growing", "Tolerant of Neglect", "Air Purifying"],
    isPublished: true,
  },
  {
    name: "Mediterranean Olive Tree",
    categoryName: "Outdoor Botanicals",
    description: "Silvery-sage perennial olive tree with fine rustic branching. Thrives under full sun balconies, patios, and terrace containers with well-draining mineral soil.",
    price: 3499,
    discountPrice: 2999,
    stock: 8,
    images: ["/catalog/products/olive-tree.jpg"],
    highlights: ["Full Sunlight", "Outdoor Patio", "Drought Tolerant"],
    isPublished: true,
  },
  {
    name: "Bougainvillea Flowering Trellis",
    categoryName: "Outdoor Botanicals",
    description: "Vibrant fuchsia bracts cascading across a natural cedar trellis. Hardy outdoor perennial flowering specimen for sunny balconies and garden walls.",
    price: 1699,
    discountPrice: 1399,
    stock: 14,
    images: ["/catalog/products/bougainvillea.jpg"],
    highlights: ["Vibrant Blooms", "Full Sun Lover", "Climbing Trellis"],
    isPublished: true,
  },
  {
    name: "Japanese Red Maple (Acer Palmatum)",
    categoryName: "Outdoor Botanicals",
    description: "Graceful architectural silhouette with delicate crimson-lobed palmate leaves. Ideal statement patio tree in large ceramic planters.",
    price: 4499,
    discountPrice: 3899,
    stock: 7,
    images: ["/catalog/products/japanese-maple.jpg"],
    highlights: ["Architectural Bonsai Form", "Crimson Foliage", "Patio Focal Point"],
    isPublished: true,
  },
  {
    name: "String of Pearls Succulent",
    categoryName: "Succulents & Cacti",
    description: "Delicate cascading tendrils composed of spherical bead-like pea leaves. Makes an exquisite hanging display in front of south or west-facing windows.",
    price: 749,
    discountPrice: 599,
    stock: 18,
    images: ["/catalog/products/string-of-pearls.jpg"],
    highlights: ["Cascading Vine", "Bright Direct Light", "Water Sparingly"],
    isPublished: true,
  },
  {
    name: "Golden Barrel Cactus (Echinocactus)",
    categoryName: "Succulents & Cacti",
    description: "Iconic globe-shaped desert succulent with radiating golden ribs and protective spines. Native to high desert plateaus, highly drought resistant.",
    price: 1199,
    discountPrice: 949,
    stock: 22,
    images: ["/catalog/products/golden-barrel-cactus.jpg"],
    highlights: ["Drought Legend", "Direct Sunlight", "Low Maintenance"],
    isPublished: true,
  },
  {
    name: "Aloe Vera Barbadensis",
    categoryName: "Succulents & Cacti",
    description: "Thick succulent spears filled with soothing healing gel. Compact rosette growth habit suited for bright kitchen sills and sunny desktop corners.",
    price: 649,
    discountPrice: 499,
    stock: 40,
    images: ["/catalog/products/aloe-vera.jpg"],
    highlights: ["Medicinal Sap", "Bright Ambient Light", "Air Purifying"],
    isPublished: true,
  },
  {
    name: "Handcrafted Terracotta Planter",
    categoryName: "Pots & Care Essentials",
    description: "Porous Italian clay pot with matching drainage saucer. Allows plant root systems to breathe naturally while preventing moisture accumulation.",
    price: 849,
    discountPrice: 699,
    stock: 50,
    images: ["/catalog/products/terracotta-planter.jpg", "/catalog/products/terracotta-planter-detail.jpg"],
    highlights: ["Porous Natural Clay", "Root Aeration", "Saucer Included"],
    isPublished: true,
  },
  {
    name: "Solid Brass Plant Mister",
    categoryName: "Pots & Care Essentials",
    description: "Vintage-inspired polished solid brass water sprayer. Emits an ultra-fine atmospheric mist ideal for tropical ferns, calatheas, and orchids.",
    price: 1299,
    discountPrice: 999,
    stock: 28,
    images: ["/catalog/products/brass-plant-mister.jpg"],
    highlights: ["Ultra-Fine Mist", "Solid Heavy Brass", "Ergonomic Pump"],
    isPublished: true,
  },
];

export async function seedCatalogIfNeeded() {
  try {
    const categoryCount = await Category.countDocuments();
    if (categoryCount === 0) {
      await Category.insertMany(initialCategories);
      console.log("Seeded initial categories successfully");
    }

    const productCount = await Product.countDocuments();
    if (productCount === 0) {
      const categories = await Category.find();
      const catMap = {};
      for (const cat of categories) {
        catMap[cat.name] = cat._id;
      }

      const productsToInsert = initialProducts.map((p) => {
        const { categoryName, ...rest } = p;
        return {
          ...rest,
          category: catMap[categoryName] || categories[0]._id,
        };
      });

      await Product.insertMany(productsToInsert);
      console.log("Seeded initial products successfully");
    }
  } catch (error) {
    console.error("Catalog seed check warning:", error.message);
  }
}
