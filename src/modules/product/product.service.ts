import { db } from "../../config/db.ts";
import { AppError } from "../../lib/errors.ts";
import type { AuthenticatedUser } from "../auth/types/auth.types.ts";
import { requireRole } from "../auth/services/role-authorization.ts";
import { Decimal128, ObjectId, type Collection, type Document, type Filter } from "mongodb";
import { productCollection, type IProduct } from "./product.model.ts";
import type { ProductCreateInput, ProductListQuery, ProductUpdateInput } from "./product.validation.ts";

type StoreDocument = Document & {
    _id: ObjectId | string;
    ownerId: ObjectId | string;
    name: string;
    deletedAt?: Date | string | null;
};

type CategoryLookupDocument = Document & {
    _id: ObjectId | string;
    name: string;
    isActive?: boolean;
};

type InventoryDocument = Document & {
    productId: ObjectId;
    storeId?: ObjectId | string;
    available: number | string | { toNumber(): number };
};

type CatalogProduct = IProduct & {
    storeName: string | null;
    categoryName: string | null;
    isAvailable: boolean;
};

type ManagerProduct = IProduct & { stock: number };

export type ProductDependencies = {
    products: Pick<Collection<IProduct>, "find" | "findOne" | "insertOne" | "updateOne">;
    stores: Pick<Collection<StoreDocument>, "find">;
    inventory: Pick<Collection<InventoryDocument>, "find">;
    categories?: Pick<Collection<CategoryLookupDocument>, "find">;
    assignedStoreId?: string | null;
};

export const defaultDependencies: ProductDependencies = {
    products: productCollection,
    stores: db.collection<StoreDocument>("stores"),
    inventory: db.collection<InventoryDocument>("inventory"),
    categories: db.collection<CategoryLookupDocument>("categories"),
};

function getIdVariants(id: ObjectId | string): Array<ObjectId | string> {
    const stringId = (id instanceof ObjectId ? id.toHexString() : id).trim();
    if (!/^[0-9a-fA-F]{24}$/.test(stringId)) {
        return [stringId];
    }
    const normalized = stringId.toLowerCase();
    return [normalized, new ObjectId(normalized)];
}

function getIdString(id: ObjectId | string): string {
    return id instanceof ObjectId ? id.toHexString() : id;
}

function uniqueIdVariants(ids: Array<ObjectId | string>): Array<ObjectId | string> {
    const variants = ids.flatMap(getIdVariants);
    return Array.from(
        new Map(variants.map((id) => [`${typeof id}:${String(id)}`, id])).values(),
    );
}

export type ProductPage = {
    products: CatalogProduct[];
    totalItems: number;
    totalPages: number;
    currentPage: number;
    limit: number;
    hasNext: boolean;
    hasPrevious: boolean;
};

