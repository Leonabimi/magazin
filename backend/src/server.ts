// server.ts — start the Magazin API on PORT (default 3001).
import { buildApp } from './app.ts'
import { scheduleBackups } from './backup.ts'
import { scheduleStandingOrders } from './routes/standing.ts'
import { scheduleReceiptQueue } from './fiscal-receipts.ts'
import { schedulePromotionPush } from './push.ts'
import { watchProcess } from './errors.ts'
import { scheduleBilling } from './billing.ts'
import { scheduleDeletions } from './workspace-data.ts'

const PORT = Number(process.env.PORT) || 3001
const HOST = process.env.HOST || '0.0.0.0'

const app = await buildApp()
watchProcess(app.log)
try {
  await app.listen({ port: PORT, host: HOST })
  if (process.env.BACKUP_DIR) scheduleBackups((m) => app.log.info(m))
  scheduleStandingOrders((m) => app.log.info(m))
  scheduleReceiptQueue((m) => app.log.warn(m))
  schedulePromotionPush((m) => app.log.info(m))
  scheduleBilling((m) => app.log.info(m))
  scheduleDeletions((m) => app.log.warn(m))
} catch (err) {
  app.log.error(err)
  process.exit(1)
}
