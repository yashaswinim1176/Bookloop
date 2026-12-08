import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Book,
  BorrowOrExchangeRequest,
  DashboardTab,
  EngineeringBranch,
  LibraryMembership,
  NotificationItem,
  UserProfile,
} from '../types';
import { BookCover } from './BookCover';

interface UserDashboardViewProps {
  currentUser: UserProfile | null;
  books: Book[];
  requests: BorrowOrExchangeRequest[];
  notifications: NotificationItem[];
  memberships: LibraryMembership[];
  initialTab?: DashboardTab;
  onOpenAuth: () => void;
  onLogout: () => void;
  onUpdateProfile: (patch: {
    name: string;
    college: string;
    university: string;
    branch: EngineeringBranch;
    semester: number;
    avatarUrl?: string;
  }) => Promise<void>;
  onOpenAddBook: () => void;
  onEditBook: (book: Book) => void;
  onOpenPassport: (bookId: string) => void;
  onAcceptRequest: (requestId: string) => void;
  onRejectRequest: (requestId: string) => void;
  onMarkReturned: (requestId: string) => void;
  onDeleteBook: (bookId: string) => void;
  onMarkNotificationRead: (notifId: string) => void;
  onMarkAllNotificationsRead: () => void;
  onOpenLibraries: () => void;
  onTrackRequest: (bookId: string, request?: BorrowOrExchangeRequest) => void;
  onMarkBookRead: (book: Book) => Promise<void>;
  onOpenGmailSummary: () => void;
  onClose: () => void;
}

const BRANCH_OPTIONS: EngineeringBranch[] = [
  'AIML',
  'CSE',
  'ISE',
  'ECE',
  'EEE',
  'ME',
  'Civil',
  'General',
];

function parsePreferredPickupDate(note?: string): { preferredDate: string | null; cleanNote: string } {
  if (!note) return { preferredDate: null, cleanNote: '' };
  const match = note.match(/^\[Preferred pickup:\s*([^\]]+)\]\s*(.*)$/i);
  if (!match) return { preferredDate: null, cleanNote: note };
  return { preferredDate: match[1].trim(), cleanNote: match[2].trim() };
}

function getOwnerApprovalMeta(req: BorrowOrExchangeRequest, book?: Book) {
  if (req.status === 'accepted') {
    return {
      label: 'Owner Said OK ✓ — Ready for Pickup',
      badgeClass: 'bg-primary text-on-primary',
      predictionText: 'Confirmed! Head to the Drop-Spot and scan the QR Passport.',
      chancePct: 100,
    };
  }
  if (req.status === 'rejected') {
    return {
      label: 'Owner Not Available / Declined',
      badgeClass: 'bg-secondary text-white',
      predictionText: 'This owner could not hand off right now. Try another copy nearby.',
      chancePct: 0,
    };
  }
  if (req.status === 'returned' || req.status === 'completed') {
    return {
      label: 'Completed ✓',
      badgeClass: 'bg-primary-container text-on-primary-container',
      predictionText: 'Book handoff completed and recorded.',
      chancePct: 100,
    };
  }
  const isAvailable = !book || book.status === 'available' || book.status === 'requested';
  const chancePct = isAvailable ? 88 : 42;
  return {
    label: 'Waiting for Owner’s OK',
    badgeClass: 'bg-amber-600 text-white',
    predictionText: isAvailable
      ? `~${chancePct}% likely to be approved — owner usually responds in 1–3 hrs`
      : `~${chancePct}% chance — currently held by another reader`,
    chancePct,
  };
}