export function buildProductPage(
    products: CatalogProduct[],
    currentPage: number,
    limit: number,
): ProductPage {
    const totalItems = products.length;
    const totalPages = Math.ceil(totalItems / limit);
    const safePage =
        totalPages === 0 ? 1 : Math.min(Math.max(1, currentPage), totalPages);
    const start = (safePage - 1) * limit;
    return {
        products: products.slice(start, start + limit),
        totalItems,
        totalPages,
        currentPage: safePage,
        limit,
        hasNext: safePage < totalPages,
        hasPrevious: safePage > 1,
    };
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveCatalogFilters(filters: ProductListQuery): {
    search?: string;
    categoryId?: string;
    storeId?: string;
    minPrice?: string;
    maxPrice?: string;
    available?: boolean;
    discounted?: boolean;
    sort?: ProductListQuery["sort"];
} {
    return {
        search: filters.q ?? filters.search,
        categoryId: filters.categoryId,
        storeId: filters.storeId,
        minPrice: filters.minPrice,
        maxPrice: filters.maxPrice,
        available:
            filters.available ??
            filters.inStock ??
            (filters.availability !== undefined
                ? filters.availability === "in_stock"
                : undefined),
        discounted: filters.discounted ?? filters.discount,
        sort: filters.sort,
    };
}

function priceSort(sort: ProductListQuery["sort"]): Record<string, 1 | -1> {
    switch (sort) {
        case "price":
        case "price_asc":
            return { "price.amount": 1, createdAt: -1 };
        case "-price":
        case "price_desc":
            return { "price.amount": -1, createdAt: -1 };
        default:
            return { createdAt: -1 };
    }
}

const loadAllProducts = async (
    dependencies: ProductDependencies = defaultDependencies,
    filters: ProductListQuery = {},
): Promise<CatalogProduct[]> => {
    const resolved = resolveCatalogFilters(filters);
    const query: Filter<IProduct> = { status: "active", deletedAt: null };
    if (resolved.search) {
        query.name = { $regex: escapeRegExp(resolved.search), $options: "i" };
    }
    if (resolved.categoryId) {
        query.categoryId = { $in: getIdVariants(resolved.categoryId) };
    }
    if (resolved.storeId) {
        query.storeId = { $in: getIdVariants(resolved.storeId) };
    }
    if (resolved.minPrice !== undefined || resolved.maxPrice !== undefined) {
        const priceRange: Record<string, Decimal128> = {};
        if (resolved.minPrice !== undefined) {
            priceRange.$gte = Decimal128.fromString(resolved.minPrice);
        }
        if (resolved.maxPrice !== undefined) {
            priceRange.$lte = Decimal128.fromString(resolved.maxPrice);
        }
        query["price.amount"] = priceRange;
    }
    if (resolved.discounted !== undefined) {
        query.$expr = resolved.discounted
            ? { $gt: ["$compareAtPrice.amount", "$price.amount"] }
            : {
                $lte: [
                    { $ifNull: ["$compareAtPrice.amount", 0] },
                    "$price.amount",
                ],
            };
    }

    const products = await dependencies.products
        .find(query)
        .sort(priceSort(resolved.sort))
        .toArray();
    if (products.length === 0) {
        return [];
    }

    const storeIds = products.map((product) => product.storeId);
    const categoryIds = products.map((product) => product.categoryId);
    const inventoryCollection = dependencies.inventory;
    const categoryCollection =
        dependencies.categories ?? db.collection<CategoryLookupDocument>("categories");
    const [stores, categories, inventory] = await Promise.all([
        dependencies.stores
            .find(
                { _id: { $in: uniqueIdVariants(storeIds) } },
                { projection: { name: 1 } },
            )
            .toArray(),
        categoryCollection
            .find(
                { _id: { $in: uniqueIdVariants(categoryIds) } },
                { projection: { name: 1 } },
            )
            .toArray(),
        inventoryCollection
            .find({
                productId: { $in: products.map((product) => product._id) },
                storeId: { $in: uniqueIdVariants(storeIds) },
            })
            .toArray(),
    ]);

    const storeNames = new Map(
        stores.map((store) => [getIdString(store._id), store.name]),
    );
    const categoryNames = new Map(
        categories.map((category) => [getIdString(category._id), category.name]),
    );
    const stockByProductId = new Map(
        inventory.map((item) => [getIdString(item.productId), stockCount(item.available)]),
    );

    return products.map((product) => {
        const { stock: legacyStock, ...catalogProduct } = product;
        const productId = getIdString(product._id);
        const hasInventoryRecord = stockByProductId.has(productId);
        const trackedStock = stockByProductId.get(productId);
        const stock =
            !hasInventoryRecord
                ? legacyStock === undefined
                    ? null
                    : stockCount(legacyStock)
                : trackedStock;
        if (
            (stock === null || stock === undefined) &&
            (hasInventoryRecord || legacyStock !== undefined)
        ) {
            throw new AppError(500, "INVALID_INVENTORY", "Product stock data is invalid.");
        }
        const isAvailable =
            product.status === "active" &&
            (stock === null || stock === undefined || stock > 0);
        return {
            ...catalogProduct,
            storeName: storeNames.get(getIdString(product.storeId)) ?? null,
            categoryName: categoryNames.get(getIdString(product.categoryId)) ?? null,
            isAvailable,
        };
    }).filter((product) =>
        resolved.available === undefined
            ? true
            : product.isAvailable === resolved.available,
    );
}

function requireStoreManager(
      manager: AuthenticatedUser | null,
): AuthenticatedUser {
      requireRole(manager?.role ?? null, ["STORE_MANAGER"]);
      if (!manager) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
      }
      return manager;
}

