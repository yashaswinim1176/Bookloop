import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  AppRoute,
  Book,
  BorrowOrExchangeRequest,
  DashboardTab,
  DigitalResource,
  DropSpot,
  EngineeringBranch,
  LibraryMembership,
  NotificationItem,
  UserProfile,
} from './types';
import { DROP_SPOTS, INITIAL_BOOKS } from './data/seedData';
import { auth, clearGmailAccessToken } from './lib/firebase';
import { apiFetch, getMemorySessionToken, setMemorySessionToken } from './lib/api';
import {
  computeNextImpactScore,
  deleteFirestoreBook,
  ensureFirestoreUser,
  fetchFirestoreBookById,
  incrementFirestoreUserImpact,
  loadLocalUserCache,
  markFirestoreNotificationRead,
  saveFirestoreBook,
  saveFirestoreDropSpot,
  saveFirestoreNotification,
  saveFirestoreRequest,
  saveFirestoreUserMemberships,
  saveFirestoreUserProfile,
  saveFirestoreUserSavedBooks,
  subscribeFirestoreBooks,
  subscribeFirestoreDropSpots,
  subscribeFirestoreNotifications,
  subscribeFirestoreRequests,
  subscribeFirestoreUser,
  updateFirestoreRequest,
} from './lib/firestoreStore';
import { CatalogView } from './components/CatalogView';
import { SnapToShelfView } from './components/SnapToShelfView';
import { BookPassportView } from './components/BookPassportView';
import { GoogleMapsDiscoveryView } from './components/GoogleMapsDiscoveryView';
import { EngineeringLibraryView } from './components/EngineeringLibraryView';
import { DropSpotsDirectoryView } from './components/DropSpotsDirectoryView';
import { UserDashboardView } from './components/UserDashboardView';
import { ReserveModal } from './components/ReserveModal';
import { DigitalReaderModal } from './components/DigitalReaderModal';
import { BorrowOrExchangeModal } from './components/BorrowOrExchangeModal';
import { AddOrEditBookModal } from './components/AddOrEditBookModal';
import { AuthModal } from './components/AuthModal';
import { LiveBorrowTrackerModal } from './components/LiveBorrowTrackerModal';
import { GmailSummaryModal } from './components/GmailSummaryModal';
import { ScrollFrameBackground } from './components/ScrollFrameBackground';

function parseHashRoute(): AppRoute {
  const hash = window.location.hash;
  if (hash === '#snap') return { view: 'snap' };
  if (hash === '#map') return { view: 'map' };
  if (hash === '#academic') return { view: 'academic' };
  if (hash === '#libraries') return { view: 'libraries' };
  if (hash.startsWith('#dashboard')) {
    const parts = hash.split('/');
    const tab = (parts[1] as DashboardTab) || 'my_books';
    return { view: 'dashboard', tab };
  }
  if (hash.startsWith('#passport/')) {
    const bookId = decodeURIComponent(hash.replace('#passport/', '').trim());
    if (bookId) return { view: 'passport', bookId };
  }
  const params = new URLSearchParams(window.location.search);
  const qPassport = params.get('passport');
  if (qPassport) return { view: 'passport', bookId: qPassport.trim() };
  return { view: 'catalog' };
}

