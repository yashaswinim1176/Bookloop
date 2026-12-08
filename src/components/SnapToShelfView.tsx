import React, { useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Book, BookCategory, BookMode, ScannedBookDraft } from '../types';
import { DESIGN_IMAGES, PRESET_SCANNED_BOOKS } from '../data/seedData';
import { BookCover } from './BookCover';

interface SnapToShelfViewProps {
  nextPassportNumber: number;
  onBack: () => void;
  onPublishBooks: (published: Book[], dropSpot: string) => void;
  onOpenPassport: (bookId: string) => void;
}

const DROP_SPOT_CHOICES = [
  { name: 'Banyan Brew Cafe', distanceMeters: 180 },
  { name: 'Oakwood Lobby', distanceMeters: 120 },
  { name: 'Corner Bean Cafe', distanceMeters: 210 },
  { name: 'Campus Desk', distanceMeters: 340 },
];

export const SnapToShelfView: React.FC<SnapToShelfViewProps> = ({
  nextPassportNumber,
  onBack,
  onPublishBooks,
  onOpenPassport,
}) => {
  const [flashOn, setFlashOn] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>(DESIGN_IMAGES.snapBookshelf4);
  const [isCustomPhoto, setIsCustomPhoto] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ScannedBookDraft[]>(PRESET_SCANNED_BOOKS);
  const [selectedSpot, setSelectedSpot] = useState<string>('Banyan Brew Cafe');
  const [publishedModalBooks, setPublishedModalBooks] = useState<Book[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleUpdateDraft = (id: string, patch: Partial<ScannedBookDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const handleRemoveDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const handleToggleMode = (id: string, mode: BookMode) => {
    handleUpdateDraft(id, { mode, listingType: mode === 'return' ? 'borrow' : 'exchange' });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setScanError('Please upload a JPG, PNG, or WebP photograph of your books.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setScanError('Image must be under 6 MB. Try a slightly lower-resolution photo.');
      return;
    }

    setScanError(null);
    setIsScanning(true);

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      setPreviewUrl(dataUrl);
      setIsCustomPhoto(true);

      try {
        const res = await fetch('/api/scan-shelf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: dataUrl,
            mimeType: file.type || 'image/jpeg',
          }),
        });

        const payload = (await res.json()) as {
          books?: {
            title: string;
            author: string;
            isbn?: string;
            format: string;
            category: string;
            isAcademic?: boolean;
            subject?: string;
            summary: string;
          }[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(payload.error || 'Could not recognize book spines in this image.');
        }

        const recognized = payload.books || [];
        if (recognized.length === 0) {
          setScanError(
            'No book titles were clearly readable in this photo. Try brighter lighting or a closer angle, or edit the fields below.'
          );
        } else {
          setDrafts(
            recognized.slice(0, 5).map((item, idx) => ({
              id: `ai-scan-${Date.now()}-${idx}`,
              title: item.title || `Book #${idx + 1}`,
              author: item.author || 'Unknown Author',
              format: item.format || 'Paperback',
              category:
                item.category === 'fiction' ||
                item.category === 'exam' ||
                item.category === 'engineering' ||
                item.category === 'academic'
                  ? (item.category as BookCategory)
                  : 'nonfiction',
              condition: 'good',
              listingType: 'borrow',
              summary: item.summary || 'Scanned via BookLoop AI Book Scanner.',
              mode: 'relay',
              isAcademic: Boolean(item.isAcademic),
              subject: item.subject || undefined,
            }))
          );
        }
      } catch (err) {
        setScanError(
          err instanceof Error
            ? err.message
            : 'AI recognition could not process this photo. You can edit the details below or retry.'
        );
      } finally {
        setIsScanning(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetSample = () => {
    setPreviewUrl(DESIGN_IMAGES.snapBookshelf4);
    setIsCustomPhoto(false);
    setScanError(null);
    setDrafts(PRESET_SCANNED_BOOKS);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePublish = () => {
    const validDrafts = drafts.filter((d) => d.title.trim() && d.author.trim());
    if (validDrafts.length === 0) {
      setScanError('Please ensure at least one book has a valid title and author before publishing.');
      return;
    }

    const spotObj =
      DROP_SPOT_CHOICES.find((s) => s.name === selectedSpot) || DROP_SPOT_CHOICES[0];

    const createdBooks: Book[] = validDrafts.map((draft, idx) => {
      const codeNum = nextPassportNumber + idx;
      const passportCode = `#BL-${codeNum}`;
      return {
        id: `bl-${Date.now()}-${idx}`,
        passportCode,
        title: draft.title.trim(),
        author: draft.author.trim(),
        coverUrl: draft.coverUrl,
        mode: draft.mode,
        listingType: draft.listingType || (draft.mode === 'relay' ? 'exchange' : 'borrow'),
        status: 'available',
        category: draft.category,
        condition: draft.condition || 'good',
        description: draft.summary,
        ownerId: 'current-user',
        ownerName: 'You',
        location: {
          name: spotObj.name,
          address: `${spotObj.name}, Greenview Circle, Bengaluru`,
          lat: 12.9716,
          lng: 77.5946,
        },
        hasDigitalBackup: false,
        dropSpot: spotObj.name,
        distanceMeters: spotObj.distanceMeters,
        distanceTraveledKm: 0.1,
        isAcademic: draft.isAcademic,
        university: draft.university,
        branch: draft.branch,
        semester: draft.semester,
        subject: draft.subject,
        journey: [
          {
            id: `stop-${codeNum}-1`,
            stopNumber: 1,
            dateLabel: 'TODAY',
            location: spotObj.name,
            readerName: 'You',
            statusLabel: 'Waiting Here',
            note: `Confirmed and published via Snap-to-Shelf AI Scanner. ${draft.summary}`,
            isCurrent: true,
            isOrigin: true,
          },
        ],
      };
    });

    onPublishBooks(createdBooks, spotObj.name);
    setPublishedModalBooks(createdBooks);
  };

  return (
    <div className="min-h-screen bg-surface-container/60 sm:py-gutter-lg flex justify-center">
      <div className="min-h-screen sm:min-h-0 sm:rounded-xl sm:border sm:border-outline-variant sm:shadow-xl overflow-hidden flex flex-col w-full max-w-md mx-auto bg-surface">
        {/* Top Half: Realistic Smartphone Camera Viewfinder */}
        <section
          aria-label="Book spine camera viewfinder"
          className="relative min-h-[340px] flex flex-col justify-between overflow-hidden bg-scrim"
        >
          <img
            src={previewUrl}
            alt="Home bookshelf with paperbacks lined up for spine scanning"
            referrerPolicy="no-referrer"
            className={`absolute inset-0 w-full h-full object-cover object-center transition-all duration-300 ${
              flashOn ? 'brightness-125' : ''
            }`}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-scrim/75 via-scrim/15 to-scrim/60" />

          {/* Top Viewfinder Controls */}
          <header className="relative z-10 flex items-center justify-between px-gutter-md pt-gutter-md pb-gutter-sm">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to BookLoop"
              className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-full bg-scrim/60 text-on-primary border border-surface/30 hover:bg-scrim/80 transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>

            <div className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full bg-scrim/70 text-on-primary border border-surface/25">
              <span className="material-symbols-outlined text-[16px] text-primary-container" aria-hidden="true">
                center_focus_strong
              </span>
              <span className="font-label text-label-md">Snap-to-Shelf AI</span>
            </div>

            <button
              type="button"
              aria-label="Toggle camera flash"
              aria-pressed={flashOn}
              onClick={() => setFlashOn((prev) => !prev)}
              className={`inline-flex items-center justify-center w-[44px] h-[44px] rounded-full text-on-primary border border-surface/30 hover:bg-scrim/80 transition-colors duration-state-change ${
                flashOn ? 'bg-primary' : 'bg-scrim/60'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                flash_on
              </span>
            </button>
          </header>

          {/* Spine Detection Bounding Boxes */}
          <div className="relative z-10 px-gutter-lg py-gutter-md flex-1 flex items-center justify-center">
            <div
              className="grid gap-gutter-sm w-full h-[180px]"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, Math.min(drafts.length, 5))}, minmax(0, 1fr))`,
              }}
            >
              {drafts.map((d, idx) => (
                <div
                  key={d.id}
                  className="relative rounded-sm border-2 border-primary-container bg-primary/20 flex flex-col justify-between p-gutter-xs"
                >
                  <span className="self-start px-gutter-xs rounded-sm bg-primary text-on-primary font-mono text-mono-sm tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="w-full h-1 bg-primary-container/80 rounded-full" />
                </div>
              ))}
            </div>
          </div>

          {/* Viewfinder Status Hint + Upload Photo Trigger */}
          <div className="relative z-10 px-gutter-md pb-gutter-lg flex flex-col items-center gap-gutter-sm">
            <span className="px-gutter-md py-gutter-xs rounded-full bg-scrim/75 text-on-primary font-label text-label-sm text-center">
              {isScanning
                ? 'Reading titles & authors with Gemini Vision AI...'
                : `${drafts.length} ${drafts.length === 1 ? 'book' : 'books'} detected • Review & confirm below`}
            </span>

            <div className="flex items-center gap-gutter-sm">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
                aria-label="Upload shelf photo for AI spine recognition"
              />
              <button
                type="button"
                disabled={isScanning}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-gutter-xs rounded-full bg-surface/90 text-on-surface border border-outline-variant hover:bg-surface font-label text-label-sm shadow-sm transition-colors disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">
                  add_a_photo
                </span>
                <span>{isScanning ? 'Scanning...' : 'Capture / Upload Photo'}</span>
              </button>

              {isCustomPhoto && (
                <button
                  type="button"
                  onClick={handleResetSample}
                  className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-gutter-xs rounded-full bg-scrim/75 text-on-primary border border-surface/25 hover:bg-scrim font-label text-label-sm transition-colors"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Bottom Sliding Sheet — Editable Confirmation Form */}
        <main className="relative z-20 -mt-gutter-md flex-1 bg-surface rounded-t-xl border-t border-outline-variant shadow-xl px-gutter-md pt-gutter-sm pb-gutter-lg flex flex-col gap-gutter-md">
          {/* Drag Handle */}
          <div className="flex justify-center py-gutter-xs" aria-hidden="true">
            <span className="w-[40px] h-[4px] rounded-full bg-outline" />
          </div>

          {scanError && (
            <div
              role="alert"
              className="rounded-md bg-secondary-container border border-secondary px-gutter-md py-gutter-sm text-on-secondary-container font-body text-body-sm"
            >
              {scanError}
            </div>
          )}

          {/* Sheet Header */}
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <h1 className="font-headline text-title-lg text-on-surface tabular-nums">
                Confirm {drafts.length} {drafts.length === 1 ? 'book' : 'books'}
              </h1>
              <p className="font-body text-body-sm text-on-surface-variant">
                Edit any detail below before publishing
              </p>
            </div>
            <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-primary-container text-on-primary-container font-label text-label-sm shrink-0">
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                auto_awesome
              </span>
              Editable AI Draft
            </span>
          </div>

          {/* Editable Recognized Book Cards */}
          <div className="flex flex-col gap-gutter-sm">
            {drafts.map((book, idx) => (
              <article
                key={book.id}
                className="bg-surface-card rounded-md border border-outline-variant p-gutter-sm shadow-sm flex flex-col gap-gutter-sm"
              >
                <div className="flex items-start gap-gutter-sm">
                  <div className="w-[48px] h-[64px] rounded-sm overflow-hidden bg-surface-container shrink-0">
                    <BookCover
                      src={book.coverUrl}
                      title={book.title}
                      author={book.author}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    <input
                      type="text"
                      value={book.title}
                      aria-label={`Title for book ${idx + 1}`}
                      onChange={(e) => handleUpdateDraft(book.id, { title: e.target.value })}
                      placeholder="Book Title"
                      className="w-full rounded border border-outline-variant bg-surface px-2 py-1 font-body text-body-sm font-semibold text-on-surface focus:outline-none focus:border-primary"
                    />
                    <input
                      type="text"
                      value={book.author}
                      aria-label={`Author for book ${idx + 1}`}
                      onChange={(e) => handleUpdateDraft(book.id, { author: e.target.value })}
                      placeholder="Author Name"
                      className="w-full rounded border border-outline-variant bg-surface px-2 py-1 font-body text-body-sm text-on-surface-variant focus:outline-none focus:border-primary"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveDraft(book.id)}
                    aria-label={`Remove ${book.title}`}
                    className="p-1 rounded-full text-on-surface-variant hover:text-secondary hover:bg-secondary-container/40 shrink-0"
                    title="Remove this item"
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                </div>

                {/* Category & Listing Type Selectors */}
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={book.category}
                    aria-label={`Category for ${book.title}`}
                    onChange={(e) =>
                      handleUpdateDraft(book.id, {
                        category: e.target.value as BookCategory,
                        isAcademic: e.target.value === 'engineering' || e.target.value === 'academic',
                      })
                    }
                    className="rounded border border-outline-variant bg-surface px-2 py-1.5 font-label text-label-sm text-on-surface"
                  >
                    <option value="engineering">Engineering / VTU</option>
                    <option value="nonfiction">Non-Fiction</option>
                    <option value="fiction">Fiction</option>
                    <option value="exam">Exam Prep / GATE</option>
                  </select>

                  <select
                    value={book.listingType || 'borrow'}
                    aria-label={`Listing type for ${book.title}`}
                    onChange={(e) =>
                      handleUpdateDraft(book.id, {
                        listingType: e.target.value as Book['listingType'],
                      })
                    }
                    className="rounded border border-outline-variant bg-surface px-2 py-1.5 font-label text-label-sm text-on-surface"
                  >
                    <option value="borrow">Borrow (14d)</option>
                    <option value="exchange">Exchange</option>
                    <option value="donate">Free Donation</option>
                  </select>
                </div>

                <div
                  className="grid grid-cols-2 gap-gutter-xs p-gutter-xs rounded-full bg-surface-container"
                  role="group"
                  aria-label={`Exchange mode for ${book.title}`}
                >
                  <button
                    type="button"
                    aria-pressed={book.mode === 'relay'}
                    onClick={() => handleToggleMode(book.id, 'relay')}
                    className={
                      book.mode === 'relay'
                        ? 'min-h-[38px] rounded-full bg-primary text-on-primary font-label text-label-sm transition-colors duration-state-change'
                        : 'min-h-[38px] rounded-full text-on-surface-variant hover:text-on-surface font-label text-label-sm transition-colors duration-state-change'
                    }
                  >
                    Relay Mode
                  </button>
                  <button
                    type="button"
                    aria-pressed={book.mode === 'return'}
                    onClick={() => handleToggleMode(book.id, 'return')}
                    className={
                      book.mode === 'return'
                        ? 'min-h-[38px] rounded-full bg-secondary-container text-on-secondary-container border border-secondary font-label text-label-sm transition-colors duration-state-change'
                        : 'min-h-[38px] rounded-full text-on-surface-variant hover:text-on-surface font-label text-label-sm transition-colors duration-state-change'
                    }
                  >
                    Return Mode
                  </button>
                </div>
              </article>
            ))}
          </div>

          {/* Drop-Spot Selector */}
          <div className="flex flex-col gap-gutter-xs pt-gutter-xs">
            <label htmlFor="drop-spot-select" className="font-label text-label-sm text-on-surface-variant">
              Selected Drop-Spot Crate
            </label>
            <div className="relative flex items-center bg-surface-card rounded-md border border-outline-variant min-h-[48px] px-gutter-md">
              <span className="material-symbols-outlined text-[20px] text-primary mr-gutter-sm shrink-0" aria-hidden="true">
                storefront
              </span>
              <select
                id="drop-spot-select"
                aria-label="Drop at location"
                value={selectedSpot}
                onChange={(e) => setSelectedSpot(e.target.value)}
                className="w-full border-0 bg-transparent font-label text-label-lg text-on-surface focus:outline-none focus:ring-0 py-gutter-sm pr-gutter-sm"
              >
                {DROP_SPOT_CHOICES.map((spot) => (
                  <option key={spot.name} value={spot.name}>
                    Drop at: {spot.name} ({spot.distanceMeters}m)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Primary Action Button (Explicit Confirmation) */}
          <button
            type="button"
            disabled={isScanning || drafts.length === 0}
            onClick={handlePublish}
            className="w-full inline-flex items-center justify-center gap-gutter-sm min-h-[48px] px-gutter-lg py-gutter-sm rounded-full bg-primary text-on-primary hover:bg-primary-hover active:scale-[0.98] transition-colors duration-state-change ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              qr_code_2
            </span>
            <span className="font-label text-label-lg">
              Publish {drafts.length} {drafts.length === 1 ? 'Book' : 'Books'} &amp; Print QR Codes
            </span>
          </button>
        </main>
      </div>

      {/* QR Codes Ready Modal */}
      {publishedModalBooks && (
        <div
          className="fixed inset-0 z-50 bg-scrim/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-gutter-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
        >
          <div className="bg-surface-card rounded-xl border border-outline-variant w-full max-w-sm p-gutter-lg shadow-xl flex flex-col gap-gutter-md">
            <div className="flex items-start justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-primary">QR Book Passports Ready</span>
                <h2 id="qr-modal-title" className="font-headline text-title-lg text-on-surface">
                  {publishedModalBooks.length}{' '}
                  {publishedModalBooks.length === 1 ? 'Book' : 'Books'} Published
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close QR dialog"
                onClick={() => {
                  setPublishedModalBooks(null);
                  onBack();
                }}
                className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-full bg-surface-container text-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <p className="font-body text-body-sm text-on-surface-variant">
              Slip each QR Book Passport inside the front cover before dropping at {selectedSpot}. Tap any code below to inspect its live passport.
            </p>

            <div className="grid grid-cols-2 gap-gutter-sm">
              {publishedModalBooks.map((book) => (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => {
                    setPublishedModalBooks(null);
                    onOpenPassport(book.id);
                  }}
                  className="bg-surface rounded-md border border-outline-variant p-gutter-sm flex items-center gap-gutter-sm hover:border-primary transition-colors text-left"
                >
                  <div className="shrink-0 bg-surface-card p-1 rounded border border-outline-variant">
                    <QRCodeSVG
                      value={`${typeof window !== 'undefined' ? window.location.origin : ''}/#passport/${book.id}`}
                      size={32}
                      fgColor="#1A1D1A"
                      bgColor="#FFFFFF"
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="block font-mono text-mono-sm text-on-surface">
                      {book.passportCode}
                    </span>
                    <span className="block font-body text-body-sm text-on-surface-variant truncate">
                      {book.title}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setPublishedModalBooks(null);
                onBack();
              }}
              className="w-full min-h-[44px] rounded-full bg-primary text-on-primary font-label text-label-lg hover:bg-primary-hover"
            >
              Done &amp; View Catalog
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
