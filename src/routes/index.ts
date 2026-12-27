import { Router } from "express";

import { adminRouter } from "../modules/admin/routes/admin.route.ts";
import { authRouter } from "../modules/auth/routes/auth.route.ts";
import { availablityRouter } from "../modules/availability/availability.route.ts";
import { cartRouter } from "../modules/cart/routes/cart.route.ts";
import { categoryRouter } from "../modules/category/routes/category.route.ts";
import { orderRouter } from "../modules/order/routes/order.route.ts";
import { paymentRouter } from "../modules/payment/payment.route.ts";
import {productRouter} from "../modules/product/product.route.ts"

const router = Router();


router.use('/admin', adminRouter);
router.use('/auth', authRouter);
router.use('/categories', categoryRouter);
router.use('/payments', paymentRouter);
router.use('/products',productRouter);
router.use('/availability', availablityRouter);
router.use('/cart', cartRouter);
router.use('/orders', orderRouter);

export default router;