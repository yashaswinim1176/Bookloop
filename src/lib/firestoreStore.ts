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

export async function ensureFirestoreUser(user: UserProfile): Promise<UserProfile> {
  const userRef = doc(firestore, 'users', user.id);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as UserProfile & {
        savedBookIds?: string[];
        memberships?: LibraryMembership[];
      };
      return {
        ...user,
        ...data,
        id: user.id,
        impactScore: {
          booksShared: data.impactScore?.booksShared ?? user.impactScore.booksShared ?? 0,
          booksRead: data.impactScore?.booksRead ?? user.impactScore.booksRead ?? 0,
          treesSaved: data.impactScore?.treesSaved ?? user.impactScore.treesSaved ?? 0,
          studyHours: data.impactScore?.studyHours ?? user.impactScore.studyHours ?? 0,
        },
      };
    }
    await setDoc(userRef, stripUndefined({ ...user, savedBookIds: [], memberships: [] }), {
      merge: true,
    });
    return user;
  } catch {
    return user;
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
  try {
    await setDoc(doc(firestore, 'users', uid), stripUndefined(patch), { merge: true });
  } catch {
    // Non-fatal fallback
  }
}

export async function incrementFirestoreUserImpact(
  uid: string,
  currentScore: UserProfile['impactScore'],
  deltas: { booksSharedDelta?: number; booksReadDelta?: number }
): Promise<UserProfile['impactScore']> {
  const nextShared = (currentScore.booksShared || 0) + (deltas.booksSharedDelta || 0);
  const nextRead = (currentScore.booksRead || 0) + (deltas.booksReadDelta || 0);
  const nextScore: UserProfile['impactScore'] = {
    booksShared: nextShared,
    booksRead: nextRead,
    treesSaved: Number((nextShared * 0.25).toFixed(1)),
    studyHours: nextRead * 6,
  };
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
    const snap = await getDoc(doc(firestore, 'books', bookId));
    if (!snap.exists()) return null;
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
