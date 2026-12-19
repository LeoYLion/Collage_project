import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import { getDb } from '../db/database';

export type UserRole = 'admin' | 'teacher' | 'parent';

export interface AuthPayload {
  sub: number;
  role: UserRole;
  email: string;
  jti: string;
  exp?: number;
  iat?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export function signAuthToken(user: { id: number; role: UserRole; email: string }): string {
  const jti = crypto.randomUUID();
  const payload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    jti,
  };
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as SignOptions['expiresIn'],
  });
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret) as unknown as AuthPayload;
    if (!decoded || typeof decoded.sub !== 'number' || !decoded.role || !decoded.jti) {
      res.status(401).json({ error: 'Invalid token payload' });
      return;
    }

    const db = getDb();
    const revoked = await db.get<{ jti: string }>('SELECT jti FROM revoked_tokens WHERE jti = ?', decoded.jti);
    if (revoked) {
      res.status(401).json({ error: 'Token has been revoked' });
      return;
    }

    const activeUser = await db.get<{ is_active: number }>('SELECT is_active FROM users WHERE id = ?', decoded.sub);
    if (!activeUser || activeUser.is_active !== 1) {
      res.status(401).json({ error: 'Account is inactive or not found' });
      return;
    }

    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden: insufficient permissions' });
      return;
    }
    next();
  };
}
