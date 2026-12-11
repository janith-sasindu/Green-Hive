CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_code VARCHAR(50) NOT NULL UNIQUE,
  selling_ad_id INT DEFAULT NULL,
  requirement_id INT DEFAULT NULL,
  seller_id INT NOT NULL,
  farmer_id INT NOT NULL,
  product_name VARCHAR(150) NOT NULL,
  quantity DECIMAL(10,2) NOT NULL,
  unit_price DECIMAL(10,2) NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL,
  order_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
  payment_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
  delivery_method ENUM('SELF_PICKUP', 'TRANSPORTATION') NOT NULL DEFAULT 'SELF_PICKUP',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (selling_ad_id) REFERENCES selling_ads(id) ON DELETE SET NULL,
  FOREIGN KEY (requirement_id) REFERENCES requirement_ads(id) ON DELETE SET NULL,
  FOREIGN KEY (seller_id) REFERENCES users(id),
  FOREIGN KEY (farmer_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tx_code VARCHAR(50) NOT NULL UNIQUE,
  order_id INT NOT NULL,
  payer_id INT NOT NULL,
  payee_id INT NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_type ENUM('product_purchase', 'transport_fee') NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Held in Escrow',
  held_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  released_at TIMESTAMP NULL DEFAULT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (payer_id) REFERENCES users(id),
  FOREIGN KEY (payee_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS transport_jobs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_code VARCHAR(50) NOT NULL UNIQUE,
  order_id INT NOT NULL,
  transporter_id INT DEFAULT NULL,
  pickup_location VARCHAR(255) NOT NULL,
  drop_location VARCHAR(255) NOT NULL,
  vehicle_type VARCHAR(100) NOT NULL DEFAULT 'Any',
  fee DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  scheduled_date DATETIME DEFAULT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Open',
  pickup_timestamp VARCHAR(100) DEFAULT NULL,
  pickup_notes TEXT,
  proof_photo_url TEXT,
  delivery_timestamp VARCHAR(100) DEFAULT NULL,
  delivery_notes TEXT,
  delivery_proof_photo_url TEXT,
  receiver_name VARCHAR(150) DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_transport_jobs_status (status, created_at),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (transporter_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS transport_offers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  transporter_id INT NOT NULL,
  quote_price DECIMAL(10,2) NOT NULL,
  estimated_delivery VARCHAR(100) DEFAULT NULL,
  notes TEXT,
  status VARCHAR(40) NOT NULL DEFAULT 'Submitted',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_transport_offer_job_user (job_id, transporter_id),
  FOREIGN KEY (job_id) REFERENCES transport_jobs(id),
  FOREIGN KEY (transporter_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_accounts (
  user_id INT PRIMARY KEY,
  admin_role VARCHAR(100) NOT NULL DEFAULT 'Moderator',
  is_super_admin TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('active', 'pending', 'suspended') NOT NULL DEFAULT 'active',
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS identity_documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  doc_type VARCHAR(100) NOT NULL,
  id_number VARCHAR(100) NOT NULL,
  document_image_url TEXT,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  rejection_reason TEXT,
  submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMP NULL DEFAULT NULL,
  INDEX idx_identity_status_submitted (status, submitted_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS transporter_profiles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  avatar_url TEXT DEFAULT NULL,
  vehicle_type VARCHAR(100) DEFAULT 'Lorry - 3 Ton',
  vehicle_plate VARCHAR(50) DEFAULT 'WP-LH-4821',
  rating DECIMAL(3,1) DEFAULT 4.8,
  on_time_rate VARCHAR(20) DEFAULT '98%',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

CREATE TABLE IF NOT EXISTS transporter_support_tickets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ticket_code VARCHAR(50) NOT NULL UNIQUE,
  transporter_id INT NOT NULL,
  category VARCHAR(100) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  related_job_code VARCHAR(50) DEFAULT NULL,
  photo_url TEXT DEFAULT NULL,
  status VARCHAR(50) DEFAULT 'Pending',
  admin_reply TEXT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (transporter_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS transporter_vehicle_license (
  id INT AUTO_INCREMENT PRIMARY KEY,
  transporter_id INT NOT NULL UNIQUE,
  license_number VARCHAR(50) NOT NULL,
  license_expiry VARCHAR(50) DEFAULT '14/03/2028',
  license_issue_date VARCHAR(50) DEFAULT '15/03/2018',
  license_categories TEXT DEFAULT NULL,
  nic_number VARCHAR(50) DEFAULT '198923401234',
  blood_group VARCHAR(10) DEFAULT 'O+',
  license_front_photo_url TEXT DEFAULT NULL,
  license_back_photo_url TEXT DEFAULT NULL,
  license_status VARCHAR(50) DEFAULT 'Verified',
  vehicle_type VARCHAR(100) DEFAULT 'Lorry - 3 Ton',
  vehicle_plate VARCHAR(50) DEFAULT 'WP-LH-4821',
  vehicle_make_model VARCHAR(100) DEFAULT 'Isuzu Elf NPR 71',
  vehicle_year VARCHAR(20) DEFAULT '2020',
  vehicle_color VARCHAR(50) DEFAULT 'Polar White',
  max_capacity_kg INT DEFAULT 3000,
  cargo_dimensions VARCHAR(100) DEFAULT '14.5 ft × 6.2 ft × 6.0 ft',
  fuel_type VARCHAR(50) DEFAULT 'Diesel',
  refrigerated TINYINT(1) DEFAULT 0,
  vehicle_photo_url TEXT DEFAULT NULL,
  revenue_license_no VARCHAR(50) DEFAULT 'RL-2025-98321',
  revenue_license_expiry VARCHAR(50) DEFAULT '30/11/2026',
  insurance_provider VARCHAR(150) DEFAULT 'Sri Lanka Insurance Corporation (SLIC)',
  insurance_policy_no VARCHAR(100) DEFAULT 'SLIC-CV-783921',
  insurance_expiry VARCHAR(50) DEFAULT '15/01/2027',
  emission_cert_status VARCHAR(50) DEFAULT 'Passed',
  emission_cert_expiry VARCHAR(50) DEFAULT '24/10/2026',
  verification_date VARCHAR(50) DEFAULT '12 Jan 2026',
  verification_status VARCHAR(50) DEFAULT 'Verified',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (transporter_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
