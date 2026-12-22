import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import { resolveDashboardAccess } from "../services/auth.service.ts"
import {
  assignUserRole,
  listStoreManagers,
  listUsers,
  setStoreManagerActive,
} from "../services/user-role.service.ts"
import {
  assignRoleBodySchema,
  dashboardQuerySchema,
  roleParamsSchema,
  statusBodySchema,
} from "../validation/auth.validation.ts"

export async function getDashboardAccess(
  req: Request,
  res: Response,
): Promise<void> {
  const { path } = parseOrThrow(dashboardQuerySchema, req.query)
  const user = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const access = resolveDashboardAccess(user, path)
  res.json({ data: access })
}

export async function getUsers(req: Request, res: Response): Promise<void> {
  const user = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const users = await listUsers(user)
  res.json({ data: users })
}

export async function updateUserRole(
  req: Request,
  res: Response,
): Promise<void> {
  const { userId } = parseOrThrow(roleParamsSchema, req.params)
  const { role } = parseOrThrow(assignRoleBodySchema, req.body)
  const user = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const updated = await assignUserRole(user, userId, role)
  res.json({ data: updated })
}

export async function getStoreManagers(
  req: Request,
  res: Response,
): Promise<void> {
  const user = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.json({ data: await listStoreManagers(user) })
}

export async function updateStoreManagerStatus(
  req: Request,
  res: Response,
): Promise<void> {
  const { userId } = parseOrThrow(roleParamsSchema, req.params)
  const { isActive } = parseOrThrow(statusBodySchema, req.body)
  const user = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.json({ data: await setStoreManagerActive(user, userId, isActive) })
}
