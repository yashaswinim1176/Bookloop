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
    const bookId = hash.replace('#passport/', '').trim();
    if (bookId) return { view: 'passport', bookId };
  }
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

  useEffect(() => {
    loadPublicCatalog();
  }, [loadPublicCatalog]);

  // Listen to Firebase Auth state changes (Google Sign-In persistence)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const data = await apiFetch<{ user: UserProfile; memberships: LibraryMembership[] }>(
            '/api/auth/firebase-sync',
            { method: 'POST' }
          );
          setCurrentUser(data.user);
          setMemberships(data.memberships || []);
          loadUserWorkspace();
        } catch (err) {
          console.warn('Firebase session sync error, using client profile fallback:', err);
          setCurrentUser({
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
          });
        }
      } else if (!getMemorySessionToken()) {
        clearGmailAccessToken();
        setCurrentUser(null);
        setRequests([]);
        setNotifications([]);
        setMemberships([]);
      }
    });
    return () => unsubscribe();
  }, [loadUserWorkspace]);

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
    try {
      const data = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setCurrentUser(data.user);
    } catch {
      // Fallback when hosted statically (e.g. Vercel) without Express /api/auth/profile
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              name: patch.name || prev.name,
              college: patch.college || prev.college,
              university: patch.university || prev.university,
              branch: patch.branch || prev.branch,
              semester: patch.semester || prev.semester,
              ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
            }
          : prev
      );
    }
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
    try {
      const data = await apiFetch<{ book: Book; notification?: NotificationItem }>(
        `/api/books/${book.id}/reserve`,
        { method: 'POST' }
      );
      if (data.book) {
        setBooks((prev) => prev.map((b) => (b.id === book.id ? { ...data.book, isSaved: b.isSaved } : b)));
        setLiveTrackerState({ book: data.book, request: null });
      }
      if (data.notification) {
        setNotifications((prev) =>
          prev.some((n) => n.id === data.notification!.id) ? prev : [data.notification!, ...prev]
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not reserve this book.');
    }
  };

  // Mark any book as read in real time (Cloud SQL + WebSocket)
  const handleMarkBookRead = async (book: Book) => {
    if (!requireSignedIn('Please sign in to log your completed books.')) return;
    try {
      const res = await apiFetch<{ user?: UserProfile; book?: Book }>(
        `/api/books/${book.id}/mark-read`,
        { method: 'POST' }
      );
      if (res.user) {
        setCurrentUser(res.user);
      }
      if (res.book) {
        setBooks((prev) =>
          prev.map((b) => (b.id === book.id ? { ...res.book!, isSaved: b.isSaved } : b))
        );
      }
      showToast(`Logged '${book.title}' as read! Live count updated.`);
    } catch (err: any) {
      showToast(err?.message || 'Could not mark book as read.');
      throw err;
    }
  };

  // Publish books via Snap-to-Shelf
  const handlePublishBooks = async (published: Book[], dropSpot: string) => {
    if (!requireSignedIn('Please sign in to publish scanned books to BookLoop.')) return;
    const createdList: Book[] = [];
    for (const b of published) {
      try {
        const res = await apiFetch<{ book: Book }>('/api/books', {
          method: 'POST',
          body: JSON.stringify(b),
        });
        if (res.book) createdList.push(res.book);
      } catch (err: any) {
        showToast(err?.message || `Could not publish '${b.title}'.`);
      }
    }
    if (createdList.length > 0) {
      setBooks((prev) => {
        const existingIds = new Set(prev.map((x) => x.id));
        return [...createdList.filter((x) => !existingIds.has(x.id)), ...prev];
      });
      showToast(
        `Published ${createdList.length} ${createdList.length === 1 ? 'book' : 'books'} at ${dropSpot}!`
      );
      loadUserWorkspace();
    }
  };

  // Add or Edit book manually
  const handleSaveBook = async (bookPayload: Book, isEdit: boolean) => {
    if (!requireSignedIn('Please sign in to list or edit books.')) return;
    try {
      if (isEdit) {
        const res = await apiFetch<{ book: Book }>(`/api/books/${bookPayload.id}`, {
          method: 'PUT',
          body: JSON.stringify(bookPayload),
        });
        if (res.book) {
          setBooks((prev) =>
            prev.map((b) => (b.id === res.book.id ? { ...res.book, isSaved: b.isSaved } : b))
          );
        }
        showToast(`Updated '${bookPayload.title}'.`);
      } else {
        const res = await apiFetch<{ book: Book }>('/api/books', {
          method: 'POST',
          body: JSON.stringify(bookPayload),
        });
        if (res.book) {
          setBooks((prev) =>
            prev.some((x) => x.id === res.book.id) ? prev : [res.book, ...prev]
          );
        }
        showToast(`'${bookPayload.title}' is now live on BookLoop!`);
      }
      setShowAddBookModal(false);
      setEditingBook(null);
      loadUserWorkspace();
    } catch (err: any) {
      showToast(err?.message || 'Could not save book.');
    }
  };

  // Delete book listing
  const handleDeleteBook = async (bookId: string) => {
    if (!requireSignedIn('Please sign in to remove listings.')) return;
    try {
      await apiFetch(`/api/books/${bookId}`, { method: 'DELETE' });
      setBooks((prev) => prev.filter((b) => b.id !== bookId));
      showToast('Book listing removed.');
    } catch (err: any) {
      showToast(err?.message || 'Could not delete listing.');
    }
  };

  // Toggle saved / favorite book
  const handleToggleSaveBook = async (bookId: string) => {
    if (!requireSignedIn('Sign in to bookmark books and get availability alerts.')) return;
    try {
      const res = await apiFetch<{ saved: boolean }>(`/api/books/${bookId}/save`, {
        method: 'POST',
      });
      setBooks((prev) =>
        prev.map((b) => (b.id === bookId ? { ...b, isSaved: res.saved } : b))
      );
      showToast(res.saved ? 'Saved to your bookmarks.' : 'Removed from bookmarks.');
    } catch (err: any) {
      showToast(err?.message || 'Could not update saved books.');
    }
  };

  // QR Passport Checkout
  const handleCheckout = async (bookId: string): Promise<boolean> => {
    if (!requireSignedIn('Please sign in to check out a book via its QR Passport.')) return false;
    try {
      const res = await apiFetch<{ book: Book; user?: UserProfile }>(
        `/api/books/${bookId}/checkout`,
        {
          method: 'POST',
        }
      );
      if (res.book) {
        setBooks((prev) =>
          prev.map((b) => (b.id === bookId ? { ...res.book, isSaved: b.isSaved } : b))
        );
        if (res.user) {
          setCurrentUser(res.user);
        }
        loadUserWorkspace();
        showToast(`Checked out '${res.book.title}'! Drop it at any crate when finished.`);
        return true;
      }
      return false;
    } catch (err: any) {
      showToast(err?.message || 'Could not check out this book.');
      return false;
    }
  };

  // Drop book at a crate
  const handleDropAtCrate = async (bookId: string, dropSpot: string): Promise<boolean> => {
    if (!requireSignedIn('Please sign in to register a crate drop-off.')) return false;
    try {
      const res = await apiFetch<{ book: Book }>(`/api/books/${bookId}/drop`, {
        method: 'POST',
        body: JSON.stringify({ dropSpot }),
      });
      if (res.book) {
        setBooks((prev) =>
          prev.map((b) => (b.id === bookId ? { ...res.book, isSaved: b.isSaved } : b))
        );
        loadUserWorkspace();
        showToast(`Deposited at ${dropSpot}. Journey stop recorded!`);
        return true;
      }
      return false;
    } catch (err: any) {
      showToast(err?.message || 'Could not register drop-off.');
      return false;
    }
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
    try {
      const res = await apiFetch<{ book: Book }>(`/api/books/${bookId}/margin-note`, {
        method: 'POST',
        body: JSON.stringify({ note: noteText, consentedPublic }),
      });
      if (res.book) {
        setBooks((prev) =>
          prev.map((b) => (b.id === bookId ? { ...res.book, isSaved: b.isSaved } : b))
        );
      }
      showToast('Your margin note was stamped into this book’s QR Passport!');
    } catch (err: any) {
      showToast(err?.message || 'Could not save margin note.');
    }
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

  // Submit Borrow / Exchange / Donation request -> opens live Zomato/Swiggy tracker immediately
  const handleSubmitBorrowOrExchangeRequest = async (payload: {
    bookId: string;
    offeredBookId?: string;
    preferredDate?: string;
    note?: string;
  }) => {
    const res = await apiFetch<{ request: BorrowOrExchangeRequest; book?: Book }>(
      '/api/requests',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    if (res.request) {
      setRequests((prev) =>
        prev.some((r) => r.id === res.request.id) ? prev : [res.request, ...prev]
      );
    }
    const targetBook =
      res.book || books.find((b) => b.id === payload.bookId) || borrowOrExchangeTargetBook;
    if (res.book) {
      setBooks((prev) =>
        prev.map((b) => (b.id === res.book!.id ? { ...res.book!, isSaved: b.isSaved } : b))
      );
    }
    showToast(`Borrow request live! Tracking path to ${targetBook?.dropSpot || 'pickup spot'}...`);
    if (targetBook) {
      setLiveTrackerState({ book: targetBook, request: res.request });
    }
  };

  // Accept request
  const handleAcceptRequest = async (requestId: string) => {
    try {
      const res = await apiFetch<{ request: BorrowOrExchangeRequest; book?: Book }>(
        `/api/requests/${requestId}/respond`,
        {
          method: 'PUT',
          body: JSON.stringify({ action: 'accept' }),
        }
      );
      setRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'accepted' } : r))
      );
      if (res.book) {
        setBooks((prev) =>
          prev.map((b) => (b.id === res.book!.id ? { ...res.book!, isSaved: b.isSaved } : b))
        );
      }
      showToast('Request approved! Confirmation sent to both parties.');
    } catch (err: any) {
      showToast(err?.message || 'Could not accept request.');
    }
  };

  // Reject request
  const handleRejectRequest = async (requestId: string) => {
    try {
      const res = await apiFetch<{ request: BorrowOrExchangeRequest; book?: Book }>(
        `/api/requests/${requestId}/respond`,
        {
          method: 'PUT',
          body: JSON.stringify({ action: 'reject' }),
        }
      );
      setRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'rejected' } : r))
      );
      if (res.book) {
        setBooks((prev) =>
          prev.map((b) => (b.id === res.book!.id ? { ...res.book!, isSaved: b.isSaved } : b))
        );
      }
      showToast('Request declined.');
    } catch (err: any) {
      showToast(err?.message || 'Could not decline request.');
    }
  };

  // Mark borrowed book returned
  const handleMarkReturned = async (requestId: string) => {
    try {
      const res = await apiFetch<{ request: BorrowOrExchangeRequest; book?: Book }>(
        `/api/requests/${requestId}/return`,
        { method: 'PUT' }
      );
      setRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'returned' } : r))
      );
      if (res.book) {
        setBooks((prev) =>
          prev.map((b) => (b.id === res.book!.id ? { ...res.book!, isSaved: b.isSaved } : b))
        );
      }
      showToast('Book marked returned and back on the shelf!');
    } catch (err: any) {
      showToast(err?.message || 'Could not mark book returned.');
    }
  };

  // Join Library Drop-Spot membership
  const handleJoinLibrary = async (dropSpotId: string) => {
    if (!requireSignedIn('Sign in to join a participating library or Drop-Spot.')) return;
    try {
      const res = await apiFetch<{ memberships: LibraryMembership[] }>(
        `/api/drop-spots/${dropSpotId}/join`,
        { method: 'POST' }
      );
      setMemberships(res.memberships || []);
      showToast('Library membership activated!');
    } catch (err: any) {
      showToast(err?.message || 'Could not join library.');
    }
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
    const res = await apiFetch<{ dropSpots: DropSpot[] }>('/api/drop-spots', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (Array.isArray(res.dropSpots)) {
      setDropSpots(res.dropSpots);
    }
    showToast(`Registered '${payload.name}' on BookLoop!`);
  };

  const handleMarkNotificationRead = async (notifId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, read: true } : n))
    );
    apiFetch(`/api/notifications/${notifId}/read`, { method: 'PUT' }).catch(() => {});
  };

  const handleMarkAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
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
