import { randomInt } from 'crypto';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';
import { encryptVehiclePlate } from '../config/vehiclePlate';
import {
  MarketplaceRole,
  ROLE_OPTIONS,
  VALID_ROLES,
  VEHICLE_TYPES,
  EMAIL_VALIDATION_MESSAGE,
  ensureAuthSchema,
  formatAuthUser,
  getJwtSecret,
  initializeRoleRecords,
  isValidEmail,
  normalizeRole,
  normalizeText,
  signAuthToken,
} from '../utils/authHelpers';
import { isBrevoConfigured, sendOtpEmail } from '../utils/emailService';

export interface GoogleUserProfile {
  googleId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * Verifies a Google idToken or accessToken against Google's OAuth2 endpoints.
 * Exported as an object property so automated tests can stub verification offline.
 */
export const googleTokenVerifier = {
  async verify(params: { idToken?: string; accessToken?: string }): Promise<GoogleUserProfile | null> {
    const idToken = normalizeText(params.idToken);
    const accessToken = normalizeText(params.accessToken);

    if (idToken) {
      const response = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
      );
      if (!response.ok) return null;

      const payload = (await response.json()) as Record<string, any>;
      const configuredClientId = process.env.GOOGLE_WEB_CLIENT_ID;
      if (configuredClientId && payload.aud !== configuredClientId) {
        return null;
      }

      const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
      if (!emailVerified || !payload.sub || !payload.email) {
        return null;
      }

      return {
        googleId: String(payload.sub),
        email: String(payload.email).trim().toLowerCase(),
        name: String(payload.name || payload.email.split('@')[0]).trim(),
        avatarUrl: payload.picture ? String(payload.picture) : null,
      };
    }

    if (accessToken) {
      const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) return null;

      const payload = (await response.json()) as Record<string, any>;
      const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
      if (!emailVerified || !payload.sub || !payload.email) {
        return null;
      }

      return {
        googleId: String(payload.sub),
        email: String(payload.email).trim().toLowerCase(),
        name: String(payload.name || payload.email.split('@')[0]).trim(),
        avatarUrl: payload.picture ? String(payload.picture) : null,
      };
    }

    return null;
  },
};

/**
 * GET /api/auth/roles
 * Returns supported role options, transporter vehicle presets, and auth capabilities
 * used by WelcomeScreen, RoleSelectionScreen, and CreateAccountScreen.
 */
export const getAuthRoles = (_req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    roles: ROLE_OPTIONS,
    vehicleTypes: VEHICLE_TYPES,
    features: {
      googleAuthConfigured: Boolean(process.env.GOOGLE_WEB_CLIENT_ID),
      passwordResetEnabled: true,
    },
  });
};

interface AccountValidationParams {
  name: string;
  email: string;
  phone: string;
  location: string;
  role: MarketplaceRole | null;
  vehicleType: string;
  plate: string;
  password?: unknown;
  requirePassword: boolean;
}

function validateRegistrationFields(params: AccountValidationParams): string | null {
  const { name, email, phone, location, role, vehicleType, plate, password, requirePassword } = params;
  const passwordValid =
    !requirePassword ||
    (typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password) <= 72);

  if (!isValidEmail(email) || email.length > 150) {
    return EMAIL_VALIDATION_MESSAGE;
  }

  if (
    !name ||
    name.length > 150 ||
    !phone ||
    phone.length > 20 ||
    !location ||
    location.length < 2 ||
    location.length > 150 ||
    !role ||
    !VALID_ROLES.has(role) ||
    !passwordValid
  ) {
    return 'Enter valid account details, phone number, location, and password (8+ characters).';
  }

  if (
    role === 'transporter' &&
    (!/^[A-Za-z0-9 &()/-]{2,60}$/.test(vehicleType) || !/^[A-Z0-9 -]{3,20}$/.test(plate))
  ) {
    return 'Enter your vehicle type and a valid vehicle number.';
  }

  return null;
}

/**
 * POST /api/auth/send-otp
 * Generates and emails a 6-digit OTP to verify ownership of a registration email address.
 */
