export const userRoles = ["CUSTOMER", "STORE_MANAGER", "ADMIN"] as const
export type UserRole = (typeof userRoles)[number]
export type SessionRole = UserRole | "DELIVERY_PERSON"

export type AuthenticatedUser = {
  id: string
  name: string
  email: string
  role: SessionRole | null
}

export type UserRoleRecord = {
  id: string
  name: string
  email: string
  role: UserRole
  isActive: boolean
  createdAt: string
  assignedStoreId?: string | null
}

export type UserRoleRepository = {
  listUsers(): Promise<UserRoleRecord[]>
  listStoreManagers(): Promise<UserRoleRecord[]>
  findUserById(userId: string): Promise<UserRoleRecord | null>
  updateUserRole(userId: string, role: UserRole): Promise<UserRoleRecord | null>
  setStoreManagerActive(
    userId: string,
    isActive: boolean,
  ): Promise<UserRoleRecord | null>
}

export const ROLE_DASHBOARD_PATHS: Record<SessionRole, string> = {
  ADMIN: "/dashboard/admin",
  STORE_MANAGER: "/dashboard/store-manager",
  CUSTOMER: "/dashboard/customer",
  DELIVERY_PERSON: "/dashboard/customer",
}

export const DASHBOARD_PATH_ALLOWED_ROLES: Record<string, readonly SessionRole[]> = {
  "/dashboard/admin": ["ADMIN"],
  "/dashboard": ["ADMIN"],
  "/dashboard/store-manager": ["STORE_MANAGER"],
  "/store-manager": ["STORE_MANAGER"],
  "/dashboard/customer": ["CUSTOMER", "DELIVERY_PERSON"],
  "/customer": ["CUSTOMER", "DELIVERY_PERSON"],
}

export function normalizeSessionRole(
  role: string | null | undefined,
): SessionRole | null {
  switch (role) {
    case "ADMIN":
    case "admin":
      return "ADMIN"
    case "STORE_MANAGER":
    case "storeManager":
      return "STORE_MANAGER"
    case "DELIVERY_PERSON":
    case "deliveryPerson":
      return "DELIVERY_PERSON"
    case "CUSTOMER":
    case "customer":
      return "CUSTOMER"
    default:
      return null
  }
}

export function getCanonicalDashboardPath(role: SessionRole): string {
  return ROLE_DASHBOARD_PATHS[role]
}

export function getAllowedRolesForDashboardPath(
  rawPath: string,
): readonly SessionRole[] | null {
  const normalized = rawPath.trim().replace(/\/+$/, "") || "/"
  if (DASHBOARD_PATH_ALLOWED_ROLES[normalized]) {
    return DASHBOARD_PATH_ALLOWED_ROLES[normalized]
  }

  const matchingPrefixes = Object.keys(DASHBOARD_PATH_ALLOWED_ROLES)
    .filter((prefix) => normalized.startsWith(`${prefix}/`))
    .sort((a, b) => b.length - a.length)

  return matchingPrefixes.length > 0
    ? DASHBOARD_PATH_ALLOWED_ROLES[matchingPrefixes[0]] ?? null
    : null
}
