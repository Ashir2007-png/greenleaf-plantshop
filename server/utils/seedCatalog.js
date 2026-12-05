import Category from "../models/Category.js";
import Product from "../models/Product.js";

function buildDistinctGallery(heroUrl, detailUrl, roomUrl, potUrl) {
  return [heroUrl, detailUrl, roomUrl, potUrl];
}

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
  {
    name: "Peace Lily (Spathiphyllum)",
    categoryName: "Indoor Plants",
    description: "Graceful lush houseplant crowned with snowy-white spathe blooms above glossy deep-green leaves. Thrives in low-light rooms and naturally filters indoor air.",
    price: 1199,
    discountPrice: 949,
    stock: 26,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450492/greenleaf_products/peace-lily.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452883/greenleaf_products/peace-lily-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452878/greenleaf_products/peace-lily-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452937/greenleaf_products/peace-lily-pot.jpg"
    ),
    highlights: ["Air Purifying", "Low Light Tolerant", "White Blooms"],
    isPublished: true,
  },
  {
    name: "Rubber Plant Burgundy (Ficus Elastica)",
    categoryName: "Indoor Plants",
    description: "Architectural indoor tree with thick, waxy burgundy-emerald foliage. Brings warm richness to modern living rooms and adapts easily to bright indirect light.",
    price: 1799,
    discountPrice: 1499,
    stock: 18,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450509/greenleaf_products/rubber-plant-burgundy.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452879/greenleaf_products/rubber-plant-burgundy-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452880/greenleaf_products/rubber-plant-burgundy-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452879/greenleaf_products/rubber-plant-burgundy-pot.jpg"
    ),
    highlights: ["Rich Foliage", "Air Purifying", "Easy Care"],
    isPublished: true,
  },
  {
    name: "Boston Fern Hanging Specimen",
    categoryName: "Indoor Plants",
    description: "Feathery cascading emerald fronds that add lush forest texture to shelves, bathrooms, and bright covered verandas. Non-toxic and safe for curious pets.",
    price: 949,
    discountPrice: 749,
    stock: 24,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450536/greenleaf_products/boston-fern.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452790/greenleaf_products/boston-fern-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452780/greenleaf_products/boston-fern-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452779/greenleaf_products/boston-fern-pot.jpg"
    ),
    highlights: ["Pet Friendly", "Humidity Lover", "Trailing Fronds"],
    isPublished: true,
  },
  {
    name: "Areca Palm Patio Specimen",
    categoryName: "Outdoor Botanicals",
    description: "Multi-stemmed tropical palm featuring arching golden-green fronds. Creates soft natural screening for sunny patios, terraces, and bright garden corners.",
    price: 2299,
    discountPrice: 1899,
    stock: 15,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450556/greenleaf_products/areca-palm.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452795/greenleaf_products/areca-palm-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452802/greenleaf_products/areca-palm-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452779/greenleaf_products/areca-palm-pot.jpg"
    ),
    highlights: ["Balcony & Patio", "Tropical Privacy", "Pet Friendly"],
    isPublished: true,
  },
  {
    name: "English Lavender Herb Pot (Lavandula)",
    categoryName: "Outdoor Botanicals",
    description: "Fragrant Mediterranean evergreen shrub bursting with violet flower spikes and silvery foliage. Thrives in warm sunlight and attracts beneficial pollinators.",
    price: 899,
    discountPrice: 699,
    stock: 29,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450578/greenleaf_products/lavender-pot.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452842/greenleaf_products/lavender-pot-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452842/greenleaf_products/lavender-pot-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452842/greenleaf_products/lavender-pot-pot.jpg"
    ),
    highlights: ["Fragrant Blooms", "Full Sun Lover", "Pollinator Magnet"],
    isPublished: true,
  },
  {
    name: "Crimson Hibiscus Garden Shrub",
    categoryName: "Outdoor Botanicals",
    description: "Vibrant evergreen tropical shrub producing large scarlet-red blossoms against glossy dark leaves. Ideal centerpiece for sun-drenched balconies and courtyards.",
    price: 1399,
    discountPrice: 1149,
    stock: 20,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450623/greenleaf_products/hibiscus-shrub.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452822/greenleaf_products/hibiscus-shrub-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452827/greenleaf_products/hibiscus-shrub-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452822/greenleaf_products/hibiscus-shrub-pot.jpg"
    ),
    highlights: ["Continuous Blooms", "Direct Sunlight", "Hardy Shrub"],
    isPublished: true,
  },
  {
    name: "Echeveria Elegans Rosette",
    categoryName: "Succulents & Cacti",
    description: "Symmetrical lotus-shaped succulent with powdery pastel blue-green leaves tipped in translucent rose. Compact desktop jewel requiring occasional watering.",
    price: 549,
    discountPrice: 429,
    stock: 42,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450671/greenleaf_products/echeveria-elegans.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452805/greenleaf_products/echeveria-elegans-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452805/greenleaf_products/echeveria-elegans-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452805/greenleaf_products/echeveria-elegans-pot.jpg"
    ),
    highlights: ["Geometric Rosette", "Minimal Water", "Sunny Window"],
    isPublished: true,
  },
  {
    name: "Jade Bonsai (Crassula Ovata)",
    categoryName: "Succulents & Cacti",
    description: "Miniature sculpted succulent tree featuring a thick woody trunk and plump emerald coin leaves. Long-lived prosperity botanical suited for sunny interiors.",
    price: 1099,
    discountPrice: 899,
    stock: 25,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450736/greenleaf_products/jade-plant.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452864/greenleaf_products/jade-plant-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452842/greenleaf_products/jade-plant-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452855/greenleaf_products/jade-plant-pot.jpg"
    ),
    highlights: ["Woody Bonsai Form", "Drought Hardy", "Low Maintenance"],
    isPublished: true,
  },
  {
    name: "Haworthia Zebra Striped Succulent",
    categoryName: "Succulents & Cacti",
    description: "Striking architectural rosette etched with raised pearl-white horizontal bands. Compact, non-spiky, and pet-safe succulent ideal for study desks and shelves.",
    price: 599,
    discountPrice: 469,
    stock: 36,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450779/greenleaf_products/haworthia-zebra.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452839/greenleaf_products/haworthia-zebra-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452822/greenleaf_products/haworthia-zebra-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452822/greenleaf_products/haworthia-zebra-pot.jpg"
    ),
    highlights: ["Pet Friendly", "Compact Desk Plant", "Water Sparingly"],
    isPublished: true,
  },
  {
    name: "Bunny Ears Cactus (Opuntia Microdasys)",
    categoryName: "Succulents & Cacti",
    description: "Playful desert cactus forming paired velvety pads adorned with warm golden glochids. Thrives on bright sunny ledges with fast-draining mineral soil.",
    price: 799,
    discountPrice: 649,
    stock: 21,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450817/greenleaf_products/bunny-ears-cactus.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452819/greenleaf_products/bunny-ears-cactus-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452805/greenleaf_products/bunny-ears-cactus-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452805/greenleaf_products/bunny-ears-cactus-pot.jpg"
    ),
    highlights: ["Sculptural Desert Form", "Bright Sunlight", "Ultra Drought Hardy"],
    isPublished: true,
  },
  {
    name: "Nordic Fluted Ceramic Planter",
    categoryName: "Pots & Care Essentials",
    description: "High-fired matte stoneware cylinder planter finished in warm oat-sage glaze with built-in drainage hole and natural oiled bamboo catchment tray.",
    price: 1149,
    discountPrice: 899,
    stock: 34,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450852/greenleaf_products/nordic-ceramic-planter.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452874/greenleaf_products/nordic-ceramic-planter-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452867/greenleaf_products/nordic-ceramic-planter-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452867/greenleaf_products/nordic-ceramic-planter-pot.jpg"
    ),
    highlights: ["Drainage Hole", "Bamboo Tray Included", "Matte Stoneware"],
    isPublished: true,
  },
  {
    name: "Handwoven Seagrass Belly Basket",
    categoryName: "Pots & Care Essentials",
    description: "Artisan-braided natural seagrass planter cover with soft folded handles. Adds warm coastal texture around nursery grow pots up to 10 inches wide.",
    price: 999,
    discountPrice: 799,
    stock: 28,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450909/greenleaf_products/seagrass-basket.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452988/greenleaf_products/seagrass-basket-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452939/greenleaf_products/seagrass-basket-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452940/greenleaf_products/seagrass-basket-pot.jpg"
    ),
    highlights: ["100% Natural Seagrass", "Fits 8-10\" Pots", "Handwoven Finish"],
    isPublished: true,
  },
  {
    name: "Organic Perlite & Coco-Peat Potting Mix (5L)",
    categoryName: "Pots & Care Essentials",
    description: "Balanced aerated indoor substrate combining washed coco coir, horticultural perlite, and slow-release vermicompost for healthy root oxygenation.",
    price: 499,
    discountPrice: 399,
    stock: 55,
    images: buildDistinctGallery(
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796450978/greenleaf_products/organic-potting-mix.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452877/greenleaf_products/organic-potting-mix-detail.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452867/greenleaf_products/organic-potting-mix-room.jpg",
      "https://res.cloudinary.com/fncqn1wg/image/upload/v1796452867/greenleaf_products/organic-potting-mix-pot.jpg"
    ),
    highlights: ["Root Aeration", "Peat-Free Formula", "Ready to Pot"],
    isPublished: true,
  },
];

