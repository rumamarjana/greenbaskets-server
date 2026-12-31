import assert from "node:assert/strict"
import test from "node:test"

import { memoryAdapter } from "better-auth/adapters/memory"

import { ALLOWED_CLIENT_ORIGINS } from "../../src/config/env.ts"
import { createAuth } from "../../src/modules/auth/auth-options.ts"

const secret = "local-test-secret-that-is-never-used-in-production"
const trustedOrigins = [...ALLOWED_CLIENT_ORIGINS]

function createTestAuth(baseURL: string) {
  return createAuth(
    memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
    }),
    { baseURL, secret, trustedOrigins },
  )
}

test("HTTPS production auth sets SameSite=None; Secure session cookies for the deployed frontend", async () => {
  const auth = createTestAuth("https://server-marjana.vercel.app")

  const response = await auth.handler(
    new Request("https://server-marjana.vercel.app/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://greenbaskets-client.vercel.app",
      },
      body: JSON.stringify({
        name: "Production Shopper",
        email: "prod-shopper@example.com",
        password: "freshbasket123",
        role: "CUSTOMER",
      }),
    }),
  )

  assert.equal(response.status, 200)
  const setCookie = response.headers.get("set-cookie") ?? ""
  assert.match(setCookie, /SameSite=None/i)
  assert.match(setCookie, /Secure/i)
  assert.match(setCookie, /HttpOnly/i)
})

test("local HTTP auth keeps SameSite=Lax session cookies", async () => {
  const auth = createTestAuth("http://localhost:5000")

  const response = await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        name: "Local Shopper",
        email: "local-shopper@example.com",
        password: "freshbasket123",
        role: "CUSTOMER",
      }),
    }),
  )

  assert.equal(response.status, 200)
  const setCookie = response.headers.get("set-cookie") ?? ""
  assert.match(setCookie, /SameSite=Lax/i)
  assert.doesNotMatch(setCookie, /SameSite=None/i)
})
