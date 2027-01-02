CREATE TABLE IF NOT EXISTS refund_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  seller_id INT NOT NULL,
  created_by INT NOT NULL,
  reason VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  remarks TEXT,
  reviewer_id INT,
  reviewed_at DATETIME,
  restock BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (order_id), INDEX (seller_id), INDEX (status)
);

CREATE TABLE IF NOT EXISTS refund_transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  payment_id INT NOT NULL,
  payee_id INT NOT NULL,
  requested_minor INT NOT NULL,
  approved_minor INT,
  remaining_before INT NOT NULL,
  previous_status VARCHAR(40) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  response TEXT,
  position_taken VARCHAR(20),
  refund_id VARCHAR(255) UNIQUE,
  failure_reason VARCHAR(255),
  attempt INT DEFAULT 1,
  attempt_at DATETIME,
  UNIQUE KEY request_payment (request_id,payment_id),
  INDEX (payment_id), INDEX (payee_id)
);

CREATE TABLE IF NOT EXISTS refund_evidence (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  user_id INT NOT NULL,
  photo MEDIUMTEXT NOT NULL,
  INDEX (request_id)
);

CREATE TABLE IF NOT EXISTS refund_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  actor_id INT,
  action VARCHAR(64) NOT NULL,
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (request_id)
);

CREATE TABLE IF NOT EXISTS refund_delivery_times (
  order_id INT PRIMARY KEY,
  delivered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
