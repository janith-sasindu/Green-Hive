import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2';
import { pool } from '../config/db';

export interface MarketplaceRequest extends Request {
  user?: { id: number; role: string };
}

export function requireMarketplaceRole(role: 'farmer' | 'seller' | 'transporter') {
  return async (req: MarketplaceRequest, res: Response, next: NextFunction) => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const secret = process.env.JWT_SECRET;
    if (!secret || !token) {
      return res.status(401).json({ message: 'Sign in to continue.' });
    }

    let id: number;
    try {
      const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
      if (typeof payload === 'string' || payload.role !== role || !Number.isSafeInteger(payload.id)) {
        return res.status(403).json({ message: 'Access denied.' });
      }
      id = payload.id;
    } catch {
      return res.status(401).json({ message: 'Sign in again to continue.' });
    }

    try {
      const [[account]] = await pool.execute<RowDataPacket[]>(
        "SELECT id FROM users WHERE id = ? AND role = ? AND status = 'active'", [id, role],
      );
      if (!account) return res.status(403).json({ message: 'This account is unavailable.' });
      req.user = { id, role };
      next();
    } catch (error) {
      next(error);
    }
  };
}
