import { connectToMongoDB, db, disconnectFromMongoDB } from "../config/db.ts"
import { auth } from "../modules/auth/auth.ts"

const ADMIN_EMAIL = "admin@gmail.com"
const ADMIN_NAME = "GreenBasket Admin"

export async function seedAdmin(): Promise<"created" | "exists"> {
  const password = process.env.ADMIN_PASSWORD
  if (typeof password !== "string" || password.trim().length < 8) {
    throw new Error(
      "ADMIN_PASSWORD must be set in server/.env with at least 8 characters.",
    )
  }

  const context = await auth.$context
  const existing = await context.internalAdapter.findUserByEmail(ADMIN_EMAIL)
  if (existing) {
    console.log(`Admin account already exists (${ADMIN_EMAIL}); skipping.`)
    return "exists"
  }

  try {
    // Better Auth's signup hashes the password securely and creates the
    // user + credential account through its MongoDB adapter. The trusted
    // seed process then promotes this provisioned account to ADMIN.
    const signUp = await auth.api.signUpEmail({
      body: {
        name: ADMIN_NAME,
        email: ADMIN_EMAIL,
        password,
        role: "CUSTOMER",
      },
    })

    const admin = await context.internalAdapter.updateUser(signUp.user.id, {
      role: "ADMIN",
      isActive: true,
    })

    // Remove the transient session created by the signup call.
    await db.collection("session").deleteMany({ userId: signUp.user.id })

    if (admin.role !== "ADMIN" || admin.isActive !== true) {
      throw new Error("Failed to verify seeded admin role and active status.")
    }

    console.log(
      `Admin account created: ${admin.email} (role=${admin.role}, isActive=${admin.isActive}).`,
    )
    return "created"
  } catch (error: unknown) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? (error as { code?: unknown }).code
        : undefined
    if (code === 11000) {
      console.log(`Admin account already exists (${ADMIN_EMAIL}); skipping.`)
      return "exists"
    }
    throw error
  }
}

try {
  await connectToMongoDB()
  await seedAdmin()
} catch (error) {
  console.error("Failed to seed admin account:", error)
  process.exitCode = 1
} finally {
  await disconnectFromMongoDB()
}
