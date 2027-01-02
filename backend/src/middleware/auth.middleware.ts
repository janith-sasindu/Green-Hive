import { pool } from '../config/db';
import { RowDataPacket } from 'mysql2';
import { Request, Response, NextFunction } from "express";
import  jwt  from "jsonwebtoken";

export interface AuthRequest extends Request {
    user?: {
        id: number,
        email: string,
        role: string,
        admin_role?: string
    };
}

export const verifyAdmin = async (
    req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    // Check if Authorization header exists and follows "Bearer <token>" format
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        success: false,
        message: 'Access denied. No authorization token provided.',
      });
      return;
    }
    const token = authHeader.split(' ')[1];
    const secret = process.env.JWT_SECRET;
    // Verify token signature and expiration
    if (!secret) throw new Error('JWT secret is missing');
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] }) as {
      id: number;
      email: string;
      role: string;
      admin_role?: string;
    };
    // Ensure the token owner is an admin
    if (decoded.role !== 'admin') {
      res.status(403).json({
        success: false,
        message: 'Access forbidden. Requires admin privileges.',
      });
      return;
    }
    // Suspensions must take effect before an existing token can release or refund a payment.
    const result = await pool.execute<RowDataPacket[]>(
      "SELECT u.id FROM users u LEFT JOIN admin_accounts a ON a.user_id=u.id WHERE u.id=? AND u.role='admin' AND u.status='active' AND (a.user_id IS NULL OR a.status='active')", [decoded.id]
    ).catch(() => null);
    if (!result) {
      res.status(503).json({ success: false, message: 'Unable to check admin access.' });
      return;
    }
    if (!result[0].length) {
      res.status(403).json({ success: false, message: 'Active admin account required.' });
      return;
    }
    // Attach decoded admin info to request
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({
      success: false,
      message: 'Invalid or expired token',
    });
  }
};