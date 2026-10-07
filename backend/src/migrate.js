// migrate.js — apply schema.sql to the database file.
import { migrate, DB_PATH } from './db.js'

migrate()
console.log(`migrated ${DB_PATH}`)
