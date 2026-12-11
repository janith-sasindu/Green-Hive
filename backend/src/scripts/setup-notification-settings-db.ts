import { pool } from '../config/db';

async function setupNotificationSettingsDb() {
  try {
    console.log('--- Step 1: Creating transporter_notification_settings table ---');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transporter_notification_settings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        transporter_id INT NOT NULL UNIQUE,
        new_jobs_push TINYINT(1) DEFAULT 1,
        current_job_updates_push TINYINT(1) DEFAULT 1,
        offer_status_push TINYINT(1) DEFAULT 1,
        payment_push TINYINT(1) DEFAULT 1,
        sound_and_vibration TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (transporter_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    console.log('✅ transporter_notification_settings table created successfully.');

    await pool.end();
  } catch (err) {
    console.error('❌ Failed to setup notification settings database:', err);
    process.exit(1);
  }
}

setupNotificationSettingsDb();

