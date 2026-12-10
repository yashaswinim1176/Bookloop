import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  bookRequests,
  books,
  dropSpots,
  journeyStops,
  libraryMemberships,
  notifications,
  savedBooks,
  users,
} from './src/db/schema.ts';
import {
  createNotificationRecord,
  ensureSeedData,
  getAllBooks,
  getAllDropSpots,
  getBookById,
  getMembershipsForUser,
  getNotificationsForUser,
  getRequestsForUser,
  mapDbUserToProfile,
} from './src/db/repository.ts';
import {
  AuthRequest,
  createSessionToken,
  findFallbackUserByEmail,
  findFallbackUserByUid,
  getMemoryUserByEmail,
  getMemoryUserByUid,
  hashPassword,
  mapMemoryUserToProfile,
  optionalAuth,
  requireAuth,
  upsertMemoryUser,
  verifyPassword,
} from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;
const ADMIN_EMAIL = 'npmahadevappa@gmail.com';

// Simple sliding-window rate limiter per IP
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    bucket.count += 1;
    next();
  };
}

// Validate safe URLs (http/https, local assets, or safe image data URIs)
function sanitizeImageUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, 2000);
  }
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 6 * 1024 * 1024) return null; // 6 MB cap
    return trimmed;
  }
  return null;
}

