// events.js — write helpers for the audit trail (activity_log + order_events).
import { db } from './db.js'
import { uid } from './util.js'

const logStmt = db.prepare(`
  INSERT INTO activity_log (id, workspace_id, actor_user_id, actor_name, kind, severity, message, ref)
  VALUES (@id, @workspace_id, @actor_user_id, @actor_name, @kind, @severity, @message, @ref)
`)

export function logActivity(auth, { kind, message, severity = 'info', ref = null }) {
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

export function orderEvent(orderId, auth, { kind, fromStage = null, toStage = null, payload = null }) {
  evStmt.run({
    id: uid(),
    order_id: orderId,
    actor_user_id: auth.userId || null,
    kind,
    from_stage: fromStage,
    to_stage: toStage,
    payload: payload ? JSON.stringify(payload) : null,
  })
}
