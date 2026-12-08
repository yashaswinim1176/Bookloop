import React, { useEffect, useState } from 'react';
import { Book, UserProfile } from '../types';
import { apiFetch } from '../lib/api';
import { BookCover } from './BookCover';

interface AvailabilityForecast {
  bookId: string;
  bookStatus: string;
  ownerName: string;
  ownerApprovalRate: number;
  pendingQueueCount: number;
  approvalChancePct: number;
  verdictLabel: string;
  estimatedResponseWindow: string;
  earliestPickupDate: string;
  expectedWaitDays: number;
  ownerOkayStatus: 'not_requested' | 'waiting' | 'approved' | 'declined';
  existingRequestId: string | null;
}

interface BorrowOrExchangeModalProps {
  book: Book | null;
  currentUser: UserProfile | null;
  userOwnedBooks: Book[];
  userLocation?: { lat: number; lng: number } | null;
  onClose: () => void;
  onOpenAddBook?: () => void;
  onSubmitRequest: (payload: {
    bookId: string;
    offeredBookId?: string;
    preferredDate?: string;
    note?: string;
  }) => Promise<void> | void;
}

function calcKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
}

function formatReadableDate(iso: string): string {
  if (!iso) return 'Today';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

export const BorrowOrExchangeModal: React.FC<BorrowOrExchangeModalProps> = ({
  book,
  currentUser,
  userOwnedBooks,
  userLocation,
  onClose,
  onOpenAddBook,
  onSubmitRequest,
}) => {
  const availableOwned = userOwnedBooks.filter((b) => b.status === 'available' || b.status === 'requested');
  const [selectedOfferedBookId, setSelectedOfferedBookId] = useState<string>(
    availableOwned[0]?.id || ''
  );
  const [preferredDate, setPreferredDate] = useState<string>(addDaysIso(0));
  const [requestNote, setRequestNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forecast, setForecast] = useState<AvailabilityForecast | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(false);

  useEffect(() => {
    setSelectedOfferedBookId(availableOwned[0]?.id || '');
    setErrorMsg(null);
    setRequestNote('');
    setPreferredDate(addDaysIso(0));
  }, [book?.id, availableOwned.length]);

  useEffect(() => {
    if (!book?.id) {
      setForecast(null);
      return;
    }
    let active = true;
    setLoadingForecast(true);
    apiFetch<AvailabilityForecast>(`/api/books/${book.id}/availability-forecast`)
      .then((data) => {
        if (!active) return;
        setForecast(data);
        if (data.earliestPickupDate) {
          setPreferredDate(data.earliestPickupDate);
        }
      })
      .catch(() => {
        if (!active) return;
        setForecast(null);
      })
      .finally(() => {
        if (active) setLoadingForecast(false);
      });
    return () => {
      active = false;
    };
  }, [book?.id]);

  if (!book || !currentUser) return null;

  const isExchange = book.listingType === 'exchange';
  const isDonate = book.listingType === 'donate';
  const originLat = userLocation?.lat ?? 12.9716;
  const originLng = userLocation?.lng ?? 77.5946;
  const liveDistanceKm = calcKm(originLat, originLng, book.location.lat, book.location.lng);
  const walkMins = Math.max(1, Math.round((liveDistanceKm / 4.8) * 60));

  // Adjust live day-specific probability when user selects a date earlier or later than earliestPickupDate
  const baseChance = forecast?.approvalChancePct ?? (book.status === 'available' ? 92 : 68);
  const dayAdjustedChance = (() => {
    if (!forecast?.earliestPickupDate || !preferredDate) return baseChance;
    if (preferredDate < forecast.earliestPickupDate) {
      return Math.max(25, baseChance - 28);
    }
    if (preferredDate > forecast.earliestPickupDate) {
      return Math.min(97, baseChance + 4);
    }
    return baseChance;
  })();

  const dayPredictionText = (() => {
    if (!forecast) return `Checking real-time availability for ${formatReadableDate(preferredDate)}...`;
    if (forecast.ownerOkayStatus === 'approved') {
      return `${book.ownerName} already approved your request! Ready for pickup.`;
    }
    if (forecast.ownerOkayStatus === 'declined') {
      return `${book.ownerName} could not approve your previous request. Try choosing a later day or another nearby copy.`;
    }
    if (preferredDate < forecast.earliestPickupDate) {
      return `Tight slot on ${formatReadableDate(preferredDate)} — earliest likely handoff is ${formatReadableDate(
        forecast.earliestPickupDate
      )}.`;
    }
    return `Good chance to get this copy on ${formatReadableDate(
      preferredDate
    )}. ${book.ownerName}’s confirmation will appear live on your Profile.`;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (isExchange && !selectedOfferedBookId) {
      setErrorMsg('Please list at least one available book on your shelf before proposing an exchange.');
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmitRequest({
        bookId: book.id,
        offeredBookId: isExchange ? selectedOfferedBookId : undefined,
        preferredDate,
        note: requestNote.trim() || undefined,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not send request. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/65 backdrop-blur-sm flex items-center justify-center p-gutter-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-modal-title"
    >
      <div className="bg-surface-card rounded-2xl border border-outline-variant max-w-lg w-full p-gutter-lg shadow-2xl flex flex-col gap-gutter-md max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-gutter-sm pb-gutter-xs border-b border-outline-variant">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-primary uppercase tracking-wide">
              {isExchange
                ? 'Book Exchange Request'
                : isDonate
                ? 'Claim Community Donation'
                : 'Borrow Request • Zero Late Fees'}
            </span>
            <h3 id="request-modal-title" className="font-headline text-title-lg text-on-surface">
              {book.title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="inline-flex items-center justify-center w-[40px] h-[40px] rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Selected Book Overview + Live Distance Strip */}
        <div className="flex items-start gap-gutter-md p-gutter-sm rounded-xl bg-surface border border-outline-variant">
          <div className="w-[64px] h-[86px] rounded overflow-hidden bg-surface-container shrink-0">
            <BookCover
              src={book.coverUrl}
              title={book.title}
              author={book.author}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <span className="font-mono text-mono-sm text-primary">{book.passportCode}</span>
            <h4 className="font-headline text-[15px] text-on-surface truncate">{book.title}</h4>
            <p className="font-body text-body-sm text-on-surface-variant truncate">{book.author}</p>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-on-surface-variant mt-1">
              <span>Owner: {book.ownerName}</span>
              <span>• Pickup: {book.dropSpot}</span>
            </div>
            <div className="inline-flex items-center gap-1.5 mt-1 text-[12px] font-label text-primary font-semibold">
              <span className="material-symbols-outlined text-[15px]">route</span>
              <span>
                {liveDistanceKm.toFixed(2)} km away (~{walkMins} min walk)
              </span>
            </div>
          </div>
        </div>

        {/* Real-Time Availability & Owner Approval Forecast Card */}
        <div className="rounded-xl border border-primary/30 bg-primary-container/45 p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-primary">
                event_available
              </span>
              <span className="font-label text-label-sm font-bold text-on-surface">
                Live Availability &amp; Owner Approval Forecast
              </span>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-label font-bold ${
                dayAdjustedChance >= 80
                  ? 'bg-primary text-on-primary'
                  : dayAdjustedChance >= 55
                  ? 'bg-amber-600 text-white'
                  : 'bg-secondary text-white'
              }`}
            >
              {loadingForecast ? '...' : `${dayAdjustedChance}% Likely`}
            </span>
          </div>

          {/* Probability Progress Bar */}
          <div className="w-full h-2 rounded-full bg-surface overflow-hidden border border-outline-variant">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                dayAdjustedChance >= 80
                  ? 'bg-primary'
                  : dayAdjustedChance >= 55
                  ? 'bg-amber-500'
                  : 'bg-secondary'
              }`}
              style={{ width: `${Math.min(100, Math.max(12, dayAdjustedChance))}%` }}
            />
          </div>

          <p className="font-body text-[12px] text-on-surface leading-snug">{dayPredictionText}</p>

          <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-label text-on-surface-variant">
            <div className="bg-surface rounded-lg px-2.5 py-1.5 border border-outline-variant">
              <span className="block text-[10px] uppercase opacity-75">Owner Approval</span>
              <span className="font-semibold text-on-surface">
                {forecast
                  ? `${forecast.ownerApprovalRate}% OK rate • ${
                      forecast.ownerOkayStatus === 'approved'
                        ? 'Approved ✓'
                        : forecast.ownerOkayStatus === 'waiting'
                        ? 'Waiting for OK'
                        : forecast.ownerOkayStatus === 'declined'
                        ? 'Declined'
                        : 'Pending your request'
                    }`
                  : 'Checking...'}
              </span>
            </div>
            <div className="bg-surface rounded-lg px-2.5 py-1.5 border border-outline-variant">
              <span className="block text-[10px] uppercase opacity-75">Queue &amp; Response</span>
              <span className="font-semibold text-on-surface">
                {forecast
                  ? `${forecast.pendingQueueCount} ahead • ${forecast.estimatedResponseWindow}`
                  : 'Syncing live...'}
              </span>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg bg-secondary-container border border-secondary px-3.5 py-2.5 text-on-secondary-container font-body text-body-sm"
          >
            {errorMsg}
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
          {/* Preferred Pickup Day Selector */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="preferred-pickup-date" className="font-label text-label-sm text-on-surface">
              When do you want to pick up this book?
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: 'Today', date: addDaysIso(0) },
                { label: 'Tomorrow', date: addDaysIso(1) },
                { label: '+2 Days', date: addDaysIso(2) },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setPreferredDate(opt.date)}
                  className={`px-3 py-1.5 rounded-full text-xs font-label border transition-colors ${
                    preferredDate === opt.date
                      ? 'bg-primary text-on-primary border-primary font-semibold'
                      : 'bg-surface border-outline-variant text-on-surface hover:bg-surface-container'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              <input
                id="preferred-pickup-date"
                type="date"
                min={addDaysIso(0)}
                value={preferredDate}
                onChange={(e) => setPreferredDate(e.target.value)}
                className="rounded-full border border-outline-variant bg-surface px-3 py-1 text-xs font-label text-on-surface"
              />
            </div>
          </div>

          {isExchange && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="offered-book-select" className="font-label text-label-sm text-on-surface">
                Choose a book from your shelf to offer in exchange:
              </label>
              {availableOwned.length > 0 ? (
                <select
                  id="offered-book-select"
                  value={selectedOfferedBookId}
                  onChange={(e) => setSelectedOfferedBookId(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-outline-variant bg-surface px-gutter-md font-label text-label-md text-on-surface"
                >
                  {availableOwned.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} by {b.author} ({b.condition.replace('_', ' ')})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="p-gutter-sm rounded-lg bg-secondary-container border border-secondary text-on-secondary-container font-body text-body-sm flex flex-col gap-2">
                  <span>
                    List at least one book on your BookLoop shelf to propose a verified exchange.
                  </span>
                  {onOpenAddBook && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAddBook();
                      }}
                      className="self-start px-3 py-1.5 rounded-full bg-primary text-on-primary font-label text-label-sm"
                    >
                      + List a Book Now
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Friendly Note */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="request-note" className="font-label text-label-sm text-on-surface">
              Message to book owner ({book.ownerName}):
            </label>
            <textarea
              id="request-note"
              rows={2}
              value={requestNote}
              onChange={(e) => setRequestNote(e.target.value)}
              placeholder={
                isExchange
                  ? 'Hi! I’d love to trade for your copy. Let me know if my offered book works for you!'
                  : 'Hi! Can I pick this up on my chosen day? I will return it safely to the drop-spot.'
              }
              className="w-full rounded-lg border border-outline-variant bg-surface p-gutter-sm font-body text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* Drop-Spot Safety Note */}
          <div className="p-gutter-sm rounded-lg bg-primary-container text-on-primary-container flex items-start gap-2 text-[12px] font-body">
            <span className="material-symbols-outlined text-[18px] text-primary shrink-0 mt-0.5">
              shield
            </span>
            <span>
              Once submitted, track live distance &amp; route immediately and view{' '}
              <strong>{book.ownerName}’s approval status</strong> in real time on your Profile.
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-gutter-sm pt-gutter-xs">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-gutter-md rounded-full bg-surface-container text-on-surface font-label text-label-md hover:bg-surface-container-high transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (isExchange && availableOwned.length === 0)}
              className="min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover transition-colors shadow-sm disabled:opacity-50"
            >
              {isSubmitting
                ? 'Sending Request...'
                : isExchange
                ? 'Propose Exchange'
                : isDonate
                ? 'Claim Free Book'
                : 'Confirm Borrow Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