export const UserDashboardView: React.FC<UserDashboardViewProps> = ({
  currentUser,
  books,
  requests,
  notifications,
  memberships,
  initialTab = 'my_books',
  onOpenAuth,
  onLogout,
  onUpdateProfile,
  onOpenAddBook,
  onEditBook,
  onOpenPassport,
  onAcceptRequest,
  onRejectRequest,
  onMarkReturned,
  onDeleteBook,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onOpenLibraries,
  onTrackRequest,
  onMarkBookRead,
  onOpenGmailSummary,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab);
  const [profileName, setProfileName] = useState(currentUser?.name || '');
  const [profileCollege, setProfileCollege] = useState(currentUser?.college || '');
  const [profileUniversity, setProfileUniversity] = useState(currentUser?.university || 'VTU');
  const [profileBranch, setProfileBranch] = useState<EngineeringBranch>(
    currentUser?.branch || 'AIML'
  );
  const [profileSemester, setProfileSemester] = useState<number>(currentUser?.semester || 2);
  const [profileAvatar, setProfileAvatar] = useState<string>(currentUser?.avatarUrl || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const [demoBookId, setDemoBookId] = useState<string>(books[0]?.id || '');
  const [loggingRead, setLoggingRead] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (currentUser) {
      setProfileName(currentUser.name);
      setProfileCollege(currentUser.college);
      setProfileUniversity(currentUser.university);
      setProfileBranch(currentUser.branch);
      setProfileSemester(currentUser.semester);
      setProfileAvatar(currentUser.avatarUrl || '');
    }
  }, [currentUser]);

  if (!currentUser) {
    return (
      <div className="bg-surface-card rounded-2xl border border-outline-variant p-gutter-xl shadow-sm text-center flex flex-col items-center gap-gutter-md max-w-lg mx-auto my-8">
        <span className="w-14 h-14 rounded-full bg-primary-container text-primary inline-flex items-center justify-center">
          <span className="material-symbols-outlined text-[30px]">local_library</span>
        </span>
        <h2 className="font-headline text-headline-md text-on-surface">
          Sign in to Your Reading Desk
        </h2>
        <p className="font-body text-body-md text-on-surface-variant">
          Manage your listed books, track active borrow &amp; exchange requests, print QR Book Passports, and view your reading impact score.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="min-h-[46px] px-gutter-xl rounded-full bg-primary text-on-primary font-label text-label-lg hover:bg-primary-hover shadow-sm"
        >
          Sign In or Create Account
        </button>
      </div>
    );
  }

  const myBooks = books.filter((b) => b.ownerId === currentUser.id);
  const myBorrowedRequests = requests.filter(
    (r) =>
      r.requesterId === currentUser.id &&
      (r.status === 'accepted' || r.status === 'completed' || r.status === 'returned')
  );
  const myDonations = [
    ...myBooks.filter((b) => b.listingType === 'donate'),
    ...requests.filter((r) => r.type === 'donate'),
  ];
  const incomingRequests = requests.filter((r) => r.ownerId === currentUser.id);
  const outgoingRequests = requests.filter((r) => r.requesterId === currentUser.id);
  const savedBooks = books.filter((b) => b.isSaved);
  const unreadNotifCount = notifications.filter((n) => !n.read && n.userId === currentUser.id).length;

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setProfileError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProfileError('Please choose a JPG, PNG, or WebP image for your profile picture.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setProfileError('Profile photo must be smaller than 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setProfileAvatar(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSavedMsg(null);
    setSavingProfile(true);
    try {
      await onUpdateProfile({
        name: profileName.trim(),
        college: profileCollege.trim(),
        university: profileUniversity,
        branch: profileBranch,
        semester: profileSemester,
        avatarUrl: profileAvatar || undefined,
      });
      setProfileSavedMsg('Your BookLoop profile has been updated.');
    } catch (err: any) {
      setProfileError(err?.message || 'Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const initials = currentUser.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex flex-col gap-gutter-lg pb-section-sm">
      {/* Profile & Impact Header Card */}
      <div className="bg-surface-card rounded-2xl border border-outline-variant p-gutter-lg shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-gutter-lg flex-wrap">
        {/* User Info */}
        <div className="flex items-start gap-gutter-md min-w-0 flex-1">
          <div className="relative w-[64px] h-[64px] rounded-full overflow-hidden bg-primary-container border-2 border-primary shrink-0 flex items-center justify-center">
            {currentUser.avatarUrl ? (
              <img
                src={currentUser.avatarUrl}
                alt={currentUser.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-headline text-title-lg text-primary">{initials}</span>
            )}
          </div>
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-headline text-headline-md text-on-surface truncate">{currentUser.name}</h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container text-on-primary-container uppercase shrink-0">
                {currentUser.role.replace('_', ' ')}
              </span>
            </div>
            <p className="font-body text-body-sm text-on-surface-variant truncate">{currentUser.email}</p>
            <p className="font-label text-label-sm text-primary">
              {currentUser.college} • {currentUser.university} ({currentUser.branch} Sem {currentUser.semester})
            </p>
          </div>
        </div>

        {/* Impact Score Strip */}
        <div className="flex items-center justify-between sm:justify-start gap-gutter-md p-gutter-md rounded-xl bg-surface-container border border-outline-variant overflow-x-auto max-w-full shrink-0">
          <div className="text-center px-gutter-xs shrink-0">
            <span className="block font-headline text-title-lg text-primary tabular-nums">
              {Math.max(currentUser.impactScore.booksShared, myBooks.length)}
            </span>
            <span className="block font-label text-[11px] text-on-surface-variant">Shared</span>
          </div>
          <div className="h-8 w-[1px] bg-outline-variant shrink-0" />
          <div className="text-center px-gutter-xs shrink-0">
            <span className="block font-headline text-title-lg text-secondary tabular-nums">
              {Math.max(currentUser.impactScore.booksRead, myBorrowedRequests.length)}
            </span>
            <span className="block font-label text-[11px] text-on-surface-variant">Read</span>
          </div>
          <div className="h-8 w-[1px] bg-outline-variant shrink-0" />
          <div className="text-center px-gutter-xs shrink-0">
            <span className="block font-headline text-title-lg text-primary tabular-nums">
              {currentUser.impactScore.treesSaved}
            </span>
            <span className="block font-label text-[11px] text-on-surface-variant">Trees Saved</span>
          </div>
          <div className="h-8 w-[1px] bg-outline-variant shrink-0" />
          <div className="text-center px-gutter-xs shrink-0">
            <span className="block font-headline text-title-lg text-on-surface tabular-nums">
              {currentUser.impactScore.studyHours}h
            </span>
            <span className="block font-label text-[11px] text-on-surface-variant">Study Hours</span>
          </div>
        </div>

        {/* Account Controls */}
        <div className="flex flex-wrap items-center gap-gutter-sm self-start xl:self-auto shrink-0">
          <button
            type="button"
            onClick={onOpenGmailSummary}
            className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded-full bg-secondary text-white font-label text-label-sm hover:opacity-95 transition-opacity shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">mail</span>
            <span>Email Stats to Gmail</span>
          </button>
          <button
            type="button"
            onClick={onOpenAddBook}
            className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-primary-hover transition-colors shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            <span>Add Book</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-surface border border-outline-variant font-label text-label-sm text-on-surface hover:bg-surface-container transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">edit</span>
            <span>Edit Profile</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-surface border border-outline-variant font-label text-label-sm text-secondary hover:bg-secondary-container transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">logout</span>
            <span>Log Out</span>
          </button>
        </div>
      </div>

      {/* Real-Time Reading Tracker & Gmail Sync Strip */}
      <div className="bg-primary-container/60 rounded-2xl border border-primary/25 p-gutter-md sm:p-gutter-lg flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse shrink-0" />
            <span className="font-label text-label-sm text-primary font-bold uppercase tracking-wide">
              Real-Time Reading &amp; Gmail Sync
            </span>
          </div>
          <p className="font-body text-body-sm text-on-surface">
            Live database count: <strong>{myBooks.length} added</strong> •{' '}
            <strong>{Math.max(currentUser.impactScore.booksRead, myBorrowedRequests.length)} read</strong> •{' '}
            <strong>{currentUser.impactScore.studyHours}h study time</strong>. Mark any book you have finished reading and send your live report straight to Gmail.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Select book to mark as read"
            value={demoBookId || books[0]?.id || ''}
            onChange={(e) => setDemoBookId(e.target.value)}
            className="min-h-[40px] max-w-[230px] rounded-full border border-outline-variant bg-surface-card px-3.5 text-xs font-label text-on-surface"
          >
            {books.slice(0, 20).map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={loggingRead || books.length === 0}
            onClick={async () => {
              const target = books.find((b) => b.id === (demoBookId || books[0]?.id)) || books[0];
              if (!target) return;
              setLoggingRead(true);
              try {
                await onMarkBookRead(target);
              } finally {
                setLoggingRead(false);
              }
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm transition-colors disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]">auto_stories</span>
            <span>{loggingRead ? 'Logging...' : 'Mark as Read (+1)'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenGmailSummary}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-surface-card border border-primary text-primary hover:bg-primary hover:text-on-primary font-label text-label-sm transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">send</span>
            <span>Send to Gmail</span>
          </button>
        </div>
      </div>

      {/* Live Book Request Forecast & Owner Approval Overview (Always visible on Profile) */}
      {(outgoingRequests.length > 0 || incomingRequests.length > 0) && (
        <div className="bg-surface-card rounded-2xl border border-outline-variant p-gutter-md sm:p-gutter-lg shadow-sm flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-primary">
                fact_check
              </span>
              <h3 className="font-headline text-title-md text-on-surface">
                My Book Request Tracker &amp; Owner Approvals
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('exchanges')}
              className="font-label text-label-sm text-primary hover:underline"
            >
              View all ({outgoingRequests.length + incomingRequests.length}) →
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {outgoingRequests.slice(0, 4).map((req) => {
              const linkedBook = books.find((b) => b.id === req.bookId);
              const meta = getOwnerApprovalMeta(req, linkedBook);
              const { preferredDate } = parsePreferredPickupDate(req.note);
              return (
                <div
                  key={req.id}
                  className="rounded-xl border border-outline-variant bg-surface p-3.5 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-headline text-[15px] text-on-surface truncate">
                        {req.bookTitle}
                      </p>
                      <p className="font-body text-[12px] text-on-surface-variant truncate">
                        Owner: {req.ownerName} • {req.pickupLocation}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-label font-semibold shrink-0 ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-body text-on-surface-variant">
                    <span>
                      {preferredDate ? `Target day: ${preferredDate} • ` : ''}
                      {meta.predictionText}
                    </span>
                    <button
                      type="button"
                      onClick={() => onTrackRequest(req.bookId, req)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-[11px] font-semibold hover:opacity-90 shrink-0"
                    >
                      <span className="material-symbols-outlined text-[14px]">route</span>
                      <span>Track Live</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-gutter-xs overflow-x-auto pb-1 border-b border-outline-variant" role="tablist">
        {(
          [
            { key: 'my_books', label: `My Books (${myBooks.length})`, icon: 'menu_book' },
            {
              key: 'borrowed',
              label: `Borrowed (${myBorrowedRequests.length})`,
              icon: 'bookmark_added',
            },
            {
              key: 'exchanges',
              label: `Requests & Exchanges (${incomingRequests.length})`,
              icon: 'sync_alt',
            },
            {
              key: 'donations',
              label: `Donations (${myDonations.length})`,
              icon: 'volunteer_activism',
            },
            { key: 'saved', label: `Saved (${savedBooks.length})`, icon: 'favorite' },
            {
              key: 'memberships',
              label: `Libraries (${memberships.length})`,
              icon: 'badge',
            },
            {
              key: 'notifications',
              label: `Notifications ${unreadNotifCount > 0 ? `(${unreadNotifCount})` : ''}`,
              icon: 'notifications',
            },
            { key: 'passports', label: 'My QR Passports', icon: 'qr_code_2' },
            { key: 'profile', label: 'Profile Settings', icon: 'manage_accounts' },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={isActive}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-1.5 min-h-[44px] px-gutter-md py-2 border-b-2 font-label text-label-md transition-colors shrink-0 whitespace-nowrap ${
                isActive
                  ? 'border-primary text-primary font-bold'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content Panes */}
      <div className="flex flex-col gap-gutter-md">
        {/* 1. My Books Tab */}
        {activeTab === 'my_books' && (
          <div className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <span className="font-headline text-title-md text-on-surface">
                Books Listed by You ({myBooks.length})
              </span>
              <button
                type="button"
                onClick={onOpenAddBook}
                className="font-label text-label-sm text-primary hover:underline inline-flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[16px]">add_circle</span>
                <span>List another book</span>
              </button>
            </div>

            {myBooks.length === 0 ? (
              <div className="bg-surface-card rounded-xl border border-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[48px] text-on-surface-variant">
                  menu_book
                </span>
                <p className="font-headline text-title-md text-on-surface">No books listed yet</p>
                <p className="font-body text-body-sm text-on-surface-variant max-w-sm">
                  Snap your shelf with AI spine recognition or manually enter a book to join the neighborhood relay.
                </p>
                <button
                  type="button"
                  onClick={onOpenAddBook}
                  className="mt-2 min-h-[40px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover"
                >
                  List My First Book
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
                {myBooks.map((book) => (
                  <article
                    key={book.id}
                    className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md shadow-sm flex flex-col justify-between gap-gutter-md"
                  >
                    <div className="flex items-start gap-gutter-sm">
                      <div className="w-[60px] h-[80px] rounded overflow-hidden bg-surface-container shrink-0">
                        <BookCover
                          src={book.coverUrl}
                          title={book.title}
                          author={book.author}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                        <span className="font-mono text-mono-sm text-primary">
                          {book.passportCode}
                        </span>
                        <h4 className="font-headline text-[15px] text-on-surface truncate">
                          {book.title}
                        </h4>
                        <p className="font-body text-[12px] text-on-surface-variant truncate">
                          {book.author}
                        </p>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary-container text-on-primary-container uppercase">
                            {book.listingType}
                          </span>
                          <span className="text-[11px] text-on-surface-variant">
                            • {book.status.replace('_', ' ')}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-gutter-xs pt-gutter-xs border-t border-outline-variant">
                      <button
                        type="button"
                        onClick={() => onOpenPassport(book.id)}
                        className="flex-1 min-h-[36px] rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high font-label text-[12px] transition-colors"
                      >
                        Passport
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditBook(book)}
                        className="min-h-[36px] px-3 rounded-full bg-primary-container text-on-primary-container hover:opacity-90 font-label text-[12px] transition-colors"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteBook(book.id)}
                        className="min-h-[36px] px-3 rounded-full text-secondary hover:bg-secondary-container font-label text-[12px] transition-colors"
                        title="Delete listing"
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 2. Borrowed Books Tab */}
        {activeTab === 'borrowed' && (
          <div className="flex flex-col gap-gutter-md">
            <span className="font-headline text-title-md text-on-surface">
              Books Borrowed by You
            </span>

            {myBorrowedRequests.length === 0 ? (
              <div className="bg-surface-card rounded-xl border border-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[48px] text-on-surface-variant">
                  auto_stories
                </span>
                <p className="font-headline text-title-md text-on-surface">No books currently borrowed</p>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Browse the catalog or map to request borrowing from neighborhood drop-spots.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                {myBorrowedRequests.map((req) => (
                  <div
                    key={req.id}
                    className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md"
                  >
                    <div className="flex items-start gap-gutter-sm">
                      <div className="w-[48px] h-[64px] rounded overflow-hidden bg-surface-container shrink-0">
                        <BookCover
                          src={req.bookCover}
                          title={req.bookTitle}
                          author={req.bookAuthor}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <h4 className="font-headline text-title-md text-on-surface">{req.bookTitle}</h4>
                        <p className="font-body text-body-sm text-on-surface-variant">
                          Owner: {req.ownerName} • Pickup: {req.pickupLocation}
                        </p>
                        {req.dueDate && (
                          <span className="font-label text-label-sm text-secondary">
                            Due for return: {req.dueDate} • Status: {req.status.toUpperCase()}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-gutter-xs">
                      <button
                        type="button"
                        onClick={() => onTrackRequest(req.bookId, req)}
                        className="inline-flex items-center gap-1 min-h-[38px] px-gutter-md rounded-full bg-secondary text-white font-label text-label-sm hover:opacity-95"
                      >
                        <span className="material-symbols-outlined text-[16px]">route</span>
                        <span>Track Live Path</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPassport(req.bookId)}
                        className="min-h-[38px] px-gutter-md rounded-full bg-surface-container text-on-surface font-label text-label-sm hover:bg-surface-container-high"
                      >
                        Passport
                      </button>
                      {req.status === 'accepted' && (
                        <button
                          type="button"
                          onClick={() => onMarkReturned(req.id)}
                          className="min-h-[38px] px-gutter-md rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-primary-hover"
                        >
                          Return to Drop-Spot
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. Requests & Exchanges Tab */}
        {activeTab === 'exchanges' && (
          <div className="flex flex-col gap-gutter-lg">
            {/* Incoming Requests for My Books */}
            <div className="flex flex-col gap-gutter-sm">
              <span className="font-headline text-title-md text-on-surface">
                Incoming Requests for Your Books ({incomingRequests.length})
              </span>

              {incomingRequests.length === 0 ? (
                <p className="font-body text-body-sm text-on-surface-variant bg-surface-card p-gutter-md rounded-xl border border-outline-variant">
                  No pending requests for your listed books right now.
                </p>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-gutter-md"
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container text-on-primary-container uppercase">
                            {req.type}
                          </span>
                          <span className="font-headline text-[15px] text-on-surface">
                            {req.requesterName} requested &ldquo;{req.bookTitle}&rdquo;
                          </span>
                        </div>
                        {req.offeredBookTitle && (
                          <p className="font-body text-body-sm text-primary">
                            Offered in exchange: <strong>&ldquo;{req.offeredBookTitle}&rdquo;</strong>
                          </p>
                        )}
                        {req.note && (
                          <p className="font-body text-[13px] text-on-surface-variant italic">
                            &ldquo;{req.note}&rdquo;
                          </p>
                        )}
                        <p className="font-label text-[11px] text-on-surface-variant">
                          Location: {req.pickupLocation} • Status: {req.status}
                        </p>
                      </div>

                      {req.status === 'pending' ? (
                        <div className="flex items-center gap-gutter-xs shrink-0">
                          <button
                            type="button"
                            onClick={() => onRejectRequest(req.id)}
                            className="min-h-[38px] px-4 rounded-full bg-surface-container text-on-surface font-label text-label-sm hover:bg-surface-container-high"
                          >
                            Not Available
                          </button>
                          <button
                            type="button"
                            onClick={() => onAcceptRequest(req.id)}
                            className="min-h-[38px] px-5 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-primary-hover shadow-sm"
                          >
                            I’m OK — Approve
                          </button>
                        </div>
                      ) : (
                        <span className="px-3 py-1 rounded-full text-label-sm font-semibold bg-primary-container text-on-primary-container self-start md:self-auto">
                          {req.status === 'accepted' ? 'APPROVED ✓' : req.status.toUpperCase()}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Outgoing Requests Sent by Me */}
            <div className="flex flex-col gap-gutter-sm">
              <span className="font-headline text-title-md text-on-surface">
                Requests You Sent — Availability Prediction &amp; Owner Response ({outgoingRequests.length})
              </span>
              {outgoingRequests.length === 0 ? (
                <p className="font-body text-body-sm text-on-surface-variant bg-surface-card p-gutter-md rounded-xl border border-outline-variant">
                  You have not sent any borrow, exchange, or donation requests yet. Request any book to see live availability predictions and owner approval here.
                </p>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {outgoingRequests.map((req) => {
                    const linkedBook = books.find((b) => b.id === req.bookId);
                    const meta = getOwnerApprovalMeta(req, linkedBook);
                    const { preferredDate, cleanNote } = parsePreferredPickupDate(req.note);
                    return (
                      <div
                        key={req.id}
                        className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm shadow-sm"
                      >
                        <div className="flex flex-col gap-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-label font-semibold ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                            {preferredDate && (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-label bg-surface-container text-on-surface">
                                Target pickup: {preferredDate}
                              </span>
                            )}
                          </div>
                          <p className="font-headline text-[15px] text-on-surface">
                            &ldquo;{req.bookTitle}&rdquo; — Owner: {req.ownerName}
                          </p>
                          <p className="font-body text-[12px] text-on-surface-variant">
                            {meta.predictionText} • Pickup: {req.pickupLocation}
                          </p>
                          {cleanNote && (
                            <p className="font-body text-[12px] text-on-surface-variant italic">
                              Your note: &ldquo;{cleanNote}&rdquo;
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={() => onTrackRequest(req.bookId, req)}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-primary text-on-primary font-label text-[12px] hover:bg-primary-hover"
                          >
                            <span className="material-symbols-outlined text-[14px]">route</span>
                            <span>Track Live</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPassport(req.bookId)}
                            className="text-primary hover:underline font-label text-[12px]"
                          >
                            View Passport
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. Donation History Tab */}
        {activeTab === 'donations' && (
          <div className="flex flex-col gap-gutter-md">
            <span className="font-headline text-title-md text-on-surface">
              Donation History &amp; Free Community Handoffs
            </span>
            {myDonations.length === 0 ? (
              <div className="bg-surface-card rounded-xl border border-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[42px] text-primary">
                  volunteer_activism
                </span>
                <p className="font-headline text-title-md text-on-surface">
                  No book donations recorded yet
                </p>
                <p className="font-body text-body-sm text-on-surface-variant max-w-md">
                  List a book in Donate mode to pass textbooks or novels freely to students and neighbors.
                </p>
                <button
                  type="button"
                  onClick={onOpenAddBook}
                  className="mt-1 min-h-[40px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md"
                >
                  Donate a Book
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
                {myBooks
                  .filter((b) => b.listingType === 'donate')
                  .map((b) => (
                    <div
                      key={b.id}
                      className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md flex items-center justify-between gap-gutter-sm"
                    >
                      <div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary-container text-on-primary-container uppercase">
                          Donated Listing • {b.status}
                        </span>
                        <h4 className="font-headline text-[15px] text-on-surface mt-1">{b.title}</h4>
                        <p className="font-body text-[12px] text-on-surface-variant">
                          Drop-Spot: {b.dropSpot}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenPassport(b.id)}
                        className="text-primary hover:underline font-label text-[12px]"
                      >
                        Passport
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {/* 5. Saved Books Tab */}
        {activeTab === 'saved' && (
          <div className="flex flex-col gap-gutter-md">
            <span className="font-headline text-title-md text-on-surface">
              Saved Bookmarks ({savedBooks.length})
            </span>
            {savedBooks.length === 0 ? (
              <p className="font-body text-body-sm text-on-surface-variant bg-surface-card p-gutter-md rounded-xl border border-outline-variant">
                No saved books yet. Click the heart icon on any book to bookmark it and receive availability alerts.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
                {savedBooks.map((book) => (
                  <article
                    key={book.id}
                    className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md flex items-start gap-gutter-sm"
                  >
                    <div className="w-[54px] h-[72px] rounded overflow-hidden bg-surface-container shrink-0">
                      <BookCover
                        src={book.coverUrl}
                        title={book.title}
                        author={book.author}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-headline text-[15px] text-on-surface truncate">{book.title}</h4>
                      <p className="font-body text-body-sm text-on-surface-variant truncate">{book.author}</p>
                      <button
                        type="button"
                        onClick={() => onOpenPassport(book.id)}
                        className="text-primary hover:underline font-label text-[12px] mt-1 inline-block"
                      >
                        Open QR Passport
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 6. Library Memberships Tab */}
        {activeTab === 'memberships' && (
          <div className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <span className="font-headline text-title-md text-on-surface">
                Your Library &amp; Drop-Spot Memberships ({memberships.length})
              </span>
              <button
                type="button"
                onClick={onOpenLibraries}
                className="font-label text-label-sm text-primary hover:underline"
              >
                Explore Libraries →
              </button>
            </div>
            {memberships.length === 0 ? (
              <div className="bg-surface-card rounded-xl border border-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[42px] text-primary">badge</span>
                <p className="font-headline text-title-md text-on-surface">No memberships joined yet</p>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Join a public library, campus desk, or neighborhood cafe drop-spot for quick crate access.
                </p>
                <button
                  type="button"
                  onClick={onOpenLibraries}
                  className="mt-1 min-h-[40px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md"
                >
                  Browse Drop-Spots
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
                {memberships.map((m) => (
                  <div
                    key={m.dropSpotId}
                    className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md flex items-center justify-between"
                  >
                    <div>
                      <span className="font-mono text-mono-sm text-primary font-bold">
                        {m.memberCode}
                      </span>
                      <h4 className="font-headline text-title-md text-on-surface">
                        {m.spotName}
                      </h4>
                      <p className="font-body text-[12px] text-on-surface-variant">
                        {m.spotAddress} • {m.spotHours}
                      </p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm">
                      Verified
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 7. Notifications Tab */}
        {activeTab === 'notifications' && (
          <div className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <span className="font-headline text-title-md text-on-surface">
                Community Activity &amp; Notifications
              </span>
              <button
                type="button"
                onClick={onMarkAllNotificationsRead}
                className="font-label text-label-sm text-primary hover:underline"
              >
                Mark all as read
              </button>
            </div>

            {notifications.length === 0 ? (
              <p className="font-body text-body-sm text-on-surface-variant bg-surface-card p-gutter-md rounded-xl border border-outline-variant">
                You are all caught up. Real-time alerts for requests, approvals, and saved books appear here.
              </p>
            ) : (
              <div className="flex flex-col gap-gutter-xs">
                {notifications.map((notif) => (
                  <div
                    key={notif.id}
                    onClick={() => onMarkNotificationRead(notif.id)}
                    className={`p-gutter-md rounded-xl border transition-colors cursor-pointer flex items-start justify-between gap-gutter-md ${
                      notif.read
                        ? 'bg-surface border-outline-variant'
                        : 'bg-primary-container/40 border-primary shadow-sm'
                    }`}
                  >
                    <div className="flex items-start gap-gutter-sm">
                      <span className="material-symbols-outlined text-[20px] text-primary shrink-0 mt-0.5">
                        {notif.type === 'exchange'
                          ? 'sync_alt'
                          : notif.type === 'accepted'
                          ? 'check_circle'
                          : notif.type === 'donation'
                          ? 'volunteer_activism'
                          : 'notifications'}
                      </span>
                      <div className="flex flex-col gap-0.5">
                        <h4 className="font-headline text-[15px] font-semibold text-on-surface">
                          {notif.title}
                        </h4>
                        <p className="font-body text-body-sm text-on-surface">{notif.message}</p>
                        <span className="font-label text-[11px] text-on-surface-variant">
                          {notif.timestamp}
                        </span>
                      </div>
                    </div>

                    {!notif.read && (
                      <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 8. My QR Passports Tab */}
        {activeTab === 'passports' && (
          <div className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <span className="font-headline text-title-md text-on-surface">
                Printable QR Book Passports for Your Books
              </span>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 font-label text-label-sm text-primary hover:underline"
              >
                <span className="material-symbols-outlined text-[16px]">print</span>
                <span>Print QR Labels</span>
              </button>
            </div>

            {myBooks.length === 0 ? (
              <p className="font-body text-body-sm text-on-surface-variant bg-surface-card p-gutter-md rounded-xl border border-outline-variant">
                Add a book to automatically generate its printable inside-cover QR Book Passport.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-gutter-md">
                {myBooks.map((book) => (
                  <div
                    key={book.id}
                    onClick={() => onOpenPassport(book.id)}
                    className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md shadow-sm flex flex-col items-center text-center gap-gutter-sm cursor-pointer hover:border-primary transition-colors"
                  >
                    <div className="p-2 bg-surface rounded-lg border border-outline-variant">
                      <QRCodeSVG
                        value={`${typeof window !== 'undefined' ? window.location.origin : ''}/#passport/${book.id}`}
                        size={110}
                        fgColor="#1A1D1A"
                        bgColor="#FAF8F4"
                      />
                    </div>
                    <span className="font-mono text-mono-sm font-bold text-primary">
                      {book.passportCode}
                    </span>
                    <h4 className="font-headline text-[15px] text-on-surface line-clamp-1">
                      {book.title}
                    </h4>
                    <p className="font-body text-[12px] text-on-surface-variant truncate">
                      {book.author}
                    </p>
                    <span className="font-label text-[11px] text-on-surface-variant">
                      {book.journey.length} reader {book.journey.length === 1 ? 'stop' : 'stops'} • Click to view
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 9. Edit Profile & Avatar Tab */}
        {activeTab === 'profile' && (
          <form
            onSubmit={handleProfileSave}
            className="bg-surface-card rounded-2xl border border-outline-variant p-gutter-lg shadow-sm max-w-2xl flex flex-col gap-gutter-md"
          >
            <div>
              <h3 className="font-headline text-title-lg text-on-surface">
                Edit Your BookLoop Profile
              </h3>
              <p className="font-body text-body-sm text-on-surface-variant">
                Keep your display name, academic branch, and avatar up to date. Your email stays private on public listings.
              </p>
            </div>

            {profileError && (
              <div className="rounded-lg bg-secondary-container border border-secondary px-3 py-2 text-on-secondary-container text-body-sm">
                {profileError}
              </div>
            )}
            {profileSavedMsg && (
              <div className="rounded-lg bg-primary-container border border-primary px-3 py-2 text-on-primary-container text-body-sm">
                {profileSavedMsg}
              </div>
            )}

            <div className="flex items-center gap-gutter-md">
              <div className="w-16 h-16 rounded-full overflow-hidden bg-primary-container border-2 border-primary flex items-center justify-center shrink-0">
                {profileAvatar ? (
                  <img
                    src={profileAvatar}
                    alt="Profile preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-headline text-title-lg text-primary">{initials}</span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-label text-label-sm text-on-surface">
                  Profile Picture
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarUpload}
                  className="font-body text-body-sm text-on-surface-variant file:mr-2 file:py-1 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-primary-container file:text-on-primary-container"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <div>
                <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
                />
              </div>
              <div>
                <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                  College / Neighborhood
                </label>
                <input
                  type="text"
                  value={profileCollege}
                  onChange={(e) => setProfileCollege(e.target.value)}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
                />
              </div>
              <div>
                <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                  University
                </label>
                <select
                  value={profileUniversity}
                  onChange={(e) => setProfileUniversity(e.target.value)}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
                >
                  <option value="VTU">VTU</option>
                  <option value="Autonomous">Autonomous</option>
                  <option value="Bangalore University">Bangalore University</option>
                  <option value="General">General Reader</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                    Branch
                  </label>
                  <select
                    value={profileBranch}
                    onChange={(e) => setProfileBranch(e.target.value as EngineeringBranch)}
                    className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
                  >
                    {BRANCH_OPTIONS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                    Semester
                  </label>
                  <select
                    value={profileSemester}
                    onChange={(e) => setProfileSemester(Number(e.target.value))}
                    className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                      <option key={s} value={s}>
                        Sem {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover disabled:opacity-60"
              >
                {savingProfile ? 'Saving Profile...' : 'Save Profile Changes'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
