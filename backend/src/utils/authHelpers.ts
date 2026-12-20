import jwt from 'jsonwebtoken';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';

export type MarketplaceRole = 'farmer' | 'seller' | 'transporter';

export const VALID_ROLES = new Set<MarketplaceRole>(['farmer', 'seller', 'transporter']);

export const VEHICLE_TYPES = [
  'Pickup Truck',
  'Small Lorry',
  'Large Lorry',
  'Refrigerated Truck',
  'Three-Wheeler',
] as const;

export const VEHICLE_TYPE_SET = new Set<string>(VEHICLE_TYPES);

export const ROLE_OPTIONS = [
  {
    key: 'farmer',
    title: 'Farmer',
    badge: 'Producer',
    icon: '🌾',
    description: 'List and sell your fresh harvest directly to retail buyers',
  },
  {
    key: 'seller',
    title: 'Retail Seller',
    badge: 'Buyer',
    icon: '🏪',
    description: 'Browse marketplace, post purchase requirements, and buy farm produce',
  },
  {
    key: 'transporter',
    title: 'Transporter',
    badge: 'Logistics',
    icon: '🚚',
    description: 'Offer logistics and transport services for agricultural goods',
  },
] as const;

export const normalizeText = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

export const normalizeRole = (rawRole: unknown): MarketplaceRole | null => {
  const lower = normalizeText(rawRole).toLowerCase();
  if (lower.includes('transporter')) return 'transporter';
  if (lower.includes('seller')) return 'seller';
  if (lower.includes('farmer')) return 'farmer';
  return null;
};

export function validateIdPhotoDataUri(document: string): { valid: boolean; byteLength: number } {
  const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(document);
  if (!match) return { valid: false, byteLength: 0 };

  const bytes = Buffer.from(match[2], 'base64');
  const validImage =
    match[1] === 'jpeg'
      ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
      : bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));

  return {
    valid: validImage && bytes.length > 0 && bytes.length <= 10 * 1024 * 1024,
    byteLength: bytes.length,
  };
}

export function getJwtSecret(): string | null {
  return process.env.JWT_SECRET || null;
}

export function signAuthToken(userId: number, role: MarketplaceRole, secret: string): string {
  return jwt.sign({ id: userId, role }, secret, {
    algorithm: 'HS256',
    expiresIn: '7d',
  });
}

export interface FormattedAuthUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: 'FARMER' | 'SELLER' | 'TRANSPORTER';
  location: string | null;
  isVerified: boolean;
  avatarLetter: string;
  authProvider: 'local' | 'google';
}

export function formatAuthUser(row: RowDataPacket | Record<string, any>): FormattedAuthUser {
  const name = String(row.name || 'User');
  const roleUpper = String(row.role || 'farmer').toUpperCase() as FormattedAuthUser['role'];
  return {
    id: Number(row.id),
    name,
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    role: roleUpper,
    location: row.location ?? null,
    isVerified: Boolean(row.verified),
    avatarLetter: name.charAt(0).toUpperCase() || 'U',
    authProvider: row.auth_provider === 'google' ? 'google' : 'local',
  };
}

/**
 * Ensures role-specific profile and notification preference rows exist for a newly registered user.
 */
export async function initializeRoleRecords(
  conn: PoolConnection,
  params: {
    userId: number;
    role: MarketplaceRole;
    location?: string | null;
    encryptedPlate?: string | null;
    vehicleType?: string;
    avatarUrl?: string | null;
  }
): Promise<void> {
  const { userId, role, location, encryptedPlate, vehicleType, avatarUrl } = params;

  if (role === 'farmer') {
    await conn.execute(
      `INSERT IGNORE INTO farmer_profiles (user_id, farm_location, avatar_url, rating, member_since)
       VALUES (?, ?, ?, NULL, DATE_FORMAT(NOW(), '%M %Y'))`,
      [userId, location ?? null, avatarUrl ?? null]
    );
    await conn.execute(
      `INSERT IGNORE INTO farmer_notification_settings
       (farmer_id, orders, payments, transportation, fulfillment, promotions, security)
       VALUES (?, 1, 1, 1, 1, 1, 1)`,
      [userId]
    );
    return;
  }

  if (role === 'seller') {
    await conn.execute(
      `INSERT IGNORE INTO seller_profiles (seller_id, avatar_url) VALUES (?, ?)`,
      [userId, avatarUrl ?? null]
    );
    await conn.execute(
      `INSERT IGNORE INTO seller_notification_settings (seller_id) VALUES (?)`,
      [userId]
    );
    return;
  }

  if (role === 'transporter') {
    await conn.execute(
      `INSERT IGNORE INTO transporter_profiles (user_id, avatar_url, vehicle_type, vehicle_plate, rating, on_time_rate)
       VALUES (?, ?, ?, ?, NULL, NULL)`,
      [userId, avatarUrl ?? null, vehicleType || 'Lorry - 3 Ton', encryptedPlate ?? null]
    );
    await conn.execute(
      `INSERT IGNORE INTO transporter_notification_settings (transporter_id) VALUES (?)`,
      [userId]
    );
  }
}

let authSchemaEnsured = false;

/**
 * Lazily verifies auth schema columns (google_id, auth_provider) and password_resets table exist.
 */
export async function ensureAuthSchema(): Promise<void> {
  if (authSchemaEnsured) return;

  const [cols] = await pool.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'`
  );
  const columnNames = new Set(cols.map((c) => c.COLUMN_NAME));

  if (!columnNames.has('google_id')) {
    await pool.query('ALTER TABLE users ADD COLUMN google_id VARCHAR(255) DEFAULT NULL');
    await pool.query('ALTER TABLE users ADD UNIQUE INDEX uq_users_google_id (google_id)');
  }

  if (!columnNames.has('auth_provider')) {
    await pool.query(
      "ALTER TABLE users ADD COLUMN auth_provider ENUM('local', 'google') NOT NULL DEFAULT 'local'"
    );
  }

  const [docCols] = await pool.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'identity_documents'`
  );
  const docColNames = new Set(docCols.map((c) => c.COLUMN_NAME));
  if (!docColNames.has('document_back_image_url')) {
    await pool.query(
      'ALTER TABLE identity_documents ADD COLUMN document_back_image_url MEDIUMTEXT DEFAULT NULL AFTER document_image_url'
    );
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_resets (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      email VARCHAR(150) NOT NULL,
      code_hash VARCHAR(255) NOT NULL,
      expires_at DATETIME NOT NULL,
      used TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_password_resets_lookup (email, used, expires_at),
      CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  authSchemaEnsured = true;
}
