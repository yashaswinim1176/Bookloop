import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  avatarUrl: text('avatar_url').notNull().default(''),
  college: text('college').notNull().default('VTU Engineering Hub'),
  university: text('university').notNull().default('VTU'),
  branch: text('branch').notNull().default('AIML'),
  semester: integer('semester').notNull().default(2),
  role: text('role').notNull().default('reader'), // 'reader' | 'owner' | 'library_admin' | 'platform_admin'
  booksShared: integer('books_shared').notNull().default(0),
  booksRead: integer('books_read').notNull().default(0),
  treesSaved: integer('trees_saved').notNull().default(0),
  studyHours: integer('study_hours').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const dropSpots = pgTable('drop_spots', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull(), // 'library' | 'college_library' | 'cafe' | 'community_center' | 'public_library'
  address: text('address').notNull(),
  hoursLabel: text('hours_label').notNull(),
  isSecondaryHours: boolean('is_secondary_hours').notNull().default(false),
  booksWaiting: integer('books_waiting').notNull().default(0),
  distanceMeters: integer('distance_meters').notNull().default(200),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  mapX: integer('map_x').notNull().default(200),
  mapY: integer('map_y').notNull().default(100),
  contactPhone: text('contact_phone').notNull().default(''),
  contactEmail: text('contact_email').notNull().default(''),
  photoUrl: text('photo_url'),
  acceptedDonations: boolean('accepted_donations').notNull().default(true),
  verified: boolean('verified').notNull().default(true),
  adminUid: text('admin_uid').references(() => users.uid, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const books = pgTable(
  'books',
  {
    id: text('id').primaryKey(),
    passportCode: text('passport_code').notNull().unique(),
    title: text('title').notNull(),
    author: text('author').notNull(),
    coverUrl: text('cover_url'),
    mode: text('mode').notNull().default('relay'), // 'relay' | 'return'
    listingType: text('listing_type').notNull().default('borrow'), // 'borrow' | 'exchange' | 'donate'
    status: text('status').notNull().default('available'), // 'available' | 'requested' | 'reserved' | 'borrowed' | 'checked_out' | 'exchanged' | 'donated' | 'returned'
    category: text('category').notNull().default('nonfiction'),
    condition: text('condition').notNull().default('good'),
    description: text('description'),
    isbn: text('isbn'),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    ownerName: text('owner_name').notNull(),
    dropSpotId: text('drop_spot_id').references(() => dropSpots.id, { onDelete: 'set null' }),
    dropSpot: text('drop_spot').notNull(),
    locationAddress: text('location_address').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    distanceMeters: integer('distance_meters').notNull().default(250),
    distanceTraveledKm: doublePrecision('distance_traveled_km').notNull().default(0.5),
    hasDigitalBackup: boolean('has_digital_backup').notNull().default(false),
    digitalResourceId: text('digital_resource_id'),
    isAcademic: boolean('is_academic').notNull().default(false),
    university: text('university'),
    college: text('college'),
    branch: text('branch'),
    semester: integer('semester'),
    subject: text('subject'),
    academicType: text('academic_type'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_books_status').on(table.status),
    index('idx_books_category').on(table.category),
    index('idx_books_branch_sem').on(table.branch, table.semester),
    index('idx_books_owner').on(table.ownerId),
    index('idx_books_dropspot').on(table.dropSpotId),
  ]
);

export const journeyStops = pgTable(
  'journey_stops',
  {
    id: text('id').primaryKey(),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    stopNumber: integer('stop_number').notNull(),
    dateLabel: text('date_label').notNull(),
    location: text('location').notNull().default(''),
    readerName: text('reader_name').notNull(),
    readerUid: text('reader_uid').references(() => users.uid, { onDelete: 'set null' }),
    statusLabel: text('status_label'),
    note: text('note').notNull(),
    isCurrent: boolean('is_current').notNull().default(false),
    isOrigin: boolean('is_origin').notNull().default(false),
    consentedPublic: boolean('consented_public').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_journey_book').on(table.bookId)]
);

export const bookRequests = pgTable(
  'book_requests',
  {
    id: text('id').primaryKey(),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    bookTitle: text('book_title').notNull(),
    bookAuthor: text('book_author').notNull(),
    bookCover: text('book_cover'),
    type: text('type').notNull(), // 'borrow' | 'exchange' | 'donate'
    requesterId: text('requester_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    requesterName: text('requester_name').notNull(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    ownerName: text('owner_name').notNull(),
    offeredBookId: text('offered_book_id'),
    offeredBookTitle: text('offered_book_title'),
    offeredBookCover: text('offered_book_cover'),
    status: text('status').notNull().default('pending'), // 'pending' | 'accepted' | 'rejected' | 'completed' | 'returned'
    pickupLocation: text('pickup_location').notNull(),
    note: text('note'),
    dueDate: text('due_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_requests_book').on(table.bookId),
    index('idx_requests_requester').on(table.requesterId),
    index('idx_requests_owner').on(table.ownerId),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    type: text('type').notNull().default('general'),
    read: boolean('read').notNull().default(false),
    bookId: text('book_id'),
    requestId: text('request_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_notifications_user').on(table.userId)]
);

export const savedBooks = pgTable(
  'saved_books',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_saved_user_book').on(table.userId, table.bookId)]
);

export const libraryMemberships = pgTable(
  'library_memberships',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    dropSpotId: text('drop_spot_id')
      .notNull()
      .references(() => dropSpots.id, { onDelete: 'cascade' }),
    memberCode: text('member_code').notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_membership_user_spot').on(table.userId, table.dropSpotId)]
);

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  books: many(books),
  notifications: many(notifications),
  savedBooks: many(savedBooks),
  memberships: many(libraryMemberships),
}));

export const booksRelations = relations(books, ({ one, many }) => ({
  owner: one(users, { fields: [books.ownerId], references: [users.uid] }),
  dropSpotRef: one(dropSpots, { fields: [books.dropSpotId], references: [dropSpots.id] }),
  journeyStops: many(journeyStops),
  requests: many(bookRequests),
}));

export const journeyStopsRelations = relations(journeyStops, ({ one }) => ({
  book: one(books, { fields: [journeyStops.bookId], references: [books.id] }),
}));
