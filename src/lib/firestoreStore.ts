import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { firestore } from './firebase';
import {
  Book,
  BorrowOrExchangeRequest,
  DropSpot,
  LibraryMembership,
  NotificationItem,
  UserProfile,
} from '../types';

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => window.setTimeout(() => resolve(fallback), ms)),
  ]);
}

const LOCAL_PROFILE_PREFIX = 'bookloop_profile_';

export function saveLocalUserCache(uid: string, data: Partial<UserProfile>): void {
  try {
    const key = `${LOCAL_PROFILE_PREFIX}${uid}`;
    const prev = JSON.parse(window.localStorage.getItem(key) || '{}');
    window.localStorage.setItem(key, JSON.stringify({ ...prev, ...data }));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalUserCache(uid: string): Partial<UserProfile> | null {
  try {
    const raw = window.localStorage.getItem(`${LOCAL_PROFILE_PREFIX}${uid}`);
    return raw ? (JSON.parse(raw) as Partial<UserProfile>) : null;
  } catch {
    return null;
  }
}

export async function ensureFirestoreUser(user: UserProfile): Promise<UserProfile> {
  const cached = loadLocalUserCache(user.id);
  const localMerged: UserProfile = cached
    ? {
        ...user,
        ...cached,
        id: user.id,
        impactScore: {
          booksShared: cached.impactScore?.booksShared ?? user.impactScore.booksShared ?? 0,
          booksRead: cached.impactScore?.booksRead ?? user.impactScore.booksRead ?? 0,
          treesSaved: cached.impactScore?.treesSaved ?? user.impactScore.treesSaved ?? 0,
          studyHours: cached.impactScore?.studyHours ?? user.impactScore.studyHours ?? 0,
        },
      }
    : user;

  const userRef = doc(firestore, 'users', user.id);
  try {
    const snap = await withTimeout(getDoc(userRef), 2000, null);
    if (snap && snap.exists()) {
      const data = snap.data() as UserProfile & {
        savedBookIds?: string[];
        memberships?: LibraryMembership[];
      };
      const merged: UserProfile = {
        ...localMerged,
        ...data,
        id: user.id,
        impactScore: {
          booksShared: Math.max(
            data.impactScore?.booksShared ?? 0,
            localMerged.impactScore.booksShared ?? 0
          ),
          booksRead: Math.max(
            data.impactScore?.booksRead ?? 0,
            localMerged.impactScore.booksRead ?? 0
          ),
          treesSaved: Math.max(
            data.impactScore?.treesSaved ?? 0,
            localMerged.impactScore.treesSaved ?? 0
          ),
          studyHours: Math.max(
            data.impactScore?.studyHours ?? 0,
            localMerged.impactScore.studyHours ?? 0
          ),
        },
      };
      saveLocalUserCache(user.id, merged);
      return merged;
    }
    void setDoc(userRef, stripUndefined({ ...localMerged, savedBookIds: [], memberships: [] }), {
      merge: true,
    }).catch(() => {});
    return localMerged;
  } catch {
    return localMerged;
  }
}

export function subscribeFirestoreUser(
  uid: string,
  onUpdate: (data: {
    profile: Partial<UserProfile>;
    savedBookIds: string[];
    memberships: LibraryMembership[];
  }) => void
): () => void {
  const userRef = doc(firestore, 'users', uid);
  return onSnapshot(
    userRef,
    (snap) => {
      if (!snap.exists()) return;
      const raw = snap.data() as UserProfile & {
        savedBookIds?: string[];
        memberships?: LibraryMembership[];
      };
      onUpdate({
        profile: raw,
        savedBookIds: Array.isArray(raw.savedBookIds) ? raw.savedBookIds : [],
        memberships: Array.isArray(raw.memberships) ? raw.memberships : [],
      });
    },
    () => {
      // Non-fatal if Firestore rules restrict unauthenticated reads
    }
  );
}

export async function saveFirestoreUserProfile(
  uid: string,
  patch: Partial<UserProfile>
): Promise<void> {
  saveLocalUserCache(uid, patch);
  try {
    await setDoc(doc(firestore, 'users', uid), stripUndefined(patch), { merge: true });
  } catch {
    // Non-fatal fallback
  }
}

export function computeNextImpactScore(
  currentScore: UserProfile['impactScore'],
  deltas: { booksSharedDelta?: number; booksReadDelta?: number }
): UserProfile['impactScore'] {
  const nextShared = (currentScore.booksShared || 0) + (deltas.booksSharedDelta || 0);
  const nextRead = (currentScore.booksRead || 0) + (deltas.booksReadDelta || 0);
  return {
    booksShared: nextShared,
    booksRead: nextRead,
    treesSaved: Number((nextShared * 0.25).toFixed(1)),
    studyHours: nextRead * 6,
  };
}

export async function incrementFirestoreUserImpact(
  uid: string,
  currentScore: UserProfile['impactScore'],
  deltas: { booksSharedDelta?: number; booksReadDelta?: number }
): Promise<UserProfile['impactScore']> {
  const nextScore = computeNextImpactScore(currentScore, deltas);
  saveLocalUserCache(uid, { impactScore: nextScore });
  try {
    await setDoc(
      doc(firestore, 'users', uid),
      { impactScore: nextScore },
      { merge: true }
    );
  } catch {
    // Non-fatal
  }
  return nextScore;
}

export async function saveFirestoreUserSavedBooks(
  uid: string,
  savedBookIds: string[]
): Promise<void> {
  try {
    await setDoc(doc(firestore, 'users', uid), { savedBookIds }, { merge: true });
  } catch {
    // Non-fatal
  }
}

export async function saveFirestoreUserMemberships(
  uid: string,
  memberships: LibraryMembership[]
): Promise<void> {
  try {
    await setDoc(doc(firestore, 'users', uid), { memberships }, { merge: true });
  } catch {
    // Non-fatal
  }
}

export async function saveFirestoreBook(book: Book): Promise<void> {
  try {
    const clean = stripUndefined({ ...book, isSaved: undefined });
    await setDoc(doc(firestore, 'books', book.id), clean, { merge: true });
  } catch {
    // Non-fatal
  }
}

export async function deleteFirestoreBook(bookId: string): Promise<void> {
  try {
    await deleteDoc(doc(firestore, 'books', bookId));
  } catch {
    // Non-fatal
  }
}

export async function fetchFirestoreBookById(bookId: string): Promise<Book | null> {
  try {
    const snap = await withTimeout(getDoc(doc(firestore, 'books', bookId)), 2500, null);
    if (!snap || !snap.exists()) return null;
    return snap.data() as Book;
  } catch {
    return null;
  }
}

export function subscribeFirestoreBooks(onBooks: (books: Book[]) => void): () => void {
  return onSnapshot(
    collection(firestore, 'books'),
    (snapshot) => {
      const list: Book[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as Book;
        if (data?.id && data?.title) {
          list.push(data);
        }
      });
      onBooks(list);
    },
    () => {
      // Non-fatal
    }
  );
}

export async function saveFirestoreRequest(req: BorrowOrExchangeRequest): Promise<void> {
  try {
    await setDoc(doc(firestore, 'requests', req.id), stripUndefined(req), { merge: true });
  } catch {
    // Non-fatal
  }
}

export async function updateFirestoreRequest(
  reqId: string,
  patch: Partial<BorrowOrExchangeRequest>
): Promise<void> {
  try {
    await updateDoc(doc(firestore, 'requests', reqId), stripUndefined(patch));
  } catch {
    // Non-fatal
  }
}

export function subscribeFirestoreRequests(
  onRequests: (requests: BorrowOrExchangeRequest[]) => void
): () => void {
  return onSnapshot(
    collection(firestore, 'requests'),
    (snapshot) => {
      const items: BorrowOrExchangeRequest[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as BorrowOrExchangeRequest;
        if (data?.id) items.push(data);
      });
      items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onRequests(items);
    },
    () => {
      // Non-fatal
    }
  );
}

