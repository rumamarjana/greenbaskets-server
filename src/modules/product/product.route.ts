import { Router } from "express";
import productController from "./product.controller.ts";

 export const productRouter = Router();

productRouter.get('/',productController.getAllProduct);
productRouter.post('/', productController.createManagerProduct);
productRouter.get('/mine', productController.getManagerProducts);
productRouter.get('/:productId',productController.getProductById);
productRouter.patch('/:productId', productController.updateManagerProduct);
productRouter.delete('/:productId', productController.deleteManagerProduct);
