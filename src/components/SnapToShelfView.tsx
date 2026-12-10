import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { QRCodeSVG } from 'qrcode.react';
import { Book, BookCategory, BookMode, ScannedBookDraft } from '../types';
import { ALL_DROP_SPOT_OPTIONS, DESIGN_IMAGES, DROP_SPOTS } from '../data/seedData';
import { BookCover } from './BookCover';

interface SnapToShelfViewProps {
  nextPassportNumber: number;
  onBack: () => void;
  onPublishBooks: (published: Book[], dropSpot: string) => void;
  onOpenPassport: (bookId: string) => void;
}

const DROP_SPOT_CHOICES = ALL_DROP_SPOT_OPTIONS;

function createBlankDraft(): ScannedBookDraft {
  return {
    id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    author: '',
    format: 'Paperback',
    category: 'nonfiction',
    condition: 'good',
    listingType: 'borrow',
    summary: '',
    mode: 'relay',
    isAcademic: false,
  };
}

function normalizeIsbn(raw: string): string {
  return raw.replace(/[^0-9Xx]/g, '').toUpperCase();
}

async function lookupBookByIsbn(rawCode: string): Promise<ScannedBookDraft> {
  const isbn = normalizeIsbn(rawCode);
  let title = '';
  let author = '';
  let coverUrl: string | undefined;
  let summary = `Scanned ISBN ${isbn}.`;
  let category: BookCategory = 'nonfiction';

  // 1. Try Open Library API (no API key needed)
  try {
    const olRes = await fetch(
      `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
    );
    if (olRes.ok) {
      const olJson = (await olRes.json()) as Record<string, any>;
      const entry = olJson[`ISBN:${isbn}`];
      if (entry) {
        title = entry.title || '';
        author = Array.isArray(entry.authors) && entry.authors[0]?.name ? entry.authors[0].name : '';
        coverUrl = entry.cover?.medium || entry.cover?.large || entry.cover?.small;
      }
    }
  } catch {
    // Continue to Google Books fallback
  }

  // 2. Try Google Books public volumes endpoint if title/author still missing
  if (!title || !author) {
    try {
      const gbRes = await fetch(
        `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}`
      );
      if (gbRes.ok) {
        const gbJson = (await gbRes.json()) as { items?: any[] };
        const info = gbJson.items?.[0]?.volumeInfo;
        if (info) {
          title = title || info.title || '';
          author = author || (Array.isArray(info.authors) ? info.authors.join(', ') : '');
          coverUrl =
            coverUrl ||
            info.imageLinks?.thumbnail?.replace(/^http:/, 'https:') ||
            info.imageLinks?.smallThumbnail?.replace(/^http:/, 'https:');
          if (info.description) {
            summary = String(info.description).slice(0, 140);
          }
          const cats = Array.isArray(info.categories) ? info.categories.join(' ').toLowerCase() : '';
          if (cats.includes('fiction')) category = 'fiction';
          else if (cats.includes('computer') || cats.includes('engineer') || cats.includes('math')) {
            category = 'engineering';
          }
        }
      }
    } catch {
      // Fall back to editable ISBN draft
    }
  }

  return {
    id: `isbn-${isbn}-${Date.now()}`,
    title: title || `Book (ISBN ${isbn})`,
    author: author || '',
    coverUrl,
    format: 'Paperback',
    category,
    condition: 'good',
    listingType: 'borrow',
    summary,
    mode: 'relay',
    isAcademic: category === 'engineering',
  };
}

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
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ScannedBookDraft[]>([]);
  const [manualIsbn, setManualIsbn] = useState('');
  const [isbnBusy, setIsbnBusy] = useState(false);
  const [selectedSpot, setSelectedSpot] = useState<string>(DROP_SPOT_CHOICES[0]?.name || 'Banyan Brew Cafe');
  const [publishedModalBooks, setPublishedModalBooks] = useState<Book[] | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastScannedCodeRef = useRef<string | null>(null);
  const barcodeLoopRef = useRef<number | null>(null);
  const barcodeBusyRef = useRef(false);

  const stopLiveCamera = () => {
    if (barcodeLoopRef.current !== null) {
      window.clearInterval(barcodeLoopRef.current);
      barcodeLoopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      if (barcodeLoopRef.current !== null) {
        window.clearInterval(barcodeLoopRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleDetectedBarcode = async (rawCode: string) => {
    const clean = normalizeIsbn(rawCode);
    if (!clean || clean.length < 10 || lastScannedCodeRef.current === clean) return;
    lastScannedCodeRef.current = clean;

    setScanNotice(`Barcode detected (${clean}) — fetching book details...`);
    setIsScanning(true);
    try {
      const bookDraft = await lookupBookByIsbn(clean);
      setDrafts((prev) => [...prev, bookDraft]);
      setScanNotice(`Added "${bookDraft.title}" from barcode ${clean}.`);
    } finally {
      setIsScanning(false);
    }
  };

  const detectBarcodeFromCanvas = async (canvas: HTMLCanvasElement): Promise<string | null> => {
    // 1. Native BarcodeDetector if available
    const BarcodeDetectorCtor = (window as any).BarcodeDetector;
    if (BarcodeDetectorCtor) {
      try {
        const detector = new BarcodeDetectorCtor({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
        });
        const detected = await detector.detect(canvas);
        if (Array.isArray(detected) && detected[0]?.rawValue) {
          return String(detected[0].rawValue);
        }
      } catch {
        // Fallback to ZXing
      }
    }

    // 2. ZXing pure-JS barcode reader fallback with TRY_HARDER + ISBN formats
    try {
      const hints = new Map();
      hints.set(DecodeHintType.TRY_HARDER, true);
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128,
        BarcodeFormat.QR_CODE,
      ]);
      const reader = new BrowserMultiFormatReader(hints);
      const result = reader.decodeFromCanvas(canvas);
      const text = result?.getText?.();
      if (text) return text;
    } catch {
      // No barcode in frame
    }
    return null;
  };

  const detectBarcodeFromDataUrl = async (dataUrl: string): Promise<string | null> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const code = await detectBarcodeFromCanvas(canvas);
        resolve(code);
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  };

  const startLiveCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanNotice('Live camera is not supported in this browser. Use Upload Photo or Add Book Manually.');
      return;
    }
    setScanNotice(null);
    lastScannedCodeRef.current = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);

      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });

      // Continuous live barcode scanner every 400ms
      barcodeLoopRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        if (!video || !video.videoWidth || !video.videoHeight || barcodeBusyRef.current) return;
        barcodeBusyRef.current = true;
        try {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const code = await detectBarcodeFromCanvas(canvas);
            if (code) {
              await handleDetectedBarcode(code);
            }
          }
        } finally {
          barcodeBusyRef.current = false;
        }
      }, 400);
    } catch {
      setScanNotice('Camera permission is blocked. Allow camera access in your browser, upload a photo, or add details manually.');
    }
  };

  const scanImageDataUrl = async (dataUrl: string, mimeType: string) => {
    setPreviewUrl(dataUrl);
    setIsCustomPhoto(true);
    setScanNotice(null);
    setIsScanning(true);

    try {
      // Step 1: Local barcode detection first (works without any API key)
      const detectedBarcode = await detectBarcodeFromDataUrl(dataUrl);
      if (detectedBarcode) {
        const bookDraft = await lookupBookByIsbn(detectedBarcode);
        setDrafts((prev) => [...prev, bookDraft]);
        setScanNotice(`Barcode scanned (${normalizeIsbn(detectedBarcode)}) — review details below.`);
        return;
      }

      // Step 2: Optional server Gemini vision scan when no barcode was found
      const res = await fetch('/api/scan-shelf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: mimeType || 'image/jpeg',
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

      if (res.ok && Array.isArray(payload.books) && payload.books.length > 0) {
        const mapped = payload.books.slice(0, 5).map((item, idx) => ({
          id: `scan-${Date.now()}-${idx}`,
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
          condition: 'good' as const,
          listingType: 'borrow' as const,
          summary: item.summary || 'Scanned via BookLoop Scanner.',
          mode: 'relay' as const,
          isAcademic: Boolean(item.isAcademic),
          subject: item.subject || undefined,
        }));
        setDrafts((prev) => [...prev, ...mapped]);
      } else {
        setScanNotice(
          'No barcode detected in this photo. Enter an ISBN below or fill in the book details manually.'
        );
        setDrafts((prev) => (prev.length === 0 ? [createBlankDraft()] : prev));
      }
    } catch {
      setScanNotice('Could not read a barcode from this photo. Enter the ISBN or add book details manually below.');
      setDrafts((prev) => (prev.length === 0 ? [createBlankDraft()] : prev));
    } finally {
      setIsScanning(false);
    }
  };

  const captureLiveFrame = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopLiveCamera();
    await scanImageDataUrl(dataUrl, 'image/jpeg');
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setScanNotice('Please upload a JPG, PNG, or WebP photograph.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setScanNotice('Image must be under 6 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      await scanImageDataUrl(dataUrl, file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
  };

  const handleManualIsbnLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeIsbn(manualIsbn);
    if (clean.length < 10) {
      setScanNotice('Enter a valid 10 or 13-digit ISBN barcode number.');
      return;
    }
    setIsbnBusy(true);
    setScanNotice(null);
    try {
      const bookDraft = await lookupBookByIsbn(clean);
      setDrafts((prev) => [...prev, bookDraft]);
      setManualIsbn('');
      setScanNotice(`Added "${bookDraft.title}" (ISBN ${clean}).`);
    } finally {
      setIsbnBusy(false);
    }
  };

  const handleUpdateDraft = (id: string, patch: Partial<ScannedBookDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const handleRemoveDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const handleToggleMode = (id: string, mode: BookMode) => {
    handleUpdateDraft(id, { mode, listingType: mode === 'return' ? 'borrow' : 'exchange' });
  };

  const handleReset = () => {
    setPreviewUrl(DESIGN_IMAGES.snapBookshelf4);
    setIsCustomPhoto(false);
    setScanNotice(null);
    setDrafts([]);
    lastScannedCodeRef.current = null;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePublish = () => {
    const validDrafts = drafts.filter((d) => d.title.trim() && d.author.trim());
    if (validDrafts.length === 0) {
      setScanNotice('Please enter at least one book title and author before publishing.');
      return;
    }

    const spotObj =
      DROP_SPOT_CHOICES.find((s) => s.name === selectedSpot) || DROP_SPOT_CHOICES[0];
    const fullSpot = DROP_SPOTS.find((s) => s.name === spotObj.name);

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
        description: draft.summary || `Shared at ${spotObj.name}.`,
        ownerId: 'current-user',
        ownerName: 'You',
        location: {
          name: spotObj.name,
          address: fullSpot?.address || `${spotObj.name}, India`,
          lat: fullSpot?.lat ?? 12.9716,
          lng: fullSpot?.lng ?? 77.5946,
          dropSpotId: fullSpot?.id,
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
            note: `Confirmed and published via Snap-to-Shelf. ${draft.summary}`.trim(),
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
        {/* Top Half: Camera Barcode Viewfinder */}
        <section
          aria-label="Book barcode and spine camera viewfinder"
          className="relative min-h-[300px] flex flex-col justify-between overflow-hidden bg-scrim"
        >
          {cameraActive ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`absolute inset-0 w-full h-full object-cover object-center ${
                flashOn ? 'brightness-125' : ''
              }`}
            />
          ) : (
            <img
              src={previewUrl}
              alt="Camera viewfinder preview"
              referrerPolicy="no-referrer"
              className={`absolute inset-0 w-full h-full object-cover object-center transition-all duration-300 ${
                flashOn ? 'brightness-125' : ''
              }`}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-scrim/75 via-scrim/20 to-scrim/65" />

          {/* Top Viewfinder Controls */}
          <header className="relative z-10 flex items-center justify-between px-gutter-md pt-gutter-md pb-gutter-sm">
            <button
              type="button"
              onClick={() => {
                stopLiveCamera();
                onBack();
              }}
              aria-label="Back to BookLoop"
              className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-full bg-scrim/60 text-on-primary border border-surface/30 hover:bg-scrim/80 transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>

            <div className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full bg-scrim/70 text-on-primary border border-surface/25">
              <span className="material-symbols-outlined text-[16px] text-primary-container" aria-hidden="true">
                qr_code_scanner
              </span>
              <span className="font-label text-label-md">Snap-to-Shelf</span>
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

          {/* Barcode Aim Frame */}
          <div className="relative z-10 px-gutter-lg py-gutter-sm flex-1 flex items-center justify-center">
            <div className="w-full max-w-[260px] h-[110px] rounded-lg border-2 border-dashed border-primary-container/90 bg-primary/10 flex flex-col items-center justify-center gap-1 px-3 text-center">
              <span className="material-symbols-outlined text-[24px] text-primary-container" aria-hidden="true">
                barcode_scanner
              </span>
              <span className="font-label text-label-sm text-white">
                {cameraActive
                  ? 'Point camera at book ISBN barcode'
                  : 'Use Camera, Upload Photo, or Add Manually'}
              </span>
            </div>
          </div>

          {/* Viewfinder Status + Controls */}
          <div className="relative z-10 px-gutter-md pb-gutter-lg flex flex-col items-center gap-gutter-sm">
            <span className="px-gutter-md py-gutter-xs rounded-full bg-scrim/75 text-on-primary font-label text-label-sm text-center">
              {isScanning
                ? 'Scanning barcode / looking up book...'
                : drafts.length === 0
                ? '0 books added yet — scan a barcode or add below'
                : `${drafts.length} ${drafts.length === 1 ? 'book' : 'books'} ready • Review & publish below`}
            </span>

            <div className="flex flex-wrap items-center justify-center gap-gutter-sm">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
                aria-label="Upload book or barcode photo"
              />
              {cameraActive ? (
                <>
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={captureLiveFrame}
                    className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-gutter-xs rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm shadow-sm transition-colors disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      camera
                    </span>
                    <span>{isScanning ? 'Scanning...' : 'Capture Photo'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopLiveCamera}
                    className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-gutter-xs rounded-full bg-surface/90 text-on-surface border border-outline-variant hover:bg-surface font-label text-label-sm shadow-sm transition-colors"
                  >
                    <span>Stop Camera</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={startLiveCamera}
                    className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-gutter-xs rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm shadow-sm transition-colors disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      videocam
                    </span>
                    <span>Scan Barcode (Camera)</span>
                  </button>
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-gutter-xs rounded-full bg-surface/90 text-on-surface border border-outline-variant hover:bg-surface font-label text-label-sm shadow-sm transition-colors disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">
                      add_a_photo
                    </span>
                    <span>{isScanning ? 'Scanning...' : 'Upload Photo'}</span>
                  </button>
                </>
              )}

              {(isCustomPhoto || drafts.length > 0) && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md py-gutter-xs rounded-full bg-scrim/75 text-on-primary border border-surface/25 hover:bg-scrim font-label text-label-sm transition-colors"
                >
                  Clear All
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Bottom Sheet — Manual Entry, ISBN Lookup & Book List */}
        <main className="relative z-20 -mt-gutter-md flex-1 bg-surface rounded-t-xl border-t border-outline-variant shadow-xl px-gutter-md pt-gutter-sm pb-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex justify-center py-gutter-xs" aria-hidden="true">
            <span className="w-[40px] h-[4px] rounded-full bg-outline" />
          </div>

          {scanNotice && (
            <div
              role="status"
              className="rounded-md bg-secondary-container border border-secondary px-gutter-md py-gutter-sm text-on-secondary-container font-body text-body-sm"
            >
              {scanNotice}
            </div>
          )}

          {/* Manual ISBN Barcode Lookup */}
          <form onSubmit={handleManualIsbnLookup} className="flex items-center gap-2">
            <input
              type="text"
              value={manualIsbn}
              onChange={(e) => setManualIsbn(e.target.value)}
              placeholder="Enter ISBN barcode (e.g. 9780143442349)"
              aria-label="Enter ISBN barcode number"
              className="flex-1 min-h-[40px] rounded-full border border-outline-variant bg-surface-card px-3.5 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary"
            />
            <button
              type="submit"
              disabled={isbnBusy}
              className="min-h-[40px] px-4 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm hover:bg-surface-container-high transition-colors shrink-0 disabled:opacity-60"
            >
              {isbnBusy ? 'Looking...' : 'Lookup ISBN'}
            </button>
          </form>

          {/* Sheet Header + Add Manual Book Button */}
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <h1 className="font-headline text-title-lg text-on-surface tabular-nums">
                {drafts.length === 0
                  ? 'Add Books to Share'
                  : `Confirm ${drafts.length} ${drafts.length === 1 ? 'Book' : 'Books'}`}
              </h1>
              <p className="font-body text-body-sm text-on-surface-variant">
                Add one or more books manually or via barcode
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDrafts((prev) => [...prev, createBlankDraft()])}
              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-primary-hover transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                add
              </span>
              <span>Add Book</span>
            </button>
          </div>

          {/* Book List (starts empty so user chooses 1 or more) */}
          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-outline-variant bg-surface-card p-gutter-lg text-center flex flex-col items-center gap-3">
              <span className="material-symbols-outlined text-[32px] text-primary" aria-hidden="true">
                menu_book
              </span>
              <p className="font-body text-body-sm text-on-surface-variant">
                No books added yet. Scan an ISBN barcode above, upload a photo, or click <strong>Add Book</strong> to enter book details manually.
              </p>
              <button
                type="button"
                onClick={() => setDrafts([createBlankDraft()])}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-primary-container text-on-primary-container font-label text-label-md hover:bg-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  edit_note
                </span>
                <span>Enter Book Details Manually</span>
              </button>
            </div>
          ) : (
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
                        title={book.title || `Book ${idx + 1}`}
                        author={book.author || 'Author'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                      <input
                        type="text"
                        value={book.title}
                        aria-label={`Title for book ${idx + 1}`}
                        onChange={(e) => handleUpdateDraft(book.id, { title: e.target.value })}
                        placeholder="Book Title (required)"
                        className="w-full rounded border border-outline-variant bg-surface px-2 py-1 font-body text-body-sm font-semibold text-on-surface focus:outline-none focus:border-primary"
                      />
                      <input
                        type="text"
                        value={book.author}
                        aria-label={`Author for book ${idx + 1}`}
                        onChange={(e) => handleUpdateDraft(book.id, { author: e.target.value })}
                        placeholder="Author Name (required)"
                        className="w-full rounded border border-outline-variant bg-surface px-2 py-1 font-body text-body-sm text-on-surface-variant focus:outline-none focus:border-primary"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveDraft(book.id)}
                      aria-label={`Remove ${book.title || 'book'}`}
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
                      aria-label={`Category for ${book.title || `book ${idx + 1}`}`}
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
                      aria-label={`Listing type for ${book.title || `book ${idx + 1}`}`}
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
                    aria-label={`Exchange mode for ${book.title || `book ${idx + 1}`}`}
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
          )}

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

          {/* Primary Action Button */}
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
