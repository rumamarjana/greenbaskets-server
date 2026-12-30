declare module "sslcommerz-lts" {
  type PaymentRequest = Record<string, string | number>

  type GatewayResponse = {
    GatewayPageURL?: string
    failedreason?: string
  }

  type ValidationResponse = {
    status?: string
    tran_id?: string
    val_id?: string
    amount?: string | number
    currency?: string
  }

  export default class SSLCommerzPayment {
    constructor(
      storeId: string | undefined,
      storePassword: string | undefined,
      live?: boolean,
    )
    init(data: PaymentRequest): Promise<GatewayResponse>
    validate(data: { val_id: string }): Promise<ValidationResponse>
  }
}
