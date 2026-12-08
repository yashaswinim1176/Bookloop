export type BookMode = 'relay' | 'return';
export type ListingType = 'borrow' | 'exchange' | 'donate';
export type BookStatus =
  | 'available'
  | 'requested'
  | 'reserved'
  | 'borrowed'
  | 'checked_out'
  | 'exchanged'
  | 'donated'
  | 'returned';
export type BookCondition = 'new' | 'like_new' | 'good' | 'fair';
export type BookCategory = 'fiction' | 'nonfiction' | 'exam' | 'engineering' | 'academic';

export type EngineeringBranch =
  | 'CSE'
  | 'AIML'
  | 'ISE'
  | 'ECE'
  | 'EEE'
  | 'ME'
  | 'Civil'
  | 'General';

export type AcademicResourceType =
  | 'textbook'
  | 'pyq'
  | 'lab_manual'
  | 'gate'
  | 'reference';

export interface JourneyStop {
  id: string;
  stopNumber: number;
  dateLabel: string;
  location: string;
  readerName: string;
  statusLabel?: string;
  note: string;
  isCurrent?: boolean;
  isOrigin?: boolean;
}

export interface BookLocation {
  name: string;
  address: string;
  lat: number;
  lng: number;
  dropSpotId?: string;
}

export interface Book {
  id: string;
  passportCode: string;
  title: string;
  author: string;
  coverUrl?: string;
  mode: BookMode;
  listingType: ListingType;
  status: BookStatus;
  category: BookCategory;
  condition: BookCondition;
  description?: string;
  isbn?: string;
  ownerId: string;
  ownerName: string;
  ownerEmail?: string;
  location: BookLocation;
  dropSpot: string;
  distanceMeters: number;
  distanceTraveledKm: number;
  hasDigitalBackup: boolean;
  digitalResourceId?: string;
  journey: JourneyStop[];
  // Engineering / Academic fields
  isAcademic?: boolean;
  university?: string;
  college?: string;
  branch?: EngineeringBranch;
  semester?: number;
  subject?: string;
  academicType?: AcademicResourceType;
  isSaved?: boolean;
  createdAt?: string;
}

export interface DropSpot {
  id: string;
  name: string;
  type: 'library' | 'college_library' | 'cafe' | 'community_center' | 'public_library';
  address: string;
  hoursLabel: string;
  isSecondaryHours?: boolean;
  booksWaiting: number;
  distanceMeters: number;
  lat: number;
  lng: number;
  mapX: number;
  mapY: number;
  contactPhone: string;
  contactEmail: string;
  acceptedDonations: boolean;
  verified: boolean;
}

export interface DigitalResource {
  id: string;
  title: string;
  subtitle: string;
  detailLabel: string;
  readTime: string;
  downloadUrl?: string;
  sections: {
    heading: string;
    body: string[];
  }[];
}

export interface ScannedBookDraft {
  id: string;
  title: string;
  author: string;
  format: string;
  category: BookCategory;
  condition: BookCondition;
  listingType: ListingType;
  summary: string;
  coverUrl?: string;
  mode: BookMode;
  isAcademic?: boolean;
  university?: string;
  branch?: EngineeringBranch;
  semester?: number;
  subject?: string;
}

export interface BorrowOrExchangeRequest {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookCover?: string;
  type: ListingType;
  requesterId: string;
  requesterName: string;
  requesterEmail?: string;
  ownerId: string;
  ownerName: string;
  offeredBookId?: string;
  offeredBookTitle?: string;
  offeredBookCover?: string;
  status: 'pending' | 'accepted' | 'rejected' | 'completed' | 'returned';
  pickupLocation: string;
  createdAt: string;
  updatedAt: string;
  note?: string;
  dueDate?: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  college: string;
  university: string;
  branch: EngineeringBranch;
  semester: number;
  role: 'reader' | 'owner' | 'library_admin' | 'platform_admin';
  impactScore: {
    booksShared: number;
    booksRead: number;
    treesSaved: number;
    studyHours: number;
  };
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'request' | 'accepted' | 'exchange' | 'return_due' | 'donation' | 'general';
  timestamp: string;
  read: boolean;
  bookId?: string;
  requestId?: string;
}

export interface LibraryMembership {
  id: number;
  dropSpotId: string;
  memberCode: string;
  joinedAt: string;
  spotName: string;
  spotAddress: string;
  spotHours: string;
}

export type DashboardTab =
  | 'my_books'
  | 'borrowed'
  | 'exchanges'
  | 'donations'
  | 'saved'
  | 'notifications'
  | 'memberships'
  | 'passports'
  | 'profile';

export type AppRoute =
  | { view: 'catalog' }
  | { view: 'map' }
  | { view: 'academic' }
  | { view: 'snap' }
  | { view: 'passport'; bookId: string }
  | { view: 'dashboard'; tab?: DashboardTab }
  | { view: 'libraries' };