async function getAssignedStoreId(
    manager: AuthenticatedUser,
    stores: ProductDependencies["stores"],
    assignedStoreId?: string | null,
): Promise<ObjectId | string | null> {
    if (assignedStoreId) {
        const explicit = await stores
            .find({ _id: { $in: getIdVariants(assignedStoreId) }, deletedAt: null })
            .toArray();
        if (explicit.length === 0) {
            throw new AppError(
                403,
                "STORE_NOT_ASSIGNED",
                "No store is assigned to this manager.",
            );
        }
        return explicit[0]?._id ?? null;
    }

    const assignedStores = await stores
        .find({ ownerId: { $in: getIdVariants(manager.id) }, deletedAt: null })
        .toArray();
    if (assignedStores.length > 1) {
        throw new AppError(
            409,
            "STORE_ASSIGNMENT_AMBIGUOUS",
            "Multiple stores are assigned to this manager; product assignment could not be determined.",
        );
    }
    return assignedStores[0]?._id ?? null;
}

function compareAtAmount(price: string, discountPercent: number): string | null {
    if (discountPercent === 0) {
        return null;
    }

    const [whole, fraction = ""] = price.split(".");
    const priceCents = BigInt(whole ?? "0") * 100n + BigInt(fraction.padEnd(2, "0"));
    const denominator = BigInt(100 - discountPercent);
    const compareAtCents = (priceCents * 100n + denominator / 2n) / denominator;
    if (compareAtCents <= priceCents) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "The discount is too small to apply to this price.",
        );
    }

    return `${compareAtCents / 100n}.${String(compareAtCents % 100n).padStart(2, "0")}`;
}

const createManagerProduct = async (
    manager: AuthenticatedUser | null,
    input: ProductCreateInput,
    dependencies: ProductDependencies = defaultDependencies,
): Promise<string> => {
    const authenticatedManager = requireStoreManager(manager);
    const assignedStoreId = await getAssignedStoreId(
        authenticatedManager,
        dependencies.stores,
        dependencies.assignedStoreId,
    );
    if (assignedStoreId === null) {
        throw new AppError(
            403,
            "STORE_NOT_ASSIGNED",
            "No store is assigned to this manager.",
        );
    }

    const categoryCollection =
        dependencies.categories ?? db.collection<CategoryLookupDocument>("categories");
    const categories = await categoryCollection
        .find({
            _id: new ObjectId(input.categoryId),
            isActive: { $ne: false },
        })
        .toArray();
    if (categories.length === 0) {
        throw new AppError(400, "INVALID_CATEGORY", "Select an active product category.");
    }

    const now = new Date().toISOString();
    const productId = new ObjectId();
    const baseSlug =
        input.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") || "product";
    const product: IProduct = {
        _id: productId,
        storeId: assignedStoreId,
        categoryId: new ObjectId(input.categoryId),
        name: input.name,
        slug: `${baseSlug}-${productId.toHexString()}`,
        description: input.description || null,
        imageKeys: [input.imageKey],
        unit: input.unit,
        price: {
            amount: Decimal128.fromString(input.price),
            currency: "BDT",
        },
        compareAtPrice: (() => {
            const amount = compareAtAmount(input.price, input.discountPercent);
            return amount
                ? { amount: Decimal128.fromString(amount), currency: "BDT" }
                : null;
        })(),
        status: "active",
        stock: input.stock,
        tags: [],
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
    };

    await dependencies.products.insertOne(product);
    return productId.toHexString();
};

