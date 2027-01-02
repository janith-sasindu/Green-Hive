import { encryptVehiclePlate } from '../config/vehiclePlate';
import fs from 'fs';
import path from 'path';
import { RowDataPacket } from 'mysql2';
import { pool } from '../config/db';

async function applySchema(filename: string) {
  const sql = fs.readFileSync(path.join(__dirname, '../../database', filename), 'utf8');
  const statements = sql.replace(/^\s*--.*$/gm, '').split(';');
  for (const statement of statements) {
    if (statement.trim()) await pool.query(statement.trim());
  }
}

async function getColumns(table: string) {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
    [table],
  );
  return new Set(rows.map(row => row.COLUMN_NAME));
}

async function migrateExistingTables() {
  const users = await getColumns('users');
  if (!users.has('password_hash')) {
    await pool.query('ALTER TABLE users ADD COLUMN password_hash VARCHAR(255) DEFAULT NULL');
    console.log('Added users.password_hash. Accounts without bcrypt hashes require a password reset or a verified hash migration.');
  }

  const requirements = await getColumns('requirement_ads');
  if (!requirements.has('delivery_method')) {
    await pool.query("ALTER TABLE requirement_ads ADD COLUMN delivery_method ENUM('SELF_PICKUP','TRANSPORTATION') DEFAULT NULL");
  }
  for (const [oldName, newName] of [
    ['offered_price_per_kg', 'target_price_per_kg'],
    ['quantity_needed', 'quantity_required'],
  ]) {
    if (requirements.has(oldName) && requirements.has(newName)) {
      throw new Error(`Reconcile requirement_ads.${oldName} and ${newName} before running setup.`);
    }
    if (requirements.has(oldName)) {
      await pool.query(`ALTER TABLE requirement_ads CHANGE COLUMN ${oldName} ${newName} DECIMAL(10,2) NOT NULL`);
    }
  }

  const [indexes] = await pool.query<RowDataPacket[]>(`
    SELECT INDEX_NAME FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fulfillment_requests'
      AND NON_UNIQUE = 0
    GROUP BY INDEX_NAME
    HAVING GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) = 'requirement_id,farmer_id'
  `);
  if (!indexes.length) {
    const [duplicates] = await pool.query<RowDataPacket[]>(`
      SELECT requirement_id, farmer_id FROM fulfillment_requests
      GROUP BY requirement_id, farmer_id HAVING COUNT(*) > 1 LIMIT 1
    `);
    if (duplicates.length) {
      throw new Error('Reconcile duplicate fulfillment requests for the same requirement and farmer before running setup.');
    }
    await pool.query('ALTER TABLE fulfillment_requests ADD UNIQUE KEY uq_fulfillment_requirement_farmer (requirement_id, farmer_id)');
  }

  const [statusColumns] = await pool.query<RowDataPacket[]>(
    "SHOW COLUMNS FROM selling_ads LIKE 'status'",
  );
  const statusType = String(statusColumns[0].Type);
  if (statusType.startsWith('enum(') && !statusType.includes("'sold_out'")) {
    const expandedType = statusType.replace(/\)$/, ",'sold_out')");
    const nullable = statusColumns[0].Null === 'YES' ? 'NULL' : 'NOT NULL';
    const defaultValue = statusColumns[0].Default;
    const defaultClause = defaultValue === null ? '' : ' DEFAULT ' + pool.escape(defaultValue);
    await pool.query(`ALTER TABLE selling_ads MODIFY COLUMN status ${expandedType} ${nullable}${defaultClause}`);
  }
  await pool.query("UPDATE selling_ads SET status = 'sold_out' WHERE status = 'sold'");

  const jobs = await getColumns('transport_jobs');
  if (!jobs.has('delivery_timestamp')) {
    await pool.query('ALTER TABLE transport_jobs ADD COLUMN delivery_timestamp VARCHAR(100) DEFAULT NULL');
  }
  const orders = await getColumns('orders');
  if (!orders.has('delivery_method')) {
    await pool.query("ALTER TABLE orders ADD COLUMN delivery_method ENUM('SELF_PICKUP','TRANSPORTATION') NOT NULL DEFAULT 'SELF_PICKUP'");
    await pool.query("UPDATE orders o JOIN transport_jobs j ON j.order_id = o.id SET o.delivery_method = 'TRANSPORTATION'");
  }
  if (!orders.has('requirement_id')) {
    await pool.query('ALTER TABLE orders ADD COLUMN requirement_id INT DEFAULT NULL');
  }
}

async function migrateRegistrationStorage() {
  await pool.query('ALTER TABLE users MODIFY COLUMN verified TINYINT(1) DEFAULT 1');
  const [images] = await pool.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME AS name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'identity_documents' AND column_name IN ('document_image_url', 'document_back_image_url')",
  );
  for (const image of images) {
    await pool.query('ALTER TABLE identity_documents DROP COLUMN ??', [image.name]);
  }
  for (const table of ['transporter_profiles', 'transporter_vehicle_license']) {
    const [columns] = await pool.query<RowDataPacket[]>(`SHOW COLUMNS FROM ${table} LIKE 'vehicle_plate'`);
    const [plates] = await pool.query<RowDataPacket[]>(
      `SELECT id, vehicle_plate FROM ${table} WHERE vehicle_plate IS NOT NULL AND vehicle_plate <> '' AND vehicle_plate NOT LIKE 'v1:%'`,
    );
    const encrypted = plates.map(row => ({ id: row.id, vehicle_plate: row.vehicle_plate, ciphertext: encryptVehiclePlate(row.vehicle_plate) }));
    if (columns[0].Type !== 'varchar(512)' || columns[0].Default !== null) {
      await pool.query(`ALTER TABLE ${table} MODIFY vehicle_plate VARCHAR(512) DEFAULT NULL`);
    }
    for (const row of encrypted) {
      await pool.execute(`UPDATE ${table} SET vehicle_plate = ? WHERE id = ? AND vehicle_plate = ?`,
        [row.ciphertext, row.id, row.vehicle_plate]);
    }
  }
}

async function main() {
  try {
    await applySchema('schema.sql');
    await applySchema('shared_schema.sql');
    await applySchema('stripe_schema.sql');
    await applySchema('refunds.sql');
    await applySchema('seller_schema.sql');
    await applySchema('chat_schema.sql');
    await migrateExistingTables();
    await migrateRegistrationStorage();
    const [imageColumns] = await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM selling_ads LIKE 'image_url'");
    if (!imageColumns.length) {
      await pool.query('ALTER TABLE selling_ads ADD COLUMN image_url MEDIUMTEXT DEFAULT NULL');
    } else if (imageColumns[0].Type === 'text') {
      await pool.query('ALTER TABLE selling_ads MODIFY COLUMN image_url MEDIUMTEXT DEFAULT NULL');
    }
    console.log('Green Hive database schema is ready.');
  } finally {
    await pool.end();
  }
}

main().catch((error: Error) => {
  console.error('Schema setup failed:', error.message);
  process.exitCode = 1;
});