export async function saveFirestoreNotification(notif: NotificationItem): Promise<void> {
  try {
    await setDoc(doc(firestore, 'notifications', notif.id), stripUndefined(notif), { merge: true });
  } catch {
    // Non-fatal
  }
}

export async function markFirestoreNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(firestore, 'notifications', notifId), { read: true });
  } catch {
    // Non-fatal
  }
}

export function subscribeFirestoreNotifications(
  uid: string,
  onNotifs: (notifs: NotificationItem[]) => void
): () => void {
  const q = query(collection(firestore, 'notifications'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: NotificationItem[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as NotificationItem;
        if (data?.id) items.push(data);
      });
      items.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      onNotifs(items);
    },
    () => {
      // Non-fatal
    }
  );
}

export async function saveFirestoreDropSpot(spot: DropSpot): Promise<void> {
  try {
    await setDoc(doc(firestore, 'drop_spots', spot.id), stripUndefined(spot), { merge: true });
  } catch {
    // Non-fatal
  }
}

export function subscribeFirestoreDropSpots(onSpots: (spots: DropSpot[]) => void): () => void {
  return onSnapshot(
    collection(firestore, 'drop_spots'),
    (snapshot) => {
      const items: DropSpot[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as DropSpot;
        if (data?.id && data?.name) items.push(data);
      });
      onSpots(items);
    },
    () => {
      // Non-fatal
    }
  );
}
