import { Decimal128, ObjectId } from "mongodb"

import { connectToMongoDB, db, disconnectFromMongoDB } from "../config/db.ts"

const SHOP_STORES = [
  { key: "fresh-mart", id: "6b2c2317e7999152bc8886e3", name: "Fresh Mart" },
  { key: "daily-grocery", id: "6b2c2317e7999152bc8886e4", name: "Daily Grocery" },
  {
    key: "green-valley-super-shop",
    id: "6b2c2317e7999152bc8886e5",
    name: "Green Valley Super Shop",
  },
] as const

type SampleProduct = {
  storeKey: (typeof SHOP_STORES)[number]["key"]
  categoryId: string
  name: string
  slug: string
  description: string
  imageKeys: string[]
  unit: "piece" | "kg" | "g" | "litre" | "ml" | "pack"
  price: string
  compareAtPrice: string | null
  stock: number
}

const CATEGORY_IDS = {
  freshFruits: "6b2b7e89b2eb5e23fbc6a09b",
  dairy: "6b2b7e89b2eb5e23fbc6a09c",
  bakery: "6b2b7e89b2eb5e23fbc6a0a2",
  beverages: "6b2b7e89b2eb5e23fbc6a0a3",
  cookingOil: "6b2b7e89b2eb5e23fbc6a0a0",
  eggs: "6b2b7e89b2eb5e23fbc6a0a8",
  meat: "6b2b7e89b2eb5e23fbc6a09d",
  frozen: "6b2b7e89b2eb5e23fbc6a0a5",
  pasta: "6b2b7e89b2eb5e23fbc6a029",
  cheese: "6b2b7e89b2eb5e23fbc6a039",
  organic: "6b2b7e89b2eb5e23fbc6a0a9",
  juices: "6b2b7e89b2eb5e23fbc6a045",
  breakfast: "6b2b7e89b2eb5e23fbc6a0a6",
  snacks: "6b2b7e89b2eb5e23fbc6a0a4",
} as const

const SAMPLE_PRODUCTS: SampleProduct[] = [
  // Fresh Mart
  {
    storeKey: "fresh-mart",
    categoryId: CATEGORY_IDS.freshFruits,
    name: "Orchard Red Apples",
    slug: "sample-fresh-mart-orchard-red-apples",
    description: "Crisp red apples picked fresh from local orchards.",
    imageKeys: ["/products/apple.svg"],
    unit: "kg",
    price: "240.00",
    compareAtPrice: "280.00",
    stock: 45,
  },
  {
    storeKey: "fresh-mart",
    categoryId: CATEGORY_IDS.freshFruits,
    name: "Vine Ripened Tomatoes",
    slug: "sample-fresh-mart-vine-ripened-tomatoes",
    description: "Juicy vine-ripened tomatoes for salads and cooking.",
    imageKeys: ["/products/tomato.svg"],
    unit: "kg",
    price: "95.00",
    compareAtPrice: "120.00",
    stock: 60,
  },
  {
    storeKey: "fresh-mart",
    categoryId: CATEGORY_IDS.dairy,
    name: "Farm Fresh Whole Milk",
    slug: "sample-fresh-mart-farm-fresh-whole-milk",
    description: "Creamy whole milk bottled daily from local dairy farms.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "litre",
    price: "130.00",
    compareAtPrice: null,
    stock: 80,
  },
  {
    storeKey: "fresh-mart",
    categoryId: CATEGORY_IDS.bakery,
    name: "Artisan Sourdough Loaf",
    slug: "sample-fresh-mart-artisan-sourdough-loaf",
    description: "Slow-fermented sourdough bread with a crisp crust.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "pack",
    price: "180.00",
    compareAtPrice: "210.00",
    stock: 12,
  },
  {
    storeKey: "fresh-mart",
    categoryId: CATEGORY_IDS.frozen,
    name: "Garden Frozen Peas",
    slug: "sample-fresh-mart-garden-frozen-peas",
    description: "Sweet garden peas frozen at peak freshness.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "pack",
    price: "145.00",
    compareAtPrice: null,
    stock: 0,
  },

  // Daily Grocery
  {
    storeKey: "daily-grocery",
    categoryId: CATEGORY_IDS.eggs,
    name: "Free Range Brown Eggs",
    slug: "sample-daily-grocery-free-range-brown-eggs",
    description: "A dozen free-range brown eggs from pasture-raised hens.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "pack",
    price: "160.00",
    compareAtPrice: "190.00",
    stock: 36,
  },
  {
    storeKey: "daily-grocery",
    categoryId: CATEGORY_IDS.beverages,
    name: "Cold Brew Coffee Bottle",
    slug: "sample-daily-grocery-cold-brew-coffee-bottle",
    description: "Smooth slow-steeped cold brew coffee, ready to drink.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "ml",
    price: "220.00",
    compareAtPrice: null,
    stock: 24,
  },
  {
    storeKey: "daily-grocery",
    categoryId: CATEGORY_IDS.cookingOil,
    name: "Sunflower Cooking Oil",
    slug: "sample-daily-grocery-sunflower-cooking-oil",
    description: "Light, refined sunflower oil for everyday cooking.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "litre",
    price: "480.00",
    compareAtPrice: "540.00",
    stock: 18,
  },
  {
    storeKey: "daily-grocery",
    categoryId: CATEGORY_IDS.pasta,
    name: "Whole Wheat Penne Pasta",
    slug: "sample-daily-grocery-whole-wheat-penne-pasta",
    description: "Fibre-rich whole wheat penne for hearty meals.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "pack",
    price: "115.00",
    compareAtPrice: null,
    stock: 50,
  },
  {
    storeKey: "daily-grocery",
    categoryId: CATEGORY_IDS.cheese,
    name: "Aged Cheddar Block",
    slug: "sample-daily-grocery-aged-cheddar-block",
    description: "Sharp aged cheddar cheese, perfect for sandwiches.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "pack",
    price: "390.00",
    compareAtPrice: "450.00",
    stock: 9,
  },

  // Green Valley Super Shop (Green Super Shop in stores collection)
  {
    storeKey: "green-valley-super-shop",
    categoryId: CATEGORY_IDS.organic,
    name: "Organic Baby Carrots",
    slug: "sample-green-valley-organic-baby-carrots",
    description: "Sweet crunchy organic carrots, washed and ready to eat.",
    imageKeys: ["/products/carrot.svg"],
    unit: "kg",
    price: "85.00",
    compareAtPrice: "100.00",
    stock: 70,
  },
  {
    storeKey: "green-valley-super-shop",
    categoryId: CATEGORY_IDS.meat,
    name: "Boneless Chicken Breast",
    slug: "sample-green-valley-boneless-chicken-breast",
    description: "Tender skinless chicken breast, chilled for freshness.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "kg",
    price: "420.00",
    compareAtPrice: null,
    stock: 14,
  },
  {
    storeKey: "green-valley-super-shop",
    categoryId: CATEGORY_IDS.juices,
    name: "Fresh Orange Juice",
    slug: "sample-green-valley-fresh-orange-juice",
    description: "Vitamin-rich squeezed orange juice with no added sugar.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "litre",
    price: "190.00",
    compareAtPrice: "220.00",
    stock: 32,
  },
  {
    storeKey: "green-valley-super-shop",
    categoryId: CATEGORY_IDS.breakfast,
    name: "Honey Oat Breakfast Cereal",
    slug: "sample-green-valley-honey-oat-breakfast-cereal",
    description: "Toasted oats lightly sweetened with honey.",
    imageKeys: ["/categories/category-placeholder.svg"],
    unit: "pack",
    price: "310.00",
    compareAtPrice: null,
    stock: 22,
  },
  {
    storeKey: "green-valley-super-shop",
    categoryId: CATEGORY_IDS.snacks,
    name: "Sea Salt Potato Chips",
    slug: "sample-green-valley-sea-salt-potato-chips",
    description: "Crispy kettle-cooked chips with a pinch of sea salt.",
    imageKeys: ["/products/potato.svg"],
    unit: "pack",
    price: "75.00",
    compareAtPrice: "95.00",
    stock: 0,
  },
]

