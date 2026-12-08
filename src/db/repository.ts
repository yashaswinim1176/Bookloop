import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  bookRequests,
  books,
  dropSpots,
  journeyStops,
  libraryMemberships,
  notifications,
  savedBooks,
  users,
} from './schema.ts';
import {
  DEMO_USERS,
  DROP_SPOTS,
  INITIAL_BOOKS,
  INITIAL_NOTIFICATIONS,
  INITIAL_REQUESTS,
} from '../data/seedData.ts';
import type {
  Book,
  BookCategory,
  BookCondition,
  BookMode,
  BookStatus,
  BorrowOrExchangeRequest,
  DropSpot,
  EngineeringBranch,
  AcademicResourceType,
  ListingType,
  NotificationItem,
  UserProfile,
} from '../types.ts';

let seededChecked = false;

// Ensure initial catalog & partner drop-spots exist on first database access (lazy, never on module load)
export async function ensureSeedData(): Promise<void> {
  if (seededChecked) return;
  try {
    const existingSpots = await db.select({ id: dropSpots.id }).from(dropSpots);
    const existingBooks = await db.select({ id: books.id }).from(books);
    const existingSpotIds = new Set(existingSpots.map((s) => s.id));
    const existingBookIds = new Set(existingBooks.map((b) => b.id));
    const needsFullSeed = existingBooks.length === 0;
    const missingSpots = DROP_SPOTS.filter((s) => !existingSpotIds.has(s.id));
    const missingBooks = INITIAL_BOOKS.filter((b) => !existingBookIds.has(b.id));

    if (!needsFullSeed && missingSpots.length === 0 && missingBooks.length === 0) {
      seededChecked = true;
      return;
    }

    // Seed community accounts (public contributors & partner libraries)
    for (const u of DEMO_USERS) {
      await db
        .insert(users)
        .values({
          uid: u.id,
          name: u.name,
          email: u.email,
          avatarUrl: u.avatarUrl,
          college: u.college,
          university: u.university,
          branch: u.branch,
          semester: u.semester,
          role: u.role,
          booksShared: u.impactScore.booksShared,
          booksRead: u.impactScore.booksRead,
          treesSaved: u.impactScore.treesSaved,
          studyHours: u.impactScore.studyHours,
        })
        .onConflictDoNothing();
    }

    // Seed physical Drop-Spots & Partner Libraries
    for (const spot of DROP_SPOTS) {
      await db
        .insert(dropSpots)
        .values({
          id: spot.id,
          name: spot.name,
          type: spot.type,
          address: spot.address,
          hoursLabel: spot.hoursLabel,
          isSecondaryHours: Boolean(spot.isSecondaryHours),
          booksWaiting: spot.booksWaiting,
          distanceMeters: spot.distanceMeters,
          lat: spot.lat,
          lng: spot.lng,
          mapX: spot.mapX,
          mapY: spot.mapY,
          contactPhone: spot.contactPhone,
          contactEmail: spot.contactEmail,
          acceptedDonations: spot.acceptedDonations,
          verified: spot.verified,
          adminUid: 'user-prof-menon',
        })
        .onConflictDoNothing();
    }

    // Seed books + journey stops
    for (const b of INITIAL_BOOKS) {
      await db
        .insert(books)
        .values({
          id: b.id,
          passportCode: b.passportCode,
          title: b.title,
          author: b.author,
          coverUrl: b.coverUrl ?? null,
          mode: b.mode,
          listingType: b.listingType,
          status: b.status,
          category: b.category,
          condition: b.condition,
          description: b.description ?? null,
          isbn: b.isbn ?? null,
          ownerId: b.ownerId,
          ownerName: b.ownerName,
          dropSpotId: b.location.dropSpotId ?? null,
          dropSpot: b.dropSpot,
          locationAddress: b.location.address,
          lat: b.location.lat,
          lng: b.location.lng,
          distanceMeters: b.distanceMeters,
          distanceTraveledKm: b.distanceTraveledKm,
          hasDigitalBackup: b.hasDigitalBackup,
          digitalResourceId: b.digitalResourceId ?? null,
          isAcademic: Boolean(b.isAcademic),
          university: b.university ?? null,
          college: b.college ?? null,
          branch: b.branch ?? null,
          semester: b.semester ?? null,
          subject: b.subject ?? null,
          academicType: b.academicType ?? null,
        })
        .onConflictDoNothing();

      for (const stop of b.journey) {
        await db
          .insert(journeyStops)
          .values({
            id: stop.id,
            bookId: b.id,
            stopNumber: stop.stopNumber,
            dateLabel: stop.dateLabel,
            location: stop.location,
            readerName: stop.readerName,
            statusLabel: stop.statusLabel ?? null,
            note: stop.note,
            isCurrent: Boolean(stop.isCurrent),
            isOrigin: Boolean(stop.isOrigin),
          })
          .onConflictDoNothing();
      }
    }

    // Seed initial requests
    for (const req of INITIAL_REQUESTS) {
      await db
        .insert(bookRequests)
        .values({
          id: req.id,
          bookId: req.bookId,
          bookTitle: req.bookTitle,
          bookAuthor: req.bookAuthor,
          bookCover: req.bookCover ?? null,
          type: req.type,
          requesterId: req.requesterId,
          requesterName: req.requesterName,
          ownerId: req.ownerId,
          ownerName: req.ownerName,
          offeredBookId: req.offeredBookId ?? null,
          offeredBookTitle: req.offeredBookTitle ?? null,
          offeredBookCover: req.offeredBookCover ?? null,
          status: req.status,
          pickupLocation: req.pickupLocation,
          note: req.note ?? null,
          dueDate: req.dueDate ?? null,
        })
        .onConflictDoNothing();
    }

    // Seed initial notifications
    for (const n of INITIAL_NOTIFICATIONS) {
      await db
        .insert(notifications)
        .values({
          id: n.id,
          userId: n.userId,
          title: n.title,
          message: n.message,
          type: n.type,
          read: n.read,
          bookId: n.bookId ?? null,
          requestId: n.requestId ?? null,
        })
        .onConflictDoNothing();
    }

    seededChecked = true;
  } catch (error) {
    console.error('Database seed check failed:', error);
    throw new Error('Failed to initialize catalog data.', { cause: error });
  }
}

