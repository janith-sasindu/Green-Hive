import { pool } from '../config/db';

async function setupProfileDb() {
  try {
    console.log('--- Step 1: Creating transporter_profiles table ---');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transporter_profiles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL UNIQUE,
        avatar_url TEXT DEFAULT NULL,
        vehicle_type VARCHAR(100) DEFAULT 'Lorry - 3 Ton',
        vehicle_plate VARCHAR(512) DEFAULT NULL,
        rating DECIMAL(3,1) DEFAULT 4.8,
        on_time_rate VARCHAR(20) DEFAULT '98%',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    console.log('✅ transporter_profiles table ready.');

    console.log('--- Step 2: Creating transporter_bank_details table ---');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS transporter_bank_details (
        id INT AUTO_INCREMENT PRIMARY KEY,
        transporter_id INT NOT NULL UNIQUE,
        account_holder_name VARCHAR(150) NOT NULL,
        bank_name VARCHAR(100) NOT NULL,
        branch_name VARCHAR(100) NOT NULL,
        branch_code VARCHAR(20) DEFAULT '014',
        account_number VARCHAR(50) NOT NULL,
        account_type VARCHAR(30) DEFAULT 'Savings Account',
        is_verified TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (transporter_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    console.log('✅ transporter_bank_details table ready.');

    await pool.end();
  } catch (err) {
    console.error('❌ Failed to setup profile database:', err);
    process.exit(1);
  }
}

setupProfileDb();

