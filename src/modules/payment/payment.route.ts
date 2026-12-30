/// <reference path="../../types/sslcommerz-lts.d.ts" />

import { type NextFunction, Router } from "express"
import SSLCommerzPayment from 'sslcommerz-lts';
import { z } from "zod"

import { env } from "../../config/env.ts"
import { AppError } from "../../lib/errors.ts"
import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../lib/session.ts"
import { parseOrThrow } from "../../lib/validation.ts"
import {
  getOrder,
  isOrderPaid,
} from "../order/services/order.service.ts"
import {
  objectIdSchema,
  orderDeliveryDetailsSchema,
  orderItemInputSchema,
} from "../order/validation/order.validation.ts"
import paymentController from "./payment.controller.ts"
import paymentService from "./payment.service.ts"

export const paymentRouter = Router();

const paymentInitSchema = z
  .object({
    orderId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid orderId"),
    items: z.array(orderItemInputSchema).min(1).max(100),
    deliveryDetails: orderDeliveryDetailsSchema,
  })
  .strict()

paymentRouter.get('/', paymentController.getAllPayments)


const getSSLCz = () =>{
    const sslcz = new SSLCommerzPayment(
      env.SSLCOMMERZ_STORE_ID,
      env.SSLCOMMERZ_STORE_PASS,
      env.SSLCOMMERZ_STORE_IS_LIVE === 'true')

      return sslcz;
}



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

    const data = {
      total_amount: paymentService.calculateOrderTotal(order),
      currency: order.pricing.currency,
      tran_id: paymentService.createTransactionId(),
      success_url: `${env.BETTER_AUTH_URL}/api/v1/payments/success?orderId=${order.id}`,
      fail_url: `${env.BETTER_AUTH_URL}/api/v1/payments/failure?orderId=${order.id}`,
      cancel_url: `${env.BETTER_AUTH_URL}/api/v1/payments/cancel?orderId=${order.id}`,
      ipn_url: `${env.BETTER_AUTH_URL}/api/v1/payments/ipn?orderId=${order.id}`,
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

    

    const apiResponse = await getSSLCz().init(data)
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



const paymentSuccessParamsSchema = z.object({ orderId: objectIdSchema })

const paymentSuccessBodySchema = z.object({
  val_id: z.string().trim().min(1),
  tran_id: z.string().trim().min(1),
})

paymentRouter.post('/success', async (req, res) => {
  try {
    const { orderId } = parseOrThrow(paymentSuccessParamsSchema, req.query)
    const { val_id, tran_id } = parseOrThrow(paymentSuccessBodySchema, req.body)
    if (await isOrderPaid(orderId)) {
      res.redirect(
        `${env.CLIENT_ORIGIN}/payments/success?orderId=${encodeURIComponent(orderId)}`,
      )
      return
    }

    const validationRes = await getSSLCz().validate({ val_id })
    const isPaid =
      (validationRes?.status === "VALID" ||
        validationRes?.status === "VALIDATED") &&
      validationRes?.tran_id === tran_id &&
      (await paymentService.confirmPayment({
        orderId,
        tranId: tran_id,
        valId: String(validationRes?.val_id ?? val_id),
        amount: String(validationRes?.amount ?? ""),
        currency: String(validationRes?.currency ?? ""),
      }))

    res.redirect(
      `${env.CLIENT_ORIGIN}/payments/${isPaid ? "success" : "failure"}?orderId=${encodeURIComponent(orderId)}`,
    )
  } catch (error) {
    console.error("Payment validation failed:", error)
    res.redirect(`${env.CLIENT_ORIGIN}/payments/failure`)
  }
})

const paymentIpnParamsSchema = z.object({ orderId: objectIdSchema })

const paymentIpnBodySchema = z.object({
  val_id: z.string().trim().min(1),
  tran_id: z.string().trim().min(1),
  amount: z.string().trim().min(1),
  currency: z.string().trim().min(1),
  status: z.string().trim().min(1),
})

paymentRouter.post('/ipn', async (req, res, next: NextFunction) => {
  try {
    const { orderId } = parseOrThrow(paymentIpnParamsSchema, req.query)
    const { val_id, tran_id } = parseOrThrow(paymentIpnBodySchema, req.body)

    if (await isOrderPaid(orderId)) {
      res.send({ success: true, duplicate: true })
      return
    }

    const validationRes = await getSSLCz().validate({ val_id })
    const isVerified =
      (validationRes?.status === "VALID" ||
        validationRes?.status === "VALIDATED") &&
      validationRes?.tran_id === tran_id

    const isPaid = isVerified
      ? await paymentService.confirmPayment({
          orderId,
          tranId: tran_id,
          valId: String(validationRes?.val_id ?? val_id),
          amount: String(validationRes?.amount ?? ""),
          currency: String(validationRes?.currency ?? ""),
        })
      : false

    res.send({ success: isPaid })
  } catch (error) {
    next(error)
  }
})