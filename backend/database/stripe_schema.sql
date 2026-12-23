CREATE TABLE IF NOT EXISTS stripe_checkouts (
  id CHAR(36) PRIMARY KEY,
  seller_id INT NOT NULL,
  resource_key VARCHAR(80) NOT NULL,
  payee_id INT NOT NULL,
  quantity DECIMAL(10,2) NOT NULL,
  amount_minor INT UNSIGNED NOT NULL,
  payload JSON NOT NULL,
  intent_id VARCHAR(255) UNIQUE,
  charge_id VARCHAR(255),
  refund_id VARCHAR(255),
  payment_id INT UNIQUE,
  order_id INT,
  status VARCHAR(40) NOT NULL DEFAULT 'pending',
  failure_reason VARCHAR(255),
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX reservations (resource_key, status, expires_at),
  INDEX seller_checkouts (seller_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

