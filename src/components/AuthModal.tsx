import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { auth, clearGmailAccessToken, googleAuthProvider, setGmailAccessToken } from '../lib/firebase';
import { ensureFirestoreUser } from '../lib/firestoreStore';
import { apiFetch, setMemorySessionToken } from '../lib/api';
import { EngineeringBranch, LibraryMembership, UserProfile } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'register' | 'reset';
  onClose: () => void;
  onAuthenticated: (user: UserProfile, memberships: LibraryMembership[]) => void;
}

const BRANCHES: EngineeringBranch[] = ['AIML', 'CSE', 'ISE', 'ECE', 'EEE', 'ME', 'Civil', 'General'];

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  initialMode = 'login',
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [college, setCollege] = useState('BMS College of Engineering');
  const [university, setUniversity] = useState('VTU');
  const [branch, setBranch] = useState<EngineeringBranch>('AIML');
  const [semester, setSemester] = useState<number>(2);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showLocalFallback, setShowLocalFallback] = useState(false);
  const [quickGmail, setQuickGmail] = useState('');

  if (!isOpen) return null;

  const signInLocally = async (profileName: string, profileEmail: string) => {
    clearGmailAccessToken();
    setLoading(true);
    try {
      const data = await apiFetch<{
        token: string;
        user: UserProfile;
        memberships: LibraryMembership[];
      }>('/api/auth/local-session', {
        method: 'POST',
        body: JSON.stringify({
          name: profileName.trim() || profileEmail.split('@')[0] || 'Reader',
          email: profileEmail.trim() || 'reader@bookloop.local',
          college: college || 'VTU Engineering Hub',
          university: university || 'VTU',
          branch: branch || 'AIML',
          semester: semester || 2,
        }),
      });
      setMemorySessionToken(data.token);
      onAuthenticated(data.user, data.memberships || []);
      onClose();
    } catch {
      // Fallback for static hosting (e.g. Vercel without Express /api/auth/local-session)
      const normalizedEmail = (profileEmail.trim() || 'reader@bookloop.local').toLowerCase();
      const stableUid = `gmail_${normalizedEmail.replace(/[^a-z0-9]/g, '_')}`;
      const fallbackUser: UserProfile = {
        id: stableUid,
        name: profileName.trim() || normalizedEmail.split('@')[0] || 'Reader',
        email: normalizedEmail,
        avatarUrl: '',
        college: college || 'VTU Engineering Hub',
        university: university || 'VTU',
        branch: branch || 'AIML',
        semester: semester || 2,
        role: 'reader',
        impactScore: {
          booksShared: 0,
          booksRead: 0,
          treesSaved: 0,
          studyHours: 0,
        },
      };
      const synced = await ensureFirestoreUser(fallbackUser);
      setMemorySessionToken(`local-${stableUid}`);
      onAuthenticated(synced, []);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSuccessMsg(null);
    setShowLocalFallback(false);
    setLoading(true);
    try {
      setMemorySessionToken(null);
      const result = await signInWithPopup(auth, googleAuthProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      if (cred?.accessToken) {
        setGmailAccessToken(cred.accessToken);
      }
      const fbUser = result.user;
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
      const syncedUser = await ensureFirestoreUser(baseUser);
      // Optional local Express sync (non-blocking if hosted statically on Vercel)
      apiFetch('/api/auth/firebase-sync', { method: 'POST' }).catch(() => {});
      onAuthenticated(syncedUser, []);
      onClose();
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed. Please try again.');
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
        setError(
          `Firebase error (auth/unauthorized-domain): "${host}" must be added under Firebase Console → Authentication → Settings → Authorized domains. You can still sign in below with Email or a Local Reader Profile.`
        );
        setShowLocalFallback(true);
      } else if (
        code === 'auth/access-denied' ||
        String(err?.message || '').toLowerCase().includes('access_denied') ||
        String(err?.message || '').toLowerCase().includes('verification')
      ) {
        setError(
          'Google OAuth is in Testing mode in Google Cloud Console (only approved test emails can use the popup until published to Production). You can sign in below with any Gmail using Email or Continue as Local Reader Profile.'
        );
        setShowLocalFallback(true);
      } else {
        setError(err?.message || 'Google Sign-In could not complete. Try email sign-in below.');
        setShowLocalFallback(true);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearGmailAccessToken();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const data = await apiFetch<{
          token: string;
          user: UserProfile;
          memberships: LibraryMembership[];
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name,
            email,
            password,
            college,
            university,
            branch,
            semester,
          }),
        });
        setMemorySessionToken(data.token);
        onAuthenticated(data.user, data.memberships || []);
        onClose();
      } else if (mode === 'login') {
        const data = await apiFetch<{
          token: string;
          user: UserProfile;
          memberships: LibraryMembership[];
        }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setMemorySessionToken(data.token);
        onAuthenticated(data.user, data.memberships || []);
        onClose();
      } else {
        const data = await apiFetch<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email, currentPassword, newPassword }),
        });
        setSuccessMsg(data.message || 'Password updated. You can now log in.');
        setCurrentPassword('');
        setNewPassword('');
        setMode('login');
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      // Try Firebase Email/Password authentication so any Gmail account works globally
      if (mode === 'register' || mode === 'login') {
        try {
          if (mode === 'register') {
            const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
            if (name.trim()) {
              await updateProfile(cred.user, { displayName: name.trim() }).catch(() => {});
            }
            const fbUserProfile: UserProfile = {
              id: cred.user.uid,
              name: name.trim() || email.split('@')[0] || 'Reader',
              email: cred.user.email || email.trim(),
              avatarUrl: '',
              college: college || 'VTU Engineering Hub',
              university: university || 'VTU',
              branch: branch || 'AIML',
              semester: semester || 2,
              role: 'reader',
              impactScore: { booksShared: 0, booksRead: 0, treesSaved: 0, studyHours: 0 },
            };
            const synced = await ensureFirestoreUser(fbUserProfile);
            onAuthenticated(synced, []);
            onClose();
            return;
          } else {
            const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
            const fbUserProfile: UserProfile = {
              id: cred.user.uid,
              name: cred.user.displayName || email.split('@')[0] || 'Reader',
              email: cred.user.email || email.trim(),
              avatarUrl: cred.user.photoURL || '',
              college: college || 'VTU Engineering Hub',
              university: university || 'VTU',
              branch: branch || 'AIML',
              semester: semester || 2,
              role: 'reader',
              impactScore: { booksShared: 0, booksRead: 0, treesSaved: 0, studyHours: 0 },
            };
            const synced = await ensureFirestoreUser(fbUserProfile);
            onAuthenticated(synced, []);
            onClose();
            return;
          }
        } catch (fbErr: any) {
          const fbCode = fbErr?.code || '';
          if (
            fbCode === 'auth/wrong-password' ||
            fbCode === 'auth/invalid-credential' ||
            fbCode === 'auth/user-not-found' ||
            fbCode === 'auth/email-already-in-use'
          ) {
            setError(fbErr?.message || 'Check your email and password.');
            return;
          }
          // Fall back to local/Firestore-cached profile if Firebase Email/Password isn't enabled
          if (
            msg.includes('failed') ||
            msg.includes('Failed') ||
            msg.includes('500') ||
            msg.includes('NOT_FOUND') ||
            msg.includes('404') ||
            fbCode === 'auth/operation-not-allowed'
          ) {
            await signInLocally(name || email.split('@')[0], email);
            return;
          }
        }
      }
      setError(msg || 'Authentication failed. Please check your details.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-surface-card rounded-2xl border border-outline-variant w-full max-w-md p-6 shadow-2xl flex flex-col gap-4 my-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">all_inclusive</span>
            </span>
            <div>
              <h2 id="auth-modal-title" className="font-headline text-title-lg text-on-surface leading-tight">
                {mode === 'login'
                  ? 'Sign in to BookLoop'
                  : mode === 'register'
                  ? 'Join BookLoop'
                  : 'Update Password'}
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Read. Share. Repeat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="w-9 h-9 rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high inline-flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Google Sign-In Primary Button */}
        {mode !== 'reset' && (
          <>
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleSignIn}
              className="w-full min-h-[46px] px-4 rounded-full bg-white border border-[#747775] text-[#1f1f1f] hover:bg-[#f8fafd] font-medium text-sm flex items-center justify-center gap-3 shadow-sm transition-colors disabled:opacity-60"
            >
              <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              <span>Sign in with Google</span>
            </button>

            <div className="flex items-center gap-3 text-xs text-on-surface-variant">
              <span className="h-px flex-1 bg-outline-variant" />
              <span className="font-label">or with email</span>
              <span className="h-px flex-1 bg-outline-variant" />
            </div>
          </>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg bg-secondary-container border border-secondary px-3.5 py-2.5 text-on-secondary-container font-body text-body-sm flex flex-col gap-2"
          >
            <span>{error}</span>
            {showLocalFallback && (
              <div className="flex flex-col gap-2 pt-1 border-t border-secondary/30">
                <input
                  type="email"
                  value={quickGmail}
                  onChange={(e) => setQuickGmail(e.target.value)}
                  placeholder="Enter any Gmail (e.g. heygenai100@gmail.com)"
                  aria-label="Enter any Gmail address to continue"
                  className="w-full rounded-lg border border-outline-variant bg-white px-3 py-2 text-body-sm text-on-surface focus:outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => {
                    const targetEmail = (quickGmail || email || 'reader@bookloop.local').trim();
                    signInLocally(name || targetEmail.split('@')[0], targetEmail);
                  }}
                  className="self-start px-3.5 py-1.5 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-primary-hover transition-colors"
                >
                  Continue with This Gmail
                </button>
              </div>
            )}
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="rounded-lg bg-primary-container border border-primary px-3.5 py-2.5 text-on-primary-container font-body text-body-sm"
          >
            {successMsg}
          </div>
        )}

        <form onSubmit={handleEmailSubmit} className="flex flex-col gap-3">
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="block font-label text-label-sm text-on-surface-variant mb-1">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Arjun Sharma"
                className="w-full rounded-lg border border-outline-variant bg-surface px-3.5 py-2.5 text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block font-label text-label-sm text-on-surface-variant mb-1">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@college.edu"
              className="w-full rounded-lg border border-outline-variant bg-surface px-3.5 py-2.5 text-body-md text-on-surface focus:outline-none focus:border-primary"
            />
          </div>

          {mode !== 'reset' ? (
            <div>
              <label htmlFor="auth-password" className="block font-label text-label-sm text-on-surface-variant mb-1">
                Password {mode === 'register' && '(min 8 characters)'}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-outline-variant bg-surface px-3.5 py-2.5 text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="auth-curr-pw" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Current Password
                </label>
                <input
                  id="auth-curr-pw"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-outline-variant bg-surface px-3.5 py-2.5 text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label htmlFor="auth-new-pw" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  New Password (min 8 characters)
                </label>
                <input
                  id="auth-new-pw"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-outline-variant bg-surface px-3.5 py-2.5 text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </>
          )}

          {mode === 'register' && (
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <label htmlFor="auth-univ" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  University
                </label>
                <select
                  id="auth-univ"
                  value={university}
                  onChange={(e) => setUniversity(e.target.value)}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-2 text-body-sm text-on-surface"
                >
                  <option value="VTU">VTU</option>
                  <option value="Autonomous">Autonomous</option>
                  <option value="Bangalore University">Bangalore University</option>
                  <option value="General">General Reader</option>
                </select>
              </div>
              <div>
                <label htmlFor="auth-branch" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Branch
                </label>
                <select
                  id="auth-branch"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value as EngineeringBranch)}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-2 text-body-sm text-on-surface"
                >
                  {BRANCHES.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="auth-college" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  College / Locality
                </label>
                <input
                  id="auth-college"
                  type="text"
                  value={college}
                  onChange={(e) => setCollege(e.target.value)}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-2 text-body-sm text-on-surface"
                />
              </div>
              <div>
                <label htmlFor="auth-sem" className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Semester
                </label>
                <select
                  id="auth-sem"
                  value={semester}
                  onChange={(e) => setSemester(Number(e.target.value))}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-2 text-body-sm text-on-surface"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                    <option key={s} value={s}>
                      Sem {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[46px] mt-1 rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg transition-colors disabled:opacity-60"
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
              ? 'Log In'
              : mode === 'register'
              ? 'Create Account'
              : 'Update Password'}
          </button>
        </form>

        <div className="flex items-center justify-between pt-2 border-t border-outline-variant text-sm font-label">
          {mode === 'login' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('register');
                }}
                className="text-primary hover:underline"
              >
                Create an account
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('reset');
                }}
                className="text-on-surface-variant hover:text-on-surface"
              >
                Reset password
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode('login');
              }}
              className="text-primary hover:underline"
            >
              Already have an account? Log in
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