export async function seedCatalogIfNeeded() {
  try {
    const existingCategories = await Category.find({}, "name").lean();
    const existingCategoryNames = new Set(
      existingCategories.map((c) => String(c.name || "").trim().toLowerCase())
    );
    const missingCategories = initialCategories.filter(
      (cat) => !existingCategoryNames.has(cat.name.trim().toLowerCase())
    );
    if (missingCategories.length > 0) {
      await Category.insertMany(missingCategories);
      console.log(`Seeded ${missingCategories.length} categories successfully`);
    }

    const categories = await Category.find({}, "_id name").lean();
    if (categories.length === 0) return;

    const catMap = {};
    for (const cat of categories) {
      catMap[cat.name] = cat._id;
    }

    const existingProducts = await Product.find({}, "name images").lean();
    const existingByName = new Map(
      existingProducts.map((p) => [String(p.name || "").trim().toLowerCase(), p])
    );
    const missingProducts = initialProducts.filter(
      (p) => !existingByName.has(p.name.trim().toLowerCase())
    );

    if (missingProducts.length > 0) {
      const productsToInsert = missingProducts.map((p) => {
        const { categoryName, ...rest } = p;
        return {
          ...rest,
          category: catMap[categoryName] || categories[0]._id,
        };
      });

      await Product.insertMany(productsToInsert);
      console.log(`Seeded ${productsToInsert.length} products successfully`);
    }

    const cropOps = [];
    for (const seedProd of initialProducts) {
      const existing = existingByName.get(seedProd.name.trim().toLowerCase());
      if (
        existing &&
        Array.isArray(existing.images) &&
        existing.images.some((url) => typeof url === "string" && url.includes("/c_fill,g_"))
      ) {
        cropOps.push({
          updateOne: {
            filter: { _id: existing._id },
            update: { $set: { images: seedProd.images } },
          },
        });
      }
    }
    if (cropOps.length > 0) {
      await Product.bulkWrite(cropOps);
      console.log(`Updated ${cropOps.length} product galleries with distinct photos`);
    }
  } catch (error) {
    console.error("Catalog seed check warning:", error.message);
  }
}
