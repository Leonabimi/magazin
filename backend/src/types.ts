// types.ts — shared backend types.

import type { Perm, RoleKey } from './permissions.ts'
import type { MemberRow } from './rows.gen.ts'

/**
 * An arbitrary row — only for the DB viewer, which browses any table and runs
 * ad-hoc SQL. Every other query is typed from rows.gen.ts.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>

export type MemberType = MemberRow['member_type']

export type { MemberRow, UserRow } from './rows.gen.ts'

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
