import type { Request, Response } from 'express';
import { getAuthenticatedUser, webHeadersFromExpress } from '../../lib/session.ts';
import { parseOrThrow } from '../../lib/validation.ts';
import { getManagerAssignedStoreId } from '../auth/services/store-assignment.service.ts';
import {
    productCreateSchema,
    productIdSchema,
    productListQuerySchema,
    productUpdateSchema,
} from './product.validation.ts';
import productService from './product.service.ts';

 const getAllProduct = async (req: Request, res: Response) =>{
   const filters = parseOrThrow(productListQuerySchema, req.query);
   const products = await productService.loadAllProducts(undefined, filters);

   if (filters.page !== undefined || filters.limit !== undefined) {
     res.send(
       productService.buildProductPage(products, filters.page ?? 1, filters.limit ?? 20),
     );
     return;
   }

    res.send({data: products});
}

const getProductById = async (req: Request, res: Response) =>{
    const { productId } = parseOrThrow(productIdSchema, req.params);
    const product = await productService.loadProductById(productId);
    res.json({ data: product });
}

const getManagerProducts = async (req: Request, res: Response) => {
    const manager = await getAuthenticatedUser(webHeadersFromExpress(req.headers));
    const assignedStoreId = manager
        ? await getManagerAssignedStoreId(manager.id)
        : null;
    const products = await productService.loadManagerProducts(manager, {
        ...productService.defaultDependencies,
        assignedStoreId,
    });
    res.json({ data: products });
}

const createManagerProduct = async (req: Request, res: Response) => {
    const input = parseOrThrow(productCreateSchema, req.body);
    const manager = await getAuthenticatedUser(webHeadersFromExpress(req.headers));
    const assignedStoreId = manager
        ? await getManagerAssignedStoreId(manager.id)
        : null;
    const productId = await productService.createManagerProduct(manager, input, {
        ...productService.defaultDependencies,
        assignedStoreId,
    });
    res.status(201).json({ data: { productId } });
}

const updateManagerProduct = async (req: Request, res: Response) => {
    const { productId } = parseOrThrow(productIdSchema, req.params);
    const input = parseOrThrow(productUpdateSchema, req.body);
    const manager = await getAuthenticatedUser(webHeadersFromExpress(req.headers));
    const assignedStoreId = manager
        ? await getManagerAssignedStoreId(manager.id)
        : null;
    await productService.updateManagerProduct(manager, productId, input, {
        ...productService.defaultDependencies,
        assignedStoreId,
    });
    res.json({ data: { success: true } });
}

const deleteManagerProduct = async (req: Request, res: Response) => {
    const { productId } = parseOrThrow(productIdSchema, req.params);
    const manager = await getAuthenticatedUser(webHeadersFromExpress(req.headers));
    const assignedStoreId = manager
        ? await getManagerAssignedStoreId(manager.id)
        : null;
    await productService.deleteManagerProduct(manager, productId, {
        ...productService.defaultDependencies,
        assignedStoreId,
    });
    res.json({ data: { success: true } });
}


export default {
    getAllProduct,
    getProductById,
    getManagerProducts,
    createManagerProduct,
    updateManagerProduct,
    deleteManagerProduct,
}