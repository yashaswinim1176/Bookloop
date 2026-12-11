import React, { useCallback, useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import {
  auth,
  clearGmailAccessToken,
  getGmailAccessToken,
  gmailAuthProvider,
  setGmailAccessToken,
} from '../lib/firebase';
import { apiFetch } from '../lib/api';
import {
  buildReadingSummaryEmail,
  ReadingSummaryPayload,
  sendReadingSummaryViaGmail,
} from '../lib/gmail';
import { Book, UserProfile } from '../types';

interface GmailSummaryModalProps {
  isOpen: boolean;
  currentUser: UserProfile | null;
  books: Book[];
  onClose: () => void;
  onMarkBookRead: (book: Book) => Promise<void>;
  onStatsSynced?: () => void;
}

export const GmailSummaryModal: React.FC<GmailSummaryModalProps> = ({
  isOpen,
  currentUser,
  books,
  onClose,
  onMarkBookRead,
  onStatsSynced,
}) => {
  const [summary, setSummary] = useState<ReadingSummaryPayload | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState(currentUser?.email || '');
  const [hasGmailToken, setHasGmailToken] = useState<boolean>(Boolean(getGmailAccessToken()));
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [sending, setSending] = useState(false);
  const [markingDemoBook, setMarkingDemoBook] = useState(false);
  const [selectedDemoBookId, setSelectedDemoBookId] = useState<string>(books[0]?.id || '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentInfo, setSentInfo] = useState<{ messageId: string; to: string; sentAt: string } | null>(
    null
  );

  const fetchLiveSummary = useCallback(async () => {
    setLoadingSummary(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<ReadingSummaryPayload>('/api/user/reading-summary');
      setSummary(data);
      if (data?.user?.email) {
        setRecipientEmail((prev) => prev || data.user.email);
      }
    } catch {
      if (currentUser) {
        const myAdded = books.filter((b) => b.ownerId === currentUser.id);
        setSummary({
          user: {
            id: currentUser.id,
            name: currentUser.name,
            email: currentUser.email,
            college: currentUser.college,
            university: currentUser.university,
            branch: currentUser.branch,
            semester: currentUser.semester,
          },
          stats: {
            booksAddedCount: Math.max(myAdded.length, currentUser.impactScore.booksShared || 0),
            booksReadCount: currentUser.impactScore.booksRead || 0,
            activeBorrowsCount: 0,
            pendingRequestsCount: 0,
            treesSaved: currentUser.impactScore.treesSaved || 0,
            studyHours: currentUser.impactScore.studyHours || 0,
          },
          booksAdded: myAdded.map((b) => ({
            id: b.id,
            title: b.title,
            author: b.author,
            passportCode: b.passportCode,
            dropSpot: b.dropSpot,
            status: b.status,
          })),
          booksRead: [],
          generatedAt: new Date().toISOString(),
        });
      } else {
        setErrorMsg('Could not load your real-time reading stats.');
      }
    } finally {
      setLoadingSummary(false);
    }
  }, [currentUser, books]);

  useEffect(() => {
    if (!isOpen) return;
    setSentInfo(null);
    setErrorMsg(null);
    setHasGmailToken(Boolean(getGmailAccessToken()));
    setRecipientEmail(currentUser?.email || '');
    setSelectedDemoBookId((prev) => prev || books[0]?.id || '');
    fetchLiveSummary();
  }, [isOpen, currentUser?.email, fetchLiveSummary, books]);

  if (!isOpen || !currentUser) return null;

  const handleConnectGmail = async () => {
    setErrorMsg(null);
    setConnectingGoogle(true);
    try {
      const result = await signInWithPopup(auth, gmailAuthProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const token = cred?.accessToken || null;
      if (!token) {
        setErrorMsg('Google did not return Gmail send permission. Please try again and allow Gmail access.');
        return;
      }
      setGmailAccessToken(token);
      setHasGmailToken(true);
      if (result.user.email && !recipientEmail) {
        setRecipientEmail(result.user.email);
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        setErrorMsg('Google sign-in popup was closed before finishing.');
      } else {
        setErrorMsg(err?.message || 'Could not connect Gmail account.');
      }
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleQuickMarkRead = async () => {
    const targetBook = books.find((b) => b.id === selectedDemoBookId) || books[0];
    if (!targetBook) return;
    setMarkingDemoBook(true);
    setErrorMsg(null);
    try {
      await onMarkBookRead(targetBook);
      await fetchLiveSummary();
      onStatsSynced?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not log completed read.');
    } finally {
      setMarkingDemoBook(false);
    }
  };

  const handleConfirmAndSend = async () => {
    if (!summary) return;
    const cleanEmail = recipientEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Please enter a valid Gmail address to receive your reading summary.');
      return;
    }

    const token = getGmailAccessToken();
    if (!token) {
      setHasGmailToken(false);
      setErrorMsg('Please connect your Gmail account first using the Google button below.');
      return;
    }

    setSending(true);
    setErrorMsg(null);
    try {
      const result = await sendReadingSummaryViaGmail({
        accessToken: token,
        toEmail: cleanEmail,
        summary,
      });
      setSentInfo({
        messageId: result.id,
        to: cleanEmail,
        sentAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      });
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        clearGmailAccessToken();
        setHasGmailToken(false);
      }
      setErrorMsg(err?.message || 'Could not send email through Gmail.');
    } finally {
      setSending(false);
    }
  };

  const emailPreview = summary
    ? buildReadingSummaryEmail(summary, recipientEmail || currentUser.email)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gmail-summary-title"
    >
      <div className="bg-surface-card rounded-2xl border border-outline-variant w-full max-w-2xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-primary text-on-primary flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-on-primary/15 inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">mail</span>
            </span>
            <div>
              <h2 id="gmail-summary-title" className="font-headline text-title-lg leading-tight">
                Send Real-Time Reading Summary to Gmail
              </h2>
              <p className="font-body text-body-sm opacity-90">
                Live data pulled directly from your BookLoop account
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Gmail summary dialog"
            className="w-9 h-9 rounded-full bg-on-primary/15 hover:bg-on-primary/25 text-on-primary inline-flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex flex-col gap-5">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-secondary-container border border-secondary px-4 py-3 text-on-secondary-container font-body text-body-sm"
            >
              {errorMsg}
            </div>
          )}

          {sentInfo && (
            <div
              role="status"
              className="rounded-xl bg-primary-container border border-primary px-4 py-3.5 text-on-primary-container flex items-start gap-3"
            >
              <span className="material-symbols-outlined text-[22px] text-primary shrink-0">
                mark_email_read
              </span>
              <div className="font-body text-body-sm">
                <p className="font-semibold">Reading summary sent to {sentInfo.to}!</p>
                <p className="opacity-85 text-xs mt-0.5">
                  Delivered via Gmail at {sentInfo.sentAt} • Message ID: {sentInfo.messageId}
                </p>
              </div>
            </div>
          )}

          {loadingSummary || !summary ? (
            <div className="py-10 text-center text-on-surface-variant font-body text-body-md">
              Loading your real-time reading numbers...
            </div>
          ) : (
            <>
              {/* Live Stats Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-surface border border-outline-variant p-3 text-center">
                  <span className="block font-headline text-headline-md text-secondary tabular-nums">
                    {summary.stats.booksReadCount}
                  </span>
                  <span className="font-label text-[11px] text-on-surface-variant">Books Read</span>
                </div>
                <div className="rounded-xl bg-surface border border-outline-variant p-3 text-center">
                  <span className="block font-headline text-headline-md text-primary tabular-nums">
                    {summary.stats.booksAddedCount}
                  </span>
                  <span className="font-label text-[11px] text-on-surface-variant">Books Added</span>
                </div>
                <div className="rounded-xl bg-surface border border-outline-variant p-3 text-center">
                  <span className="block font-headline text-headline-md text-primary tabular-nums">
                    {summary.stats.treesSaved}
                  </span>
                  <span className="font-label text-[11px] text-on-surface-variant">Trees Saved</span>
                </div>
                <div className="rounded-xl bg-surface border border-outline-variant p-3 text-center">
                  <span className="block font-headline text-headline-md text-on-surface tabular-nums">
                    {summary.stats.studyHours}h
                  </span>
                  <span className="font-label text-[11px] text-on-surface-variant">Study Hours</span>
                </div>
              </div>

              {/* Instant Live Read Demo Strip */}
              <div className="rounded-xl bg-surface-container border border-outline-variant p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-label text-label-sm text-primary font-semibold">
                    Already finished a book? Log it in real time before emailing:
                  </p>
                  <select
                    aria-label="Choose book to mark as read"
                    value={selectedDemoBookId}
                    onChange={(e) => setSelectedDemoBookId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
                  >
                    {books.slice(0, 20).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} — {b.author}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={markingDemoBook}
                  onClick={handleQuickMarkRead}
                  className="min-h-[42px] px-4 rounded-full bg-secondary text-white font-label text-label-sm hover:opacity-95 transition-opacity shrink-0 whitespace-nowrap disabled:opacity-60"
                >
                  {markingDemoBook ? 'Logging...' : '+ Mark Book as Read'}
                </button>
              </div>

              {/* Recipient Email & Preview */}
              <div className="flex flex-col gap-3">
                <div>
                  <label
                    htmlFor="gmail-recipient"
                    className="block font-label text-label-sm text-on-surface mb-1"
                  >
                    Recipient Gmail Address
                  </label>
                  <input
                    id="gmail-recipient"
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                {/* Explicit Email Preview Box for Confirmation */}
                {emailPreview && (
                  <div className="rounded-xl border border-outline-variant bg-surface p-4 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-outline-variant">
                      <span className="font-label text-[11px] uppercase tracking-wider text-primary font-bold">
                        Confirmation Preview
                      </span>
                      <span className="font-mono text-[11px] text-on-surface-variant">
                        Live Snapshot
                      </span>
                    </div>
                    <p className="font-label text-label-md text-on-surface">
                      <strong>Subject:</strong> {emailPreview.subject}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-body text-on-surface-variant pt-1">
                      <div>
                        <p className="font-label text-on-surface font-semibold mb-1">
                          Books Read ({summary.booksRead.length} logged):
                        </p>
                        {summary.booksRead.length === 0 ? (
                          <p className="italic">None logged yet — click &ldquo;+ Mark Book as Read&rdquo; above to try it live!</p>
                        ) : (
                          <ul className="list-disc pl-4 space-y-0.5">
                            {summary.booksRead.slice(0, 5).map((b, i) => (
                              <li key={`${b.id}-${i}`} className="truncate">
                                {b.title}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <p className="font-label text-on-surface font-semibold mb-1">
                          Books Added ({summary.booksAdded.length}):
                        </p>
                        {summary.booksAdded.length === 0 ? (
                          <p className="italic">No books added by your account yet.</p>
                        ) : (
                          <ul className="list-disc pl-4 space-y-0.5">
                            {summary.booksAdded.slice(0, 5).map((b) => (
                              <li key={b.id} className="truncate">
                                {b.title} ({b.passportCode})
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Bar — Official Google Connect Button OR Explicit Confirm & Send */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-outline-variant">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-5 rounded-full bg-surface-container text-on-surface font-label text-label-md hover:bg-surface-container-high transition-colors"
                >
                  Cancel
                </button>

                {!hasGmailToken ? (
                  <button
                    type="button"
                    disabled={connectingGoogle}
                    onClick={handleConnectGmail}
                    className="inline-flex items-center justify-center gap-3 min-h-[44px] px-5 rounded-full bg-white text-[#1f1f1f] border border-[#747775] hover:bg-[#f8fafd] font-medium text-sm shadow-sm transition-colors disabled:opacity-60"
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
                    <span>{connectingGoogle ? 'Connecting Gmail...' : 'Sign in with Google to Send'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={handleConfirmAndSend}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md shadow-sm transition-colors disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[18px]">send</span>
                    <span>{sending ? 'Sending via Gmail...' : 'Confirm & Send to Gmail'}</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
