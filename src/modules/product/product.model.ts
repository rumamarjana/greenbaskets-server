
import {  Decimal128, type ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type ProductUnit =
  | "piece"
  | "kg"
  | "g"
  | "litre"
  | "ml"
  | "pack";

export type ProductStatus =
  | "draft"
  | "active"
  | "archived";

export interface ProductPrice {
  amount: Decimal128;
  currency: string;
}

export interface IProduct {
  _id: ObjectId;

  storeId: ObjectId | string;
  categoryId: ObjectId | string;

  name: string;
  slug: string;
  description?: string | null;

  imageKeys?: string[];

  unit: ProductUnit;

  price: ProductPrice;
  compareAtPrice?: ProductPrice | null;

  status: ProductStatus;
  stock?: number;

  tags?: string[];

  attributes?: Record<string, unknown>;

  deletedAt?: Date | null;

  createdAt: string;
  updatedAt: string;
}


 export  const productCollection = db.collection<IProduct>('products');
