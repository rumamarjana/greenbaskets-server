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

function signUpRequest(body: Record<string, unknown>, cookie?: string) {
  return new Request("http://localhost:5000/api/auth/sign-up/email", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  })
}

test("signup saves the selected role and rejects an invalid photo URL", async () => {
  const auth = createTestAuth()

  const customerResponse = await auth.handler(
    signUpRequest({
      name: "New Customer",
      email: "customer@example.com",
      password: "freshbasket123",
      photoUrl: "https://example.com/avatar.png",
      role: "CUSTOMER",
    }),
  )

  assert.equal(customerResponse.status, 200)
  const customerResult: { user: { role: string; photoUrl: string; isActive: boolean } } =
    await customerResponse.json()
  assert.equal(customerResult.user.role, "CUSTOMER")
  assert.equal(customerResult.user.photoUrl, "https://example.com/avatar.png")
  assert.equal(customerResult.user.isActive, true)

  const managerResponse = await auth.handler(
    signUpRequest({
      name: "New Manager",
      email: "manager@example.com",
      password: "freshbasket123",
      role: "STORE_MANAGER",
    }),
  )

  assert.equal(managerResponse.status, 200)
  const managerResult: { user: { role: string } } = await managerResponse.json()
  assert.equal(managerResult.user.role, "STORE_MANAGER")

  const invalidPhotoResponse = await auth.handler(
    signUpRequest({
      name: "Invalid Photo",
      email: "invalid-photo@example.com",
      password: "freshbasket123",
      role: "CUSTOMER",
      photoUrl: "javascript:alert(1)",
    }),
  )

  assert.equal(invalidPhotoResponse.status, 400)
})

test("signup rejects invalid or missing roles", async () => {
  const auth = createTestAuth()

  const invalidRoleResponse = await auth.handler(
    signUpRequest({
      name: "Bad Role",
      email: "bad-role@example.com",
      password: "freshbasket123",
      role: "SUPER_ADMIN",
    }),
  )
  assert.equal(invalidRoleResponse.status, 400)

  const missingRoleResponse = await auth.handler(
    signUpRequest({
      name: "No Role",
      email: "no-role@example.com",
      password: "freshbasket123",
    }),
  )
  assert.equal(missingRoleResponse.status, 400)
})

test("public signup cannot create an ADMIN account", async () => {
  const auth = createTestAuth()

  const response = await auth.handler(
    signUpRequest({
      name: "Self Admin",
      email: "self-admin@example.com",
      password: "freshbasket123",
      role: "ADMIN",
    }),
  )

  assert.equal(response.status, 403)
  const body: { message?: string } = await response.json()
  assert.match(body.message ?? "", /authorized admin/i)
})

test("an authenticated admin can provision another ADMIN account", async () => {
  const passwordHash = await hashPassword("freshbasket123")
  const now = new Date()
  const auth = createAuth(
    memoryAdapter({
      user: [
        {
          id: "founder-user",
          name: "Founder Admin",
          email: "founder@example.com",
          emailVerified: true,
          role: "ADMIN",
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
      account: [
        {
          id: "founder-account",
          accountId: "founder-user",
          providerId: "credential",
          userId: "founder-user",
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

  const signInResponse = await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        email: "founder@example.com",
        password: "freshbasket123",
      }),
    }),
  )
  assert.equal(signInResponse.status, 200)
  const sessionCookie = signInResponse.headers
    .get("set-cookie")
    ?.split(";")[0]
  assert.ok(sessionCookie)

  const provisionResponse = await auth.handler(
    signUpRequest(
      {
        name: "Second Admin",
        email: "second-admin@example.com",
        password: "freshbasket123",
        role: "ADMIN",
      },
      sessionCookie,
    ),
  )
  assert.equal(provisionResponse.status, 200)
  const provisioned: { user: { role: string } } = await provisionResponse.json()
  assert.equal(provisioned.user.role, "ADMIN")
})