export function mapDbUserToProfile(u: typeof users.$inferSelect): UserProfile {
  return {
    id: u.uid,
    name: u.name,
    email: u.email,
    avatarUrl: u.avatarUrl,
    college: u.college,
    university: u.university,
    branch: (u.branch as EngineeringBranch) || 'AIML',
    semester: u.semester,
    role: (u.role as UserProfile['role']) || 'reader',
    impactScore: {
      booksShared: u.booksShared,
      booksRead: u.booksRead,
      treesSaved: u.treesSaved,
      studyHours: u.studyHours,
    },
  };
}

export async function getAllBooks(viewerUid?: string): Promise<Book[]> {
  await ensureSeedData();
  try {
    const [allBooks, allStops, savedRows] = await Promise.all([
      db.select().from(books).orderBy(desc(books.createdAt)),
      db.select().from(journeyStops).orderBy(desc(journeyStops.stopNumber)),
      viewerUid
        ? db.select().from(savedBooks).where(eq(savedBooks.userId, viewerUid))
        : Promise.resolve([]),
    ]);

    const savedSet = new Set(savedRows.map((s) => s.bookId));
    const stopsByBook = new Map<string, typeof allStops>();
    for (const s of allStops) {
      if (!s.consentedPublic) continue;
      const list = stopsByBook.get(s.bookId) || [];
      list.push(s);
      stopsByBook.set(s.bookId, list);
    }

    return allBooks.map((b) => ({
      id: b.id,
      passportCode: b.passportCode,
      title: b.title,
      author: b.author,
      coverUrl: b.coverUrl ?? undefined,
      mode: b.mode as BookMode,
      listingType: b.listingType as ListingType,
      status: b.status as BookStatus,
      category: b.category as BookCategory,
      condition: b.condition as BookCondition,
      description: b.description ?? undefined,
      isbn: b.isbn ?? undefined,
      ownerId: b.ownerId,
      ownerName: b.ownerName,
      // Privacy: never expose private ownerEmail publicly
      location: {
        name: b.dropSpot,
        address: b.locationAddress,
        lat: b.lat,
        lng: b.lng,
        dropSpotId: b.dropSpotId ?? undefined,
      },
      dropSpot: b.dropSpot,
      distanceMeters: b.distanceMeters,
      distanceTraveledKm: b.distanceTraveledKm,
      hasDigitalBackup: b.hasDigitalBackup,
      digitalResourceId: b.digitalResourceId ?? undefined,
      isAcademic: b.isAcademic,
      university: b.university ?? undefined,
      college: b.college ?? undefined,
      branch: (b.branch as EngineeringBranch | null) ?? undefined,
      semester: b.semester ?? undefined,
      subject: b.subject ?? undefined,
      academicType: (b.academicType as AcademicResourceType | null) ?? undefined,
      isSaved: savedSet.has(b.id),
      createdAt: b.createdAt.toISOString(),
      journey: (stopsByBook.get(b.id) || []).map((st) => ({
        id: st.id,
        stopNumber: st.stopNumber,
        dateLabel: st.dateLabel,
        location: st.location,
        readerName: st.readerName,
        statusLabel: st.statusLabel ?? undefined,
        note: st.note,
        isCurrent: st.isCurrent,
        isOrigin: st.isOrigin,
      })),
    }));
  } catch (error) {
    console.error('Failed to query books:', error);
    throw new Error('Could not load books from database.', { cause: error });
  }
}