export const sendRegistrationOtp = async (req: Request, res: Response) => {
  const email = normalizeText(req.body?.email).toLowerCase();
  if (!isValidEmail(email) || email.length > 150) {
    return res.status(400).json({ success: false, message: EMAIL_VALIDATION_MESSAGE });
  }

  try {
    await ensureAuthSchema();

    const [existingUsers] = await pool.execute<RowDataPacket[]>(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (existingUsers.length > 0) {
      return res.status(409).json({
        success: false,
        alreadyRegistered: true,
        message: 'An account already exists for this email. Please sign in instead.',
      });
    }

    const [recentOtps] = await pool.execute<RowDataPacket[]>(
      'SELECT id, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS elapsed_seconds FROM email_otps WHERE email = ? ORDER BY id DESC LIMIT 1',
      [email]
    );
    if (recentOtps.length > 0) {
      const elapsed = Number(recentOtps[0].elapsed_seconds);
      if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < 55) {
        const waitSeconds = Math.max(1, 60 - elapsed);
        return res.status(429).json({
          success: false,
          retryAfterSeconds: waitSeconds,
          message: `Please wait ${waitSeconds} seconds before requesting another OTP.`,
        });
      }
    }

    const code = String(randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 10);

    await pool.execute('UPDATE email_otps SET used = 1 WHERE email = ? AND used = 0', [email]);
    const [insertResult] = await pool.execute<ResultSetHeader>(
      `INSERT INTO email_otps (email, code_hash, expires_at)
       VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
      [email, codeHash]
    );

    try {
      await sendOtpEmail({ toEmail: email, code, purpose: 'register' });
    } catch (emailError) {
      await pool.execute('UPDATE email_otps SET used = 1 WHERE id = ?', [insertResult.insertId]);
      console.error('Send registration OTP email error:', emailError);
      return res.status(502).json({
        success: false,
        message: 'Unable to send OTP email right now. Please check your email address and try again.',
      });
    }

    return res.status(200).json({
      success: true,
      message: `OTP has been sent to ${email}. Check your inbox.`,
      expiresInSeconds: 600,
      resendAfterSeconds: 60,
    });
  } catch (error) {
    console.error('Send registration OTP error:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to send OTP right now. Please try again.',
    });
  }
};

/**
 * POST /api/auth/verify-otp
 * Verifies the 6-digit email OTP and issues a short-lived registration verification token.
 */
export const verifyRegistrationOtp = async (req: Request, res: Response) => {
  const email = normalizeText(req.body?.email).toLowerCase();
  const code = normalizeText(req.body?.code);

  if (!isValidEmail(email) || email.length > 150) {
    return res.status(400).json({ success: false, message: EMAIL_VALIDATION_MESSAGE });
  }

  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({
      success: false,
      message: 'Wrong OTP. Please enter the 6-digit code sent to your email.',
    });
  }

  const secret = getJwtSecret();
  if (!secret) {
    return res.status(500).json({
      success: false,
      message: 'Server authentication configuration is incomplete.',
    });
  }

  try {
    await ensureAuthSchema();

    const [otpRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, code_hash, attempts
       FROM email_otps
       WHERE email = ? AND used = 0 AND expires_at > NOW()
       ORDER BY id DESC
       LIMIT 1`,
      [email]
    );
    const otpRecord = otpRows[0];

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: 'Wrong OTP or your verification code has expired. Please request a new OTP.',
      });
    }

    if (Number(otpRecord.attempts) >= 5) {
      await pool.execute('UPDATE email_otps SET used = 1 WHERE id = ?', [otpRecord.id]);
      return res.status(400).json({
        success: false,
        message: 'Wrong OTP entered too many times. Please request a new OTP.',
      });
    }

    const matches = await bcrypt.compare(code, otpRecord.code_hash);
    if (!matches) {
      await pool.execute('UPDATE email_otps SET attempts = attempts + 1 WHERE id = ?', [otpRecord.id]);
      return res.status(400).json({
        success: false,
        message: 'Wrong OTP. Please check the code and verify again.',
      });
    }

    await pool.execute('UPDATE email_otps SET verified = 1, used = 1 WHERE id = ?', [otpRecord.id]);

    const emailVerificationToken = jwt.sign(
      { email, otpId: Number(otpRecord.id), purpose: 'register_email_verification' },
      secret,
      { algorithm: 'HS256', expiresIn: '30m' }
    );

    return res.status(200).json({
      success: true,
      message: 'Email verified successfully.',
      emailVerificationToken,
    });
  } catch (error) {
    console.error('Verify registration OTP error:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to verify OTP right now. Please try again.',
    });
  }
};

/**
 * POST /api/auth/register
 * Registers a Farmer, Retail Seller, or Transporter account after email OTP verification.
 */
