import { Router, json } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/db';
import { encryptVehiclePlate } from '../config/vehiclePlate';

const router = Router();
const roles = new Set(['farmer', 'seller', 'transporter']);
const vehicleTypes = new Set(['Pickup Truck', 'Small Lorry', 'Large Lorry', 'Refrigerated Truck', 'Three-Wheeler']);
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

router.post('/register', json({ limit: '15mb' }), async (req, res) => {
  const name = text(req.body?.fullName);
  const email = text(req.body?.email).toLowerCase();
  const phone = text(req.body?.phone);
  const role = text(req.body?.role).toLowerCase();
  const password = req.body?.password;
  const vehicleType = text(req.body?.vehicleType);
  const plate = text(req.body?.vehiclePlate).toUpperCase();
  const document = text(req.body?.document);
  const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(document);
  const bytes = match ? Buffer.from(match[2], 'base64') : Buffer.alloc(0);
  const validImage = match?.[1] === 'jpeg'
    ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
    : bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));

  if (!name || name.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150 ||
      !phone || phone.length > 20 || !roles.has(role) || typeof password !== 'string' ||
      password.length < 8 || Buffer.byteLength(password) > 72 || !validImage || bytes.length > 10 * 1024 * 1024) {
    return res.status(400).json({ message: 'Enter valid account details and choose a JPG or PNG ID photo up to 10 MB.' });
  }
  if (role === 'transporter' && (!vehicleTypes.has(vehicleType) || !/^[A-Z0-9 -]{3,20}$/.test(plate))) {
    return res.status(400).json({ message: 'Choose a vehicle type and enter a valid vehicle number.' });
  }

  try {
    const hash = await bcrypt.hash(password, 12);
    const encryptedPlate = role === 'transporter' ? encryptVehiclePlate(plate) : null;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.execute<ResultSetHeader>(
        'INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)',
        [name, email, phone, hash, role],
      );
      await conn.execute(
        "INSERT INTO identity_documents (user_id, doc_type, document_image_url) VALUES (?, 'National ID Card', ?)",
        [result.insertId, document],
      );
      if (role === 'farmer') {
        await conn.execute('INSERT INTO farmer_profiles (user_id, farm_location, rating, member_since) VALUES (?, NULL, NULL, NULL)', [result.insertId]);
      }
      if (encryptedPlate) {
        await conn.execute(
          'INSERT INTO transporter_profiles (user_id, vehicle_type, vehicle_plate, rating, on_time_rate) VALUES (?, ?, ?, NULL, NULL)',
          [result.insertId, vehicleType, encryptedPlate],
        );
      }
      await conn.commit();
      return res.status(201).json({ success: true });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'An account already exists for this email.' });
    }
    return res.status(500).json({ message: 'Unable to create your account. Please try again.' });
  }
});

router.post('/login', json(), async (req, res) => {
  const email = text(req.body?.email).toLowerCase();
  const password = req.body?.password;
  const secret = process.env.JWT_SECRET;
  if (!secret) return res.status(503).json({ message: 'Sign-in is unavailable.' });
  if (!email || typeof password !== 'string' || Buffer.byteLength(password) > 72) {
    return res.status(401).json({ message: 'Invalid email or password.' });
  }

  try {
    const [[user]] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, email, phone, role, location, verified, status, password_hash FROM users WHERE email = ?',
      [email],
    );
    if (!user || !roles.has(user.role) || !user.password_hash || !await bcrypt.compare(password, user.password_hash)) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }
    if (user.status !== 'active') return res.status(403).json({ message: 'This account is unavailable.' });
    const token = jwt.sign({ id: user.id, role: user.role }, secret, { expiresIn: '1d' });
    return res.json({
      token,
      user: {
        id: user.id, name: user.name, email: user.email, phone: user.phone,
        role: user.role.toUpperCase(), location: user.location,
        isVerified: Boolean(user.verified), avatarLetter: user.name.charAt(0).toUpperCase(),
      },
    });
  } catch {
    return res.status(500).json({ message: 'Unable to sign in. Please try again.' });
  }
});

export default router;