export async function getBookById(bookId: string, viewerUid?: string): Promise<Book | null> {
  await ensureSeedData();
  try {
    const [b] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
    if (!b) return null;

    const [stops, saved] = await Promise.all([
      db
        .select()
        .from(journeyStops)
        .where(eq(journeyStops.bookId, bookId))
        .orderBy(desc(journeyStops.stopNumber)),
      viewerUid
        ? db
            .select()
            .from(savedBooks)
            .where(and(eq(savedBooks.userId, viewerUid), eq(savedBooks.bookId, bookId)))
            .limit(1)
        : Promise.resolve([]),
    ]);

    return {
      id: b.id,
      passportCode: b.passportCode,
      title: b.title,
      author: b.author,
      coverUrl: b.coverUrl ?? undefined,
      mode: b.mode as BookMode,
      listingType: b.listingType as ListingType,
      status: b.status as BookStatus,
      category: b.category as BookCategory,
      condition: b.condition as BookCondition,
      description: b.description ?? undefined,
      isbn: b.isbn ?? undefined,
      ownerId: b.ownerId,
      ownerName: b.ownerName,
      location: {
        name: b.dropSpot,
        address: b.locationAddress,
        lat: b.lat,
        lng: b.lng,
        dropSpotId: b.dropSpotId ?? undefined,
      },
      dropSpot: b.dropSpot,
      distanceMeters: b.distanceMeters,
      distanceTraveledKm: b.distanceTraveledKm,
      hasDigitalBackup: b.hasDigitalBackup,
      digitalResourceId: b.digitalResourceId ?? undefined,
      isAcademic: b.isAcademic,
      university: b.university ?? undefined,
      college: b.college ?? undefined,
      branch: (b.branch as EngineeringBranch | null) ?? undefined,
      semester: b.semester ?? undefined,
      subject: b.subject ?? undefined,
      academicType: (b.academicType as AcademicResourceType | null) ?? undefined,
      isSaved: saved.length > 0,
      createdAt: b.createdAt.toISOString(),
      journey: stops
        .filter((s) => s.consentedPublic)
        .map((st) => ({
          id: st.id,
          stopNumber: st.stopNumber,
          dateLabel: st.dateLabel,
          location: st.location,
          readerName: st.readerName,
          statusLabel: st.statusLabel ?? undefined,
          note: st.note,
          isCurrent: st.isCurrent,
          isOrigin: st.isOrigin,
        })),
    };
  } catch (error) {
    console.error('Failed to query book by id:', error);
    throw new Error('Could not load book details.', { cause: error });
  }
}

