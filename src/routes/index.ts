import { Router } from "express";

import { availablityRouter } from "../modules/availability/availability.route.ts";
// import { paymentRouter } from "../modules/payment/payment.routes.ts";
import {productRouter} from "../modules/product/product.route.ts"

const router = Router();


// router.use('/payments', paymentRouter);
router.use('/products',productRouter);
router.use('/availability', availablityRouter);

export default router;