// migrate.ts — apply schema.sql to the database file.
import { migrate, DB_PATH } from './db.ts'

migrate()
console.log(`migrated ${DB_PATH}`)