export async function getAllDropSpots(): Promise<DropSpot[]> {
  await ensureSeedData();
  try {
    const [rows, counts] = await Promise.all([
      db.select().from(dropSpots).orderBy(dropSpots.distanceMeters),
      db
        .select({
          dropSpot: books.dropSpot,
          cnt: sql<number>`count(*)::int`,
        })
        .from(books)
        .where(eq(books.status, 'available'))
        .groupBy(books.dropSpot),
    ]);

    const countMap = new Map(counts.map((c) => [c.dropSpot.toLowerCase(), c.cnt]));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type as DropSpot['type'],
      address: r.address,
      hoursLabel: r.hoursLabel,
      isSecondaryHours: r.isSecondaryHours,
      booksWaiting: countMap.get(r.name.toLowerCase()) ?? r.booksWaiting,
      distanceMeters: r.distanceMeters,
      lat: r.lat,
      lng: r.lng,
      mapX: r.mapX,
      mapY: r.mapY,
      contactPhone: r.contactPhone,
      contactEmail: r.contactEmail,
      acceptedDonations: r.acceptedDonations,
      verified: r.verified,
    }));
  } catch (error) {
    console.error('Failed to query drop spots:', error);
    throw new Error('Could not load drop spots.', { cause: error });
  }
}

export async function getRequestsForUser(uid: string): Promise<BorrowOrExchangeRequest[]> {
  await ensureSeedData();
  try {
    const rows = await db
      .select()
      .from(bookRequests)
      .where(sql`${bookRequests.requesterId} = ${uid} OR ${bookRequests.ownerId} = ${uid}`)
      .orderBy(desc(bookRequests.createdAt));

    return rows.map((r) => ({
      id: r.id,
      bookId: r.bookId,
      bookTitle: r.bookTitle,
      bookAuthor: r.bookAuthor,
      bookCover: r.bookCover ?? undefined,
      type: r.type as ListingType,
      requesterId: r.requesterId,
      requesterName: r.requesterName,
      ownerId: r.ownerId,
      ownerName: r.ownerName,
      offeredBookId: r.offeredBookId ?? undefined,
      offeredBookTitle: r.offeredBookTitle ?? undefined,
      offeredBookCover: r.offeredBookCover ?? undefined,
      status: r.status as BorrowOrExchangeRequest['status'],
      pickupLocation: r.pickupLocation,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      note: r.note ?? undefined,
      dueDate: r.dueDate ?? undefined,
    }));
  } catch (error) {
    console.error('Failed to query requests:', error);
    throw new Error('Could not load requests.', { cause: error });
  }
}

export async function getNotificationsForUser(uid: string): Promise<NotificationItem[]> {
  await ensureSeedData();
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, uid))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    return rows.map((n) => ({
      id: n.id,
      userId: n.userId,
      title: n.title,
      message: n.message,
      type: n.type as NotificationItem['type'],
      timestamp: formatRelativeTime(n.createdAt),
      read: n.read,
      bookId: n.bookId ?? undefined,
      requestId: n.requestId ?? undefined,
    }));
  } catch (error) {
    console.error('Failed to query notifications:', error);
    throw new Error('Could not load notifications.', { cause: error });
  }
}

export async function getMembershipsForUser(uid: string) {
  await ensureSeedData();
  try {
    const rows = await db
      .select({
        id: libraryMemberships.id,
        dropSpotId: libraryMemberships.dropSpotId,
        memberCode: libraryMemberships.memberCode,
        joinedAt: libraryMemberships.joinedAt,
        spotName: dropSpots.name,
        spotAddress: dropSpots.address,
        spotHours: dropSpots.hoursLabel,
      })
      .from(libraryMemberships)
      .innerJoin(dropSpots, eq(libraryMemberships.dropSpotId, dropSpots.id))
      .where(eq(libraryMemberships.userId, uid));
    return rows;
  } catch (error) {
    console.error('Failed to query memberships:', error);
    throw new Error('Could not load library memberships.', { cause: error });
  }
}

export async function createNotificationRecord(input: {
  userId: string;
  title: string;
  message: string;
  type: NotificationItem['type'];
  bookId?: string;
  requestId?: string;
}): Promise<NotificationItem> {
  const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const [inserted] = await db
    .insert(notifications)
    .values({
      id,
      userId: input.userId,
      title: input.title,
      message: input.message,
      type: input.type,
      read: false,
      bookId: input.bookId ?? null,
      requestId: input.requestId ?? null,
    })
    .returning();

  return {
    id: inserted.id,
    userId: inserted.userId,
    title: inserted.title,
    message: inserted.message,
    type: inserted.type as NotificationItem['type'],
    timestamp: 'Just now',
    read: inserted.read,
    bookId: inserted.bookId ?? undefined,
    requestId: inserted.requestId ?? undefined,
  };
}

function formatRelativeTime(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} mins ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

export { inArray };