function stockCount(value: unknown): number | null {
    let count: number;
    if (typeof value === "number") {
        count = value;
    } else if (typeof value === "string") {
        count = Number(value);
    } else if (
        typeof value === "object" &&
        value !== null &&
        "toNumber" in value &&
        typeof (value as { toNumber?: unknown }).toNumber === "function"
    ) {
        count = (value as { toNumber(): number }).toNumber();
    } else {
        return null;
    }
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

const loadManagerProducts = async (
    manager: AuthenticatedUser | null,
    dependencies: ProductDependencies = defaultDependencies,
): Promise<ManagerProduct[]> => {
    const authenticatedManager = requireStoreManager(manager);
    const storeId = await getAssignedStoreId(
        authenticatedManager,
        dependencies.stores,
        dependencies.assignedStoreId,
    );
    if (storeId === null) {
        return [];
    }

    const storeIdVariants = getIdVariants(storeId);
    const products = await dependencies.products
        .find({
            storeId: { $in: storeIdVariants },
            status: { $in: ["active", "draft"] },
            deletedAt: null,
        })
        .toArray();
    if (products.length === 0) {
        return [];
    }

    const inventory = await dependencies.inventory
        .find({
            productId: { $in: products.map((product) => product._id) },
            storeId: { $in: storeIdVariants },
        })
        .toArray();
    const stockByProductId = new Map(
        inventory.map((item) => [getIdString(item.productId), stockCount(item.available)]),
    );

    return products.map((product) => {
        const productId = getIdString(product._id);
        const stock = stockByProductId.has(productId)
            ? stockByProductId.get(productId)
            : product.stock === undefined
                ? 0
                : stockCount(product.stock);
        if (stock === null || stock === undefined) {
            throw new AppError(
                500,
                "INVALID_INVENTORY",
                "Product stock data is invalid.",
            );
        }
        return { ...product, stock };
    });
};

const updateManagerProduct = async (
    manager: AuthenticatedUser | null,
    productId: string,
    input: ProductUpdateInput,
    dependencies: ProductDependencies = defaultDependencies,
): Promise<void> => {
    const authenticatedManager = requireStoreManager(manager);
    if (!ObjectId.isValid(productId)) {
        throw new AppError(400, "VALIDATION_ERROR", "Invalid product ID.");
    }

    const storeId = await getAssignedStoreId(
        authenticatedManager,
        dependencies.stores,
        dependencies.assignedStoreId,
    );
    if (storeId === null) {
        throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found.");
    }
    const storeIdVariants = getIdVariants(storeId);
    const product = await dependencies.products.findOne({
        _id: new ObjectId(productId),
        storeId: { $in: storeIdVariants },
        deletedAt: null,
    });
    if (!product) {
        throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found.");
    }

    const currency = product.price.currency;
    const result = await dependencies.products.updateOne(
        {
            _id: product._id,
            storeId: { $in: storeIdVariants },
            deletedAt: null,
        },
        {
            $set: {
                name: input.name,
                categoryId: new ObjectId(input.categoryId),
                description: input.description || null,
                imageKeys: input.imageKey ? [input.imageKey] : [],
                price: { amount: Decimal128.fromString(input.price), currency },
                compareAtPrice: input.compareAtPrice
                    ? {
                        amount: Decimal128.fromString(input.compareAtPrice),
                        currency,
                    }
                    : null,
                updatedAt: new Date().toISOString(),
            },
        },
    );
    if (result.matchedCount === 0) {
        throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found.");
    }
};

const deleteManagerProduct = async (
    manager: AuthenticatedUser | null,
    productId: string,
    dependencies: ProductDependencies = defaultDependencies,
): Promise<void> => {
    const authenticatedManager = requireStoreManager(manager);
    if (!ObjectId.isValid(productId)) {
        throw new AppError(400, "VALIDATION_ERROR", "Invalid product ID.");
    }

    const storeId = await getAssignedStoreId(
        authenticatedManager,
        dependencies.stores,
        dependencies.assignedStoreId,
    );
    if (storeId === null) {
        throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found.");
    }
    const storeIdVariants = getIdVariants(storeId);
    const deletedAt = new Date();
    const result = await dependencies.products.updateOne(
        {
            _id: new ObjectId(productId),
            storeId: { $in: storeIdVariants },
            deletedAt: null,
        },
        {
            $set: {
                status: "archived",
                deletedAt,
                updatedAt: deletedAt.toISOString(),
            },
        },
    );
    if (result.matchedCount === 0) {
        throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found.");
    }
};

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
    defaultDependencies,
    loadAllProducts,
    buildProductPage,
    loadProductById,
    loadManagerProducts,
    createManagerProduct,
    updateManagerProduct,
    deleteManagerProduct,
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


