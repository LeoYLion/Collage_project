import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../db/database';
import { authenticate, signAuthToken, type UserRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  role: UserRole;
  full_name: string;
  phone: string | null;
  is_active: number;
}

router.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const db = getDb();
    const user = await db.get<UserRow>(
      'SELECT id, email, password_hash, role, full_name, phone, is_active FROM users WHERE email = ?',
      email
    );

    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      throw new AppError(401, 'Invalid email or password');
    }

    if (user.is_active !== 1) {
      throw new AppError(403, 'Account is deactivated');
    }

    const token = signAuthToken({ id: user.id, role: user.role, email: user.email });

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        phone: user.phone,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    const db = getDb();
    const { jti, exp } = req.user!;
    const expiresAt = exp || Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
    await db.run(
      'INSERT INTO revoked_tokens (jti, expires_at) VALUES (?, ?) ON CONFLICT (jti) DO NOTHING',
      jti,
      expiresAt
    );
    await db.run('DELETE FROM revoked_tokens WHERE expires_at < ?', Math.floor(Date.now() / 1000));
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const db = getDb();
    const user = await db.get<Omit<UserRow, 'password_hash'>>(
      'SELECT id, email, role, full_name, phone, is_active FROM users WHERE id = ?',
      req.user!.sub
    );

    if (!user) {
      throw new AppError(404, 'User not found');
    }

    let profile: Record<string, unknown> | null = null;
    if (user.role === 'teacher') {
      profile =
        (await db.get(
          'SELECT id AS "teacherId", employee_code AS "employeeCode", department FROM teachers WHERE user_id = ?',
          user.id
        )) ?? null;
    } else if (user.role === 'parent') {
      profile =
        (await db.get(
          'SELECT id AS "parentId", whatsapp_number AS "whatsappNumber", relationship FROM parents WHERE user_id = ?',
          user.id
        )) ?? null;
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        phone: user.phone,
        profile,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
