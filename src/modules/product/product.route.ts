import { Router } from "express";
import productController from "./product.controller.ts";

 export const productRouter = Router();

productRouter.get('/',productController.getAllProduct);
