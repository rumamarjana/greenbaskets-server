import {productCollection, type IProduct} from "../product/product.model.ts";
import { AppError } from "../../lib/errors.ts";
import { Decimal128, ObjectId, type Collection } from "mongodb";


const loadAllProducts =async(): Promise<IProduct[]> =>{
    const cursor = productCollection.find();
    return cursor.toArray();

}

const loadProductById = async (
    productId: string,
    collection: Pick<Collection<IProduct>, "findOne"> = productCollection,
): Promise<IProduct> => {
    if (!ObjectId.isValid(productId)) {
        throw new AppError(400, "VALIDATION_ERROR", "Invalid product ID.");
    }

    const product = await collection.findOne({
        _id: new ObjectId(productId),
        status: "active",
        deletedAt: null,
    });
    if (!product) {
        throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found.");
    }
    return product;
}

 
export default {
    loadAllProducts,
    loadProductById,
}


const fakeProducts: Omit<IProduct, "_id">[] = [
  {
    storeId: "676a12345678901234567891",
    categoryId: "676a12345678901234567892",
    name: "Fresh Organic Apples",
    slug: "fresh-organic-apples",
    description: "Fresh and juicy organic apples.",
    imageKeys: ["products/apples/apple-1.jpg"],
    unit: "kg",
    price: {
      amount: Decimal128.fromString("250.00"),
      currency: "BDT"
    },
    compareAtPrice: {
      amount: Decimal128.fromString("280.00"),
      currency: "BDT"
    },
    status: "active",
    tags: ["fresh", "organic", "fruit"],
    attributes: {
      origin: "Bangladesh",
      quality: "Premium"
    },
    deletedAt: null,
    createdAt: "2026-12-20T10:00:00.000Z",
    updatedAt: "2026-12-20T10:00:00.000Z"
  },
  {
    storeId: "676a12345678901234567891",
    categoryId: "676a12345678901234567894",
    name: "Fresh Red Tomatoes",
    slug: "fresh-red-tomatoes",
    description: "Farm-fresh red tomatoes.",
    imageKeys: ["products/tomatoes/tomato-1.jpg"],
    unit: "kg",
    price: {
      amount: Decimal128.fromString("60.00"),
      currency: "BDT"
    },
    compareAtPrice: null,
    status: "active",
    tags: ["vegetable", "fresh"],
    attributes: {
      origin: "Bangladesh",
      color: "Red"
    },
    deletedAt: null,
    createdAt: "2026-12-20T10:30:00.000Z",
    updatedAt: "2026-12-20T10:30:00.000Z"
  },
  {
    storeId: "676a12345678901234567891",
    categoryId: "676a12345678901234567896",
    name: "Premium Basmati Rice",
    slug: "premium-basmati-rice",
    description: "Premium long-grain basmati rice.",
    imageKeys: ["products/rice/basmati-1.jpg"],
    unit: "kg",
    price: {
      amount: Decimal128.fromString("180.00"),
      currency: "BDT"
    },
    compareAtPrice: {
      amount: Decimal128.fromString("200.00"),
      currency: "BDT"
    },
    status: "active",
    tags: ["rice", "premium"],
    attributes: {
      origin: "India",
      grainType: "Long Grain"
    },
    deletedAt: null,
    createdAt: "2026-12-20T11:00:00.000Z",
    updatedAt: "2026-12-20T11:00:00.000Z"
  },
  {
    storeId: "676a12345678901234567891",
    categoryId: "676a12345678901234567898",
    name: "Fresh Full Cream Milk",
    slug: "fresh-full-cream-milk",
    description: "Fresh full cream milk for daily use.",
    imageKeys: ["products/milk/milk-1.jpg"],
    unit: "litre",
    price: {
      amount: Decimal128.fromString("95.00"),
      currency: "BDT"
    },
    compareAtPrice: null,
    status: "active",
    tags: ["milk", "dairy", "fresh"],
    attributes: {
      fatContent: "3.5%",
      storage: "Refrigerated"
    },
    deletedAt: null,
    createdAt: "2026-12-20T11:30:00.000Z",
    updatedAt: "2026-12-20T11:30:00.000Z"
  },
  {
    storeId: "676a12345678901234567891",
    categoryId: "676a1234567890123456789a",
    name: "Organic Farm Fresh Eggs",
    slug: "organic-farm-fresh-eggs",
    description: "Farm-fresh eggs for everyday meals.",
    imageKeys: ["products/eggs/eggs-1.jpg"],
    unit: "piece",
    price: {
      amount: Decimal128.fromString("15.00"),
      currency: "BDT"
    },
    compareAtPrice: {
      amount: Decimal128.fromString("18.00"),
      currency: "BDT"
    },
    status: "draft",
    tags: ["eggs", "organic", "protein"],
    attributes: {
      type: "Chicken Egg",
      packSize: "1 piece"
    },
    deletedAt: null,
    createdAt: "2026-12-20T12:00:00.000Z",
    updatedAt: "2026-12-20T12:00:00.000Z"
  }
];