export const registerAccount = async (req: Request, res: Response) => {
  const name = normalizeText(req.body?.fullName);
  const email = normalizeText(req.body?.email).toLowerCase();
  const phone = normalizeText(req.body?.phone);
  const location = normalizeText(req.body?.location);
  const role = normalizeRole(req.body?.role);
  const password = req.body?.password;
  const vehicleType = normalizeText(req.body?.vehicleType);
  const plate = normalizeText(req.body?.vehiclePlate).toUpperCase();
  const emailVerificationToken = normalizeText(req.body?.emailVerificationToken);

  const validationError = validateRegistrationFields({
    name,
    email,
    phone,
    location,
    role,
    vehicleType,
    plate,
    password,
    requirePassword: true,
  });

  if (validationError || !role) {
    return res.status(400).json({
      success: false,
      message: validationError || 'Enter valid account details and location.',
    });
  }

  const secret = getJwtSecret();
  if (!secret) {
    return res.status(500).json({
      success: false,
      message: 'Server authentication configuration is incomplete.',
    });
  }

  let verifiedOtpId: number | null = null;
  if (emailVerificationToken) {
    try {
      const decoded = jwt.verify(emailVerificationToken, secret, { algorithms: ['HS256'] }) as {
        email?: string;
        otpId?: number;
        purpose?: string;
      };
      if (
        decoded.purpose === 'register_email_verification' &&
        decoded.email?.toLowerCase() === email &&
        typeof decoded.otpId === 'number' &&
        Number.isInteger(decoded.otpId)
      ) {
        verifiedOtpId = decoded.otpId;
      }
    } catch {
      verifiedOtpId = null;
    }
  }

  if (!verifiedOtpId) {
    return res.status(400).json({
      success: false,
      message: 'Please verify your email address with the OTP before creating an account.',
    });
  }

  try {
    await ensureAuthSchema();

    const [otpRows] = await pool.execute<RowDataPacket[]>(
      'SELECT id FROM email_otps WHERE id = ? AND email = ? AND verified = 1 LIMIT 1',
      [verifiedOtpId, email]
    );
    if (otpRows.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Email verification has expired or is invalid. Please verify your email again.',
      });
    }

    const hash = await bcrypt.hash(password, 12);
    const encryptedPlate = role === 'transporter' ? encryptVehiclePlate(plate) : null;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [result] = await conn.execute<ResultSetHeader>(
        'INSERT INTO users (name, email, phone, password_hash, role, location, verified) VALUES (?, ?, ?, ?, ?, ?, 1)',
        [name, email, phone, hash, role, location]
      );
      const userId = result.insertId;

      await initializeRoleRecords(conn, {
        userId,
        role,
        location,
        encryptedPlate,
        vehicleType,
      });

      await conn.commit();

      const token = signAuthToken(userId, role, secret);

      return res.status(201).json({
        success: true,
        message: 'Account created successfully.',
        token,
        user: formatAuthUser({
          id: userId,
          name,
          email,
          phone,
          role,
          location,
          verified: 1,
          auth_provider: 'local',
        }),
      });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        success: false,
        message: 'An account already exists for this email.',
      });
    }
    console.error('Register account error:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to create your account. Please try again.',
    });
  }
};

/**
 * POST /api/auth/login
 * Authenticates an existing Farmer, Retail Seller, or Transporter using email & password.
 */
export const loginAccount = async (req: Request, res: Response) => {
  const email = normalizeText(req.body?.email).toLowerCase();
  const password = req.body?.password;
  const secret = getJwtSecret();

  if (!secret) {
    return res.status(503).json({ success: false, message: 'Sign-in is unavailable.' });
  }

  if (!email || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
    return res.status(401).json({ success: false, message: 'Invalid email or password.' });
  }

  if (!isValidEmail(email) || email.length > 150) {
    return res.status(400).json({ success: false, message: EMAIL_VALIDATION_MESSAGE });
  }

  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, email, phone, role, location, verified, status, password_hash FROM users WHERE email = ?',
      [email]
    );
    const user = rows[0];

    if (!user || !VALID_ROLES.has(user.role as MarketplaceRole)) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!user.password_hash) {
      return res.status(401).json({
        success: false,
        message: 'This account uses Google Sign-In. Please continue with Google.',
      });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (user.status !== 'active') {
      return res.status(403).json({ success: false, message: 'This account is unavailable.' });
    }

    const token = signAuthToken(Number(user.id), user.role as MarketplaceRole, secret);

    return res.status(200).json({
      success: true,
      token,
      user: formatAuthUser(user),
    });
  } catch (error) {
    console.error('Login account error:', error);
    return res.status(500).json({ success: false, message: 'Unable to sign in. Please try again.' });
  }
};

