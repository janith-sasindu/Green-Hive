import bcrypt from 'bcryptjs';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';
import { encryptVehiclePlate } from '../config/vehiclePlate';
import { MarketplaceRole, initializeRoleRecords } from '../utils/authHelpers';

interface SeedAccount {
  name: string;
  email: string;
  phone: string;
  password: string;
  role: MarketplaceRole;
  location: string;
  vehicleType?: string;
  vehiclePlate?: string;
}

const TEST_ACCOUNTS: SeedAccount[] = [
  {
    name: 'Test Farmer',
    email: 'test@farmer.com',
    phone: '+94 77 100 1001',
    password: 'user',
    role: 'farmer',
    location: 'Nuwara Eliya',
  },
  {
    name: 'Test Retail Seller',
    email: 'test@seller.com',
    phone: '+94 77 200 2002',
    password: 'user',
    role: 'seller',
    location: 'Colombo',
  },
  {
    name: 'Test Transporter',
    email: 'test@transporter.com',
    phone: '+94 77 300 3003',
    password: 'user',
    role: 'transporter',
    location: 'Kandy',
    vehicleType: 'Small Lorry',
    vehiclePlate: 'WP AB-1234',
  },
];

async function seedTestUsers() {
  const conn = await pool.getConnection();
  try {
    console.log('========================================================');
    console.log('🌱 Seeding Green-Hive 3 Role Test Accounts...');
    console.log('========================================================');

    for (const account of TEST_ACCOUNTS) {
      const passwordHash = await bcrypt.hash(account.password, 12);
      const encryptedPlate =
        account.role === 'transporter' && account.vehiclePlate
          ? encryptVehiclePlate(account.vehiclePlate)
          : null;

      await conn.beginTransaction();
      try {
        const [existing] = await conn.execute<RowDataPacket[]>(
          'SELECT id FROM users WHERE email = ? LIMIT 1',
          [account.email]
        );

        let userId: number;
        if (existing.length > 0) {
          userId = Number(existing[0].id);
          await conn.execute(
            `UPDATE users
             SET name = ?, phone = ?, password_hash = ?, role = ?, location = ?, verified = 1, status = 'active'
             WHERE id = ?`,
            [account.name, account.phone, passwordHash, account.role, account.location, userId]
          );
          console.log(`🔄 Updated ${account.role}: ${account.email} (id=${userId})`);
        } else {
          const [res] = await conn.execute<ResultSetHeader>(
            `INSERT INTO users (name, email, phone, password_hash, role, location, verified, status)
             VALUES (?, ?, ?, ?, ?, ?, 1, 'active')`,
            [account.name, account.email, account.phone, passwordHash, account.role, account.location]
          );
          userId = res.insertId;
          console.log(`✅ Created ${account.role}: ${account.email} (id=${userId})`);
        }

        await initializeRoleRecords(conn, {
          userId,
          role: account.role,
          encryptedPlate,
          vehicleType: account.vehicleType,
        });

        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    }

    console.log('\n🎉 All 3 test accounts are ready (password: "user")!');
  } finally {
    conn.release();
    await pool.end();
  }
}

seedTestUsers().catch((error: Error) => {
  console.error('❌ Failed to seed test users:', error.message);
  process.exitCode = 1;
});
