import { pool } from '../config/db';

let chatSchemaEnsured = false;

/**
 * Lazily ensures chat tables exist (idempotent for fresh and existing databases).
 */
export async function ensureChatSchema(): Promise<void> {
  if (chatSchemaEnsured) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS conversations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      farmer_id INT NOT NULL,
      seller_id INT NOT NULL,
      selling_ad_id INT DEFAULT NULL,
      requirement_ad_id INT DEFAULT NULL,
      last_message_preview VARCHAR(255) DEFAULT NULL,
      last_message_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_conversation_farmer_seller (farmer_id, seller_id),
      INDEX idx_conversations_farmer_last (farmer_id, last_message_at),
      INDEX idx_conversations_seller_last (seller_id, last_message_at),
      CONSTRAINT fk_conversations_farmer FOREIGN KEY (farmer_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_conversations_seller FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      conversation_id INT NOT NULL,
      sender_id INT NOT NULL,
      receiver_id INT NOT NULL,
      selling_ad_id INT DEFAULT NULL,
      requirement_ad_id INT DEFAULT NULL,
      client_message_id VARCHAR(64) DEFAULT NULL,
      message_text TEXT NOT NULL,
      message_type ENUM('text', 'image', 'file') NOT NULL DEFAULT 'text',
      attachment_url TEXT DEFAULT NULL,
      is_read TINYINT(1) NOT NULL DEFAULT 0,
      read_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_messages_client_id (conversation_id, sender_id, client_message_id),
      INDEX idx_messages_conversation_created (conversation_id, created_at, id),
      INDEX idx_messages_receiver_read (receiver_id, is_read, conversation_id),
      INDEX idx_messages_sender (sender_id),
      CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_messages_receiver FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const [existingCols] = await pool.query<import('mysql2').RowDataPacket[]>(
    `SELECT TABLE_NAME, COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME IN ('conversations', 'messages')
       AND COLUMN_NAME IN ('selling_ad_id', 'requirement_ad_id')`
  );
  const existingColKeys = new Set(existingCols.map((r) => `${r.TABLE_NAME}.${r.COLUMN_NAME}`));
  if (!existingColKeys.has('conversations.selling_ad_id')) {
    await pool.query('ALTER TABLE conversations ADD COLUMN selling_ad_id INT DEFAULT NULL');
  }
  if (!existingColKeys.has('conversations.requirement_ad_id')) {
    await pool.query('ALTER TABLE conversations ADD COLUMN requirement_ad_id INT DEFAULT NULL');
  }
  if (!existingColKeys.has('messages.selling_ad_id')) {
    await pool.query('ALTER TABLE messages ADD COLUMN selling_ad_id INT DEFAULT NULL');
  }
  if (!existingColKeys.has('messages.requirement_ad_id')) {
    await pool.query('ALTER TABLE messages ADD COLUMN requirement_ad_id INT DEFAULT NULL');
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS conversation_user_settings (
      id INT AUTO_INCREMENT PRIMARY KEY,
      conversation_id INT NOT NULL,
      user_id INT NOT NULL,
      is_deleted TINYINT(1) NOT NULL DEFAULT 0,
      deleted_at TIMESTAMP NULL DEFAULT NULL,
      cleared_before_message_id INT DEFAULT NULL,
      last_read_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_conv_user_settings (conversation_id, user_id),
      INDEX idx_conv_user_deleted (user_id, is_deleted),
      CONSTRAINT fk_conv_settings_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      CONSTRAINT fk_conv_settings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_user_presence (
      user_id INT PRIMARY KEY,
      is_online TINYINT(1) NOT NULL DEFAULT 0,
      last_seen_at TIMESTAMP NULL DEFAULT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_chat_presence_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  chatSchemaEnsured = true;
}

export function resetChatSchemaCacheForTests() {
  chatSchemaEnsured = false;
}
