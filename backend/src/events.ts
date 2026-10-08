// events.ts — write helpers for the audit trail (activity_log + order_events).
import { db } from './db.ts'
import { uid } from './util.ts'
import type { Actor } from './types.ts'
import { orderPush } from './push.ts'

const logStmt = db.prepare(`
  INSERT INTO activity_log (id, workspace_id, actor_user_id, actor_name, kind, severity, message, ref)
  VALUES (@id, @workspace_id, @actor_user_id, @actor_name, @kind, @severity, @message, @ref)
`)

interface ActivityEntry { kind: string; message: string; severity?: 'info' | 'ok' | 'warning' | 'error' | 'critical'; ref?: unknown }

export function logActivity(auth: Actor, { kind, message, severity = 'info', ref = null }: ActivityEntry) {
  logStmt.run({
    id: uid(),
    workspace_id: auth.workspaceId,
    actor_user_id: auth.userId || null,
    actor_name: auth.name || 'System',
    kind,
    severity,
    message,
    ref: ref ? JSON.stringify(ref) : null,
  })
}

const evStmt = db.prepare(`
  INSERT INTO order_events (id, order_id, actor_user_id, kind, from_stage, to_stage, payload)
  VALUES (@id, @order_id, @actor_user_id, @kind, @from_stage, @to_stage, @payload)
`)

interface OrderEventEntry { kind: string; fromStage?: string | null; toStage?: string | null; payload?: unknown }

export function orderEvent(orderId: string, auth: Actor, { kind, fromStage = null, toStage = null, payload = null }: OrderEventEntry) {
  evStmt.run({
    id: uid(),
    order_id: orderId,
    actor_user_id: auth.userId || null,
    kind,
    from_stage: fromStage,
    to_stage: toStage,
    payload: payload ? JSON.stringify(payload) : null,
  })
  orderPush(orderId, kind, auth.userId || null)
}
