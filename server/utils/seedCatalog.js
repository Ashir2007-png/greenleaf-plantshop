import Category from "../models/Category.js";
import Product from "../models/Product.js";

const initialCategories = [
  {
    name: "Indoor Plants",
    description: "Lush tropical houseplants curated for interior spaces, apartments, and modern homes.",
    image: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/indoor-plants.jpg",
  },
  {
    name: "Outdoor Botanicals",
    description: "Hardy specimen trees, balcony shrubs, and architectural foliage for outdoor sanctuaries.",
    image: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/outdoor-plants.jpg",
  },
  {
    name: "Succulents & Cacti",
    description: "Drought-tolerant architectural specimens requiring minimal watering and bright ambient light.",
    image: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373208/greenleaf_categories/succulents-cacti.jpg",
  },
  {
    name: "Pots & Care Essentials",
    description: "Handcrafted terracotta planters, organic potting substrates, and premium brass misting tools.",
    image: "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373207/greenleaf_categories/pots-care-essentials.jpg",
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/monstera-deliciosa.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373220/greenleaf_products/monstera-deliciosa-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/monstera-deliciosa-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/monstera-deliciosa-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373217/greenleaf_products/fiddle-leaf-fig.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373215/greenleaf_products/fiddle-leaf-fig-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373216/greenleaf_products/fiddle-leaf-fig-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373216/greenleaf_products/fiddle-leaf-fig-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/snake-plant.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373225/greenleaf_products/snake-plant-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/snake-plant-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/snake-plant-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/zz-plant.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/zz-plant-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373230/greenleaf_products/zz-plant-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/zz-plant-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373214/greenleaf_products/calathea-orbifolia.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373212/greenleaf_products/calathea-orbifolia-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373217/greenleaf_products/calathea-orbifolia-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373212/greenleaf_products/calathea-orbifolia-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373225/greenleaf_products/pothos-totem.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373224/greenleaf_products/pothos-totem-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373224/greenleaf_products/pothos-golden.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373226/greenleaf_products/pothos-totem-room.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/olive-tree.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373224/greenleaf_products/olive-tree-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373223/greenleaf_products/olive-tree-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/olive-tree-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373210/greenleaf_products/bougainvillea.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373215/greenleaf_products/bougainvillea-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373211/greenleaf_products/bougainvillea-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373216/greenleaf_products/bougainvillea-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/japanese-maple.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373219/greenleaf_products/japanese-maple-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/japanese-maple-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373222/greenleaf_products/japanese-maple-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373227/greenleaf_products/string-of-pearls.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/string-of-pearls-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373227/greenleaf_products/string-of-pearls-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/string-of-pearls-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373221/greenleaf_products/golden-barrel-cactus.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373220/greenleaf_products/golden-barrel-cactus-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373219/greenleaf_products/golden-barrel-cactus-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373218/greenleaf_products/golden-barrel-cactus-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373210/greenleaf_products/aloe-vera.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373207/greenleaf_products/aloe-vera-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373209/greenleaf_products/aloe-vera-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373209/greenleaf_products/aloe-vera-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373229/greenleaf_products/terracotta-planter.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/terracotta-planter-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/terracotta-planter-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373228/greenleaf_products/terracotta-planter-pot.jpg"
    ],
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
    images: [
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373213/greenleaf_products/brass-plant-mister.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373211/greenleaf_products/brass-plant-mister-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373211/greenleaf_products/brass-plant-mister-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796373211/greenleaf_products/brass-plant-mister-pot.jpg"
    ],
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
