// flow/ports.js — where the full-flow run's own servers listen (flow.config.js).
// Spare ports, so the usual dev servers on 3001 / 5173 keep running.
export const API_PORT = Number(process.env.FLOW_API_PORT) || 3101
export const WEB_PORT = Number(process.env.FLOW_WEB_PORT) || 5183
export const MAIL_SMTP = 2526
export const MAIL_HTTP = 2527
