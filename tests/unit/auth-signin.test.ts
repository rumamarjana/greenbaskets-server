import assert from "node:assert/strict"
import test from "node:test"

import { memoryAdapter } from "better-auth/adapters/memory"
import { hashPassword } from "better-auth/crypto"

import { createAuth } from "../../src/modules/auth/auth-options.ts"

function createTestAuth() {
  return createAuth(
    memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
    }),
    {
      baseURL: "http://localhost:5000",
      secret: "local-test-secret-that-is-never-used-in-production",
      trustedOrigins: ["http://localhost:3000"],
    },
  )
}

const requestHeaders = {
  "content-type": "application/json",
  origin: "http://localhost:3000",
}

test("sign-in returns the authorized user, photo URL, and a valid session", async () => {
  const auth = createTestAuth()

  const signupResponse = await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-up/email", {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify({
        name: "Fresh Shopper",
        email: "shopper@example.com",
        password: "freshbasket123",
        photoUrl: "https://example.com/avatar.png",
        role: "CUSTOMER",
      }),
    }),
  )
  assert.equal(signupResponse.status, 200)

  const signinResponse = await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-in/email", {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify({
        email: "shopper@example.com",
        password: "freshbasket123",
      }),
    }),
  )
  assert.equal(signinResponse.status, 200)

  const signinResult: {
    user: { name: string; email: string; role: string; photoUrl?: string }
  } = await signinResponse.json()
  assert.equal(signinResult.user.name, "Fresh Shopper")
  assert.equal(signinResult.user.email, "shopper@example.com")
  assert.equal(signinResult.user.role, "CUSTOMER")
  assert.equal(signinResult.user.photoUrl, "https://example.com/avatar.png")

  const setCookie = signinResponse.headers.get("set-cookie") ?? ""
  const sessionCookie = setCookie.match(/better-auth\.session_token=[^;,]+/)?.[0]
  assert.ok(sessionCookie, "sign-in must set a session cookie")

  const sessionResponse = await auth.handler(
    new Request("http://localhost:5000/api/auth/get-session", {
      headers: { ...requestHeaders, cookie: sessionCookie },
    }),
  )
  assert.equal(sessionResponse.status, 200)
  const sessionResult: { user: { email: string } | null } =
    await sessionResponse.json()
  assert.equal(sessionResult.user?.email, "shopper@example.com")
})

test("sign-in rejects an incorrect password", async () => {
  const auth = createTestAuth()

  await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-up/email", {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify({
        name: "Fresh Shopper",
        email: "shopper@example.com",
        password: "freshbasket123",
        role: "CUSTOMER",
      }),
    }),
  )

  const signinResponse = await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-in/email", {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify({
        email: "shopper@example.com",
        password: "wrong-password",
      }),
    }),
  )

  assert.equal(signinResponse.status, 401)
})

test("inactive store manager cannot sign in", async () => {
  const passwordHash = await hashPassword("freshbasket123")
  const now = new Date()
  const auth = createAuth(
    memoryAdapter({
      user: [
        {
          id: "inactive-manager",
          name: "Inactive Manager",
          email: "inactive-manager@example.com",
          emailVerified: true,
          role: "STORE_MANAGER",
          isActive: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
      account: [
        {
          id: "inactive-account",
          accountId: "inactive-manager",
          providerId: "credential",
          userId: "inactive-manager",
          password: passwordHash,
          createdAt: now,
          updatedAt: now,
        },
      ],
      session: [],
      verification: [],
    }),
    {
      baseURL: "http://localhost:5000",
      secret: "local-test-secret-that-is-never-used-in-production",
      trustedOrigins: ["http://localhost:3000"],
    },
  )

  const signinResponse = await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-in/email", {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify({
        email: "inactive-manager@example.com",
        password: "freshbasket123",
      }),
    }),
  )

  assert.equal(signinResponse.status, 403)
  const body: { message?: string } = await signinResponse.json()
  assert.match(body.message ?? "", /inactive/i)
})
