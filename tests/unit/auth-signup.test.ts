import assert from "node:assert/strict"
import test from "node:test"

import { memoryAdapter } from "better-auth/adapters/memory"

import { createAuth } from "../../src/modules/auth/auth-options.ts"

test("signup assigns CUSTOMER and rejects an invalid photo URL", async () => {
  const auth = createAuth(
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

  const signupResponse = await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        name: "New Customer",
        email: "customer@example.com",
        password: "freshbasket123",
        photoUrl: "https://example.com/avatar.png",
        role: "ADMIN",
      }),
    }),
  )

  assert.equal(signupResponse.status, 200)
  const signupResult: { user: { role: string; photoUrl: string } } = await signupResponse.json()
  assert.equal(signupResult.user.role, "CUSTOMER")
  assert.equal(signupResult.user.photoUrl, "https://example.com/avatar.png")

  const invalidPhotoResponse = await auth.handler(
    new Request("http://localhost:5000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        name: "Invalid Photo",
        email: "invalid-photo@example.com",
        password: "freshbasket123",
        photoUrl: "javascript:alert(1)",
      }),
    }),
  )

  assert.equal(invalidPhotoResponse.status, 400)
})
