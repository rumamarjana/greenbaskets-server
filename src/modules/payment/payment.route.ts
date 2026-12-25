import { randomUUID } from "node:crypto"

import { type NextFunction, Router } from "express"
import SSLCommerzPayment from 'sslcommerz-lts';
import { z } from "zod"
import "dotenv/config"

import { AppError } from "../../lib/errors.ts"
import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../lib/session.ts"
import { parseOrThrow } from "../../lib/validation.ts"
import { getOrder } from "../order/services/order.service.ts"
import {
  orderDeliveryDetailsSchema,
  orderItemInputSchema,
} from "../order/validation/order.validation.ts"
import paymentController from "./payment.controller.ts"

export const paymentRouter = Router();

const paymentInitSchema = z
  .object({
    orderId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid orderId"),
    items: z.array(orderItemInputSchema).min(1).max(100),
    deliveryDetails: orderDeliveryDetailsSchema,
  })
  .strict()

paymentRouter.get('/', paymentController.getAllPayments)

paymentRouter.post('/init', async (req, res, next: NextFunction) => {
  try {
    const input = parseOrThrow(paymentInitSchema, req.body)
    console.log("Payment init request:", input)

    const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
    const order = await getOrder(caller, input.orderId)
    const country =
      order.deliveryDetails.address.country === "BD"
        ? "Bangladesh"
        : order.deliveryDetails.address.country

    const clientOrigin = process.env.CLIENT_ORIGIN ?? 'http://localhost:3000'
    const data = {
      total_amount: order.pricing.total.amount,
      currency: order.pricing.currency,
      tran_id: `${order.id}${randomUUID().replace(/-/g, "").slice(0, 6)}`,
      success_url: `${clientOrigin}/payments/success?orderId=${order.id}`,
      fail_url: `${clientOrigin}/payments/failure?orderId=${order.id}`,
      cancel_url: `${clientOrigin}/payments/cancel?orderId=${order.id}`,
      ipn_url: 'http://localhost:3030/ipn',
      shipping_method: 'Courier',
      product_name: 'Groceries',
      product_category: 'Grocery',
      product_profile: 'general',
      cus_name: order.deliveryDetails.contact.name,
      cus_email: order.deliveryDetails.contact.email ?? order.customer.email,
      cus_add1: order.deliveryDetails.address.line1,
      cus_add2: order.deliveryDetails.address.line2 ?? "",
      cus_city: order.deliveryDetails.address.city,
      cus_state: order.deliveryDetails.address.region ?? "",
      cus_postcode: order.deliveryDetails.address.postalCode,
      cus_country: country,
      cus_phone: order.deliveryDetails.contact.phone,
      cus_fax: order.deliveryDetails.contact.phone,
      ship_name: order.deliveryDetails.contact.name,
      ship_add1: order.deliveryDetails.address.line1,
      ship_add2: order.deliveryDetails.address.line2 ?? "",
      ship_city: order.deliveryDetails.address.city,
      ship_state: order.deliveryDetails.address.region ?? "",
      ship_postcode: order.deliveryDetails.address.postalCode,
      ship_country: country,
    }

    const sslcz = new SSLCommerzPayment(
      process.env.SSLCOMMERZ_STORE_ID,
      process.env.SSLCOMMERZ_STORE_PASS,
      process.env.SSLCOMMERZ_STORE_IS_LIVE === 'true')

    const apiResponse = await sslcz.init(data)
    const url = apiResponse?.GatewayPageURL
    if (!url) {
      throw new AppError(
        502,
        "PAYMENT_INIT_FAILED",
        typeof apiResponse?.failedreason === "string"
          ? apiResponse.failedreason
          : "Payment gateway could not be initialized.",
      )
    }

    res.send({ success: true, url, res: apiResponse })
  } catch (error) {
    next(error)
  }
})
