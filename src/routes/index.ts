import { Router } from "express";

import { adminRouter } from "../modules/admin/routes/admin.route.ts";
import { authRouter } from "../modules/auth/routes/auth.route.ts";
import { customerDashboardRouter } from "../modules/customer-dashboard/routes/customer-dashboard.route.ts";
import { availablityRouter } from "../modules/availability/availability.route.ts";
import { cartRouter } from "../modules/cart/routes/cart.route.ts";
import { categoryRouter } from "../modules/category/routes/category.route.ts";
import { orderRouter } from "../modules/order/routes/order.route.ts";
import { paymentRouter } from "../modules/payment/payment.route.ts";
import { storeDashboardRouter } from "../modules/store-dashboard/routes/store-dashboard.route.ts";
import {productRouter} from "../modules/product/product.route.ts"
import { chatRoute } from "../modules/chat/chat-route.ts";


const router = Router();


router.use('/admin', adminRouter);
router.use('/auth', authRouter);
router.use('/customer', customerDashboardRouter);
router.use('/categories', categoryRouter);
router.use('/payments', paymentRouter);
router.use('/products',productRouter);
router.use('/availability', availablityRouter);
router.use('/cart', cartRouter);
router.use('/orders', orderRouter);
router.use('/store-manager', storeDashboardRouter);
router.use('/chats',chatRoute)

export default router;