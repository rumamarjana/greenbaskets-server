import express, { type Request, type Response } from 'express';
import productService from './product.service.ts';

 const getAllProduct = async (req: Request, res: Response) =>{
   const products =await productService.loadAllProducts();
   
    res.send({data: products});
}


export default {
    getAllProduct
}