import type { UserRole } from "./auth.types.ts"

export type ProfileRoleDetails = {
  roleLabel: string
  dashboardPath: string
  scope?: string
  store?: { id: string; name: string; status: string } | null
  totalOrders?: number
}

export type UserProfile = {
  id: string
  name: string
  email: string
  photoUrl: string | null
  role: UserRole
  isActive: boolean
  createdAt: string
  roleDetails: ProfileRoleDetails
}

export type ProfileUpdateInput = {
  name?: string
  email?: string
  photoUrl?: string | null
}

export type ProfileRecord = {
  id: string
  name: string
  email: string
  photoUrl: string | null
  role: UserRole
  isActive: boolean
  createdAt: string
  assignedStoreId?: string | null
}

export type ProfileRepository = {
  findById(userId: string): Promise<ProfileRecord | null>
  findByEmail(email: string, excludeUserId?: string): Promise<ProfileRecord | null>
  update(userId: string, fields: ProfileUpdateInput): Promise<ProfileRecord | null>
}
