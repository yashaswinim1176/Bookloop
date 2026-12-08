import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Book } from '../types';
import { ALL_DROP_SPOT_OPTIONS } from '../data/seedData';
import { BookCover } from './BookCover';

interface BookPassportViewProps {
  book: Book;
  onBack: () => void;
  onRequestBook?: (book: Book) => void;
  onCheckout: (bookId: string) => Promise<boolean> | void;
  onDropAtCrate: (bookId: string, dropSpot: string, distanceMeters: number) => Promise<boolean> | void;
  onAddMarginNote: (bookId: string, noteText: string, consentedPublic?: boolean) => void;
}

export const BookPassportView: React.FC<BookPassportViewProps> = ({
  book,
  onBack,
  onRequestBook,
  onCheckout,
  onDropAtCrate,
  onAddMarginNote,
}) => {
  const [noteInput, setNoteInput] = useState('');
  const [consentPublic, setConsentPublic] = useState(true);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showDropPicker, setShowDropPicker] = useState(false);
  const [selectedDropSpot, setSelectedDropSpot] = useState(
    ALL_DROP_SPOT_OPTIONS.find((s) => s.name === book.dropSpot)?.name || ALL_DROP_SPOT_OPTIONS[0].name
  );
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [isDropping, setIsDropping] = useState(false);

  const isCheckedOut = book.status === 'checked_out' || book.status === 'borrowed';

  const handleCheckoutClick = async () => {
    if (isCheckingOut) return;
    setIsCheckingOut(true);
    try {
      await onCheckout(book.id);
    } finally {
      setIsCheckingOut(false);
    }
  };

  const handleSubmitNote = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteInput.trim();
    if (!trimmed) return;
    onAddMarginNote(book.id, trimmed, consentPublic);
    setNoteInput('');
  };

  const handleConfirmDrop = async () => {
    if (isDropping) return;
    const chosen =
      ALL_DROP_SPOT_OPTIONS.find((s) => s.name === selectedDropSpot) || ALL_DROP_SPOT_OPTIONS[0];
    setIsDropping(true);
    try {
      const ok = await onDropAtCrate(book.id, chosen.name, chosen.distanceMeters);
      if (ok !== false) {
        setShowDropPicker(false);
      }
    } finally {
      setIsDropping(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-surface flex flex-col">
      {/* Full-Width Landscape Contextual Header */}
      <header className="sticky top-0 z-30 w-full bg-surface/95 backdrop-blur-md border-b border-outline-variant">
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-8 h-[68px] flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to BookLoop"
            className="inline-flex items-center gap-2 min-h-[42px] px-3 sm:px-4 rounded-full bg-surface-card border border-outline-variant text-on-surface hover:bg-surface-container transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              arrow_back
            </span>
            <span className="hidden sm:inline font-label text-label-md">Back to Library</span>
          </button>

          <div className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-surface-card border border-outline-variant">
            <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
              qr_code_2
            </span>
            <span className="font-mono text-mono-sm text-on-surface tracking-wide">
              PASSPORT {book.passportCode}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            aria-label="Show printable QR Book Passport"
            className="inline-flex items-center gap-2 min-h-[42px] px-3 sm:px-4 rounded-full bg-primary-container text-primary hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              verified
            </span>
            <span className="hidden sm:inline font-label text-label-md">QR Sticker</span>
          </button>
        </div>
      </header>

      {/* Wide Landscape Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-8 py-6 sm:py-10 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
        {/* Left Landscape Column: Book Overview & Primary Actions */}
        <div className="lg:col-span-5 flex flex-col gap-6 lg:sticky lg:top-[96px]">
          {/* Book Overview Card */}
          <section
            aria-label="Book overview"
            className="bg-surface-card rounded-xl border border-outline-variant p-6 sm:p-7 shadow-sm flex flex-col gap-6"
          >
            <div className="flex flex-col sm:flex-row items-start gap-5 sm:gap-6">
              <div className="w-[132px] sm:w-[152px] aspect-[3/4] rounded-lg overflow-hidden bg-surface-container border border-outline-variant shadow-sm shrink-0">
                <BookCover
                  src={book.coverUrl}
                  title={book.title}
                  author={book.author}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="flex-1 min-w-0 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-label text-label-sm ${
                      book.mode === 'relay'
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-secondary-container text-on-secondary-container'
                    }`}
                  >
                    {book.listingType === 'exchange'
                      ? 'Exchange'
                      : book.listingType === 'donate'
                      ? 'Free Donation'
                      : 'Borrow (14d)'}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-surface-container text-on-surface font-mono text-[11px] uppercase">
                    {book.status.replace('_', ' ')}
                  </span>
                </div>

                <h1 className="font-headline text-headline-md sm:text-[28px] sm:leading-[1.2] text-on-surface">
                  {book.title}
                </h1>
                <p className="font-body text-body-md text-on-surface-variant">{book.author}</p>

                {book.description && (
                  <p className="font-body text-body-sm text-on-surface-variant/90 leading-relaxed line-clamp-3">
                    {book.description}
                  </p>
                )}

                <div className="flex items-center gap-1.5 pt-1 text-on-surface-variant">
                  <span className="material-symbols-outlined text-[18px] text-primary shrink-0" aria-hidden="true">
                    location_on
                  </span>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {isCheckedOut ? `Checked out from ${book.dropSpot}` : `Currently at ${book.dropSpot}`}
                  </p>
                </div>
              </div>
            </div>

            {/* Live Passport Badge */}
            <div className="rounded-lg bg-surface-container border border-outline-variant px-4 py-3 flex items-center gap-3">
              <span className="material-symbols-outlined text-[20px] text-primary shrink-0" aria-hidden="true">
                route
              </span>
              <span className="font-label text-label-md text-on-surface tabular-nums">
                Stop #{book.journey.length} • {book.dropSpot} • {book.distanceTraveledKm.toFixed(1)} km traveled
              </span>
            </div>
          </section>

          {/* Primary Action Bar */}
          <section aria-label="Book actions" className="flex flex-col gap-3">
            {!isCheckedOut ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
                {onRequestBook && (book.status === 'available' || book.status === 'requested') && (
                  <button
                    type="button"
                    onClick={() => onRequestBook(book)}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[50px] px-5 py-3 rounded-full bg-primary text-on-primary hover:bg-primary-hover active:scale-[0.98] transition-colors duration-state-change ease-out shadow-sm"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      {book.listingType === 'exchange'
                        ? 'swap_horiz'
                        : book.listingType === 'donate'
                        ? 'volunteer_activism'
                        : 'bookmark_add'}
                    </span>
                    <span className="font-label text-label-lg">
                      {book.listingType === 'exchange'
                        ? 'Request Book Exchange'
                        : book.listingType === 'donate'
                        ? 'Request Free Donation'
                        : 'Request to Borrow'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCheckoutClick}
                  disabled={isCheckingOut}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[50px] px-5 py-3 rounded-full bg-primary-container text-on-primary-container hover:bg-surface-container-high active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed transition-colors duration-state-change ease-out border border-primary/20"
                >
                  <span
                    className={`material-symbols-outlined text-[20px] ${isCheckingOut ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  >
                    {isCheckingOut ? 'progress_activity' : 'menu_book'}
                  </span>
                  <span className="font-label text-label-lg">
                    {isCheckingOut ? 'Checking Out...' : 'Check Out at Crate Now'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => setShowDropPicker((prev) => !prev)}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[50px] px-6 py-3 rounded-full bg-primary-hover text-on-primary active:scale-[0.98] transition-colors duration-state-change ease-out shadow-sm"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    check_circle
                  </span>
                  <span className="font-label text-label-lg">
                    Checked Out — Return / Drop at Crate
                  </span>
                </button>

                {showDropPicker && (
                  <div className="bg-surface-card rounded-xl border border-outline-variant p-5 flex flex-col gap-3 shadow-sm">
                    <label htmlFor="passport-drop-select" className="font-label text-label-sm text-on-surface-variant">
                      Passing it forward? Choose Drop-Spot crate:
                    </label>
                    <select
                      id="passport-drop-select"
                      value={selectedDropSpot}
                      onChange={(e) => setSelectedDropSpot(e.target.value)}
                      className="w-full rounded-lg border border-outline-variant bg-surface px-4 py-2.5 font-label text-label-md text-on-surface"
                    >
                      {ALL_DROP_SPOT_OPTIONS.map((opt) => (
                        <option key={opt.name} value={opt.name}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isDropping}
                      onClick={handleConfirmDrop}
                      className="min-h-[46px] rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover disabled:opacity-60 transition-colors"
                    >
                      {isDropping ? 'Recording Drop-Off...' : `Confirm Drop at ${selectedDropSpot}`}
                    </button>
                  </div>
                )}

                <div className="rounded-lg bg-primary-container border border-outline-variant px-4 py-3 flex items-center gap-3">
                  <span className="material-symbols-outlined text-[18px] text-primary shrink-0" aria-hidden="true">
                    check_circle
                  </span>
                  <p className="font-body text-body-sm text-on-primary-container">
                    Checked out! Enjoy reading—drop it at any BookLoop crate when you finish.
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right Landscape Column: Neighborhood Journey Timeline & Inline Note */}
        <div className="lg:col-span-7 bg-surface-card rounded-xl border border-outline-variant p-6 sm:p-8 shadow-sm flex flex-col gap-6">
          <section aria-label="Neighborhood journey timeline" className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-4 pb-3 border-b border-outline-variant/70">
              <div>
                <h2 className="font-headline text-title-lg sm:text-[22px] text-on-surface">
                  Neighborhood Journey
                </h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Every reader stop, crate drop-off, and shared note recorded in this passport
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-surface-container font-label text-label-sm text-on-surface tabular-nums shrink-0">
                {book.journey.length} {book.journey.length === 1 ? 'stop' : 'stops'}
              </span>
            </div>

            <div className="relative pl-gutter-lg flex flex-col gap-4 before:content-[''] before:absolute before:left-[11px] before:top-gutter-sm before:bottom-gutter-sm before:border-l-2 before:border-dotted before:border-outline">
              {book.journey.map((stop) => {
                const isWaiting = Boolean(stop.isCurrent && !isCheckedOut);
                return (
                  <article key={stop.id} className="relative">
                    {isWaiting ? (
                      <span className="absolute -left-gutter-lg top-gutter-xs w-[24px] h-[24px] rounded-full bg-secondary-container border-2 border-secondary inline-flex items-center justify-center">
                        <span className="w-[8px] h-[8px] rounded-full bg-secondary" />
                      </span>
                    ) : (
                      <span className="absolute -left-gutter-lg top-gutter-xs w-[24px] h-[24px] rounded-full bg-primary text-on-primary inline-flex items-center justify-center">
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                          {stop.isOrigin ? 'home' : stop.statusLabel === 'Margin Note' ? 'edit' : 'check'}
                        </span>
                      </span>
                    )}

                    <div
                      className={`bg-surface rounded-lg border p-4 sm:p-5 flex flex-col gap-1.5 ${
                        stop.statusLabel === 'Margin Note' ? 'border-primary' : 'border-outline-variant'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span
                          className={`font-mono text-mono-sm ${
                            isWaiting ? 'text-on-secondary-container' : 'text-primary'
                          }`}
                        >
                          {stop.statusLabel === 'Margin Note'
                            ? `READER MARGIN NOTE • ${stop.dateLabel}`
                            : `STOP #${stop.stopNumber} • ${stop.dateLabel}`}
                        </span>
                        <span
                          className={`font-label text-label-sm ${
                            isWaiting ? 'text-primary' : 'text-on-surface-variant'
                          }`}
                        >
                          {stop.readerName}
                        </span>
                      </div>
                      {stop.location && (
                        <h3 className="font-body text-title-md text-on-surface">{stop.location}</h3>
                      )}
                      <p className="font-body text-body-sm text-on-surface text-pretty leading-relaxed">
                        {stop.note}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Subtle "+ Add your favorite quote or tip" Input */}
          <section aria-label="Add a margin note" className="pt-2 border-t border-outline-variant/70 flex flex-col gap-2">
            <form
              onSubmit={handleSubmitNote}
              className="bg-surface rounded-lg border border-outline-variant p-2 flex items-center gap-2 shadow-sm"
            >
              <input
                id="margin-note-input"
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                aria-label="Add your favorite quote or tip"
                placeholder="+ Add your favorite quote or tip"
                className="flex-1 min-w-0 border-0 bg-transparent text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-0 py-2 px-3"
              />
              <button
                type="submit"
                aria-label="Post margin note"
                className="inline-flex items-center justify-center min-h-[42px] px-5 rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md shrink-0 transition-colors duration-state-change"
              >
                Post
              </button>
            </form>
            <label className="inline-flex items-center gap-2 px-1 text-[12px] font-body text-on-surface-variant cursor-pointer">
              <input
                type="checkbox"
                checked={consentPublic}
                onChange={(e) => setConsentPublic(e.target.checked)}
                className="w-3.5 h-3.5 accent-primary"
              />
              <span>Share my first name &amp; note publicly inside this QR Book Passport</span>
            </label>
          </section>
        </div>
      </main>

      {/* Printable QR Passport Modal */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 bg-scrim/60 backdrop-blur-sm flex items-center justify-center p-gutter-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="passport-qr-title"
        >
          <div className="bg-surface-card rounded-xl border border-outline-variant max-w-sm w-full p-gutter-lg shadow-xl flex flex-col items-center text-center gap-gutter-md">
            <div className="w-full flex items-center justify-between">
              <span className="font-mono text-mono-sm text-primary">PASSPORT {book.passportCode}</span>
              <button
                type="button"
                aria-label="Close QR Passport popup"
                onClick={() => setShowQrModal(false)}
                className="inline-flex items-center justify-center w-[40px] h-[40px] rounded-full bg-surface-container text-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="bg-surface p-gutter-lg rounded-lg border border-outline-variant">
              <QRCodeSVG
                value={`${typeof window !== 'undefined' ? window.location.origin : ''}/#passport/${book.id}`}
                size={168}
                fgColor="#1A1D1A"
                bgColor="#FAF8F4"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <h2 id="passport-qr-title" className="font-headline text-title-lg text-on-surface">
                {book.title}
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Inside-cover sticker for BookLoop crates. Any neighbor can scan to check out or read margin notes.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="w-full min-h-[44px] rounded-full bg-primary text-on-primary font-label text-label-lg hover:bg-primary-hover"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
