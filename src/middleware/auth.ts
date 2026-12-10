import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

// Ephemeral fallback secret for HMAC session tokens if SESSION_SECRET is unset
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_EMAIL = 'npmahadevappa@gmail.com';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  name: string;
  role: string;
}

export interface MemoryUserRecord {
  uid: string;
  name: string;
  email: string;
  passwordHash?: string;
  avatarUrl: string;
  college: string;
  university: string;
  branch: string;
  semester: number;
  role: string;
  booksShared: number;
  booksRead: number;
}

const memoryUsersByUid = new Map<string, MemoryUserRecord>();
const memoryUsersByEmail = new Map<string, MemoryUserRecord>();

export function getMemoryUserByUid(uid: string): MemoryUserRecord | undefined {
  return memoryUsersByUid.get(uid);
}

export function getMemoryUserByEmail(email: string): MemoryUserRecord | undefined {
  return memoryUsersByEmail.get(email.trim().toLowerCase());
}

export function upsertMemoryUser(user: MemoryUserRecord): MemoryUserRecord {
  const normalizedEmail = user.email.trim().toLowerCase();
  const next = { ...user, email: normalizedEmail };
  memoryUsersByUid.set(next.uid, next);
  memoryUsersByEmail.set(normalizedEmail, next);
  return next;
}

export function mapMemoryUserToProfile(user: MemoryUserRecord) {
  return {
    id: user.uid,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl || '',
    college: user.college || 'VTU Engineering Hub',
    university: user.university || 'VTU',
    branch: (user.branch || 'AIML') as any,
    semester: user.semester || 2,
    role: (user.role || 'reader') as any,
    impactScore: {
      booksShared: user.booksShared || 0,
      booksRead: user.booksRead || 0,
      treesSaved: Number(((user.booksShared || 0) * 0.25).toFixed(1)),
      studyHours: (user.booksRead || 0) * 6,
    },
  };
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

// Hash password using scrypt with random salt
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

// Verify scrypt password hash with timing-safe comparison
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

// Create HMAC-SHA256 signed Bearer token (valid 7 days)
export function createSessionToken(payload: { uid: string; email: string; name: string; role: string }): string {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `bl.${body}.${sig}`;
}

// Verify HMAC-SHA256 signed Bearer token
export function verifySessionToken(token: string): AuthenticatedUser | null {
  if (!token.startsWith('bl.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (!parsed.uid || !parsed.email) return null;
    return {
      uid: String(parsed.uid),
      email: String(parsed.email),
      name: String(parsed.name || parsed.email.split('@')[0]),
      role: String(parsed.role || 'reader'),
    };
  } catch {
    return null;
  }
}

// Upsert Firebase authenticated user into PostgreSQL safely
export async function getOrCreateFirebaseUser(
  uid: string,
  email: string,
  name?: string,
  picture?: string
) {
  const normalizedEmail = email.trim().toLowerCase();
  const defaultRole = normalizedEmail === ADMIN_EMAIL ? 'platform_admin' : 'reader';
  const displayName = (name && name.trim()) || normalizedEmail.split('@')[0] || 'Reader';

  try {
    const existingByUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existingByUid.length > 0) {
      return existingByUid[0];
    }

    const result = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        name: displayName,
        avatarUrl: picture || '',
        role: defaultRole,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          name: displayName,
          ...(picture ? { avatarUrl: picture } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    // Handle unique email collision if user previously signed up via email/password
    const existingByEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);
    if (existingByEmail.length > 0) {
      return existingByEmail[0];
    }
    console.error('Database user upsert failed:', error);
    throw new Error('Could not synchronize user profile.', { cause: error });
  }
}

// Extract and verify either Firebase ID token or BookLoop session token
async function resolveTokenToUser(token: string): Promise<AuthenticatedUser | null> {
  // 1. Check BookLoop HMAC session token
  if (token.startsWith('bl.')) {
    const verified = verifySessionToken(token);
    if (!verified) return null;
    try {
      const [dbUser] = await db.select().from(users).where(eq(users.uid, verified.uid)).limit(1);
      if (dbUser) {
        return {
          uid: dbUser.uid,
          email: dbUser.email,
          name: dbUser.name,
          role: dbUser.role,
        };
      }
    } catch {
      // Database offline: continue with memory store / verified HMAC payload
    }
    const memUser = getMemoryUserByUid(verified.uid);
    if (memUser) {
      return {
        uid: memUser.uid,
        email: memUser.email,
        name: memUser.name,
        role: memUser.role,
      };
    }
    return verified;
  }

  // 2. Check Firebase ID token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email || `${decoded.uid}@bookloop.local`;
    try {
      const dbUser = await getOrCreateFirebaseUser(decoded.uid, email, decoded.name, decoded.picture);
      return {
        uid: dbUser.uid,
        email: dbUser.email,
        name: dbUser.name,
        role: dbUser.role,
      };
    } catch {
      const existing = getMemoryUserByUid(decoded.uid) || getMemoryUserByEmail(email);
      const mem =
        existing ||
        upsertMemoryUser({
          uid: decoded.uid,
          email,
          name: decoded.name || email.split('@')[0] || 'Reader',
          avatarUrl: decoded.picture || '',
          college: 'VTU Engineering Hub',
          university: 'VTU',
          branch: 'AIML',
          semester: 2,
          role: email.toLowerCase() === ADMIN_EMAIL ? 'platform_admin' : 'reader',
          booksShared: 0,
          booksRead: 0,
        });
      return {
        uid: mem.uid,
        email: mem.email,
        name: mem.name,
        role: mem.role,
      };
    }
  } catch {
    return null;
  }
}

// Optional auth middleware (attaches authUser if valid Bearer token is present)
export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      const user = await resolveTokenToUser(token);
      if (user) {
        req.authUser = user;
      }
    }
  }
  next();
};

// Mandatory auth middleware for protected routes & mutations
export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Please sign in to perform this action.' });
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Please sign in to perform this action.' });
  }
  const user = await resolveTokenToUser(token);
  if (!user) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
  req.authUser = user;
  next();
};