export default function App() {
  // Real authenticated user (null when browsing as guest)
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<LibraryMembership[]>([]);
  const [books, setBooks] = useState<Book[]>(INITIAL_BOOKS);
  const [dropSpots, setDropSpots] = useState<DropSpot[]>(DROP_SPOTS);
  const [requests, setRequests] = useState<BorrowOrExchangeRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute());
  const [catalogSpotFilter, setCatalogSpotFilter] = useState<string | null>(null);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);

  // Modals state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [reservedModalBook, setReservedModalBook] = useState<Book | null>(null);
  const [activeDigitalResource, setActiveDigitalResource] = useState<DigitalResource | null>(null);
  const [borrowOrExchangeTargetBook, setBorrowOrExchangeTargetBook] = useState<Book | null>(null);
  const [showAddBookModal, setShowAddBookModal] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [addBookInitialAcademic, setAddBookInitialAcademic] = useState(false);
  const [liveTrackerState, setLiveTrackerState] = useState<{
    book: Book;
    request?: BorrowOrExchangeRequest | null;
  } | null>(null);
  const [gmailModalOpen, setGmailModalOpen] = useState(false);

  // Status banners & toasts
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [liveActivityText, setLiveActivityText] = useState<string>(
    "Meera just dropped 'The Palace of Illusions' at Banyan Brew Cafe • 180m away • 4 mins ago"
  );
  const [liveActivityBookId, setLiveActivityBookId] = useState<string>('rs-408');

  const currentUserRef = useRef<UserProfile | null>(null);
  currentUserRef.current = currentUser;

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  }, []);

  // Load public catalog + drop-spots from Cloud SQL PostgreSQL backend
  const loadPublicCatalog = useCallback(async () => {
    try {
      const [booksRes, spotsRes] = await Promise.all([
        apiFetch<{ books: Book[] }>('/api/books').catch(() => null),
        apiFetch<{ dropSpots: DropSpot[] }>('/api/drop-spots').catch(() => null),
      ]);
      if (booksRes && Array.isArray(booksRes.books) && booksRes.books.length > 0) {
        setBooks(booksRes.books);
      }
      if (spotsRes && Array.isArray(spotsRes.dropSpots) && spotsRes.dropSpots.length > 0) {
        setDropSpots(spotsRes.dropSpots);
      }
    } catch (err) {
      console.warn('Catalog load failed:', err);
    }
  }, []);

  // Load private user requests, notifications & saved bookmarks once authenticated
  const loadUserWorkspace = useCallback(async () => {
    try {
      const [booksRes, reqsRes, notifsRes, meRes] = await Promise.all([
        apiFetch<{ books: Book[] }>('/api/books').catch(() => null),
        apiFetch<{ requests: BorrowOrExchangeRequest[] }>('/api/requests').catch(() => null),
        apiFetch<{ notifications: NotificationItem[] }>('/api/notifications').catch(() => null),
        apiFetch<{ user: UserProfile; memberships: LibraryMembership[] }>('/api/auth/me').catch(
          () => null
        ),
      ]);
      if (booksRes && Array.isArray(booksRes.books)) setBooks(booksRes.books);
      if (reqsRes && Array.isArray(reqsRes.requests)) setRequests(reqsRes.requests);
      if (notifsRes && Array.isArray(notifsRes.notifications)) {
        setNotifications(notifsRes.notifications);
      }
      if (meRes?.user) {
        setCurrentUser(meRes.user);
        setMemberships(meRes.memberships || []);
      }
    } catch (err) {
      console.warn('Workspace sync failed:', err);
    }
  }, []);

  const [savedBookIds, setSavedBookIds] = useState<string[]>([]);

  useEffect(() => {
    loadPublicCatalog();
  }, [loadPublicCatalog]);

  // Real-time Firebase Firestore subscriptions for books & drop-spots (works on localhost and Vercel)
  useEffect(() => {
    const unsubBooks = subscribeFirestoreBooks((fsBooks) => {
      if (fsBooks.length === 0) return;
      setBooks((prev) => {
        const mergedMap = new Map<string, Book>();
        INITIAL_BOOKS.forEach((b) => mergedMap.set(b.id, b));
        prev.forEach((b) => mergedMap.set(b.id, b));
        fsBooks.forEach((b) => {
          const prevEntry = mergedMap.get(b.id);
          mergedMap.set(b.id, { ...b, isSaved: prevEntry?.isSaved || savedBookIds.includes(b.id) });
        });
        return Array.from(mergedMap.values());
      });
    });

    const unsubSpots = subscribeFirestoreDropSpots((fsSpots) => {
      if (fsSpots.length === 0) return;
      setDropSpots(() => {
        const map = new Map<string, DropSpot>();
        DROP_SPOTS.forEach((s) => map.set(s.id, s));
        fsSpots.forEach((s) => map.set(s.id, s));
        return Array.from(map.values());
      });
    });

    return () => {
      unsubBooks();
      unsubSpots();
    };
  }, [savedBookIds]);

  // Real-time Firestore subscriptions for signed-in user's profile, requests, and notifications
  useEffect(() => {
    if (!currentUser?.id) return;
    const uid = currentUser.id;

    const unsubUser = subscribeFirestoreUser(uid, ({ profile, savedBookIds: nextSaved, memberships: nextMems }) => {
      setSavedBookIds(nextSaved);
      if (nextMems.length > 0) setMemberships(nextMems);
      setCurrentUser((prev) =>
        prev && prev.id === uid
          ? {
              ...prev,
              ...profile,
              id: uid,
              impactScore: profile.impactScore || prev.impactScore,
            }
          : prev
      );
      setBooks((prev) => prev.map((b) => ({ ...b, isSaved: nextSaved.includes(b.id) })));
    });

    const unsubReqs = subscribeFirestoreRequests((allReqs) => {
      const relevant = allReqs.filter((r) => r.requesterId === uid || r.ownerId === uid);
      if (relevant.length > 0) {
        setRequests((prev) => {
          const map = new Map<string, BorrowOrExchangeRequest>();
          prev.forEach((r) => map.set(r.id, r));
          relevant.forEach((r) => map.set(r.id, r));
          return Array.from(map.values()).sort((a, b) =>
            (b.createdAt || '').localeCompare(a.createdAt || '')
          );
        });
      }
    });

    const unsubNotifs = subscribeFirestoreNotifications(uid, (fsNotifs) => {
      if (fsNotifs.length > 0) {
        setNotifications((prev) => {
          const map = new Map<string, NotificationItem>();
          prev.forEach((n) => map.set(n.id, n));
          fsNotifs.forEach((n) => map.set(n.id, n));
          return Array.from(map.values()).sort((a, b) =>
            (b.timestamp || '').localeCompare(a.timestamp || '')
          );
        });
      }
    });

    return () => {
      unsubUser();
      unsubReqs();
      unsubNotifs();
    };
  }, [currentUser?.id]);

  // Cold QR scan lookup: if phone opens #passport/<bookId> directly, fetch from Firestore if not yet in state
  useEffect(() => {
    if (route.view !== 'passport') return;
    const exists = books.some((b) => b.id === route.bookId);
    if (exists) return;
    fetchFirestoreBookById(route.bookId).then((found) => {
      if (found) {
        setBooks((prev) => (prev.some((b) => b.id === found.id) ? prev : [found, ...prev]));
      }
    });
  }, [route, books]);

  // Listen to Firebase Auth state changes (Google Sign-In persistence)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        const baseUser: UserProfile = {
          id: fbUser.uid,
          name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Google Reader',
          email: fbUser.email || '',
          avatarUrl: fbUser.photoURL || '',
          college: 'VTU Engineering Hub',
          university: 'VTU',
          branch: 'AIML',
          semester: 2,
          role: 'reader',
          impactScore: {
            booksShared: 0,
            booksRead: 0,
            treesSaved: 0,
            studyHours: 0,
          },
        };
        const cached = loadLocalUserCache(fbUser.uid);
        const instantUser: UserProfile = cached
          ? { ...baseUser, ...cached, id: fbUser.uid }
          : baseUser;
        setCurrentUser(instantUser);
        void ensureFirestoreUser(baseUser).then((synced) => setCurrentUser(synced));
        // Optional Express sync when running locally
        apiFetch<{ user: UserProfile; memberships: LibraryMembership[] }>('/api/auth/firebase-sync', {
          method: 'POST',
        })
          .then((data) => {
            if (data?.memberships) setMemberships(data.memberships);
          })
          .catch(() => {});
      } else if (!getMemorySessionToken()) {
        clearGmailAccessToken();
        setCurrentUser(null);
        setRequests([]);
        setNotifications([]);
        setMemberships([]);
      }
    });
    return () => unsubscribe();
  }, []);

  // Real-time WebSocket subscription (/ws) with automatic reconnect
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let active = true;

    const connect = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        return;
      }

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as { type?: string; event?: string; payload?: any };
          const eventType = msg.type || msg.event || '';
          const p = msg.payload || {};

          if (eventType === 'book:created' && p.book) {
            setBooks((prev) =>
              prev.some((b) => b.id === p.book.id) ? prev : [p.book, ...prev]
            );
          } else if (eventType === 'book:updated' && p.book) {
            setBooks((prev) =>
              prev.map((b) =>
                b.id === p.book.id ? { ...p.book, isSaved: b.isSaved } : b
              )
            );
          } else if (eventType === 'book:deleted' && p.bookId) {
            setBooks((prev) => prev.filter((b) => b.id !== p.bookId));
          } else if (eventType === 'dropspot:created' && Array.isArray(p.dropSpots)) {
            setDropSpots(p.dropSpots);
          } else if (eventType === 'activity:feed' && p.text) {
            setLiveActivityText(p.text);
            if (p.bookId) setLiveActivityBookId(p.bookId);
          } else if (eventType === 'user:stats_updated' && p.user) {
            const uid = currentUserRef.current?.id;
            if (uid && p.user.id === uid) {
              setCurrentUser(p.user);
            }
          } else if (eventType === 'request:created' && p.request) {
            const uid = currentUserRef.current?.id;
            if (uid && (p.request.ownerId === uid || p.request.requesterId === uid)) {
              setRequests((prev) =>
                prev.some((r) => r.id === p.request.id) ? prev : [p.request, ...prev]
              );
            }
          } else if (eventType === 'request:updated' && p.request) {
            const uid = currentUserRef.current?.id;
            if (uid && (p.request.ownerId === uid || p.request.requesterId === uid)) {
              setRequests((prev) =>
                prev.map((r) => (r.id === p.request.id ? { ...r, ...p.request } : r))
              );
            }
          } else if (eventType === 'notification:created' && p.notification) {
            const uid = currentUserRef.current?.id;
            if (uid && p.notification.userId === uid) {
              setNotifications((prev) =>
                prev.some((n) => n.id === p.notification.id)
                  ? prev
                  : [p.notification, ...prev]
              );
            }
          }
        } catch {
          // ignore non-JSON frames
        }
      };

      ws.onclose = () => {
        if (active) {
          reconnectTimer = window.setTimeout(connect, 3500);
        }
      };
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, []);

  // Sync browser back/forward navigation with hash
  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Listen for Google Maps quota exceeded event from main.tsx
  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  // Prompt for Location and Camera permissions whenever the website opens or reloads
  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserLocation({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          });
        },
        () => {
          // User declined or geolocation unavailable; manual city search remains available
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    }

    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: 'environment' } })
        .then((stream) => {
          // Immediately release hardware until user opens Snap-to-Shelf live camera
          stream.getTracks().forEach((track) => track.stop());
        })
        .catch(() => {
          // Camera permission declined or no camera attached; photo upload remains available
        });
    }
  }, []);

  const navigate = (next: AppRoute) => {
    setRoute(next);
    if (next.view === 'snap') window.location.hash = 'snap';
    else if (next.view === 'map') window.location.hash = 'map';
    else if (next.view === 'academic') window.location.hash = 'academic';
    else if (next.view === 'libraries') window.location.hash = 'libraries';
    else if (next.view === 'dashboard') {
      window.location.hash = next.tab ? `dashboard/${next.tab}` : 'dashboard';
    } else if (next.view === 'passport') window.location.hash = `passport/${next.bookId}`;
    else window.location.hash = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Require sign-in helper for protected mutations
  const requireSignedIn = (actionHint?: string): boolean => {
    if (currentUser) return true;
    if (actionHint) showToast(actionHint);
    setAuthModalOpen(true);
    return false;
  };

  const handleAuthenticated = (user: UserProfile, userMemberships: LibraryMembership[]) => {
    setCurrentUser(user);
    setMemberships(userMemberships);
    showToast(`Welcome back, ${user.name.split(' ')[0]}!`);
    loadUserWorkspace();
  };

  const handleLogout = async () => {
    setMemorySessionToken(null);
    clearGmailAccessToken();
    try {
      await signOut(auth);
    } catch {
      // ignore if email/password session
    }
    setCurrentUser(null);
    setRequests([]);
    setNotifications([]);
    setMemberships([]);
    showToast('You have been signed out.');
    navigate({ view: 'catalog' });
  };

  const handleUpdateProfile = async (patch: {
    name: string;
    college: string;
    university: string;
    branch: EngineeringBranch;
    semester: number;
    avatarUrl?: string;
  }) => {
    if (!currentUser) return;
    const nextUser: UserProfile = {
      ...currentUser,
      name: patch.name || currentUser.name,
      college: patch.college || currentUser.college,
      university: patch.university || currentUser.university,
      branch: patch.branch || currentUser.branch,
      semester: patch.semester || currentUser.semester,
      ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
    };
    setCurrentUser(nextUser);
    void saveFirestoreUserProfile(currentUser.id, {
      name: nextUser.name,
      college: nextUser.college,
      university: nextUser.university,
      branch: nextUser.branch,
      semester: nextUser.semester,
      avatarUrl: nextUser.avatarUrl,
    });
    apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }).catch(() => {});
    showToast('Profile saved!');
  };

  // Location permission request handler
  const handleRequestLocationPermission = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation is not supported by your browser. Search any locality manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        showToast('Location updated from your device GPS.');
      },
      () => {
        showToast('Location permission declined. Search any address or neighborhood manually.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // Atomic 24-hour shelf hold + launch live Zomato/Swiggy pickup tracker
  const handleReserveBook = async (book: Book) => {
    if (!requireSignedIn('Please sign in to place a 24-hour hold and track pickup live.')) return;
    const nowIso = new Date().toISOString();
    const nextStopNum = (book.journey?.length || 0) + 1;
    const updatedBook: Book = {
      ...book,
      status: 'reserved',
      journey: [
        ...(book.journey || []).map((j) => ({ ...j, isCurrent: false })),
        {
          id: `stop-${Date.now()}-res`,
          stopNumber: nextStopNum,
          dateLabel: 'TODAY',
          location: book.dropSpot,
          readerName: currentUser!.name,
          statusLabel: 'Held for Pickup (24h)',
          note: `24-hour shelf hold placed by ${currentUser!.name}.`,
          isCurrent: true,
        },
      ],
    };

    const reqItem: BorrowOrExchangeRequest = {
      id: `req-${Date.now()}`,
      bookId: book.id,
      bookTitle: book.title,
      bookAuthor: book.author,
      bookCover: book.coverUrl,
      type: book.listingType,
      requesterId: currentUser!.id,
      requesterName: currentUser!.name,
      requesterEmail: currentUser!.email,
      ownerId: book.ownerId,
      ownerName: book.ownerName,
      status: 'accepted',
      pickupLocation: book.dropSpot,
      note: '24-hour hold placed for pickup.',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const notif: NotificationItem = {
      id: `notif-${Date.now()}`,
      userId: currentUser!.id,
      title: `Reserved "${book.title}"`,
      message: `Held for 24h at ${book.dropSpot}. Pick up anytime during opening hours.`,
      type: 'accepted',
      bookId: book.id,
      requestId: reqItem.id,
      read: false,
      timestamp: nowIso,
    };

    setBooks((prev) => prev.map((b) => (b.id === book.id ? { ...updatedBook, isSaved: b.isSaved } : b)));
    setRequests((prev) => [reqItem, ...prev]);
    setNotifications((prev) => [notif, ...prev]);
    setLiveTrackerState({ book: updatedBook, request: reqItem });

    const nextScore = computeNextImpactScore(currentUser!.impactScore, { booksReadDelta: 1 });
    setCurrentUser((prev) => (prev ? { ...prev, impactScore: nextScore } : prev));

    void incrementFirestoreUserImpact(currentUser!.id, currentUser!.impactScore, {
      booksReadDelta: 1,
    });
    void saveFirestoreBook(updatedBook);
    void saveFirestoreRequest(reqItem);
    void saveFirestoreNotification(notif);
    apiFetch(`/api/books/${book.id}/reserve`, { method: 'POST' }).catch(() => {});
  };

  // Mark any book as read in real time (Firestore + optional Express)
  const handleMarkBookRead = async (book: Book) => {
    if (!requireSignedIn('Please sign in to log your completed books.')) return;
    const nextScore = computeNextImpactScore(currentUser!.impactScore, { booksReadDelta: 1 });
    setCurrentUser((prev) => (prev ? { ...prev, impactScore: nextScore } : prev));
    void incrementFirestoreUserImpact(currentUser!.id, currentUser!.impactScore, {
      booksReadDelta: 1,
    });
    apiFetch(`/api/books/${book.id}/mark-read`, { method: 'POST' }).catch(() => {});
    showToast(`Logged '${book.title}' as read! Live count updated.`);
  };

  // Publish books via Snap-to-Shelf (updates Firestore + user's booksShared count)
  const handlePublishBooks = async (published: Book[], dropSpot: string) => {
    if (!requireSignedIn('Please sign in to publish scanned books to BookLoop.')) return;
    const ownedBooks: Book[] = published.map((b) => ({
      ...b,
      ownerId: currentUser!.id,
      ownerName: currentUser!.name,
    }));

    setBooks((prev) => {
      const existingIds = new Set(prev.map((x) => x.id));
      return [...ownedBooks.filter((x) => !existingIds.has(x.id)), ...prev];
    });

    const nextScore = computeNextImpactScore(currentUser!.impactScore, {
      booksSharedDelta: ownedBooks.length,
    });
    setCurrentUser((prev) => (prev ? { ...prev, impactScore: nextScore } : prev));

    const notif: NotificationItem = {
      id: `notif-pub-${Date.now()}`,
      userId: currentUser!.id,
      title: `Published ${ownedBooks.length} ${ownedBooks.length === 1 ? 'book' : 'books'}`,
      message: `Listed at ${dropSpot}. Print or scan the QR Passport before dropping off.`,
      type: 'general',
      bookId: ownedBooks[0]?.id,
      read: false,
      timestamp: new Date().toISOString(),
    };
    setNotifications((prev) => [notif, ...prev]);

    void incrementFirestoreUserImpact(currentUser!.id, currentUser!.impactScore, {
      booksSharedDelta: ownedBooks.length,
    });
    ownedBooks.forEach((b) => void saveFirestoreBook(b));
    void saveFirestoreNotification(notif);
    for (const b of ownedBooks) {
      apiFetch('/api/books', { method: 'POST', body: JSON.stringify(b) }).catch(() => {});
    }

    showToast(
      `Published ${ownedBooks.length} ${ownedBooks.length === 1 ? 'book' : 'books'} at ${dropSpot}!`
    );
  };

  // Add or Edit book manually (updates Firestore + user's booksShared count)
  const handleSaveBook = async (bookPayload: Book, isEdit: boolean) => {
    if (!requireSignedIn('Please sign in to list or edit books.')) return;
    const preparedBook: Book = isEdit
      ? bookPayload
      : {
          ...bookPayload,
          ownerId: currentUser!.id,
          ownerName: currentUser!.name,
        };

    if (isEdit) {
      setBooks((prev) =>
        prev.map((b) => (b.id === preparedBook.id ? { ...preparedBook, isSaved: b.isSaved } : b))
      );
      showToast(`Updated '${preparedBook.title}'.`);
    } else {
      setBooks((prev) =>
        prev.some((x) => x.id === preparedBook.id) ? prev : [preparedBook, ...prev]
      );
      const nextScore = computeNextImpactScore(currentUser!.impactScore, { booksSharedDelta: 1 });
      setCurrentUser((prev) => (prev ? { ...prev, impactScore: nextScore } : prev));
      void incrementFirestoreUserImpact(currentUser!.id, currentUser!.impactScore, {
        booksSharedDelta: 1,
      });
      showToast(`'${preparedBook.title}' is now live on BookLoop!`);
    }

    setShowAddBookModal(false);
    setEditingBook(null);

    void saveFirestoreBook(preparedBook);
    apiFetch(isEdit ? `/api/books/${preparedBook.id}` : '/api/books', {
      method: isEdit ? 'PUT' : 'POST',
      body: JSON.stringify(preparedBook),
    }).catch(() => {});
  };

  // Delete book listing
  const handleDeleteBook = async (bookId: string) => {
    if (!requireSignedIn('Please sign in to remove listings.')) return;
    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    void deleteFirestoreBook(bookId);
    apiFetch(`/api/books/${bookId}`, { method: 'DELETE' }).catch(() => {});
    showToast('Book listing removed.');
  };

  // Toggle saved / favorite book
  const handleToggleSaveBook = async (bookId: string) => {
    if (!requireSignedIn('Sign in to bookmark books and get availability alerts.')) return;
    const currentlySaved = savedBookIds.includes(bookId);
    const nextSaved = currentlySaved
      ? savedBookIds.filter((id) => id !== bookId)
      : [...savedBookIds, bookId];

    setSavedBookIds(nextSaved);
    setBooks((prev) => prev.map((b) => (b.id === bookId ? { ...b, isSaved: !currentlySaved } : b)));
    void saveFirestoreUserSavedBooks(currentUser!.id, nextSaved);
    apiFetch(`/api/books/${bookId}/save`, { method: 'POST' }).catch(() => {});
    showToast(!currentlySaved ? 'Saved to your bookmarks.' : 'Removed from bookmarks.');
  };

  // QR Passport Checkout (works instantly when scanned on phone or desktop!)
  const handleCheckout = async (bookId: string): Promise<boolean> => {
    if (!requireSignedIn('Please sign in to check out a book via its QR Passport.')) return false;
    const target = books.find((b) => b.id === bookId);
    if (!target) return false;

    const updatedBook: Book = {
      ...target,
      status: 'checked_out',
      journey: [
        ...(target.journey || []).map((j) => ({ ...j, isCurrent: false })),
        {
          id: `stop-${Date.now()}-chk`,
          stopNumber: (target.journey?.length || 0) + 1,
          dateLabel: 'TODAY',
          location: target.dropSpot,
          readerName: currentUser!.name,
          statusLabel: 'Checked Out via QR',
          note: `Checked out in person via QR Book Passport by ${currentUser!.name}.`,
          isCurrent: true,
        },
      ],
    };

    setBooks((prev) =>
      prev.map((b) => (b.id === bookId ? { ...updatedBook, isSaved: b.isSaved } : b))
    );
    const nextScore = computeNextImpactScore(currentUser!.impactScore, { booksReadDelta: 1 });
    setCurrentUser((prev) => (prev ? { ...prev, impactScore: nextScore } : prev));

    void incrementFirestoreUserImpact(currentUser!.id, currentUser!.impactScore, {
      booksReadDelta: 1,
    });
    void saveFirestoreBook(updatedBook);
    apiFetch(`/api/books/${bookId}/checkout`, { method: 'POST' }).catch(() => {});
    showToast(`Checked out '${updatedBook.title}'! Drop it at any crate when finished.`);
    return true;
  };

  // Drop book at a crate
  const handleDropAtCrate = async (bookId: string, dropSpot: string): Promise<boolean> => {
    if (!requireSignedIn('Please sign in to register a crate drop-off.')) return false;
    const target = books.find((b) => b.id === bookId);
    if (!target) return false;

    const chosenSpot = dropSpots.find((s) => s.name === dropSpot);
    const updatedBook: Book = {
      ...target,
      status: 'available',
      dropSpot,
      distanceMeters: chosenSpot?.distanceMeters ?? target.distanceMeters,
      distanceTraveledKm: Number(((target.distanceTraveledKm || 0) + 1.4).toFixed(1)),
      location: chosenSpot
        ? {
            name: chosenSpot.name,
            address: chosenSpot.address,
            lat: chosenSpot.lat,
            lng: chosenSpot.lng,
            dropSpotId: chosenSpot.id,
          }
        : { ...target.location, name: dropSpot },
      journey: [
        ...(target.journey || []).map((j) => ({ ...j, isCurrent: false })),
        {
          id: `stop-${Date.now()}-drop`,
          stopNumber: (target.journey?.length || 0) + 1,
          dateLabel: 'TODAY',
          location: dropSpot,
          readerName: currentUser!.name,
          statusLabel: 'Waiting Here',
          note: `Dropped off at ${dropSpot} by ${currentUser!.name}.`,
          isCurrent: true,
        },
      ],
    };

    setBooks((prev) =>
      prev.map((b) => (b.id === bookId ? { ...updatedBook, isSaved: b.isSaved } : b))
    );
    void saveFirestoreBook(updatedBook);
    apiFetch(`/api/books/${bookId}/drop`, {
      method: 'POST',
      body: JSON.stringify({ dropSpot }),
    }).catch(() => {});
    showToast(`Deposited at ${dropSpot}. Journey stop recorded!`);
    return true;
  };

  // Post digital margin note
  const handleAddMarginNote = async (
    bookId: string,
    noteText: string,
    consentedPublic = true
  ) => {
    if (!requireSignedIn('Sign in to leave a digital margin note inside this book passport.')) {
      return;
    }
    const target = books.find((b) => b.id === bookId);
    if (!target) return;

    const authorLabel = consentedPublic ? currentUser!.name.split(' ')[0] : 'Neighbor';
    const updatedBook: Book = {
      ...target,
      journey: [
        ...(target.journey || []).map((j) => ({ ...j, isCurrent: false })),
        {
          id: `stop-${Date.now()}-note`,
          stopNumber: (target.journey?.length || 0) + 1,
          dateLabel: 'TODAY',
          location: target.dropSpot,
          readerName: authorLabel,
          statusLabel: 'Margin Note',
          note: noteText,
          isCurrent: true,
        },
      ],
    };

    setBooks((prev) =>
      prev.map((b) => (b.id === bookId ? { ...updatedBook, isSaved: b.isSaved } : b))
    );
    void saveFirestoreBook(updatedBook);
    apiFetch(`/api/books/${bookId}/margin-note`, {
      method: 'POST',
      body: JSON.stringify({ note: noteText, consentedPublic }),
    }).catch(() => {});
    showToast('Your margin note was stamped into this book’s QR Passport!');
  };

  // Open Borrow / Exchange / Donate modal
  const handleOpenRequestModal = (book: Book) => {
    if (!requireSignedIn('Sign in to borrow, exchange, or claim community books.')) return;
    if (currentUser && book.ownerId === currentUser.id) {
      showToast('This is your own listed book.');
      return;
    }
    setBorrowOrExchangeTargetBook(book);
  };

  // Submit Borrow / Exchange / Donation request -> instant state + background Firestore sync
  const handleSubmitBorrowOrExchangeRequest = async (payload: {
    bookId: string;
    offeredBookId?: string;
    preferredDate?: string;
    note?: string;
  }) => {
    const targetBook =
      books.find((b) => b.id === payload.bookId) || borrowOrExchangeTargetBook;
    if (!targetBook || !currentUser) return;

    const offeredBook = payload.offeredBookId
      ? books.find((b) => b.id === payload.offeredBookId)
      : undefined;

    const nowIso = new Date().toISOString();
    const newReq: BorrowOrExchangeRequest = {
      id: `req-${Date.now()}`,
      bookId: targetBook.id,
      bookTitle: targetBook.title,
      bookAuthor: targetBook.author,
      bookCover: targetBook.coverUrl,
      type: targetBook.listingType,
      requesterId: currentUser.id,
      requesterName: currentUser.name,
      requesterEmail: currentUser.email,
      ownerId: targetBook.ownerId,
      ownerName: targetBook.ownerName,
      status: targetBook.listingType === 'exchange' ? 'accepted' : 'pending',
      offeredBookId: offeredBook?.id,
      offeredBookTitle: offeredBook?.title,
      offeredBookCover: offeredBook?.coverUrl,
      pickupLocation: targetBook.dropSpot,
      dueDate: payload.preferredDate,
      note: payload.note,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextStatus: Book['status'] =
      targetBook.listingType === 'exchange'
        ? 'exchanged'
        : targetBook.listingType === 'donate'
        ? 'donated'
        : 'requested';

    const updatedBook: Book = {
      ...targetBook,
      status: nextStatus,
      journey: [
        ...(targetBook.journey || []).map((j) => ({ ...j, isCurrent: false })),
        {
          id: `stop-${Date.now()}-req`,
          stopNumber: (targetBook.journey?.length || 0) + 1,
          dateLabel: 'TODAY',
          location: targetBook.dropSpot,
          readerName: currentUser.name,
          statusLabel:
            targetBook.listingType === 'exchange'
              ? 'Exchanged'
              : targetBook.listingType === 'donate'
              ? 'Claimed Free'
              : 'Borrow Requested',
          note:
            offeredBook
              ? `Exchanged with "${offeredBook.title}" by ${currentUser.name}.`
              : payload.note || `Requested by ${currentUser.name}.`,
          isCurrent: true,
        },
      ],
    };

    const notif: NotificationItem = {
      id: `notif-req-${Date.now()}`,
      userId: currentUser.id,
      title: `${targetBook.listingType === 'exchange' ? 'Exchanged' : 'Requested'} "${targetBook.title}"`,
      message: `Ready for pickup at ${targetBook.dropSpot}.`,
      type:
        targetBook.listingType === 'exchange'
          ? 'exchange'
          : targetBook.listingType === 'donate'
          ? 'donation'
          : 'request',
      bookId: targetBook.id,
      requestId: newReq.id,
      read: false,
      timestamp: nowIso,
    };

    setRequests((prev) => [newReq, ...prev]);
    setBooks((prev) =>
      prev.map((b) => (b.id === updatedBook.id ? { ...updatedBook, isSaved: b.isSaved } : b))
    );
    setNotifications((prev) => [notif, ...prev]);

    const deltas = {
      booksReadDelta: 1,
      booksSharedDelta: targetBook.listingType === 'exchange' && offeredBook ? 1 : 0,
    };
    const nextScore = computeNextImpactScore(currentUser.impactScore, deltas);
    setCurrentUser((prev) => (prev ? { ...prev, impactScore: nextScore } : prev));

    void incrementFirestoreUserImpact(currentUser.id, currentUser.impactScore, deltas);
    void saveFirestoreRequest(newReq);
    void saveFirestoreBook(updatedBook);
    void saveFirestoreNotification(notif);
    apiFetch('/api/requests', { method: 'POST', body: JSON.stringify(payload) }).catch(() => {});

    showToast(
      targetBook.listingType === 'exchange'
        ? `Exchange confirmed! Drop "${offeredBook?.title || 'your book'}" & pick up at ${targetBook.dropSpot}.`
        : `Borrow request live! Tracking path to ${targetBook.dropSpot}...`
    );
    setLiveTrackerState({ book: updatedBook, request: newReq });
  };

  // Accept request
  const handleAcceptRequest = async (requestId: string) => {
    const req = requests.find((r) => r.id === requestId);
    setRequests((prev) =>
      prev.map((r) => (r.id === requestId ? { ...r, status: 'accepted' } : r))
    );
    void updateFirestoreRequest(requestId, { status: 'accepted' });

    if (req) {
      const targetBook = books.find((b) => b.id === req.bookId);
      if (targetBook) {
        const updatedBook: Book = { ...targetBook, status: 'borrowed' };
        setBooks((prev) =>
          prev.map((b) => (b.id === updatedBook.id ? { ...updatedBook, isSaved: b.isSaved } : b))
        );
        void saveFirestoreBook(updatedBook);
      }
    }
    apiFetch(`/api/requests/${requestId}/respond`, {
      method: 'PUT',
      body: JSON.stringify({ action: 'accept' }),
    }).catch(() => {});
    showToast('Request approved! Confirmation sent to both parties.');
  };

  // Reject request
  const handleRejectRequest = async (requestId: string) => {
    const req = requests.find((r) => r.id === requestId);
    setRequests((prev) =>
      prev.map((r) => (r.id === requestId ? { ...r, status: 'rejected' } : r))
    );
    void updateFirestoreRequest(requestId, { status: 'rejected' });

    if (req) {
      const targetBook = books.find((b) => b.id === req.bookId);
      if (targetBook) {
        const updatedBook: Book = { ...targetBook, status: 'available' };
        setBooks((prev) =>
          prev.map((b) => (b.id === updatedBook.id ? { ...updatedBook, isSaved: b.isSaved } : b))
        );
        void saveFirestoreBook(updatedBook);
      }
    }
    apiFetch(`/api/requests/${requestId}/respond`, {
      method: 'PUT',
      body: JSON.stringify({ action: 'reject' }),
    }).catch(() => {});
    showToast('Request declined.');
  };

  // Mark borrowed book returned
  const handleMarkReturned = async (requestId: string) => {
    const req = requests.find((r) => r.id === requestId);
    setRequests((prev) =>
      prev.map((r) => (r.id === requestId ? { ...r, status: 'returned' } : r))
    );
    void updateFirestoreRequest(requestId, { status: 'returned' });

    if (req) {
      const targetBook = books.find((b) => b.id === req.bookId);
      if (targetBook) {
        const updatedBook: Book = { ...targetBook, status: 'available' };
        setBooks((prev) =>
          prev.map((b) => (b.id === updatedBook.id ? { ...updatedBook, isSaved: b.isSaved } : b))
        );
        void saveFirestoreBook(updatedBook);
      }
    }
    apiFetch(`/api/requests/${requestId}/return`, { method: 'PUT' }).catch(() => {});
    showToast('Book marked returned and back on the shelf!');
  };

  // Join Library Drop-Spot membership
  const handleJoinLibrary = async (dropSpotId: string) => {
    if (!requireSignedIn('Sign in to join a participating library or Drop-Spot.')) return;
    if (memberships.some((m) => m.dropSpotId === dropSpotId)) {
      showToast('You are already a member of this Drop-Spot.');
      return;
    }
    const spot = dropSpots.find((s) => s.id === dropSpotId);
    const newMembership: LibraryMembership = {
      id: Date.now(),
      dropSpotId,
      memberCode: `BL-LIB-${Math.floor(1000 + Math.random() * 9000)}`,
      joinedAt: new Date().toISOString(),
      spotName: spot?.name || dropSpotId,
      spotAddress: spot?.address || 'India',
      spotHours: spot?.hoursLabel || 'Open 9 AM – 8 PM',
    };
    const nextMemberships = [...memberships, newMembership];
    setMemberships(nextMemberships);
    void saveFirestoreUserMemberships(currentUser!.id, nextMemberships);
    apiFetch(`/api/drop-spots/${dropSpotId}/join`, { method: 'POST' }).catch(() => {});
    showToast('Library membership activated!');
  };

  // Admin: Register new Drop-Spot / Library
  const handleCreateDropSpot = async (payload: {
    name: string;
    type: DropSpot['type'];
    address: string;
    hoursLabel: string;
    lat: number;
    lng: number;
    contactPhone: string;
    contactEmail: string;
    acceptedDonations: boolean;
  }) => {
    const newSpot: DropSpot = {
      id: `spot-${Date.now()}`,
      name: payload.name,
      type: payload.type,
      address: payload.address,
      hoursLabel: payload.hoursLabel,
      booksWaiting: 0,
      distanceMeters: 250,
      lat: payload.lat,
      lng: payload.lng,
      mapX: 250,
      mapY: 150,
      contactPhone: payload.contactPhone,
      contactEmail: payload.contactEmail,
      acceptedDonations: payload.acceptedDonations,
      verified: true,
    };
    setDropSpots((prev) => [...prev, newSpot]);
    void saveFirestoreDropSpot(newSpot);
    apiFetch('/api/drop-spots', { method: 'POST', body: JSON.stringify(payload) }).catch(() => {});
    showToast(`Registered '${payload.name}' on BookLoop!`);
  };

  const handleMarkNotificationRead = async (notifId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, read: true } : n))
    );
    void markFirestoreNotificationRead(notifId);
    apiFetch(`/api/notifications/${notifId}/read`, { method: 'PUT' }).catch(() => {});
  };

  const handleMarkAllNotificationsRead = async () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    unreadIds.forEach((id) => void markFirestoreNotificationRead(id));
    apiFetch('/api/notifications/read-all', { method: 'PUT' }).catch(() => {});
  };

  const userOwnedBooks = useMemo(() => {
    if (!currentUser) return [];
    return books.filter((b) => b.ownerId === currentUser.id);
  }, [books, currentUser]);

  const unreadNotificationsCount = useMemo(() => {
    if (!currentUser) return 0;
    return notifications.filter((n) => n.userId === currentUser.id && !n.read).length;
  }, [notifications, currentUser]);

  const publishedExtraCount = Math.max(0, books.length - INITIAL_BOOKS.length);
  const nextPassportNumber = 413 + publishedExtraCount;

  // Global Navigation Bar for sub-views (map, academic, libraries, dashboard)
  const renderSubViewHeader = (title: string, subtitle: string, icon: string) => (
    <header className="sticky top-0 z-40 w-full bg-surface/95 backdrop-blur-md border-b border-outline-variant">
      <div className="max-w-[1536px] w-full mx-auto px-4 sm:px-6 lg:px-8 min-h-[72px] py-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-gutter-sm min-w-0 flex-1">
          <button
            type="button"
            onClick={() => navigate({ view: 'catalog' })}
            aria-label="Back to Catalog"
            className="inline-flex items-center justify-center w-[40px] h-[40px] rounded-full bg-surface-card border border-outline-variant text-on-surface hover:bg-surface-container transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              arrow_back
            </span>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-full bg-primary-container text-primary inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[18px]">{icon}</span>
            </span>
            <div className="flex flex-col min-w-0">
              <h1 className="font-headline text-title-md text-on-surface truncate">{title}</h1>
              <p className="font-body text-body-sm text-on-surface-variant truncate">{subtitle}</p>
            </div>
          </div>
        </div>

        {/* Quick Nav Switches */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate({ view: 'catalog' })}
            className="hidden sm:inline-flex items-center gap-1 min-h-[38px] px-3 rounded-full bg-surface-card border border-outline-variant text-on-surface hover:border-primary font-label text-label-sm whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]">menu_book</span>
            <span>Catalog</span>
          </button>
          <button
            type="button"
            onClick={() => navigate({ view: 'academic' })}
            className={`hidden lg:inline-flex items-center gap-1 min-h-[38px] px-3 rounded-full border font-label text-label-sm whitespace-nowrap ${
              route.view === 'academic'
                ? 'bg-primary text-on-primary border-primary'
                : 'bg-surface-card border-outline-variant text-on-surface hover:border-primary'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">school</span>
            <span>VTU &amp; Engineering</span>
          </button>
          <button
            type="button"
            onClick={() => navigate({ view: 'map' })}
            className={`hidden lg:inline-flex items-center gap-1 min-h-[38px] px-3 rounded-full border font-label text-label-sm whitespace-nowrap ${
              route.view === 'map'
                ? 'bg-primary text-on-primary border-primary'
                : 'bg-surface-card border-outline-variant text-on-surface hover:border-primary'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">map</span>
            <span>Google Map</span>
          </button>
          <button
            type="button"
            onClick={() => navigate({ view: 'libraries' })}
            className={`hidden xl:inline-flex items-center gap-1 min-h-[38px] px-3 rounded-full border font-label text-label-sm whitespace-nowrap ${
              route.view === 'libraries'
                ? 'bg-primary text-on-primary border-primary'
                : 'bg-surface-card border-outline-variant text-on-surface hover:border-primary'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">storefront</span>
            <span>Drop-Spots</span>
          </button>

          {/* User Account / Sign In Pill */}
          {currentUser ? (
            <button
              type="button"
              onClick={() => navigate({ view: 'dashboard', tab: 'my_books' })}
              aria-label="Open User Dashboard"
              className="relative inline-flex items-center gap-1.5 min-h-[38px] px-2.5 py-1 rounded-full bg-surface-card border border-outline-variant hover:border-primary transition-colors text-on-surface shrink-0"
            >
              {currentUser.avatarUrl ? (
                <img
                  src={currentUser.avatarUrl}
                  alt={currentUser.name}
                  className="w-6 h-6 rounded-full object-cover border border-primary"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-primary-container text-primary inline-flex items-center justify-center text-[11px] font-bold">
                  {currentUser.name.slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="hidden sm:inline font-label text-label-sm font-semibold max-w-[80px] truncate">
                {currentUser.name.split(' ')[0]}
              </span>
              {unreadNotificationsCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-secondary shrink-0" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-1 min-h-[38px] px-3.5 rounded-full bg-surface-card border border-outline-variant hover:border-primary font-label text-label-sm text-on-surface whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[16px] text-primary">login</span>
              <span>Sign In</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate({ view: 'snap' })}
            className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm whitespace-nowrap shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]">photo_camera</span>
            <span className="hidden sm:inline">Scan</span>
          </button>
        </div>
      </div>
    </header>
  );

  return (
    <div className="min-h-screen bg-transparent relative flex flex-col overflow-x-clip text-on-surface selection:bg-primary-container selection:text-on-primary-container">
      <ScrollFrameBackground />
      <div className="relative z-10 flex flex-col min-h-screen">
      {/* Google Maps Quota Warning Banner */}
      {mapsQuotaExceeded && (
        <div
          role="alert"
          className="bg-secondary-container/90 border-b border-secondary text-on-secondary-container px-4 py-2 flex items-center justify-between text-xs sm:text-sm font-body"
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-secondary">info</span>
            <span>
              Google Maps demo key quota exceeded. Map tiles may load with a watermark. Add your Google Maps API key in AI Studio Secrets for uninterrupted discovery.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMapsQuotaExceeded(false)}
            aria-label="Dismiss notice"
            className="p-1 hover:bg-secondary/10 rounded-full"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {/* Floating Toast Notification */}
      {toastMessage && (
        <aside
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 max-w-sm bg-scrim text-on-primary px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3"
        >
          <span className="material-symbols-outlined text-[20px] text-primary-container shrink-0">
            check_circle
          </span>
          <p className="font-body text-body-sm leading-snug">{toastMessage}</p>
        </aside>
      )}

      {/* ROUTE RENDERING */}
      {route.view === 'snap' && (
        <SnapToShelfView
          nextPassportNumber={nextPassportNumber}
          onBack={() => navigate({ view: 'catalog' })}
          onPublishBooks={handlePublishBooks}
          onOpenPassport={(bookId) => navigate({ view: 'passport', bookId })}
        />
      )}

      {route.view === 'passport' && (
        <BookPassportView
          book={
            books.find((b) => b.id === route.bookId) ||
            books.find((b) => b.id === 'rs-408') ||
            books[0]
          }
          onBack={() => navigate({ view: 'catalog' })}
          onRequestBook={handleOpenRequestModal}
          onCheckout={handleCheckout}
          onDropAtCrate={handleDropAtCrate}
          onAddMarginNote={handleAddMarginNote}
        />
      )}

      {route.view === 'map' && (
        <div className="flex flex-col min-h-screen">
          {renderSubViewHeader(
            'Google Maps Book Discovery',
            'Find available books, student notes & drop-spots around you in real-time',
            'map'
          )}
          <main className="flex-1 max-w-7xl mx-auto w-full p-gutter-md sm:p-gutter-lg">
            <GoogleMapsDiscoveryView
              books={books}
              dropSpots={dropSpots}
              userLocation={userLocation}
              onSelectBook={(bookId) => navigate({ view: 'passport', bookId })}
              onRequestBook={handleOpenRequestModal}
              onRequestLocationPermission={handleRequestLocationPermission}
            />
          </main>
        </div>
      )}

      {route.view === 'academic' && (
        <div className="flex flex-col min-h-screen">
          {renderSubViewHeader(
            'Engineering & VTU Academic Hub',
            'Course textbooks, previous year papers (PYQ), lab manuals & GATE prep by branch and semester',
            'school'
          )}
          <main className="flex-1 max-w-7xl mx-auto w-full p-gutter-md sm:p-gutter-lg">
            <EngineeringLibraryView
              books={books}
              onSelectBook={(bookId) => navigate({ view: 'passport', bookId })}
              onRequestBook={handleOpenRequestModal}
              onOpenDigitalResource={(res) => setActiveDigitalResource(res)}
              onAddAcademicBook={() => {
                if (!requireSignedIn('Sign in to list an academic textbook or lab manual.')) return;
                setEditingBook(null);
                setAddBookInitialAcademic(true);
                setShowAddBookModal(true);
              }}
            />
          </main>
        </div>
      )}

      {route.view === 'libraries' && (
        <div className="flex flex-col min-h-screen">
          {renderSubViewHeader(
            'Drop-Spots & Library Directory',
            'Physical crates, campus libraries, college reading rooms & partner book cafes',
            'storefront'
          )}
          <main className="flex-1 max-w-7xl mx-auto w-full p-gutter-md sm:p-gutter-lg">
            <DropSpotsDirectoryView
              dropSpots={dropSpots}
              books={books}
              currentUser={currentUser}
              memberships={memberships}
              onSelectDropSpotOnMap={() => navigate({ view: 'map' })}
              onFilterBooksBySpot={(spotName) => {
                setCatalogSpotFilter(spotName);
                navigate({ view: 'catalog' });
              }}
              onRegisterDeposit={() => {
                if (!requireSignedIn('Sign in to register a book deposit.')) return;
                setEditingBook(null);
                setAddBookInitialAcademic(false);
                setShowAddBookModal(true);
              }}
              onJoinLibrary={handleJoinLibrary}
              onCreateDropSpot={handleCreateDropSpot}
            />
          </main>
        </div>
      )}

      {route.view === 'dashboard' && (
        <div className="flex flex-col min-h-screen">
          {renderSubViewHeader(
            currentUser ? `${currentUser.name}’s Reading Desk` : 'BookLoop Reading Desk',
            currentUser
              ? `${currentUser.branch} • Sem ${currentUser.semester} • ${currentUser.college}`
              : 'Sign in to manage your books, requests & QR Passports',
            'person'
          )}
          <main className="flex-1 max-w-7xl mx-auto w-full p-gutter-md sm:p-gutter-lg">
            <UserDashboardView
              currentUser={currentUser}
              books={books}
              requests={requests}
              notifications={notifications}
              memberships={memberships}
              initialTab={route.tab || 'my_books'}
              onOpenAuth={() => setAuthModalOpen(true)}
              onLogout={handleLogout}
              onUpdateProfile={handleUpdateProfile}
              onOpenAddBook={() => {
                setEditingBook(null);
                setAddBookInitialAcademic(false);
                setShowAddBookModal(true);
              }}
              onEditBook={(book) => {
                setEditingBook(book);
                setAddBookInitialAcademic(Boolean(book.isAcademic));
                setShowAddBookModal(true);
              }}
              onOpenPassport={(bookId) => navigate({ view: 'passport', bookId })}
              onAcceptRequest={handleAcceptRequest}
              onRejectRequest={handleRejectRequest}
              onMarkReturned={handleMarkReturned}
              onDeleteBook={handleDeleteBook}
              onMarkNotificationRead={handleMarkNotificationRead}
              onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
              onOpenLibraries={() => navigate({ view: 'libraries' })}
              onTrackRequest={(bookId, req) => {
                const found = books.find((b) => b.id === bookId);
                if (found) {
                  setLiveTrackerState({ book: found, request: req || null });
                } else {
                  showToast('Book location is loading...');
                }
              }}
              onMarkBookRead={handleMarkBookRead}
              onOpenGmailSummary={() => {
                if (!requireSignedIn('Sign in to send your real-time reading summary to Gmail.')) {
                  return;
                }
                setGmailModalOpen(true);
              }}
              onClose={() => navigate({ view: 'catalog' })}
            />
          </main>
        </div>
      )}

      {route.view === 'catalog' && (
        <CatalogView
          books={books}
          dropSpots={dropSpots}
          currentUser={currentUser}
          unreadNotificationsCount={unreadNotificationsCount}
          liveActivityText={liveActivityText}
          liveActivityBookId={liveActivityBookId}
          publishedExtraCount={publishedExtraCount}
          initialSpotFilter={catalogSpotFilter}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenSnap={() => navigate({ view: 'snap' })}
          onOpenMap={() => navigate({ view: 'map' })}
          onOpenAcademic={() => navigate({ view: 'academic' })}
          onOpenLibraries={() => navigate({ view: 'libraries' })}
          onOpenDashboard={(tab) => navigate({ view: 'dashboard', tab: tab || 'my_books' })}
          onOpenPassport={(bookId) => navigate({ view: 'passport', bookId })}
          onReserveBook={handleReserveBook}
          onRequestBook={handleOpenRequestModal}
          onToggleSaveBook={handleToggleSaveBook}
          onOpenDigitalResource={(res) => setActiveDigitalResource(res)}
        />
      )}

      {/* Auth Modal (Google Sign-In + Email/Password Register, Login, Password Reset) */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      {/* 24-Hour Hold Reserve Modal */}
      <ReserveModal
        book={reservedModalBook}
        onClose={() => setReservedModalBook(null)}
        onOpenPassport={(bookId) => {
          setReservedModalBook(null);
          navigate({ view: 'passport', bookId });
        }}
      />

      {/* Digital Open-Access Study / Legal Reader Modal */}
      <DigitalReaderModal
        resource={activeDigitalResource}
        onClose={() => setActiveDigitalResource(null)}
      />

      {/* Borrow / Exchange / Donate Request Modal */}
      <BorrowOrExchangeModal
        book={borrowOrExchangeTargetBook}
        currentUser={currentUser}
        userOwnedBooks={userOwnedBooks}
        userLocation={userLocation}
        onClose={() => setBorrowOrExchangeTargetBook(null)}
        onOpenAddBook={() => {
          setEditingBook(null);
          setAddBookInitialAcademic(false);
          setShowAddBookModal(true);
        }}
        onSubmitRequest={handleSubmitBorrowOrExchangeRequest}
      />

      {/* Add or Edit Book Listing Modal */}
      {showAddBookModal && currentUser && (
        <AddOrEditBookModal
          currentUser={currentUser}
          nextPassportNumber={nextPassportNumber}
          initialAcademic={addBookInitialAcademic}
          initialBook={editingBook}
          dropSpots={dropSpots}
          onClose={() => {
            setShowAddBookModal(false);
            setEditingBook(null);
          }}
          onSaveBook={handleSaveBook}
        />
      )}

      {/* Zomato/Swiggy-Style Live Borrow Request Route & Distance Tracker */}
      <LiveBorrowTrackerModal
        book={liveTrackerState?.book || null}
        request={liveTrackerState?.request || null}
        initialUserLocation={userLocation}
        onClose={() => setLiveTrackerState(null)}
        onOpenPassport={(bookId) => {
          setLiveTrackerState(null);
          navigate({ view: 'passport', bookId });
        }}
        onMarkBookRead={handleMarkBookRead}
        onOpenGmailSummary={() => {
          setLiveTrackerState(null);
          if (!requireSignedIn('Sign in to send your real-time reading summary to Gmail.')) return;
          setGmailModalOpen(true);
        }}
      />

      {/* Real-Time Reading Stats Gmail Summary Confirmation Modal */}
      <GmailSummaryModal
        isOpen={gmailModalOpen}
        currentUser={currentUser}
        books={books}
        onClose={() => setGmailModalOpen(false)}
        onMarkBookRead={handleMarkBookRead}
        onStatsSynced={loadUserWorkspace}
      />
      </div>
    </div>
  );
}
