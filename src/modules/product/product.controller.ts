import type { Request, Response } from 'express';
import { parseOrThrow } from '../../lib/validation.ts';
import { productIdSchema } from './product.validation.ts';
import productService from './product.service.ts';

 const getAllProduct = async (req: Request, res: Response) =>{
   const products =await productService.loadAllProducts();
   
    res.send({data: products});
}

const getProductById = async (req: Request, res: Response) =>{
    const { productId } = parseOrThrow(productIdSchema, req.params);
    const product = await productService.loadProductById(productId);
    res.json({ data: product });
}


export default {
    getAllProduct,
    getProductById,
}