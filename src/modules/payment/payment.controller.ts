import type { Request, Response } from "express";

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../lib/session.ts";
import paymentService from "./payment.service.ts";

const getAllPayments = async (req: Request, res: Response) => {
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers));
  const payments = await paymentService.loadAllPayments(caller);
  res.send({
    data: payments
  })
}

export default {
    getAllPayments
}
