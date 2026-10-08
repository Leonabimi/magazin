// types.ts — shared backend types.

import type { Perm, RoleKey } from './permissions.ts'

/**
 * A database row whose columns aren't modelled yet. Statements return this by
 * default (see db.ts); the tables auth depends on have precise types below.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>

export type MemberType = 'owner' | 'employee' | 'client_user'

export interface UserRow {
  id: string
  email: string
  password_hash: string
  name: string
  phone: string | null
  avatar_color: string | null
  last_login_at: string | null
  token_version: number
  created_at: string
}

export interface MemberRow {
  id: string
  workspace_id: string
  user_id: string
  member_type: MemberType
  role_key: RoleKey | null
  business_id: string | null
  status: 'invited' | 'active' | 'disabled'
  phone: string | null
  invited_at: string
  joined_at: string | null
}

/** The authenticated caller, attached to every guarded request as `req.auth`. */
export interface Auth {
  userId: string
  workspaceId: string
  memberId: string
  memberType: MemberType
  role: RoleKey | null
  businessId: string | null
  name: string
  email: string
  phone: string | null
  perms: Set<Perm>
}

/** Who an audit entry is attributed to: a full Auth, or a system actor. */
export type Actor = Pick<Auth, 'workspaceId'> & Partial<Pick<Auth, 'userId' | 'name'>>

declare module 'fastify' {
  interface FastifyRequest {
    auth: Auth
  }
}

// ── Route request shapes ─────────────────────────────────────────────────
/** Untrusted JSON body: routes coerce and validate each field before use. */
export type JsonBody = Record<string, unknown>
export interface IdParams { id: string }
export interface PageQuery { limit?: string; offset?: string }