export async function seedShopProducts(): Promise<number> {
  const collection = db.collection("products")
  const storesCollection = db.collection<{ _id: ObjectId; name: string }>("stores")

  const storeIds = new Map<string, ObjectId>()
  for (const store of SHOP_STORES) {
    const document = await storesCollection.findOne({ _id: new ObjectId(store.id) })
    if (!document) {
      throw new Error(`Store not found: ${store.name} (${store.id}).`)
    }
    storeIds.set(store.key, document._id)
  }

  const slugs = SAMPLE_PRODUCTS.map((product) => product.slug)
  const existing = await collection
    .find({ slug: { $in: slugs } }, { projection: { slug: 1 } })
    .toArray()
  const existingSlugs = new Set(existing.map((doc) => doc.slug))
  const toInsert = SAMPLE_PRODUCTS.filter(
    (product) => !existingSlugs.has(product.slug),
  )
  if (toInsert.length === 0) {
    return 0
  }

  const now = new Date().toISOString()
  await collection.insertMany(
    toInsert.map((product) => {
      const amount = Decimal128.fromString(product.price)
      return {
        _id: new ObjectId(),
        storeId: storeIds.get(product.storeKey),
        categoryId: new ObjectId(product.categoryId),
        name: product.name,
        slug: product.slug,
        description: product.description,
        imageKeys: product.imageKeys,
        unit: product.unit,
        price: { amount, currency: "BDT" },
        compareAtPrice: product.compareAtPrice
          ? {
              amount: Decimal128.fromString(product.compareAtPrice),
              currency: "BDT",
            }
          : null,
        status: "active",
        stock: product.stock,
        tags: ["sample"],
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      }
    }),
  )
  return toInsert.length
}

try {
  await connectToMongoDB()
  const inserted = await seedShopProducts()
  console.log(`Seeded ${inserted} sample shop products.`)
} catch (error) {
  console.error("Failed to seed sample shop products:", error)
  process.exitCode = 1
} finally {
  await disconnectFromMongoDB()
}
