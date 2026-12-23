import fs from 'fs';
import path from 'path';
import { pool } from '../config/db';
import { ensureChatSchema } from '../utils/chatHelpers';

async function setupChatDb() {
  try {
    console.log('========================================================');
    console.log('💬 Setting up Green-Hive Chat Database Tables...');
    console.log('========================================================');

    const sql = fs.readFileSync(path.join(__dirname, '../../database/chat_schema.sql'), 'utf8');
    const statements = sql.replace(/^\s*--.*$/gm, '').split(';');
    for (const statement of statements) {
      if (statement.trim()) {
        await pool.query(statement.trim());
      }
    }

    await ensureChatSchema();
    console.log('✅ Chat tables (conversations, messages, conversation_user_settings, chat_user_presence) are ready.');
  } finally {
    await pool.end();
  }
}

setupChatDb().catch((error: Error) => {
  console.error('❌ Chat DB setup failed:', error.message);
  process.exitCode = 1;
});
