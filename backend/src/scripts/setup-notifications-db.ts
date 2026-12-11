import { pool } from '../config/db';

async function setupNotificationsDb() {
  try {
    console.log('--- Step 1: Creating transporter_notifications table ---');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transporter_notifications (
        id INT AUTO_INCREMENT PRIMARY KEY,
        transporter_id INT NOT NULL,
        title VARCHAR(150) NOT NULL,
        message TEXT NOT NULL,
        type ENUM('pickup', 'request', 'payment', 'assignment') DEFAULT 'assignment',
        is_read TINYINT(1) DEFAULT 0,
        icon_emoji VARCHAR(16) DEFAULT '🚚',
        job_id VARCHAR(50) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (transporter_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    console.log('✅ transporter_notifications table ready.');

    await pool.end();
  } catch (err) {
    console.error('❌ Failed to setup notifications database:', err);
    process.exit(1);
  }
}

setupNotificationsDb();

