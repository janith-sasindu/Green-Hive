/**
 * End-to-end verification of the Auth API covering all 5 auth screens:
 * - GET  /api/auth/roles
 * - POST /api/auth/register (Farmer, Retail Seller, Transporter + ID photo validation)
 * - POST /api/auth/login
 * - POST /api/auth/google (Login, Sign-Up with Role, and needsRoleSelection)
 * - GET  /api/auth/me
 * - POST /api/auth/forgot-password & POST /api/auth/reset-password
 *
 * Uses the live MySQL database when reachable, and automatically falls back
 * to an in-memory database driver when offline so tests always verify real
 * Express routes, controllers, bcrypt, JWT, and encryption logic.
 */
import express from 'express';
import dotenv from 'dotenv';
import accountRoutes from '../routes/account.routes';
import { googleTokenVerifier } from '../controllers/auth.controller';
import { pool } from '../config/db';
import { decryptVehiclePlate } from '../config/vehiclePlate';

dotenv.config();

// Minimal valid 1x1 PNG binary (passes PNG magic bytes check 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const VALID_PNG_DATA_URI = `data:image/png;base64,${VALID_PNG_BASE64}`;
const INVALID_IMAGE_DATA_URI = `data:image/png;base64,${Buffer.from('not-a-png').toString('base64')}`;

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` -> ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
}

interface MockState {
  nextUserId: number;
  nextDocId: number;
  nextResetId: number;
  users: any[];
  identityDocuments: any[];
  farmerProfiles: any[];
  sellerProfiles: any[];
  transporterProfiles: any[];
  passwordResets: any[];
}

function createInMemoryDbMock() {
  const state: MockState = {
    nextUserId: 1,
    nextDocId: 1,
    nextResetId: 1,
    users: [],
    identityDocuments: [],
    farmerProfiles: [],
    sellerProfiles: [],
    transporterProfiles: [],
    passwordResets: [],
  };

  async function runSql(sql: string, params: any[] = []): Promise<[any, any]> {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized.startsWith('SELECT COLUMN_NAME FROM information_schema.COLUMNS')) {
      if (normalized.includes("TABLE_NAME = 'identity_documents'")) {
        return [[{ COLUMN_NAME: 'document_back_image_url' }], []];
      }
      return [
        [
          { COLUMN_NAME: 'id' },
          { COLUMN_NAME: 'name' },
          { COLUMN_NAME: 'email' },
          { COLUMN_NAME: 'phone' },
          { COLUMN_NAME: 'password_hash' },
          { COLUMN_NAME: 'role' },
          { COLUMN_NAME: 'google_id' },
          { COLUMN_NAME: 'auth_provider' },
        ],
        [],
      ];
    }

    if (normalized.startsWith('CREATE TABLE IF NOT EXISTS password_resets')) {
      return [{ affectedRows: 0 }, []];
    }

    if (normalized.startsWith('INSERT INTO users (name, email, phone, password_hash, role, location)')) {
      const [name, email, phone, password_hash, role, location] = params;
      if (state.users.some((u) => u.email === email)) {
        const err: any = new Error('Duplicate email');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      const user = {
        id: state.nextUserId++,
        name,
        email,
        phone,
        password_hash,
        role,
        location,
        verified: 0,
        status: 'active',
        google_id: null,
        auth_provider: 'local',
      };
      state.users.push(user);
      return [{ insertId: user.id }, []];
    }

    if (normalized.startsWith('INSERT INTO users (name, email, phone, password_hash, role, location, google_id')) {
      const [name, email, phone, role, location, google_id] = params;
      if (state.users.some((u) => u.email === email || (google_id && u.google_id === google_id))) {
        const err: any = new Error('Duplicate user');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      const user = {
        id: state.nextUserId++,
        name,
        email,
        phone,
        password_hash: null,
        role,
        location,
        verified: 0,
        status: 'active',
        google_id,
        auth_provider: 'google',
      };
      state.users.push(user);
      return [{ insertId: user.id }, []];
    }

    if (normalized.startsWith('INSERT INTO identity_documents')) {
      const [user_id, doc_type, document_image_url, document_back_image_url] = params;
      const doc = {
        id: state.nextDocId++,
        user_id,
        doc_type,
        document_image_url,
        document_back_image_url,
        status: 'pending',
        rejection_reason: null,
        submitted_at: new Date(),
      };
      state.identityDocuments.push(doc);
      return [{ insertId: doc.id }, []];
    }

    if (normalized.startsWith('INSERT IGNORE INTO farmer_profiles')) {
      const [user_id, farm_location, avatar_url] = params;
      state.farmerProfiles.push({ user_id, farm_location, avatar_url });
      return [{ affectedRows: 1 }, []];
    }

    if (normalized.startsWith('INSERT IGNORE INTO seller_profiles')) {
      const [seller_id, avatar_url] = params;
      state.sellerProfiles.push({ seller_id, avatar_url });
      return [{ affectedRows: 1 }, []];
    }

    if (normalized.startsWith('INSERT IGNORE INTO transporter_profiles')) {
      const [user_id, avatar_url, vehicle_type, vehicle_plate] = params;
      state.transporterProfiles.push({ user_id, avatar_url, vehicle_type, vehicle_plate });
      return [{ affectedRows: 1 }, []];
    }

    if (normalized.startsWith('INSERT IGNORE INTO')) {
      return [{ affectedRows: 1 }, []];
    }

    if (normalized.includes('FROM users WHERE email = ? AND status')) {
      const [email] = params;
      const found = state.users.filter((u) => u.email === email && u.status === 'active');
      return [found, []];
    }

    if (normalized.includes('FROM users WHERE email = ?')) {
      const [email] = params;
      return [state.users.filter((u) => u.email === email), []];
    }

    if (normalized.includes('FROM users WHERE google_id = ? OR email = ?')) {
      const [googleId, email] = params;
      return [state.users.filter((u) => u.google_id === googleId || u.email === email), []];
    }

    if (normalized.startsWith('UPDATE users SET google_id = ? WHERE id = ?')) {
      const [googleId, id] = params;
      const user = state.users.find((u) => u.id === id);
      if (user) user.google_id = googleId;
      return [{ affectedRows: user ? 1 : 0 }, []];
    }

    if (normalized.includes('FROM users WHERE id = ?')) {
      const [userId] = params;
      return [state.users.filter((u) => u.id === userId), []];
    }

    if (normalized.includes('FROM identity_documents WHERE user_id = ?')) {
      const [userId] = params;
      const docs = state.identityDocuments
        .filter((d) => d.user_id === userId)
        .sort((a, b) => b.id - a.id)
        .map((d) => ({
          doc_type: d.doc_type,
          document_status: d.status,
          rejection_reason: d.rejection_reason,
        }));
      return [docs, []];
    }

    if (normalized.startsWith('UPDATE password_resets SET used = 1 WHERE email = ?')) {
      const [email] = params;
      state.passwordResets.forEach((r) => {
        if (r.email === email && r.used === 0) r.used = 1;
      });
      return [{ affectedRows: 1 }, []];
    }

    if (normalized.startsWith('INSERT INTO password_resets')) {
      const [user_id, email, code_hash] = params;
      const rec = {
        id: state.nextResetId++,
        user_id,
        email,
        code_hash,
        expires_at: new Date(Date.now() + 15 * 60 * 1000),
        used: 0,
      };
      state.passwordResets.push(rec);
      return [{ insertId: rec.id }, []];
    }

    if (normalized.includes('FROM password_resets WHERE email = ?')) {
      const [email] = params;
      const valid = state.passwordResets
        .filter((r) => r.email === email && r.used === 0 && r.expires_at > new Date())
        .sort((a, b) => b.id - a.id);
      return [valid, []];
    }

    if (normalized.startsWith('UPDATE users SET password_hash = ? WHERE id = ?')) {
      const [password_hash, id] = params;
      const user = state.users.find((u) => u.id === id);
      if (user) user.password_hash = password_hash;
      return [{ affectedRows: user ? 1 : 0 }, []];
    }

    if (normalized.startsWith('UPDATE password_resets SET used = 1 WHERE id = ?')) {
      const [id] = params;
      const rec = state.passwordResets.find((r) => r.id === id);
      if (rec) rec.used = 1;
      return [{ affectedRows: rec ? 1 : 0 }, []];
    }

    return [[], []];
  }

  return { state, runSql };
}

async function call(baseUrl: string, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as any };
}

async function main() {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'green_hive_test_secret_2026';
  process.env.VEHICLE_PLATE_ENCRYPTION_KEY =
    process.env.VEHICLE_PLATE_ENCRYPTION_KEY ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  let usingMockDb = false;
  let mockState: MockState | null = null;
  const createdEmails: string[] = [];

  // Check if live database is reachable; otherwise install in-memory driver
  try {
    const conn = await pool.getConnection();
    conn.release();
    console.log('🗄️  Connected to live MySQL database for auth tests.');
  } catch (err) {
    usingMockDb = true;
    console.log(`🧪 Database unreachable offline (${(err as Error).message}); running with in-memory DB driver.`);
    const mock = createInMemoryDbMock();
    mockState = mock.state;

    (pool as any).query = (sql: string, params?: any[]) => mock.runSql(sql, params);
    (pool as any).execute = (sql: string, params?: any[]) => mock.runSql(sql, params);
    (pool as any).getConnection = async () => ({
      query: (sql: string, params?: any[]) => mock.runSql(sql, params),
      execute: (sql: string, params?: any[]) => mock.runSql(sql, params),
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    });
  }

  // Stub Google verification offline so Google endpoints are deterministically tested
  const originalVerify = googleTokenVerifier.verify;
  googleTokenVerifier.verify = async ({ idToken }) => {
    if (idToken === 'valid-google-new') {
      return {
        googleId: 'google-sub-new-101',
        email: `google_new_${Date.now()}@example.com`,
        name: 'Google Farmer',
        avatarUrl: 'https://example.com/avatar.png',
      };
    }
    if (idToken === 'valid-google-seller') {
      return {
        googleId: 'google-sub-seller-202',
        email: 'google_seller_test@example.com',
        name: 'Google Retail Seller',
        avatarUrl: 'https://example.com/seller.png',
      };
    }
    return null;
  };

  const app = express();
  app.use('/api/auth', accountRoutes);
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test HTTP server');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/auth`;

  try {
    const suffix = Date.now();
    const farmerEmail = `auth_farmer_${suffix}@example.com`;
    const sellerEmail = `auth_seller_${suffix}@example.com`;
    const transporterEmail = `auth_transporter_${suffix}@example.com`;
    createdEmails.push(farmerEmail, sellerEmail, transporterEmail, 'google_seller_test@example.com');

    // 1. GET /api/auth/roles
    const rolesRes = await call(baseUrl, 'GET', '/roles');
    check(
      'GET /roles returns 3 marketplace roles and vehicleTypes',
      rolesRes.status === 200 &&
        rolesRes.json.success === true &&
        rolesRes.json.roles.length === 3 &&
        rolesRes.json.vehicleTypes.includes('Pickup Truck'),
      rolesRes.json
    );

    // 2. Reject invalid email format/TLD, invalid image magic bytes, missing back photo, & missing transporter vehicle details
    const invalidFormatRes = await call(baseUrl, 'POST', '/register', {
      fullName: 'Invalid Email Format',
      email: 'user#example.com',
      phone: '0771234567',
      location: 'Kandy',
      role: 'farmer',
      password: 'Password123',
      documentFront: VALID_PNG_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check('POST /register rejects email missing @ (user#example.com)', invalidFormatRes.status === 400, invalidFormatRes);

    const invalidTldRes = await call(baseUrl, 'POST', '/register', {
      fullName: 'Invalid Email TLD',
      email: 'user@example.cox',
      phone: '0771234567',
      location: 'Kandy',
      role: 'farmer',
      password: 'Password123',
      documentFront: VALID_PNG_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check('POST /register rejects invalid TLD (user@example.cox)', invalidTldRes.status === 400, invalidTldRes);

    const badPhotoRes = await call(baseUrl, 'POST', '/register', {
      fullName: 'Bad Photo',
      email: `bad_${suffix}@example.com`,
      phone: '0771234567',
      location: 'Kandy',
      role: 'farmer',
      password: 'Password123',
      documentFront: INVALID_IMAGE_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check('POST /register rejects spoofed non-PNG/JPG document photo', badPhotoRes.status === 400, badPhotoRes);

    const missingBackRes = await call(baseUrl, 'POST', '/register', {
      fullName: 'Missing Back',
      email: `noback_${suffix}@example.com`,
      phone: '0771234567',
      location: 'Kandy',
      role: 'farmer',
      password: 'Password123',
      documentFront: VALID_PNG_DATA_URI,
    });
    check('POST /register rejects registration when back side photo is missing', missingBackRes.status === 400, missingBackRes);

    const badTransporterRes = await call(baseUrl, 'POST', '/register', {
      fullName: 'Missing Vehicle',
      email: transporterEmail,
      phone: '0771234567',
      location: 'Kandy',
      role: 'transporter',
      password: 'Password123',
      vehicleType: '',
      vehiclePlate: '',
      documentFront: VALID_PNG_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check(
      'POST /register enforces vehicle type and plate for Transporter',
      badTransporterRes.status === 400,
      badTransporterRes
    );

    // 3. Register Farmer, Retail Seller, and Transporter
    const regFarmer = await call(baseUrl, 'POST', '/register', {
      fullName: 'Kamal Farmer',
      email: farmerEmail,
      phone: '0771112233',
      location: 'Nuwara Eliya',
      role: 'Farmer',
      password: 'Password123',
      documentFront: VALID_PNG_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check(
      'POST /register creates Farmer with National ID front & back and returns JWT + user',
      regFarmer.status === 201 &&
        regFarmer.json.success &&
        Boolean(regFarmer.json.token) &&
        regFarmer.json.user?.role === 'FARMER' &&
        regFarmer.json.user?.location === 'Nuwara Eliya' &&
        (!mockState ||
          (mockState.identityDocuments[0]?.doc_type === 'National ID Card' &&
            Boolean(mockState.identityDocuments[0]?.document_back_image_url))),
      regFarmer.json
    );

    const regSeller = await call(baseUrl, 'POST', '/register', {
      fullName: 'Amara Seller',
      email: sellerEmail,
      phone: '0774445566',
      location: 'Colombo',
      role: 'Retail Seller',
      password: 'Password123',
      documentFront: VALID_PNG_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check(
      'POST /register creates Retail Seller with National ID front & back and returns JWT + user',
      regSeller.status === 201 && regSeller.json.user?.role === 'SELLER' && regSeller.json.user?.location === 'Colombo',
      regSeller.json
    );

    const regTransporter = await call(baseUrl, 'POST', '/register', {
      fullName: 'Nimal Transporter',
      email: transporterEmail,
      phone: '0777778899',
      location: 'Kandy',
      role: 'Transporter',
      password: 'Password123',
      vehicleType: 'Van',
      vehiclePlate: 'WP AB-1234',
      documentFront: VALID_PNG_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check(
      'POST /register creates Transporter with Driving License front & back, custom vehicle type, and encrypted plate',
      regTransporter.status === 201 &&
        regTransporter.json.user?.role === 'TRANSPORTER' &&
        regTransporter.json.user?.location === 'Kandy' &&
        (!mockState ||
          (mockState.identityDocuments[2]?.doc_type === 'Driving License' &&
            Boolean(mockState.identityDocuments[2]?.document_back_image_url) &&
            mockState.transporterProfiles[0]?.vehicle_type === 'Van' &&
            mockState.transporterProfiles[0]?.vehicle_plate.startsWith('v1:') &&
            decryptVehiclePlate(mockState.transporterProfiles[0]?.vehicle_plate) === 'WP AB-1234')),
      regTransporter.json
    );

    // 4. Reject duplicate email
    const dupRes = await call(baseUrl, 'POST', '/register', {
      fullName: 'Dup Farmer',
      email: farmerEmail,
      phone: '0771112233',
      location: 'Kandy',
      role: 'farmer',
      password: 'Password123',
      documentFront: VALID_PNG_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check('POST /register rejects duplicate email with 409', dupRes.status === 409, dupRes.json);

    // 5. Login & /me
    const badLogin = await call(baseUrl, 'POST', '/login', {
      email: farmerEmail,
      password: 'WrongPassword',
    });
    check('POST /login rejects wrong password with 401', badLogin.status === 401, badLogin.json);

    const goodLogin = await call(baseUrl, 'POST', '/login', {
      email: transporterEmail,
      password: 'Password123',
    });
    check(
      'POST /login succeeds for registered Transporter and issues JWT',
      goodLogin.status === 200 && goodLogin.json.success && Boolean(goodLogin.json.token) && goodLogin.json.user?.role === 'TRANSPORTER',
      goodLogin.json
    );

    const meUnauth = await call(baseUrl, 'GET', '/me');
    check('GET /me rejects unauthenticated request with 401', meUnauth.status === 401, meUnauth.json);

    const meAuth = await call(baseUrl, 'GET', '/me', undefined, goodLogin.json.token);
    check(
      'GET /me returns authenticated Transporter with pending Driving License documentStatus',
      meAuth.status === 200 &&
        meAuth.json.user?.email === transporterEmail &&
        meAuth.json.user?.documentType === 'Driving License' &&
        meAuth.json.user?.documentStatus === 'pending',
      meAuth.json
    );

    // 6. Google Auth flows
    const googleNeedsRole = await call(baseUrl, 'POST', '/google', { idToken: 'valid-google-new' });
    check(
      'POST /google asks for role selection when new user signs in without role',
      googleNeedsRole.status === 200 && googleNeedsRole.json.needsRoleSelection === true,
      googleNeedsRole.json
    );

    const googleNeedsDetails = await call(baseUrl, 'POST', '/google', {
      idToken: 'valid-google-seller',
      role: 'Retail Seller',
    });
    check(
      'POST /google prompts Account Details form when new user only sends role',
      googleNeedsDetails.status === 200 &&
        googleNeedsDetails.json.needsAccountDetails === true &&
        googleNeedsDetails.json.googleProfile?.email === 'google_seller_test@example.com',
      googleNeedsDetails.json
    );

    const googleMissingId = await call(baseUrl, 'POST', '/google', {
      idToken: 'valid-google-seller',
      role: 'Retail Seller',
      fullName: 'Google Seller',
      phone: '0779998877',
      location: 'Galle',
    });
    check(
      'POST /google rejects incomplete sign-up without front & back ID photos',
      googleMissingId.status === 400,
      googleMissingId.json
    );

    const googleSignUp = await call(baseUrl, 'POST', '/google', {
      idToken: 'valid-google-seller',
      role: 'Retail Seller',
      fullName: 'Google Seller',
      phone: '0779998877',
      location: 'Galle',
      documentFront: VALID_PNG_DATA_URI,
      documentBack: VALID_PNG_DATA_URI,
    });
    check(
      'POST /google registers new Retail Seller with front & back ID details and no password',
      googleSignUp.status === 201 &&
        googleSignUp.json.isNewUser === true &&
        googleSignUp.json.user?.role === 'SELLER' &&
        googleSignUp.json.user?.phone === '0779998877' &&
        googleSignUp.json.user?.location === 'Galle' &&
        googleSignUp.json.user?.authProvider === 'google',
      googleSignUp.json
    );

    const googleMe = await call(baseUrl, 'GET', '/me', undefined, googleSignUp.json.token);
    check(
      'GET /me shows pending National ID documentStatus for Google-registered seller',
      googleMe.status === 200 &&
        googleMe.json.user?.documentType === 'National ID Card' &&
        googleMe.json.user?.documentStatus === 'pending',
      googleMe.json
    );

    const googleSignupDuplicate = await call(baseUrl, 'POST', '/google', {
      idToken: 'valid-google-seller',
      role: 'Retail Seller',
      intent: 'signup',
    });
    check(
      'POST /google rejects duplicate sign-up intent with 409 alreadyRegistered',
      googleSignupDuplicate.status === 409 && googleSignupDuplicate.json.alreadyRegistered === true,
      googleSignupDuplicate.json
    );

    const googleLoginExisting = await call(baseUrl, 'POST', '/google', {
      idToken: 'valid-google-seller',
    });
    check(
      'POST /google logs in existing Google user without requiring role',
      googleLoginExisting.status === 200 &&
        googleLoginExisting.json.isNewUser === false &&
        Boolean(googleLoginExisting.json.token),
      googleLoginExisting.json
    );

    const localLoginOnGoogleUser = await call(baseUrl, 'POST', '/login', {
      email: 'google_seller_test@example.com',
      password: 'Password123',
    });
    check(
      'POST /login tells Google-only accounts to continue with Google',
      localLoginOnGoogleUser.status === 401 &&
        String(localLoginOnGoogleUser.json.message).includes('Google Sign-In'),
      localLoginOnGoogleUser.json
    );

    // 7. Forgot Password & Reset Password
    const forgotRes = await call(baseUrl, 'POST', '/forgot-password', { email: farmerEmail });
    check(
      'POST /forgot-password generates 6-digit devResetCode in non-production',
      forgotRes.status === 200 && /^\d{6}$/.test(forgotRes.json.devResetCode || ''),
      forgotRes.json
    );

    const badReset = await call(baseUrl, 'POST', '/reset-password', {
      email: farmerEmail,
      code: '000000',
      newPassword: 'NewPassword123',
    });
    check('POST /reset-password rejects wrong OTP code', badReset.status === 400, badReset.json);

    const goodReset = await call(baseUrl, 'POST', '/reset-password', {
      email: farmerEmail,
      code: forgotRes.json.devResetCode,
      newPassword: 'NewPassword123',
    });
    check('POST /reset-password updates password with valid OTP code', goodReset.status === 200, goodReset.json);

    const loginNewPassword = await call(baseUrl, 'POST', '/login', {
      email: farmerEmail,
      password: 'NewPassword123',
    });
    check('POST /login works with newly reset password', loginNewPassword.status === 200, loginNewPassword.json);
  } finally {
    googleTokenVerifier.verify = originalVerify;
    server.close();
    if (!usingMockDb) {
      for (const email of createdEmails) {
        await pool.execute('DELETE FROM users WHERE email = ?', [email]).catch(() => {});
      }
      await pool.end();
    }
  }

  console.log(failures ? `\n❌ ${failures} check(s) failed.` : '\n🎉 All Auth API checks passed!');
  if (failures) process.exitCode = 1;
}

main().catch((err) => {
  console.error('❌ Test runner failed:', err);
  process.exitCode = 1;
});