function cleanText(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

// Broadcast helper for real-time WebSocket updates
let wss: WebSocketServer | null = null;
function broadcastEvent(event: string, payload: unknown) {
  if (!wss) return;
  const message = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  const server = http.createServer(app);

  // Real-time WebSocket server attached on /ws path
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ event: 'connected', payload: { status: 'ok' } }));
    ws.on('error', (err) => {
      console.error('WebSocket client error:', err.message);
    });
  });

  // =========================================================================
  // 1. AUTHENTICATION & USER PROFILE ROUTES
  // =========================================================================

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeedData();
      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.uid, req.authUser!.uid))
        .limit(1);
      if (!dbUser) {
        return res.status(404).json({ error: 'User profile not found.' });
      }
      const memberships = await getMembershipsForUser(dbUser.uid);
      res.json({ user: mapDbUserToProfile(dbUser), memberships });
    } catch {
      const mem = getMemoryUserByUid(req.authUser!.uid);
      if (mem) {
        return res.json({ user: mapMemoryUserToProfile(mem), memberships: [] });
      }
      return res.json({
        user: mapMemoryUserToProfile({
          uid: req.authUser!.uid,
          name: req.authUser!.name,
          email: req.authUser!.email,
          avatarUrl: '',
          college: 'VTU Engineering Hub',
          university: 'VTU',
          branch: 'AIML',
          semester: 2,
          role: req.authUser!.role,
          booksShared: 0,
          booksRead: 0,
        }),
        memberships: [],
      });
    }
  });

  app.post('/api/auth/firebase-sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeedData();
      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.uid, req.authUser!.uid))
        .limit(1);
      if (!dbUser) {
        return res.status(404).json({ error: 'User profile not found.' });
      }
      const memberships = await getMembershipsForUser(dbUser.uid);
      res.json({ user: mapDbUserToProfile(dbUser), memberships });
    } catch {
      const mem =
        getMemoryUserByUid(req.authUser!.uid) ||
        upsertMemoryUser({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          name: req.authUser!.name,
          avatarUrl: '',
          college: 'VTU Engineering Hub',
          university: 'VTU',
          branch: 'AIML',
          semester: 2,
          role: req.authUser!.role,
          booksShared: 0,
          booksRead: 0,
        });
      return res.json({ user: mapMemoryUserToProfile(mem), memberships: [] });
    }
  });

  // Issues a real HMAC-signed session token for local/Google-email fallback when Firebase domain isn't whitelisted
  app.post('/api/auth/local-session', rateLimit(20, 60_000), async (req, res) => {
    const email = cleanText(req.body?.email, 160).toLowerCase() || 'reader@bookloop.local';
    const name = cleanText(req.body?.name, 100) || email.split('@')[0] || 'Reader';
    const college = cleanText(req.body?.college, 120) || 'VTU Engineering Hub';
    const university = cleanText(req.body?.university, 80) || 'VTU';
    const branch = cleanText(req.body?.branch, 30) || 'AIML';
    const semester = Math.min(8, Math.max(1, Number(req.body?.semester) || 2));

    const existing = await findFallbackUserByEmail(email);
    const userRecord =
      existing ||
      upsertMemoryUser({
        uid: `usr_${crypto.randomUUID()}`,
        name,
        email,
        avatarUrl: '',
        college,
        university,
        branch,
        semester,
        role: email === ADMIN_EMAIL ? 'platform_admin' : 'reader',
        booksShared: 0,
        booksRead: 0,
      });

    const token = createSessionToken({
      uid: userRecord.uid,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role,
    });

    res.json({ user: mapMemoryUserToProfile(userRecord), token, memberships: [] });
  });

  app.post('/api/auth/register', rateLimit(20, 60_000), async (req, res) => {
    const name = cleanText(req.body?.name, 100);
    const email = cleanText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const college = cleanText(req.body?.college, 120) || 'VTU Engineering Hub';
    const university = cleanText(req.body?.university, 80) || 'VTU';
    const branch = cleanText(req.body?.branch, 30) || 'AIML';
    const semester = Math.min(8, Math.max(1, Number(req.body?.semester) || 2));

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const uid = `usr_${crypto.randomUUID()}`;
    const role = email === ADMIN_EMAIL ? 'platform_admin' : 'reader';
    const passwordHash = hashPassword(password);

    try {
      await ensureSeedData();
      const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      }

      const [created] = await db
        .insert(users)
        .values({
          uid,
          name,
          email,
          passwordHash,
          avatarUrl: '',
          college,
          university,
          branch,
          semester,
          role,
        })
        .returning();

      const token = createSessionToken({
        uid: created.uid,
        email: created.email,
        name: created.name,
        role: created.role,
      });

      await createNotificationRecord({
        userId: created.uid,
        title: 'Welcome to BookLoop!',
        message: 'Start borrowing, exchanging, or scanning books from your shelf.',
        type: 'general',
      });

      res.status(201).json({ user: mapDbUserToProfile(created), token, memberships: [] });
    } catch {
      const existingMem = await findFallbackUserByEmail(email);
      if (existingMem) {
        return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      }
      const createdMem = upsertMemoryUser({
        uid,
        name,
        email,
        passwordHash,
        avatarUrl: '',
        college,
        university,
        branch,
        semester,
        role,
        booksShared: 0,
        booksRead: 0,
      });
      const token = createSessionToken({
        uid: createdMem.uid,
        email: createdMem.email,
        name: createdMem.name,
        role: createdMem.role,
      });
      res.status(201).json({ user: mapMemoryUserToProfile(createdMem), token, memberships: [] });
    }
  });

  app.post('/api/auth/login', rateLimit(25, 60_000), async (req, res) => {
    const email = cleanText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    try {
      await ensureSeedData();
      const [found] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!found || !found.passwordHash) {
        return res.status(401).json({
          error: 'Invalid email or password. If you signed up with Google, please use Continue with Google.',
        });
      }

      if (!verifyPassword(password, found.passwordHash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const token = createSessionToken({
        uid: found.uid,
        email: found.email,
        name: found.name,
        role: found.role,
      });

      const memberships = await getMembershipsForUser(found.uid);
      res.json({ user: mapDbUserToProfile(found), token, memberships });
    } catch {
      const foundMem = await findFallbackUserByEmail(email);
      if (!foundMem || !foundMem.passwordHash || !verifyPassword(password, foundMem.passwordHash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      const token = createSessionToken({
        uid: foundMem.uid,
        email: foundMem.email,
        name: foundMem.name,
        role: foundMem.role,
      });
      res.json({ user: mapMemoryUserToProfile(foundMem), token, memberships: [] });
    }
  });

  app.post('/api/auth/reset-password', rateLimit(10, 60_000), optionalAuth, async (req: AuthRequest, res) => {
    try {
      const email = cleanText(req.body?.email, 160).toLowerCase();
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid account email.' });
      }
      if (newPassword.length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters.' });
      }

      const [found] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!found) {
        return res.status(404).json({ error: 'No BookLoop email account found for that address.' });
      }
      if (!found.passwordHash) {
        return res.status(400).json({
          error: 'This account uses Google Sign-In. Please manage your password via Google Account settings.',
        });
      }

      // Require either active authenticated session for this email or valid current password
      const isSignedInOwner = req.authUser && req.authUser.uid === found.uid;
      if (!isSignedInOwner) {
        if (!currentPassword || !verifyPassword(currentPassword, found.passwordHash)) {
          return res.status(401).json({
            error: 'Please enter your current password or sign in first to change your password.',
          });
        }
      }

      const updatedHash = hashPassword(newPassword);
      await db
        .update(users)
        .set({ passwordHash: updatedHash, updatedAt: new Date() })
        .where(eq(users.uid, found.uid));

      res.json({ success: true, message: 'Password updated successfully. You can now sign in.' });
    } catch (error) {
      console.error('POST /api/auth/reset-password error:', error);
      res.status(500).json({ error: 'Could not update password.' });
    }
  });

  app.put('/api/auth/profile', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.authUser!.uid;
    const name = cleanText(req.body?.name, 100);
    const college = cleanText(req.body?.college, 120);
    const university = cleanText(req.body?.university, 80);
    const branch = cleanText(req.body?.branch, 30);
    const semester = req.body?.semester ? Math.min(8, Math.max(1, Number(req.body.semester))) : undefined;
    const avatarUrl = req.body?.avatarUrl !== undefined ? sanitizeImageUrl(req.body.avatarUrl) : undefined;

    try {
      const updateValues: Partial<typeof users.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (name && name.length >= 2) updateValues.name = name;
      if (college) updateValues.college = college;
      if (university) updateValues.university = university;
      if (branch) updateValues.branch = branch;
      if (semester) updateValues.semester = semester;
      if (avatarUrl !== undefined && avatarUrl !== null) updateValues.avatarUrl = avatarUrl;

      const [updated] = await db
        .update(users)
        .set(updateValues)
        .where(eq(users.uid, uid))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: 'Profile not found.' });
      }

      // Keep ownerName consistent on user's listed books
      if (updateValues.name) {
        await db
          .update(books)
          .set({ ownerName: updateValues.name })
          .where(eq(books.ownerId, uid));
      }

      res.json({ user: mapDbUserToProfile(updated) });
    } catch {
      const existing = (await findFallbackUserByUid(uid)) || {
        uid,
        name: req.authUser!.name,
        email: req.authUser!.email,
        avatarUrl: '',
        college: 'VTU Engineering Hub',
        university: 'VTU',
        branch: 'AIML',
        semester: 2,
        role: req.authUser!.role,
        booksShared: 0,
        booksRead: 0,
      };
      const updatedMem = upsertMemoryUser({
        ...existing,
        ...(name && name.length >= 2 ? { name } : {}),
        ...(college ? { college } : {}),
        ...(university ? { university } : {}),
        ...(branch ? { branch } : {}),
        ...(semester ? { semester } : {}),
        ...(avatarUrl !== undefined && avatarUrl !== null ? { avatarUrl } : {}),
      });
      res.json({ user: mapMemoryUserToProfile(updatedMem) });
    }
  });

  // =========================================================================
  // 2. BOOKS CRUD, CIRCULATION & QR PASSPORT ROUTES
  // =========================================================================

  app.get('/api/books', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const list = await getAllBooks(req.authUser?.uid);
      res.json({ books: list });
    } catch (error) {
      console.error('GET /api/books error:', error);
      res.status(500).json({ error: 'Could not load catalog.' });
    }
  });

  app.get('/api/books/:id', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const book = await getBookById(String(req.params.id), req.authUser?.uid);
      if (!book) {
        return res.status(404).json({ error: 'Book not found.' });
      }
      res.json({ book });
    } catch (error) {
      console.error('GET /api/books/:id error:', error);
      res.status(500).json({ error: 'Could not load book passport.' });
    }
  });

  app.post('/api/books', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeedData();
      const user = req.authUser!;
      const title = cleanText(req.body?.title, 180);
      const author = cleanText(req.body?.author, 140);
      if (!title || !author) {
        return res.status(400).json({ error: 'Book title and author are required.' });
      }

      const mode = req.body?.mode === 'return' ? 'return' : 'relay';
      const listingType = ['borrow', 'exchange', 'donate'].includes(req.body?.listingType)
        ? req.body.listingType
        : 'borrow';
      const category = ['fiction', 'nonfiction', 'exam', 'engineering', 'academic'].includes(
        req.body?.category
      )
        ? req.body.category
        : 'nonfiction';
      const condition = ['new', 'like_new', 'good', 'fair'].includes(req.body?.condition)
        ? req.body.condition
        : 'good';

      // Resolve drop spot from DB if matched
      const requestedSpotName = cleanText(req.body?.dropSpot, 120) || 'Banyan Brew Cafe';
      const allSpots = await getAllDropSpots();
      const matchedSpot =
        allSpots.find((s) => s.name.toLowerCase() === requestedSpotName.toLowerCase()) ||
        allSpots[0];

      const lat =
        typeof req.body?.location?.lat === 'number' && !Number.isNaN(req.body.location.lat)
          ? req.body.location.lat
          : matchedSpot.lat;
      const lng =
        typeof req.body?.location?.lng === 'number' && !Number.isNaN(req.body.location.lng)
          ? req.body.location.lng
          : matchedSpot.lng;

      const randomNum = Math.floor(500 + Math.random() * 9000);
      const id = `bl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const passportCode = `#BL-${randomNum}`;
      const coverUrl = sanitizeImageUrl(req.body?.coverUrl);

      await db.insert(books).values({
        id,
        passportCode,
        title,
        author,
        coverUrl,
        mode,
        listingType,
        status: 'available',
        category,
        condition,
        description: cleanText(req.body?.description, 1000) || null,
        isbn: cleanText(req.body?.isbn, 40) || null,
        ownerId: user.uid,
        ownerName: user.name,
        dropSpotId: matchedSpot.id,
        dropSpot: matchedSpot.name,
        locationAddress: cleanText(req.body?.location?.address, 220) || matchedSpot.address,
        lat,
        lng,
        distanceMeters: matchedSpot.distanceMeters,
        distanceTraveledKm: 0.1,
        hasDigitalBackup: Boolean(req.body?.hasDigitalBackup),
        digitalResourceId: cleanText(req.body?.digitalResourceId, 80) || null,
        isAcademic: Boolean(req.body?.isAcademic || category === 'engineering' || category === 'academic'),
        university: cleanText(req.body?.university, 80) || null,
        college: cleanText(req.body?.college, 120) || null,
        branch: cleanText(req.body?.branch, 30) || null,
        semester: req.body?.semester ? Math.min(8, Math.max(1, Number(req.body.semester))) : null,
        subject: cleanText(req.body?.subject, 100) || null,
        academicType: cleanText(req.body?.academicType, 40) || null,
      });

      await db.insert(journeyStops).values({
        id: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        bookId: id,
        stopNumber: 1,
        dateLabel: 'TODAY',
        location: matchedSpot.name,
        readerName: user.name,
        readerUid: user.uid,
        statusLabel: 'Waiting Here',
        note: `Listed by ${user.name} at ${matchedSpot.name} (${listingType}).`,
        isCurrent: true,
        isOrigin: true,
      });

      // Update user impact score & role (promote reader to owner on first book)
      await db
        .update(users)
        .set({
          booksShared: sql`${users.booksShared} + 1`,
          treesSaved: sql`${users.treesSaved} + 1`,
          role: sql`CASE WHEN ${users.role} = 'reader' THEN 'owner' ELSE ${users.role} END`,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, user.uid));

      const createdBook = await getBookById(id, user.uid);
      broadcastEvent('book:created', { book: createdBook });
      broadcastEvent('activity:feed', {
        text: `${user.name} listed '${title}' at ${matchedSpot.name} • Just now`,
        bookId: id,
      });

      res.status(201).json({ book: createdBook });
    } catch (error) {
      console.error('POST /api/books error:', error);
      res.status(500).json({ error: 'Could not publish book listing.' });
    }
  });

  app.put('/api/books/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const user = req.authUser!;

      const [existing] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Book not found.' });
      }

      const isAdmin = user.role === 'platform_admin' || user.role === 'library_admin';
      if (existing.ownerId !== user.uid && !isAdmin) {
        return res.status(403).json({ error: 'Only the owner can edit this book listing.' });
      }

      const updates: Partial<typeof books.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (req.body?.title) updates.title = cleanText(req.body.title, 180);
      if (req.body?.author) updates.author = cleanText(req.body.author, 140);
      if (req.body?.description !== undefined) updates.description = cleanText(req.body.description, 1000) || null;
      if (req.body?.isbn !== undefined) updates.isbn = cleanText(req.body.isbn, 40) || null;
      if (['borrow', 'exchange', 'donate'].includes(req.body?.listingType)) {
        updates.listingType = req.body.listingType;
      }
      if (['new', 'like_new', 'good', 'fair'].includes(req.body?.condition)) {
        updates.condition = req.body.condition;
      }
      if (['fiction', 'nonfiction', 'exam', 'engineering', 'academic'].includes(req.body?.category)) {
        updates.category = req.body.category;
      }
      if (req.body?.coverUrl !== undefined) {
        const sanitized = sanitizeImageUrl(req.body.coverUrl);
        if (sanitized) updates.coverUrl = sanitized;
      }
      if (req.body?.dropSpot) {
        const allSpots = await getAllDropSpots();
        const spot = allSpots.find(
          (s) => s.name.toLowerCase() === String(req.body.dropSpot).toLowerCase()
        );
        if (spot) {
          updates.dropSpot = spot.name;
          updates.dropSpotId = spot.id;
          updates.locationAddress = spot.address;
          updates.lat = spot.lat;
          updates.lng = spot.lng;
          updates.distanceMeters = spot.distanceMeters;
        }
      }
      if (req.body?.isAcademic !== undefined) updates.isAcademic = Boolean(req.body.isAcademic);
      if (req.body?.university !== undefined) updates.university = cleanText(req.body.university, 80) || null;
      if (req.body?.college !== undefined) updates.college = cleanText(req.body.college, 120) || null;
      if (req.body?.branch !== undefined) updates.branch = cleanText(req.body.branch, 30) || null;
      if (req.body?.semester !== undefined) {
        updates.semester = req.body.semester ? Math.min(8, Math.max(1, Number(req.body.semester))) : null;
      }
      if (req.body?.subject !== undefined) updates.subject = cleanText(req.body.subject, 100) || null;
      if (req.body?.academicType !== undefined) {
        updates.academicType = cleanText(req.body.academicType, 40) || null;
      }

      await db.update(books).set(updates).where(eq(books.id, bookId));
      const updatedBook = await getBookById(bookId, user.uid);
      broadcastEvent('book:updated', { book: updatedBook });
      res.json({ book: updatedBook });
    } catch (error) {
      console.error('PUT /api/books/:id error:', error);
      res.status(500).json({ error: 'Could not update book listing.' });
    }
  });

  app.delete('/api/books/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const user = req.authUser!;
      const [existing] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Book not found.' });
      }
      if (existing.ownerId !== user.uid && user.role !== 'platform_admin') {
        return res.status(403).json({ error: 'You can only delete your own book listings.' });
      }
      await db.delete(books).where(eq(books.id, bookId));
      broadcastEvent('book:deleted', { bookId });
      res.json({ deleted: true, bookId });
    } catch (error) {
      console.error('DELETE /api/books/:id error:', error);
      res.status(500).json({ error: 'Could not delete book.' });
    }
  });

  // Atomic 24-hour shelf hold (prevents simultaneous double-reservation)
  app.post('/api/books/:id/reserve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const user = req.authUser!;

      const updatedRows = await db
        .update(books)
        .set({ status: 'reserved', updatedAt: new Date() })
        .where(and(eq(books.id, bookId), eq(books.status, 'available')))
        .returning();

      if (updatedRows.length === 0) {
        return res.status(409).json({
          error: 'This copy was just reserved or checked out by another reader.',
        });
      }

      const book = await getBookById(bookId, user.uid);
      if (book && book.ownerId !== user.uid) {
        const ownerNotif = await createNotificationRecord({
          userId: book.ownerId,
          title: '24-Hour Hold Placed',
          message: `${user.name} reserved '${book.title}' at ${book.dropSpot}.`,
          type: 'request',
          bookId: book.id,
        });
        broadcastEvent('notification:created', { notification: ownerNotif });
      }

      const selfNotif = await createNotificationRecord({
        userId: user.uid,
        title: 'Book Reserved (24h Hold)',
        message: `'${book?.title}' is held for you at ${book?.dropSpot}. Collect within 24 hours.`,
        type: 'accepted',
        bookId,
      });

      broadcastEvent('book:updated', { book });
      broadcastEvent('notification:created', { notification: selfNotif });
      broadcastEvent('activity:feed', {
        text: `${user.name} placed a 24h hold on '${book?.title}' at ${book?.dropSpot} • Just now`,
        bookId,
      });

      res.json({ book, notification: selfNotif });
    } catch (error) {
      console.error('POST /api/books/:id/reserve error:', error);
      res.status(500).json({ error: 'Could not reserve book.' });
    }
  });

  // QR Passport Checkout
  app.post('/api/books/:id/checkout', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const user = req.authUser!;

      const [existing] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!existing) return res.status(404).json({ error: 'Book not found.' });
      if (existing.status === 'borrowed' || existing.status === 'checked_out') {
        return res.status(409).json({ error: 'This book is currently checked out by another reader.' });
      }

      const existingStops = await db
        .select()
        .from(journeyStops)
        .where(eq(journeyStops.bookId, bookId));
      const nextStopNum = existingStops.reduce((m, s) => Math.max(m, s.stopNumber), 0) + 1;

      await db
        .update(journeyStops)
        .set({ isCurrent: false })
        .where(eq(journeyStops.bookId, bookId));

      await db.insert(journeyStops).values({
        id: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        bookId,
        stopNumber: nextStopNum,
        dateLabel: 'TODAY',
        location: existing.dropSpot,
        readerName: user.name,
        readerUid: user.uid,
        statusLabel: 'Checked Out',
        note: `Checked out at ${existing.dropSpot} crate via QR Passport.`,
        isCurrent: true,
      });

      await db
        .update(books)
        .set({ status: 'borrowed', updatedAt: new Date() })
        .where(eq(books.id, bookId));

      const [updatedUserRow] = await db
        .update(users)
        .set({ booksRead: sql`${users.booksRead} + 1`, studyHours: sql`${users.studyHours} + 6`, updatedAt: new Date() })
        .where(eq(users.uid, user.uid))
        .returning();

      // Sync with user's book requests so checked-out books appear on their profile
      const existingReq = await db
        .select()
        .from(bookRequests)
        .where(
          and(
            eq(bookRequests.bookId, bookId),
            eq(bookRequests.requesterId, user.uid),
            eq(bookRequests.status, 'pending')
          )
        )
        .limit(1);

      const dueDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      if (existingReq.length > 0) {
        await db
          .update(bookRequests)
          .set({ status: 'accepted', dueDate, updatedAt: new Date() })
          .where(eq(bookRequests.id, existingReq[0].id));
      } else if (existing.ownerId !== user.uid) {
        await db.insert(bookRequests).values({
          id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          bookId,
          bookTitle: existing.title,
          bookAuthor: existing.author,
          bookCover: existing.coverUrl,
          requesterId: user.uid,
          requesterName: user.name,
          ownerId: existing.ownerId,
          ownerName: existing.ownerName,
          type: existing.listingType === 'exchange' ? 'exchange' : existing.listingType === 'donate' ? 'donate' : 'borrow',
          status: 'accepted',
          pickupLocation: existing.dropSpot,
          note: `Checked out directly at ${existing.dropSpot} crate via QR Passport.`,
          dueDate,
        });
      }

      if (existing.ownerId !== user.uid) {
        const ownerNotif = await createNotificationRecord({
          userId: existing.ownerId,
          title: 'Book Checked Out via QR Passport',
          message: `${user.name} checked out '${existing.title}' (${existing.passportCode}) from ${existing.dropSpot}.`,
          type: 'accepted',
          bookId,
        });
        broadcastEvent('notification:created', { notification: ownerNotif });
      }

      const updatedProfile = updatedUserRow ? mapDbUserToProfile(updatedUserRow) : undefined;
      const book = await getBookById(bookId, user.uid);
      broadcastEvent('book:updated', { book });
      if (updatedProfile) {
        broadcastEvent('user:stats_updated', { user: updatedProfile });
      }
      broadcastEvent('activity:feed', {
        text: `${user.name} checked out '${existing.title}' (${existing.passportCode}) • Just now`,
        bookId,
      });
      res.json({ book, user: updatedProfile });
    } catch (error) {
      console.error('POST /api/books/:id/checkout error:', error);
      res.status(500).json({ error: 'Could not check out book.' });
    }
  });

  // Drop/Return book at a RelayShelf crate
  app.post('/api/books/:id/drop', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const user = req.authUser!;
      const requestedSpot = cleanText(req.body?.dropSpot, 120);

      const [existing] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!existing) return res.status(404).json({ error: 'Book not found.' });

      const allSpots = await getAllDropSpots();
      const spot =
        allSpots.find((s) => s.name.toLowerCase() === requestedSpot.toLowerCase()) || allSpots[0];

      const existingStops = await db
        .select()
        .from(journeyStops)
        .where(eq(journeyStops.bookId, bookId));
      const nextStopNum = existingStops.reduce((m, s) => Math.max(m, s.stopNumber), 0) + 1;

      await db
        .update(journeyStops)
        .set({ isCurrent: false })
        .where(eq(journeyStops.bookId, bookId));

      await db.insert(journeyStops).values({
        id: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        bookId,
        stopNumber: nextStopNum,
        dateLabel: 'TODAY',
        location: spot.name,
        readerName: 'Waiting Here',
        readerUid: user.uid,
        statusLabel: 'Waiting Here',
        note: `Dropped at ${spot.name} crate by ${user.name} and ready for the next reader.`,
        isCurrent: true,
      });

      await db
        .update(books)
        .set({
          status: 'available',
          dropSpotId: spot.id,
          dropSpot: spot.name,
          locationAddress: spot.address,
          lat: spot.lat,
          lng: spot.lng,
          distanceMeters: spot.distanceMeters,
          distanceTraveledKm: Number((existing.distanceTraveledKm + 0.4).toFixed(1)),
          updatedAt: new Date(),
        })
        .where(eq(books.id, bookId));

      // Notify users who saved this book that it is available again
      const savers = await db.select().from(savedBooks).where(eq(savedBooks.bookId, bookId));
      for (const saver of savers) {
        if (saver.userId !== user.uid) {
          const notif = await createNotificationRecord({
            userId: saver.userId,
            title: 'Saved Book Available Again!',
            message: `'${existing.title}' was just returned at ${spot.name}.`,
            type: 'general',
            bookId,
          });
          broadcastEvent('notification:created', { notification: notif });
        }
      }

      const book = await getBookById(bookId, user.uid);
      broadcastEvent('book:updated', { book });
      broadcastEvent('activity:feed', {
        text: `${user.name} dropped '${existing.title}' at ${spot.name} • ${spot.distanceMeters}m away • Just now`,
        bookId,
      });
      res.json({ book });
    } catch (error) {
      console.error('POST /api/books/:id/drop error:', error);
      res.status(500).json({ error: 'Could not register drop-off.' });
    }
  });

  // Add digital margin note to QR Book Passport
  app.post('/api/books/:id/margin-note', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const user = req.authUser!;
      const noteText = cleanText(req.body?.note, 400);
      if (!noteText) {
        return res.status(400).json({ error: 'Please write a short quote or margin note.' });
      }

      const [existing] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!existing) return res.status(404).json({ error: 'Book not found.' });

      const stops = await db.select().from(journeyStops).where(eq(journeyStops.bookId, bookId));
      const nextStopNum = stops.reduce((m, s) => Math.max(m, s.stopNumber), 0) + 1;

      await db.insert(journeyStops).values({
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        bookId,
        stopNumber: nextStopNum,
        dateLabel: 'JUST NOW',
        location: '',
        readerName: user.name,
        readerUid: user.uid,
        statusLabel: 'Margin Note',
        note: `"${noteText}"`,
        isCurrent: false,
        consentedPublic: req.body?.consentedPublic !== false,
      });

      const book = await getBookById(bookId, user.uid);
      broadcastEvent('book:updated', { book });
      res.status(201).json({ book });
    } catch (error) {
      console.error('POST /api/books/:id/margin-note error:', error);
      res.status(500).json({ error: 'Could not save margin note.' });
    }
  });

  // Toggle saved / favorite book
  app.post('/api/books/:id/save', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const user = req.authUser!;
      const existing = await db
        .select()
        .from(savedBooks)
        .where(and(eq(savedBooks.userId, user.uid), eq(savedBooks.bookId, bookId)))
        .limit(1);

      if (existing.length > 0) {
        await db
          .delete(savedBooks)
          .where(and(eq(savedBooks.userId, user.uid), eq(savedBooks.bookId, bookId)));
        return res.json({ saved: false, bookId });
      }

      await db.insert(savedBooks).values({ userId: user.uid, bookId }).onConflictDoNothing();
      res.json({ saved: true, bookId });
    } catch (error) {
      console.error('POST /api/books/:id/save error:', error);
      res.status(500).json({ error: 'Could not update saved list.' });
    }
  });

  // Real-time reading summary for Gmail & Reading Desk
  app.get('/api/user/reading-summary', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const [dbUser] = await db.select().from(users).where(eq(users.uid, user.uid)).limit(1);
      if (!dbUser) {
        return res.status(404).json({ error: 'User profile not found.' });
      }

      const [addedRows, userStops, userReqs] = await Promise.all([
        db
          .select()
          .from(books)
          .where(eq(books.ownerId, user.uid))
          .orderBy(desc(books.createdAt)),
        db
          .select({
            stopId: journeyStops.id,
            bookId: journeyStops.bookId,
            dateLabel: journeyStops.dateLabel,
            location: journeyStops.location,
            statusLabel: journeyStops.statusLabel,
            createdAt: journeyStops.createdAt,
            bookTitle: books.title,
            bookAuthor: books.author,
          })
          .from(journeyStops)
          .innerJoin(books, eq(journeyStops.bookId, books.id))
          .where(eq(journeyStops.readerUid, user.uid))
          .orderBy(desc(journeyStops.createdAt)),
        db
          .select()
          .from(bookRequests)
          .where(eq(bookRequests.requesterId, user.uid))
          .orderBy(desc(bookRequests.createdAt)),
      ]);

      const completedStops = userStops.filter(
        (s) => s.statusLabel === 'Completed Reading' || s.statusLabel === 'Waiting Here'
      );

      const seenReadIds = new Set<string>();
      const booksReadList: {
        id: string;
        title: string;
        author: string;
        completedAt: string;
        location: string;
      }[] = [];

      for (const s of completedStops) {
        if (s.statusLabel !== 'Completed Reading') continue;
        if (seenReadIds.has(s.bookId)) continue;
        seenReadIds.add(s.bookId);
        booksReadList.push({
          id: s.bookId,
          title: s.bookTitle,
          author: s.bookAuthor,
          completedAt: s.dateLabel || 'Completed',
          location: s.location || '',
        });
      }

      // Also include returned/completed borrow requests if not already listed
      for (const r of userReqs) {
        if ((r.status === 'returned' || r.status === 'completed') && !seenReadIds.has(r.bookId)) {
          seenReadIds.add(r.bookId);
          booksReadList.push({
            id: r.bookId,
            title: r.bookTitle,
            author: r.bookAuthor,
            completedAt: 'Completed Borrow',
            location: r.pickupLocation || '',
          });
        }
      }

      const activeBorrowsCount = userReqs.filter((r) => r.status === 'accepted').length;
      const pendingRequestsCount = userReqs.filter((r) => r.status === 'pending').length;
      const booksAddedCount = addedRows.length;
      const booksReadCount = Math.max(dbUser.booksRead, booksReadList.length);

      res.json({
        user: {
          id: dbUser.uid,
          name: dbUser.name,
          email: dbUser.email,
          college: dbUser.college,
          university: dbUser.university,
          branch: dbUser.branch,
          semester: dbUser.semester,
        },
        stats: {
          booksAddedCount,
          booksReadCount,
          activeBorrowsCount,
          pendingRequestsCount,
          treesSaved: dbUser.treesSaved,
          studyHours: dbUser.studyHours,
        },
        booksAdded: addedRows.map((b) => ({
          id: b.id,
          title: b.title,
          author: b.author,
          passportCode: b.passportCode,
          dropSpot: b.dropSpot,
          status: b.status,
        })),
        booksRead: booksReadList,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('GET /api/user/reading-summary error:', error);
      res.status(500).json({ error: 'Could not load real-time reading summary.' });
    }
  });

  // Mark a book as read in real time (increments Cloud SQL booksRead + studyHours & logs stop)
  app.post('/api/books/:id/mark-read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const user = req.authUser!;

      const [existing] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Book not found.' });
      }

      const stops = await db.select().from(journeyStops).where(eq(journeyStops.bookId, bookId));
      const nextStopNum = stops.reduce((m, s) => Math.max(m, s.stopNumber), 0) + 1;

      await db.insert(journeyStops).values({
        id: `read-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        bookId,
        stopNumber: nextStopNum,
        dateLabel: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
        location: existing.dropSpot,
        readerName: user.name,
        readerUid: user.uid,
        statusLabel: 'Completed Reading',
        note: `${user.name} finished reading '${existing.title}' on BookLoop.`,
        isCurrent: false,
        consentedPublic: true,
      });

      const [updatedDbUser] = await db
        .update(users)
        .set({
          booksRead: sql`${users.booksRead} + 1`,
          studyHours: sql`${users.studyHours} + 4`,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, user.uid))
        .returning();

      const updatedProfile = updatedDbUser ? mapDbUserToProfile(updatedDbUser) : null;
      const updatedBook = await getBookById(bookId, user.uid);

      if (updatedProfile) {
        broadcastEvent('user:stats_updated', { user: updatedProfile });
      }
      if (updatedBook) {
        broadcastEvent('book:updated', { book: updatedBook });
      }
      broadcastEvent('activity:feed', {
        text: `${user.name} finished reading '${existing.title}' • Just now`,
        bookId,
      });

      res.json({ user: updatedProfile, book: updatedBook });
    } catch (error) {
      console.error('POST /api/books/:id/mark-read error:', error);
      res.status(500).json({ error: 'Could not log completed read.' });
    }
  });

  // =========================================================================
  // 3. BORROW, EXCHANGE & DONATION WORKFLOW ROUTES
  // =========================================================================

  // Real-time availability & owner approval forecast for Request Book modal and Profile
  app.get('/api/books/:id/availability-forecast', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = String(req.params.id);
      const [bookRow] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!bookRow) {
        return res.status(404).json({ error: 'Book not found.' });
      }

      const [bookReqs, ownerReqs] = await Promise.all([
        db.select().from(bookRequests).where(eq(bookRequests.bookId, bookId)),
        db.select().from(bookRequests).where(eq(bookRequests.ownerId, bookRow.ownerId)),
      ]);

      const pendingQueueCount = bookReqs.filter((r) => r.status === 'pending').length;
      const acceptedCount = ownerReqs.filter(
        (r) => r.status === 'accepted' || r.status === 'returned' || r.status === 'completed'
      ).length;
      const rejectedCount = ownerReqs.filter((r) => r.status === 'rejected').length;
      const totalResponded = acceptedCount + rejectedCount;
      const ownerApprovalRate =
        totalResponded > 0 ? Math.round((acceptedCount / totalResponded) * 100) : 94;

      let approvalChancePct = 92;
      let verdictLabel = 'High Chance — Ready at Drop-Spot';
      let expectedWaitDays = 0;

      if (bookRow.status === 'available') {
        approvalChancePct = Math.min(98, Math.max(82, ownerApprovalRate));
        verdictLabel = 'High Chance — Available for Pickup Today';
        expectedWaitDays = 0;
      } else if (bookRow.status === 'requested') {
        approvalChancePct = Math.max(45, Math.min(82, ownerApprovalRate - pendingQueueCount * 14));
        verdictLabel =
          pendingQueueCount <= 1
            ? 'Moderate-High Chance — 1 Reader Ahead'
            : `Moderate Chance — ${pendingQueueCount} Readers Ahead`;
        expectedWaitDays = Math.min(3, Math.max(1, pendingQueueCount));
      } else if (bookRow.status === 'reserved') {
        approvalChancePct = 38;
        verdictLabel = 'Low Chance Today — Held for 24h by Another Reader';
        expectedWaitDays = 2;
      } else {
        approvalChancePct = 25;
        verdictLabel = 'Waitlist — Currently Checked Out';
        expectedWaitDays = 7;
      }

      const earliestDateObj = new Date(Date.now() + expectedWaitDays * 24 * 60 * 60 * 1000);
      const earliestPickupDate = earliestDateObj.toISOString().split('T')[0];

      // Check current user's live status on this book if signed in
      let ownerOkayStatus: 'not_requested' | 'waiting' | 'approved' | 'declined' = 'not_requested';
      let existingRequestId: string | null = null;
      if (req.authUser) {
        const myReq = bookReqs
          .filter((r) => r.requesterId === req.authUser!.uid)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
        if (myReq) {
          existingRequestId = myReq.id;
          if (myReq.status === 'accepted' || myReq.status === 'completed' || myReq.status === 'returned') {
            ownerOkayStatus = 'approved';
          } else if (myReq.status === 'rejected') {
            ownerOkayStatus = 'declined';
          } else {
            ownerOkayStatus = 'waiting';
          }
        }
      }

      res.json({
        bookId: bookRow.id,
        bookStatus: bookRow.status,
        ownerName: bookRow.ownerName,
        ownerApprovalRate,
        pendingQueueCount,
        approvalChancePct,
        verdictLabel,
        estimatedResponseWindow:
          totalResponded > 0 ? 'Usually responds within 1–3 hours' : 'Active BookLoop member (~2 hrs)',
        earliestPickupDate,
        expectedWaitDays,
        ownerOkayStatus,
        existingRequestId,
      });
    } catch (error) {
      console.error('GET /api/books/:id/availability-forecast error:', error);
      res.status(500).json({ error: 'Could not compute availability forecast.' });
    }
  });

  app.get('/api/requests', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await getRequestsForUser(req.authUser!.uid);
      res.json({ requests: list });
    } catch (error) {
      console.error('GET /api/requests error:', error);
      res.status(500).json({ error: 'Could not load requests.' });
    }
  });

  app.post('/api/requests', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const bookId = cleanText(req.body?.bookId, 80);
      const offeredBookId = cleanText(req.body?.offeredBookId, 80) || null;
      const preferredDate = cleanText(req.body?.preferredDate, 30);
      const rawNote = cleanText(req.body?.note, 340);
      const note = preferredDate
        ? `[Preferred pickup: ${preferredDate}]${rawNote ? ` ${rawNote}` : ''}`
        : rawNote;

      const [bookRow] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!bookRow) {
        return res.status(404).json({ error: 'Book not found.' });
      }
      if (bookRow.ownerId === user.uid) {
        return res.status(400).json({ error: 'You cannot request your own listed book.' });
      }
      if (bookRow.status !== 'available' && bookRow.status !== 'requested') {
        return res.status(409).json({
          error: 'This copy is currently unavailable or already reserved by another reader.',
        });
      }

      // Duplicate request guard
      const duplicate = await db
        .select()
        .from(bookRequests)
        .where(
          and(
            eq(bookRequests.bookId, bookId),
            eq(bookRequests.requesterId, user.uid),
            eq(bookRequests.status, 'pending')
          )
        )
        .limit(1);

      if (duplicate.length > 0) {
        return res.status(409).json({ error: 'You already have a pending request for this book.' });
      }

      let offeredBookTitle: string | null = null;
      let offeredBookCover: string | null = null;
      if (bookRow.listingType === 'exchange') {
        if (!offeredBookId) {
          return res.status(400).json({ error: 'Please select one of your listed books to offer for exchange.' });
        }
        const [offered] = await db
          .select()
          .from(books)
          .where(and(eq(books.id, offeredBookId), eq(books.ownerId, user.uid)))
          .limit(1);
        if (!offered) {
          return res.status(400).json({ error: 'Selected exchange book was not found in your shelf.' });
        }
        offeredBookTitle = offered.title;
        offeredBookCover = offered.coverUrl;
      }

      const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const dueDate =
        bookRow.listingType === 'borrow'
          ? new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
          : null;

      const [created] = await db
        .insert(bookRequests)
        .values({
          id,
          bookId: bookRow.id,
          bookTitle: bookRow.title,
          bookAuthor: bookRow.author,
          bookCover: bookRow.coverUrl,
          type: bookRow.listingType,
          requesterId: user.uid,
          requesterName: user.name,
          ownerId: bookRow.ownerId,
          ownerName: bookRow.ownerName,
          offeredBookId,
          offeredBookTitle,
          offeredBookCover,
          status: 'pending',
          pickupLocation: `${bookRow.dropSpot} (${bookRow.distanceMeters}m)`,
          note: note || null,
          dueDate,
        })
        .returning();

      // Mark book as 'requested' while keeping it discoverable until accepted
      if (bookRow.status === 'available') {
        await db
          .update(books)
          .set({ status: 'requested', updatedAt: new Date() })
          .where(eq(books.id, bookRow.id));
      }

      const notifType =
        bookRow.listingType === 'exchange'
          ? 'exchange'
          : bookRow.listingType === 'donate'
          ? 'donation'
          : 'request';

      const ownerNotif = await createNotificationRecord({
        userId: bookRow.ownerId,
        title:
          bookRow.listingType === 'exchange'
            ? 'New Book Exchange Offer'
            : bookRow.listingType === 'donate'
            ? 'New Donation Request'
            : 'New Borrow Request',
        message: offeredBookTitle
          ? `${user.name} offered '${offeredBookTitle}' in exchange for '${bookRow.title}'.`
          : `${user.name} requested to ${bookRow.listingType} '${bookRow.title}'.`,
        type: notifType,
        bookId: bookRow.id,
        requestId: created.id,
      });

      const updatedBook = await getBookById(bookRow.id, user.uid);
      const formattedRequest = {
        ...created,
        bookCover: created.bookCover ?? undefined,
        offeredBookId: created.offeredBookId ?? undefined,
        offeredBookTitle: created.offeredBookTitle ?? undefined,
        offeredBookCover: created.offeredBookCover ?? undefined,
        note: created.note ?? undefined,
        dueDate: created.dueDate ?? undefined,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      };

      broadcastEvent('request:created', { request: formattedRequest });
      broadcastEvent('book:updated', { book: updatedBook });
      broadcastEvent('notification:created', { notification: ownerNotif });

      res.status(201).json({ request: formattedRequest, book: updatedBook });
    } catch (error) {
      console.error('POST /api/requests error:', error);
      res.status(500).json({ error: 'Could not submit request.' });
    }
  });

  app.put('/api/requests/:id/respond', requireAuth, async (req: AuthRequest, res) => {
    try {
      const requestId = String(req.params.id);
      const user = req.authUser!;
      const action = req.body?.action === 'accept' ? 'accept' : req.body?.action === 'reject' ? 'reject' : null;
      if (!action) {
        return res.status(400).json({ error: 'Action must be accept or reject.' });
      }

      const [reqRow] = await db
        .select()
        .from(bookRequests)
        .where(eq(bookRequests.id, requestId))
        .limit(1);

      if (!reqRow) return res.status(404).json({ error: 'Request not found.' });
      if (reqRow.ownerId !== user.uid && user.role !== 'platform_admin') {
        return res.status(403).json({ error: 'Only the book owner can approve or decline this request.' });
      }
      if (reqRow.status !== 'pending') {
        return res.status(409).json({ error: 'This request has already been processed.' });
      }

      if (action === 'accept') {
        // Atomic book status guard to prevent double-approval
        const targetBookStatus =
          reqRow.type === 'exchange'
            ? 'exchanged'
            : reqRow.type === 'donate'
            ? 'donated'
            : 'borrowed';

        const locked = await db
          .update(books)
          .set({ status: targetBookStatus, updatedAt: new Date() })
          .where(
            and(
              eq(books.id, reqRow.bookId),
              sql`${books.status} IN ('available', 'requested')`
            )
          )
          .returning();

        if (locked.length === 0) {
          return res.status(409).json({ error: 'This book is no longer available to approve.' });
        }

        // If exchange, also mark offered book as exchanged
        if (reqRow.type === 'exchange' && reqRow.offeredBookId) {
          await db
            .update(books)
            .set({ status: 'exchanged', updatedAt: new Date() })
            .where(eq(books.id, reqRow.offeredBookId));
          const updatedOffered = await getBookById(reqRow.offeredBookId);
          if (updatedOffered) broadcastEvent('book:updated', { book: updatedOffered });
        }

        const [updatedReq] = await db
          .update(bookRequests)
          .set({ status: 'accepted', updatedAt: new Date() })
          .where(eq(bookRequests.id, requestId))
          .returning();

        // Decline other competing pending requests for the same book
        const competing = await db
          .update(bookRequests)
          .set({ status: 'rejected', updatedAt: new Date() })
          .where(
            and(
              eq(bookRequests.bookId, reqRow.bookId),
              eq(bookRequests.status, 'pending'),
              ne(bookRequests.id, requestId)
            )
          )
          .returning();

        for (const comp of competing) {
          const compNotif = await createNotificationRecord({
            userId: comp.requesterId,
            title: 'Book Assigned to Another Reader',
            message: `'${comp.bookTitle}' was accepted for another request. Save it to be notified when it returns.`,
            type: 'general',
            bookId: comp.bookId,
            requestId: comp.id,
          });
          broadcastEvent('notification:created', { notification: compNotif });
        }

        // Confirmations to BOTH requester and owner
        const requesterNotif = await createNotificationRecord({
          userId: reqRow.requesterId,
          title:
            reqRow.type === 'exchange'
              ? 'Exchange Accepted!'
              : reqRow.type === 'donate'
              ? 'Donation Approved!'
              : 'Borrow Request Accepted!',
          message: `${user.name} approved your ${reqRow.type} for '${reqRow.bookTitle}'. Pickup at ${reqRow.pickupLocation}.${reqRow.dueDate ? ` Return due: ${reqRow.dueDate}.` : ''}`,
          type: 'accepted',
          bookId: reqRow.bookId,
          requestId: reqRow.id,
        });

        const ownerNotif = await createNotificationRecord({
          userId: reqRow.ownerId,
          title: 'Handover Confirmed',
          message: `You approved ${reqRow.requesterName}'s ${reqRow.type} request for '${reqRow.bookTitle}' at ${reqRow.pickupLocation}.`,
          type: 'accepted',
          bookId: reqRow.bookId,
          requestId: reqRow.id,
        });

        // Update requester reading stats
        await db
          .update(users)
          .set({ booksRead: sql`${users.booksRead} + 1` })
          .where(eq(users.uid, reqRow.requesterId));

        const updatedBook = await getBookById(reqRow.bookId, user.uid);
        broadcastEvent('request:updated', {
          request: {
            ...updatedReq,
            createdAt: updatedReq.createdAt.toISOString(),
            updatedAt: updatedReq.updatedAt.toISOString(),
          },
        });
        broadcastEvent('book:updated', { book: updatedBook });
        broadcastEvent('notification:created', { notification: requesterNotif });
        broadcastEvent('notification:created', { notification: ownerNotif });

        return res.json({ request: updatedReq, book: updatedBook });
      } else {
        // Reject request
        const [updatedReq] = await db
          .update(bookRequests)
          .set({ status: 'rejected', updatedAt: new Date() })
          .where(eq(bookRequests.id, requestId))
          .returning();

        // Check if any other pending requests exist; if not, restore book to 'available'
        const remainingPending = await db
          .select()
          .from(bookRequests)
          .where(and(eq(bookRequests.bookId, reqRow.bookId), eq(bookRequests.status, 'pending')))
          .limit(1);

        if (remainingPending.length === 0) {
          await db
            .update(books)
            .set({ status: 'available', updatedAt: new Date() })
            .where(and(eq(books.id, reqRow.bookId), eq(books.status, 'requested')));
        }

        const requesterNotif = await createNotificationRecord({
          userId: reqRow.requesterId,
          title: 'Request Declined',
          message: `${user.name} declined your request for '${reqRow.bookTitle}'.`,
          type: 'general',
          bookId: reqRow.bookId,
          requestId: reqRow.id,
        });

        const updatedBook = await getBookById(reqRow.bookId, user.uid);
        broadcastEvent('request:updated', {
          request: {
            ...updatedReq,
            createdAt: updatedReq.createdAt.toISOString(),
            updatedAt: updatedReq.updatedAt.toISOString(),
          },
        });
        broadcastEvent('book:updated', { book: updatedBook });
        broadcastEvent('notification:created', { notification: requesterNotif });

        return res.json({ request: updatedReq, book: updatedBook });
      }
    } catch (error) {
      console.error('PUT /api/requests/:id/respond error:', error);
      res.status(500).json({ error: 'Could not respond to request.' });
    }
  });

  app.put('/api/requests/:id/return', requireAuth, async (req: AuthRequest, res) => {
    try {
      const requestId = String(req.params.id);
      const user = req.authUser!;

      const [reqRow] = await db
        .select()
        .from(bookRequests)
        .where(eq(bookRequests.id, requestId))
        .limit(1);

      if (!reqRow) return res.status(404).json({ error: 'Request not found.' });
      if (
        reqRow.ownerId !== user.uid &&
        reqRow.requesterId !== user.uid &&
        user.role !== 'platform_admin'
      ) {
        return res.status(403).json({ error: 'Not authorized to mark this book returned.' });
      }

      const [updatedReq] = await db
        .update(bookRequests)
        .set({ status: 'returned', updatedAt: new Date() })
        .where(eq(bookRequests.id, requestId))
        .returning();

      await db
        .update(books)
        .set({ status: 'available', updatedAt: new Date() })
        .where(eq(books.id, reqRow.bookId));

      const stops = await db
        .select()
        .from(journeyStops)
        .where(eq(journeyStops.bookId, reqRow.bookId));
      const nextStopNum = stops.reduce((m, s) => Math.max(m, s.stopNumber), 0) + 1;

      await db
        .update(journeyStops)
        .set({ isCurrent: false })
        .where(eq(journeyStops.bookId, reqRow.bookId));

      await db.insert(journeyStops).values({
        id: `ret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        bookId: reqRow.bookId,
        stopNumber: nextStopNum,
        dateLabel: 'TODAY',
        location: reqRow.pickupLocation.split(' (')[0],
        readerName: 'Waiting Here',
        readerUid: user.uid,
        statusLabel: 'Returned',
        note: `Returned by ${reqRow.requesterName} and ready for the next reader.`,
        isCurrent: true,
      });

      const otherUid = reqRow.ownerId === user.uid ? reqRow.requesterId : reqRow.ownerId;
      const notif = await createNotificationRecord({
        userId: otherUid,
        title: 'Book Returned & Available',
        message: `'${reqRow.bookTitle}' has been marked returned and is back on the shelf.`,
        type: 'return_due',
        bookId: reqRow.bookId,
        requestId: reqRow.id,
      });

      const updatedBook = await getBookById(reqRow.bookId, user.uid);
      broadcastEvent('request:updated', {
        request: {
          ...updatedReq,
          createdAt: updatedReq.createdAt.toISOString(),
          updatedAt: updatedReq.updatedAt.toISOString(),
        },
      });
      broadcastEvent('book:updated', { book: updatedBook });
      broadcastEvent('notification:created', { notification: notif });

      res.json({ request: updatedReq, book: updatedBook });
    } catch (error) {
      console.error('PUT /api/requests/:id/return error:', error);
      res.status(500).json({ error: 'Could not mark book returned.' });
    }
  });

  // =========================================================================
  // 4. RELAYSHELF DROP-SPOTS & LIBRARY MEMBERSHIPS
  // =========================================================================

  app.get('/api/drop-spots', async (_req, res) => {
    try {
      const spots = await getAllDropSpots();
      res.json({ dropSpots: spots });
    } catch (error) {
      console.error('GET /api/drop-spots error:', error);
      res.status(500).json({ error: 'Could not load drop spots.' });
    }
  });

  app.post('/api/drop-spots', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      if (user.role !== 'library_admin' && user.role !== 'platform_admin') {
        return res.status(403).json({
          error: 'Only Library Admins or Platform Admins can register new Drop-Spots.',
        });
      }

      const name = cleanText(req.body?.name, 120);
      const address = cleanText(req.body?.address, 220);
      const hoursLabel = cleanText(req.body?.hoursLabel, 80) || 'Open 9 AM – 8 PM';
      const type = ['library', 'college_library', 'cafe', 'community_center', 'public_library'].includes(
        req.body?.type
      )
        ? req.body.type
        : 'community_center';
      const lat = Number(req.body?.lat);
      const lng = Number(req.body?.lng);

      if (!name || !address || Number.isNaN(lat) || Number.isNaN(lng)) {
        return res.status(400).json({ error: 'Name, address, and valid map coordinates are required.' });
      }

      const id = `spot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const [created] = await db
        .insert(dropSpots)
        .values({
          id,
          name,
          type,
          address,
          hoursLabel,
          lat,
          lng,
          contactPhone: cleanText(req.body?.contactPhone, 40),
          contactEmail: cleanText(req.body?.contactEmail, 120),
          acceptedDonations: req.body?.acceptedDonations !== false,
          verified: true,
          adminUid: user.uid,
        })
        .returning();

      const spots = await getAllDropSpots();
      broadcastEvent('dropspot:created', { dropSpots: spots });
      res.status(201).json({ dropSpot: created, dropSpots: spots });
    } catch (error) {
      console.error('POST /api/drop-spots error:', error);
      res.status(500).json({ error: 'Could not register drop spot.' });
    }
  });

  app.post('/api/drop-spots/:id/join', requireAuth, async (req: AuthRequest, res) => {
    try {
      const spotId = String(req.params.id);
      const user = req.authUser!;
      const [spot] = await db.select().from(dropSpots).where(eq(dropSpots.id, spotId)).limit(1);
      if (!spot) return res.status(404).json({ error: 'Drop-Spot not found.' });

      const memberCode = `BL-MEM-${Math.floor(10000 + Math.random() * 89999)}`;
      await db
        .insert(libraryMemberships)
        .values({
          userId: user.uid,
          dropSpotId: spot.id,
          memberCode,
        })
        .onConflictDoNothing();

      const memberships = await getMembershipsForUser(user.uid);
      res.status(201).json({ memberships });
    } catch (error) {
      console.error('POST /api/drop-spots/:id/join error:', error);
      res.status(500).json({ error: 'Could not join library drop-spot.' });
    }
  });

  // =========================================================================
  // 5. NOTIFICATIONS
  // =========================================================================

  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      const list = await getNotificationsForUser(req.authUser!.uid);
      res.json({ notifications: list });
    } catch (error) {
      console.error('GET /api/notifications error:', error);
      res.status(500).json({ error: 'Could not load notifications.' });
    }
  });

  app.put('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const notifId = String(req.params.id);
      await db
        .update(notifications)
        .set({ read: true })
        .where(and(eq(notifications.id, notifId), eq(notifications.userId, req.authUser!.uid)));
      res.json({ ok: true });
    } catch (error) {
      console.error('PUT /api/notifications/:id/read error:', error);
      res.status(500).json({ error: 'Could not mark notification read.' });
    }
  });

  app.put('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      await db
        .update(notifications)
        .set({ read: true })
        .where(eq(notifications.userId, req.authUser!.uid));
      res.json({ ok: true });
    } catch (error) {
      console.error('PUT /api/notifications/read-all error:', error);
      res.status(500).json({ error: 'Could not mark notifications read.' });
    }
  });

  // =========================================================================
  // 6. AI-POWERED BOOK SCANNER (Gemini 4 Hydrogen Vision + OCR)
  // =========================================================================

  app.post('/api/scan-shelf', rateLimit(15, 60_000), async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body as { imageBase64?: string; mimeType?: string };
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'Please upload or capture a book photo to scan.' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(503).json({
          error: 'AI book scanning requires GEMINI_API_KEY in server settings. You can still enter book details manually.',
        });
      }

      const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
      const safeMime = mimeType && allowedMimes.includes(mimeType) ? mimeType : 'image/jpeg';

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
      if (cleanBase64.length > 8 * 1024 * 1024) {
        return res.status(413).json({ error: 'Photo is too large. Please choose an image under 6 MB.' });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: cleanBase64,
              },
            },
            {
              text:
                'Inspect this photograph of book covers or book spines. Identify every visible book accurately (up to 5). ' +
                'For each book return: title, author, suggested ISBN-13 if well-known (or empty string if uncertain), ' +
                'format (Paperback or Hardcover), category ("engineering", "exam", "fiction", "nonfiction", or "academic"), ' +
                'isAcademic (boolean), subject (if academic/engineering, e.g. "Data Structures", "Operating Systems", otherwise ""), ' +
                'and a concise 1-sentence community summary. If the image is too blurry or contains no books, return an empty array.',
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              books: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    author: { type: Type.STRING },
                    isbn: { type: Type.STRING },
                    format: { type: Type.STRING },
                    category: { type: Type.STRING },
                    isAcademic: { type: Type.BOOLEAN },
                    subject: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: ['title', 'author', 'format', 'category', 'summary'],
                },
              },
            },
            required: ['books'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{"books":[]}').trim());
      res.json({ books: Array.isArray(parsed.books) ? parsed.books : [] });
    } catch (error) {
      console.error('POST /api/scan-shelf error:', error);
      res.status(500).json({
        error: 'Could not clearly identify books in this image. Try better lighting or edit the fields manually.',
      });
    }
  });

  // =========================================================================
  // VITE MIDDLEWARE (DEV) OR STATIC DIST (PROD)
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BookLoop full-stack server (PostgreSQL + WebSockets) listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BookLoop server:', err);
  process.exit(1);
});
