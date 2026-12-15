import fs from 'fs';
import path from 'path';
import { pool } from '../config/db';
import { ensureAuthSchema } from '../utils/authHelpers';

async function setupAuthDb() {
  try {
    console.log('========================================================');
    console.log('🔐 Setting up Green-Hive Authentication Database...');
    console.log('========================================================');

    const sql = fs.readFileSync(path.join(__dirname, '../../database/auth_schema.sql'), 'utf8');
    const statements = sql.replace(/^\s*--.*$/gm, '').split(';');
    for (const statement of statements) {
      if (statement.trim()) {
        await pool.query(statement.trim());
      }
    }

    await ensureAuthSchema();
    console.log('✅ Authentication tables and users Google OAuth columns are ready.');
  } finally {
    await pool.end();
  }
}

setupAuthDb().catch((error: Error) => {
  console.error('❌ Auth DB setup failed:', error.message);
  process.exitCode = 1;
});
