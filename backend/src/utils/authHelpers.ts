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

export const EMAIL_VALIDATION_MESSAGE =
  'Please enter a valid email address (e.g. user@example.com).';

// Valid IANA generic, modern, and ISO 3166-1 country-code TLDs to reject typos like .cox or .con.
const VALID_EMAIL_TLDS = new Set<string>([
  'com', 'org', 'net', 'edu', 'gov', 'mil', 'int', 'info', 'biz', 'name', 'pro',
  'coop', 'aero', 'museum', 'jobs', 'mobi', 'travel', 'tel', 'asia', 'cat', 'post',
  'io', 'co', 'ai', 'dev', 'app', 'me', 'tv', 'cc', 'ws', 'xyz', 'online', 'site',
  'store', 'shop', 'club', 'live', 'life', 'world', 'space', 'email', 'cloud',
  'digital', 'media', 'agency', 'studio', 'design', 'work', 'solutions', 'services',
  'systems', 'network', 'company', 'group', 'team', 'center', 'academy', 'school',
  'college', 'university', 'institute', 'news', 'blog', 'wiki', 'page', 'link',
  'top', 'vip', 'one', 'fun', 'zone', 'today', 'plus', 'care', 'health', 'farm',
  'green', 'eco', 'food', 'market', 'trade', 'logistics', 'express', 'global',
  'international', 'foundation', 'tech', 'gg', 'ly', 'fm', 'am', 'to', 'sh', 'so',
  'vc', 'nu', 'la', 'ms', 'bz', 'ag', 'gd', 'lc', 'sc', 'st', 'sx', 'pw',
  'ac', 'ad', 'ae', 'af', 'al', 'ao', 'aq', 'ar', 'as', 'at', 'au', 'aw', 'ax',
  'az', 'ba', 'bb', 'bd', 'be', 'bf', 'bg', 'bh', 'bi', 'bj', 'bm', 'bn', 'bo',
  'br', 'bs', 'bt', 'bw', 'by', 'ca', 'cd', 'cf', 'cg', 'ch', 'ci', 'ck', 'cl',
  'cm', 'cn', 'cr', 'cu', 'cv', 'cw', 'cx', 'cy', 'cz', 'de', 'dj', 'dk', 'dm',
  'do', 'dz', 'ec', 'ee', 'eg', 'er', 'es', 'et', 'eu', 'fi', 'fj', 'fk', 'fo',
  'fr', 'ga', 'gb', 'ge', 'gf', 'gh', 'gi', 'gl', 'gm', 'gn', 'gp', 'gq', 'gr',
  'gs', 'gt', 'gu', 'gw', 'gy', 'hk', 'hm', 'hn', 'hr', 'ht', 'hu', 'id', 'ie',
  'il', 'im', 'in', 'iq', 'ir', 'is', 'it', 'je', 'jm', 'jo', 'jp', 'ke', 'kg',
  'kh', 'ki', 'km', 'kn', 'kp', 'kr', 'kw', 'ky', 'kz', 'lb', 'li', 'lk', 'lr',
  'ls', 'lt', 'lu', 'lv', 'ma', 'mc', 'md', 'mg', 'mh', 'mk', 'ml', 'mm', 'mn',
  'mo', 'mp', 'mq', 'mr', 'mt', 'mu', 'mv', 'mw', 'mx', 'my', 'mz', 'na', 'nc',
  'ne', 'nf', 'ng', 'ni', 'nl', 'no', 'np', 'nr', 'nz', 'om', 'pa', 'pe', 'pf',
  'pg', 'ph', 'pk', 'pl', 'pm', 'pn', 'pr', 'ps', 'pt', 'py', 'qa', 're', 'ro',
  'rs', 'ru', 'rw', 'sa', 'sb', 'sd', 'se', 'sg', 'si', 'sk', 'sl', 'sm', 'sn',
  'sr', 'ss', 'su', 'sv', 'sy', 'sz', 'tc', 'td', 'tf', 'tg', 'th', 'tj', 'tk',
  'tl', 'tm', 'tn', 'tr', 'tt', 'tw', 'tz', 'ua', 'ug', 'uk', 'us', 'uy', 'uz',
  'va', 've', 'vg', 'vi', 'vn', 'vu', 'wf', 'ye', 'yt', 'za', 'zm', 'zw',
]);

/** Validates email syntax, domain label structure, and real TLD (rejecting typos like .cox). */
export function isValidEmail(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254) return false;

  const atIndex = email.indexOf('@');
  if (atIndex <= 0 || atIndex !== email.lastIndexOf('@')) return false;

  const localPart = email.slice(0, atIndex);
  const domainPart = email.slice(atIndex + 1);
  if (localPart.length > 64 || domainPart.length > 253) return false;

  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(localPart)) {
    return false;
  }

  const domainLabels = domainPart.split('.');
  if (domainLabels.length < 2) return false;
  if (domainLabels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    return false;
  }

  const tld = domainLabels[domainLabels.length - 1];
  return VALID_EMAIL_TLDS.has(tld);
}

export const normalizeRole = (rawRole: unknown): MarketplaceRole | null => {
  const lower = normalizeText(rawRole).toLowerCase();
  if (lower.includes('transporter')) return 'transporter';
  if (lower.includes('seller')) return 'seller';
  if (lower.includes('farmer')) return 'farmer';
  return null;
};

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

  await pool.query('ALTER TABLE users MODIFY COLUMN verified TINYINT(1) DEFAULT 1');
  await pool.query('DROP TABLE IF EXISTS identity_documents');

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

  await pool.query(`
    CREATE TABLE IF NOT EXISTS email_otps (
      id INT AUTO_INCREMENT PRIMARY KEY,
      email VARCHAR(150) NOT NULL,
      code_hash VARCHAR(255) NOT NULL,
      expires_at DATETIME NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      verified TINYINT(1) NOT NULL DEFAULT 0,
      used TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_email_otps_lookup (email, used, expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  authSchemaEnsured = true;
}

/**
 * Verifies a signed email OTP token against the JWT secret and persisted email_otps record.
 */
export async function verifyEmailOtpToken(email: string, token: unknown): Promise<boolean> {
  const normalizedEmail = normalizeText(email).toLowerCase();
  const rawToken = normalizeText(token);
  const secret = getJwtSecret();

  if (!normalizedEmail || !rawToken || !secret) return false;

  let otpId: number | null = null;
  try {
    const decoded = jwt.verify(rawToken, secret, { algorithms: ['HS256'] }) as {
      email?: string;
      otpId?: number;
      purpose?: string;
    };
    if (
      decoded.purpose === 'register_email_verification' &&
      decoded.email?.toLowerCase() === normalizedEmail &&
      typeof decoded.otpId === 'number' &&
      Number.isInteger(decoded.otpId)
    ) {
      otpId = decoded.otpId;
    }
  } catch {
    return false;
  }

  if (!otpId) return false;

  await ensureAuthSchema();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT id FROM email_otps WHERE id = ? AND email = ? AND verified = 1 LIMIT 1',
    [otpId, normalizedEmail]
  );
  return rows.length > 0;
}