/**
 * POST /api/auth/google
 * Handles both Google Login (LoginScreen) and Google Sign-Up (CreateAccountScreen).
 */
export const googleAuth = async (req: Request, res: Response) => {
  const secret = getJwtSecret();
  if (!secret) {
    return res.status(503).json({ success: false, message: 'Google Sign-In is unavailable.' });
  }

  const idToken = normalizeText(req.body?.idToken);
  const accessToken = normalizeText(req.body?.accessToken);
  const requestedRole = req.body?.role ? normalizeRole(req.body.role) : null;
  const isSignupIntent = normalizeText(req.body?.intent).toLowerCase() === 'signup';

  if (!idToken && !accessToken) {
    return res.status(400).json({
      success: false,
      message: 'A valid Google token is required.',
    });
  }

  if (req.body?.role && !requestedRole) {
    return res.status(400).json({
      success: false,
      message: 'Please select a valid role (Farmer, Retail Seller, or Transporter).',
    });
  }

  try {
    const googleProfile = await googleTokenVerifier.verify({ idToken, accessToken });
    if (!googleProfile) {
      return res.status(401).json({
        success: false,
        message: 'Google authentication failed. Please try again.',
      });
    }

    await ensureAuthSchema();

    const [existingRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, email, phone, role, location, verified, status, google_id, auth_provider
       FROM users
       WHERE google_id = ? OR email = ?
       LIMIT 1`,
      [googleProfile.googleId, googleProfile.email]
    );
    const existing = existingRows[0];

    if (existing) {
      if (!VALID_ROLES.has(existing.role as MarketplaceRole) || existing.status !== 'active') {
        return res.status(403).json({
          success: false,
          message: 'This account is unavailable.',
        });
      }

      if (isSignupIntent) {
        return res.status(409).json({
          success: false,
          alreadyRegistered: true,
          message: 'You have already registered with this account. Please sign in to continue.',
        });
      }

      if (!existing.google_id) {
        await pool.execute('UPDATE users SET google_id = ? WHERE id = ?', [
          googleProfile.googleId,
          existing.id,
        ]);
      }

      const token = signAuthToken(Number(existing.id), existing.role as MarketplaceRole, secret);
      return res.status(200).json({
        success: true,
        isNewUser: false,
        token,
        user: formatAuthUser(existing),
      });
    }

    // New Google user arriving from LoginScreen without having chosen a role yet
    if (!requestedRole) {
      return res.status(200).json({
        success: true,
        needsRoleSelection: true,
        googleProfile,
      });
    }

    const fullName = normalizeText(req.body?.fullName) || googleProfile.name.slice(0, 150);
    const phone = normalizeText(req.body?.phone);
    const location = normalizeText(req.body?.location);
    const vehicleType = normalizeText(req.body?.vehicleType);
    const plate = normalizeText(req.body?.vehiclePlate).toUpperCase();

    // First step of Google Sign-Up: prompt AccountDetailsScreen (no password required)
    if (!phone && !location) {
      return res.status(200).json({
        success: true,
        needsAccountDetails: true,
        googleProfile,
      });
    }

    const validationError = validateRegistrationFields({
      name: fullName,
      email: googleProfile.email,
      phone,
      location,
      role: requestedRole,
      vehicleType,
      plate,
      requirePassword: false,
    });

    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const encryptedPlate = requestedRole === 'transporter' ? encryptVehiclePlate(plate) : null;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [insertResult] = await conn.execute<ResultSetHeader>(
        `INSERT INTO users (name, email, phone, password_hash, role, location, google_id, auth_provider, verified, status)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 'google', 1, 'active')`,
        [fullName.slice(0, 150), googleProfile.email, phone, requestedRole, location, googleProfile.googleId]
      );
      const userId = insertResult.insertId;

      await initializeRoleRecords(conn, {
        userId,
        role: requestedRole,
        location,
        encryptedPlate,
        vehicleType,
        avatarUrl: googleProfile.avatarUrl,
      });

      await conn.commit();

      const token = signAuthToken(userId, requestedRole, secret);
      return res.status(201).json({
        success: true,
        isNewUser: true,
        token,
        user: formatAuthUser({
          id: userId,
          name: fullName,
          email: googleProfile.email,
          phone,
          role: requestedRole,
          location,
          verified: 1,
          auth_provider: 'google',
        }),
      });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('Google auth error:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to complete Google authentication. Please try again.',
    });
  }
};

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile.
 */
export const getCurrentUser = async (req: Request, res: Response) => {
  const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
  const secret = getJwtSecret();

  if (!secret || !token) {
    return res.status(401).json({ success: false, message: 'Sign in to continue.' });
  }

  let userId: number;
  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (typeof payload === 'string' || !Number.isSafeInteger(payload.id)) {
      return res.status(401).json({ success: false, message: 'Sign in again to continue.' });
    }
    userId = Number(payload.id);
  } catch {
    return res.status(401).json({ success: false, message: 'Sign in again to continue.' });
  }

  try {
    const [userRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, email, phone, role, location, verified, status, auth_provider
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [userId]
    );
    const user = userRows[0];

    if (!user || !VALID_ROLES.has(user.role as MarketplaceRole) || user.status !== 'active') {
      return res.status(403).json({ success: false, message: 'This account is unavailable.' });
    }

    return res.status(200).json({
      success: true,
      user: {
        ...formatAuthUser(user),
        status: user.status,
      },
    });
  } catch (error) {
    console.error('Get current user error:', error);
    return res.status(500).json({ success: false, message: 'Unable to verify session.' });
  }
};

/**
 * POST /api/auth/forgot-password
 * Generates a 6-digit password reset code valid for 15 minutes.
 */
export const forgotPassword = async (req: Request, res: Response) => {
  const email = normalizeText(req.body?.email).toLowerCase();
  if (!isValidEmail(email) || email.length > 150) {
    return res.status(400).json({ success: false, message: EMAIL_VALIDATION_MESSAGE });
  }

  try {
    await ensureAuthSchema();

    const [rows] = await pool.execute<RowDataPacket[]>(
      "SELECT id, role, status FROM users WHERE email = ? AND status = 'active' LIMIT 1",
      [email]
    );
    const user = rows[0];

    if (!user || !VALID_ROLES.has(user.role as MarketplaceRole)) {
      return res.status(200).json({
        success: true,
        message: 'If an account exists for that email, a reset code has been generated.',
      });
    }

    const code = String(randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 10);

    await pool.execute('UPDATE password_resets SET used = 1 WHERE email = ? AND used = 0', [email]);
    await pool.execute(
      `INSERT INTO password_resets (user_id, email, code_hash, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))`,
      [user.id, email, codeHash]
    );

    if (isBrevoConfigured()) {
      try {
        await sendOtpEmail({ toEmail: email, code, purpose: 'reset_password' });
      } catch (emailErr) {
        console.error('Forgot password email send error:', emailErr);
        if (process.env.NODE_ENV === 'production') {
          return res.status(502).json({
            success: false,
            message: 'Unable to send reset code email right now. Please try again.',
          });
        }
      }
    }

    const payload: Record<string, any> = {
      success: true,
      message: 'If an account exists for that email, a reset code has been generated.',
    };
    if (process.env.NODE_ENV !== 'production') {
      payload.devResetCode = code;
    }

    return res.status(200).json(payload);
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to process password reset request. Please try again.',
    });
  }
};

/**
 * POST /api/auth/reset-password
 * Validates the 6-digit OTP code and updates the user's password hash.
 */
export const resetPassword = async (req: Request, res: Response) => {
  const email = normalizeText(req.body?.email).toLowerCase();
  const code = normalizeText(req.body?.code);
  const newPassword = req.body?.newPassword;

  if (
    !isValidEmail(email) ||
    email.length > 150 ||
    !/^\d{6}$/.test(code) ||
    typeof newPassword !== 'string' ||
    newPassword.length < 8 ||
    Buffer.byteLength(newPassword) > 72
  ) {
    return res.status(400).json({
      success: false,
      message: 'Enter your email, the 6-digit reset code, and a new password (8+ characters).',
    });
  }

  try {
    await ensureAuthSchema();

    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, user_id, code_hash
       FROM password_resets
       WHERE email = ? AND used = 0 AND expires_at > NOW()
       ORDER BY id DESC
       LIMIT 1`,
      [email]
    );
    const resetRecord = rows[0];

    if (!resetRecord || !(await bcrypt.compare(code, resetRecord.code_hash))) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired reset code.',
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute('UPDATE users SET password_hash = ? WHERE id = ?', [
        passwordHash,
        resetRecord.user_id,
      ]);
      await conn.execute('UPDATE password_resets SET used = 1 WHERE id = ?', [resetRecord.id]);
      await conn.commit();
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }

    return res.status(200).json({
      success: true,
      message: 'Password updated successfully. You can now sign in.',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to reset password. Please try again.',
    });
  }
};
