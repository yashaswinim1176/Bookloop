import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { Book, DashboardTab, DigitalResource, DropSpot, UserProfile } from '../types';
import { DESIGN_IMAGES, DIGITAL_RESOURCES, DROP_SPOTS } from '../data/seedData';
import { BookCover } from './BookCover';

gsap.registerPlugin(ScrollTrigger);

export type CatalogFilter =
  | 'all'
  | 'available'
  | 'borrow'
  | 'exchange'
  | 'donate'
  | 'engineering'
  | 'digital';

interface CatalogViewProps {
  books: Book[];
  dropSpots?: DropSpot[];
  currentUser: UserProfile | null;
  unreadNotificationsCount: number;
  liveActivityText: string;
  liveActivityBookId: string;
  publishedExtraCount: number;
  initialSpotFilter?: string | null;
  onOpenAuth: () => void;
  onOpenSnap: () => void;
  onOpenMap: () => void;
  onOpenAcademic: () => void;
  onOpenLibraries: () => void;
  onOpenDashboard: (tab?: DashboardTab) => void;
  onOpenPassport: (bookId: string) => void;
  onReserveBook: (book: Book) => void;
  onRequestBook: (book: Book) => void;
  onToggleSaveBook: (bookId: string) => void;
  onOpenDigitalResource: (resource: DigitalResource) => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  books,
  dropSpots = DROP_SPOTS,
  currentUser,
  unreadNotificationsCount,
  liveActivityText,
  liveActivityBookId,
  publishedExtraCount,
  initialSpotFilter = null,
  onOpenAuth,
  onOpenSnap,
  onOpenMap,
  onOpenAcademic,
  onOpenLibraries,
  onOpenDashboard,
  onOpenPassport,
  onReserveBook,
  onRequestBook,
  onToggleSaveBook,
  onOpenDigitalResource,
}) => {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<CatalogFilter>('all');
  const [selectedSpot, setSelectedSpot] = useState<string | null>(initialSpotFilter);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialSpotFilter) {
      setSelectedSpot(initialSpotFilter);
    }
  }, [initialSpotFilter]);

  // Cinematic GSAP + ScrollTrigger + Lenis scroll choreography (reverses accurately on scroll up)
  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const container = rootRef.current;
    if (!container) return;

    if (prefersReduced) {
      container.querySelectorAll('.reveal-on-scroll').forEach((el) => {
        el.classList.add('is-visible');
      });
      return;
    }

    const lenis = new Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });

    lenis.on('scroll', ScrollTrigger.update);
    const rafCb = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(rafCb);
    gsap.ticker.lagSmoothing(0);

    const ctx = gsap.context(() => {
      // Scroll-synchronized reveal for editorial cards & journey blocks (reverses cleanly when scrolling up)
      gsap.utils.toArray<HTMLElement>('.gsap-scroll-card').forEach((el) => {
        gsap.fromTo(
          el,
          { y: 36, opacity: 0, rotateX: 4 },
          {
            y: 0,
            opacity: 1,
            rotateX: 0,
            duration: 0.75,
            ease: 'power2.out',
            scrollTrigger: {
              trigger: el,
              start: 'top 88%',
              end: 'top 45%',
              toggleActions: 'play none none reverse',
            },
          }
        );
      });
    }, container);

    return () => {
      ctx.revert();
      gsap.ticker.remove(rafCb);
      lenis.destroy();
    };
  }, []);

  // Ensure reveal-on-scroll items stay visible when filters update
  useEffect(() => {
    const items = document.querySelectorAll('.reveal-on-scroll');
    items.forEach((el) => el.classList.add('is-visible'));
  }, [books.length, activeFilter, searchQuery, selectedSpot]);

  const filteredBooks = books.filter((book) => {
    if (selectedSpot && book.dropSpot.toLowerCase() !== selectedSpot.toLowerCase()) {
      return false;
    }

    if (activeFilter === 'available' && book.status !== 'available') {
      return false;
    }
    if (activeFilter === 'borrow' && book.listingType !== 'borrow') {
      return false;
    }
    if (activeFilter === 'exchange' && book.listingType !== 'exchange') {
      return false;
    }
    if (activeFilter === 'donate' && book.listingType !== 'donate') {
      return false;
    }
    if (activeFilter === 'engineering' && !book.isAcademic && book.category !== 'engineering') {
      return false;
    }
    if (activeFilter === 'digital' && !book.hasDigitalBackup) {
      return false;
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const haystack = `${book.title} ${book.author} ${book.dropSpot} ${book.category} ${book.subject || ''} ${book.passportCode}`.toLowerCase();
      return haystack.includes(q);
    }

    return true;
  });

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const target = document.getElementById('nearby-books');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleBookDigitalClick = (book: Book) => {
    const matched =
      DIGITAL_RESOURCES.find((r) => r.id === book.digitalResourceId) ||
      ({
        id: `digital-${book.id}`,
        title: `${book.title} — Study Summary`,
        subtitle: `${book.author} • Open Digital Backup`,
        detailLabel: 'Instant Open-Access Summary',
        readTime: '10 min read',
        sections: [
          {
            heading: 'Neighborhood Reader Overview',
            body: [
              `While the physical copy of "${book.title}" by ${book.author} is circulating in Greenview Circle (${book.dropSpot}), this open-access summary keeps key ideas available 24/7.`,
              book.journey[0]?.note || 'Shared by your local BookLoop community neighbors.',
            ],
          },
        ],
      } satisfies DigitalResource);
    onOpenDigitalResource(matched);
  };

  const scrollToSection = (id: string) => {
    setMobileNavOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const filterOptions: { key: CatalogFilter; label: string }[] = [
    { key: 'all', label: 'All Nearby' },
    { key: 'available', label: 'Available Now' },
    { key: 'engineering', label: 'Engineering & VTU' },
    { key: 'borrow', label: 'Borrow' },
    { key: 'exchange', label: 'Exchange' },
    { key: 'donate', label: 'Free Donation' },
    { key: 'digital', label: 'Instant Digital' },
  ];

  const totalNearbyCount = books.filter((b) => b.status === 'available' || b.status === 'requested').length;
  const totalRelayCount = (1248 + publishedExtraCount).toLocaleString();

  return (
    <div ref={rootRef} className="min-h-screen flex flex-col">
      {/* 1. Sticky Translucent Header */}
      <header className="sticky top-0 z-50 w-full bg-black/30 backdrop-blur-md border-b border-white/15">
        <div className="max-w-[1536px] w-full mx-auto px-4 sm:px-6 lg:px-8 min-h-[76px] py-2 flex items-center justify-between gap-3">
          {/* Left: Brand Wordmark + Map Icon Button */}
          <div className="flex items-center gap-2.5 shrink-0">
            <a
              href="#top"
              className="inline-flex items-center gap-gutter-sm shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded group"
            >
              <span className="w-[36px] h-[36px] rounded-full bg-primary text-on-primary inline-flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  all_inclusive
                </span>
              </span>
              <div className="flex flex-col">
                <span className="font-headline text-title-lg text-white tracking-tight leading-none whitespace-nowrap drop-shadow-sm">
                  BookLoop
                </span>
                <span className="font-label text-[10px] text-emerald-300 tracking-wider uppercase font-semibold whitespace-nowrap">
                  Read. Share. Repeat.
                </span>
              </div>
            </a>

            <button
              type="button"
              onClick={onOpenMap}
              aria-label={`Open Google Maps Discovery (${totalNearbyCount} books nearby)`}
              title={`Greenview Circle • ${totalNearbyCount} books nearby — Open Google Map`}
              className="inline-flex items-center justify-center w-[40px] h-[40px] rounded-full bg-white/10 text-emerald-300 border border-white/20 hover:bg-primary hover:text-on-primary transition-colors duration-state-change ease-out shrink-0 shadow-xs"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                location_on
              </span>
            </button>
          </div>

          {/* Center: Translucent Glass Navigation Links */}
          <nav
            aria-label="Primary"
            className="hidden xl:flex flex-wrap items-center justify-center gap-1.5 2xl:gap-2 min-w-0 flex-1"
          >
            <button
              type="button"
              onClick={() => scrollToSection('nearby-books')}
              className="inline-flex items-center justify-center min-h-[40px] px-3 2xl:px-3.5 rounded-full bg-white/10 text-white border border-white/15 hover:bg-white/20 font-label text-label-md transition-colors whitespace-nowrap shrink-0"
            >
              Nearby Books
            </button>
            <button
              type="button"
              onClick={onOpenAcademic}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 2xl:px-3.5 rounded-full bg-white/10 text-white border border-white/15 hover:bg-white/20 font-label text-label-md transition-colors whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[16px] text-emerald-300" aria-hidden="true">
                school
              </span>
              <span>Engineering &amp; VTU</span>
            </button>
            <button
              type="button"
              onClick={onOpenMap}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 2xl:px-3.5 rounded-full bg-white/10 text-white border border-white/15 hover:bg-white/20 font-label text-label-md transition-colors whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[16px] text-emerald-300" aria-hidden="true">
                map
              </span>
              <span>Google Map</span>
            </button>
            <button
              type="button"
              onClick={onOpenLibraries}
              className="inline-flex items-center justify-center min-h-[40px] px-3 2xl:px-3.5 rounded-full bg-white/10 text-white border border-white/15 hover:bg-white/20 font-label text-label-md transition-colors whitespace-nowrap shrink-0"
            >
              Drop-Spots &amp; Libraries
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('digital-library')}
              className="inline-flex items-center justify-center min-h-[40px] px-3 2xl:px-3.5 rounded-full bg-white/10 text-white border border-white/15 hover:bg-white/20 font-label text-label-md transition-colors whitespace-nowrap shrink-0"
            >
              Digital Library
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="inline-flex items-center justify-center min-h-[40px] px-3 2xl:px-3.5 rounded-full bg-white/10 text-white border border-white/15 hover:bg-white/20 font-label text-label-md transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </button>
          </nav>

          {/* Right: Snap CTA + User Dashboard Button */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenSnap}
              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 sm:px-4 py-2 rounded-full bg-primary text-on-primary hover:bg-primary-hover active:scale-[0.98] transition-colors duration-state-change ease-out whitespace-nowrap shadow-sm shrink-0"
            >
              <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                photo_camera
              </span>
              <span className="font-label text-label-md hidden sm:inline">Snap &amp; Share</span>
            </button>

            {/* Dashboard / Auth Button */}
            {currentUser ? (
              <button
                type="button"
                onClick={() => onOpenDashboard('my_books')}
                aria-label="Open User Dashboard"
                className="relative inline-flex items-center gap-2 min-h-[42px] px-2.5 sm:px-3 py-1 rounded-full bg-white/10 border border-white/20 hover:bg-white/20 transition-colors text-white shrink-0"
              >
                <div className="w-[30px] h-[30px] rounded-full overflow-hidden bg-primary-container shrink-0 border border-primary flex items-center justify-center">
                  {currentUser.avatarUrl ? (
                    <img
                      src={currentUser.avatarUrl}
                      alt={currentUser.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-headline text-[12px] text-primary font-bold">
                      {currentUser.name.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>
                <span className="hidden sm:inline font-label text-label-sm font-semibold max-w-[84px] truncate">
                  {currentUser.name.split(' ')[0]}
                </span>
                {unreadNotificationsCount > 0 && (
                  <span className="absolute -top-1 -right-1 inline-flex items-center justify-center w-5 h-5 rounded-full bg-secondary text-on-primary font-mono text-[10px] font-bold">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 sm:px-4 rounded-full bg-white/10 border border-white/20 hover:bg-white/20 text-white font-label text-label-md transition-colors whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[18px] text-emerald-300">login</span>
                <span>Sign In</span>
              </button>
            )}

            {/* Mobile & Tablet Nav Toggle */}
            <button
              type="button"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="xl:hidden inline-flex items-center justify-center w-[42px] h-[42px] rounded-full bg-white/10 border border-white/20 text-white hover:bg-white/20 transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                {mobileNavOpen ? 'close' : 'menu'}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Dropdown Nav */}
        {mobileNavOpen && (
          <div className="xl:hidden border-t border-white/15 bg-black/75 backdrop-blur-md px-gutter-md py-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <button
                type="button"
                onClick={() => scrollToSection('nearby-books')}
                className="min-h-[44px] flex items-center px-gutter-sm rounded font-label text-label-lg text-white hover:bg-white/10 text-left"
              >
                Nearby Books
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenAcademic();
                }}
                className="min-h-[44px] flex items-center gap-2 px-gutter-sm rounded font-label text-label-lg text-emerald-300 hover:bg-white/10 text-left font-semibold"
              >
                <span className="material-symbols-outlined text-[20px]">school</span>
                <span>Engineering &amp; VTU Books</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenMap();
                }}
                className="min-h-[44px] flex items-center gap-2 px-gutter-sm rounded font-label text-label-lg text-emerald-300 hover:bg-white/10 text-left font-semibold"
              >
                <span className="material-symbols-outlined text-[20px]">map</span>
                <span>Interactive Google Map</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenLibraries();
                }}
                className="min-h-[44px] flex items-center px-gutter-sm rounded font-label text-label-lg text-white hover:bg-white/10 text-left"
              >
                Drop-Spots &amp; Libraries
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('digital-library')}
                className="min-h-[44px] flex items-center px-gutter-sm rounded font-label text-label-lg text-white hover:bg-white/10 text-left"
              >
                Digital Library
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('how-it-works')}
                className="min-h-[44px] flex items-center px-gutter-sm rounded font-label text-label-lg text-white hover:bg-white/10 text-left"
              >
                How It Works
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenDashboard('my_books');
                }}
                className="min-h-[44px] flex items-center justify-between px-gutter-sm rounded font-label text-label-lg text-emerald-300 font-bold hover:bg-white/10 text-left"
              >
                <span>My Dashboard &amp; Books</span>
                {unreadNotificationsCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-secondary text-on-primary text-xs">
                    {unreadNotificationsCount} new
                  </span>
                )}
              </button>
            </div>
          </div>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* 2. Transparent Scroll-Through Hero (no black sheet or opaque backdrop) */}
        <section className="relative min-h-[calc(100vh-76px)] flex items-center bg-transparent">
          {/* Hero Content */}
          <div className="relative z-10 w-full max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg lg:px-gutter-xl py-section-lg flex flex-col justify-between min-h-[calc(100vh-76px)] gap-gutter-xl">
            <div className="max-w-2xl my-auto flex flex-col gap-gutter-lg hero-fade-up">
              <div className="inline-flex items-center gap-gutter-sm self-start px-gutter-md py-gutter-xs rounded-full bg-black/35 backdrop-blur-md text-white border border-white/20 shadow-sm">
                <span className="material-symbols-outlined text-[18px] text-emerald-300" aria-hidden="true">
                  verified
                </span>
                <span className="font-label text-label-md">Trusted by 14 Greenview Circle Drop-Spots</span>
              </div>

              <h1 className="font-display text-display-lg-mobile md:text-display-lg text-white text-balance drop-shadow-[0_2px_14px_rgba(0,0,0,0.85)]">
                Your neighborhood&apos;s shelves, open 24/7.
              </h1>

              <p className="font-body text-body-lg text-white/95 max-w-xl text-pretty drop-shadow-[0_1px_10px_rgba(0,0,0,0.85)]">
                Borrow real books from trusted spots down the street, exchange engineering textbooks, follow their journey, or unlock instant free digital copies anytime.
              </p>

              {/* Prominent Transparent Glass Search Bar */}
              <form
                role="search"
                onSubmit={handleHeroSearch}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-gutter-sm p-gutter-sm rounded-xl sm:rounded-full bg-black/35 backdrop-blur-md border border-white/25 shadow-xl max-w-xl"
              >
                <div className="flex items-center flex-1 gap-gutter-sm pl-gutter-md">
                  <span className="material-symbols-outlined text-[20px] text-white/80" aria-hidden="true">
                    search
                  </span>
                  <input
                    id="hero-search-input"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="Search by title, author, or exam subject"
                    placeholder="Search by title, author, VTU branch, or subject..."
                    className="w-full border-0 bg-transparent text-body-md text-white placeholder:text-white/70 focus:outline-none focus:ring-0 py-gutter-sm"
                  />
                </div>
                <button
                  type="submit"
                  aria-label="Browse Nearby"
                  className="inline-flex items-center justify-center min-h-[44px] px-gutter-lg py-gutter-sm rounded-full bg-primary text-on-primary hover:bg-primary-hover transition-colors duration-state-change ease-out shrink-0 whitespace-nowrap"
                >
                  <span className="font-label text-label-lg">Browse Nearby</span>
                </button>
              </form>

              {/* Quick Academic Hub Link */}
              <div className="flex items-center gap-2 text-white text-body-sm drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)]">
                <span className="opacity-90">Looking for courses?</span>
                <button
                  type="button"
                  onClick={onOpenAcademic}
                  className="underline hover:text-emerald-300 font-semibold inline-flex items-center gap-1"
                >
                  <span>VTU &amp; Engineering Library</span>
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </button>
              </div>
            </div>

            {/* Bottom-Right Floating Translucent Live-Activity Card */}
            <div className="flex justify-end hero-fade-up">
              <button
                type="button"
                onClick={() => onOpenPassport(liveActivityBookId)}
                className="text-left max-w-md bg-black/35 backdrop-blur-md text-white rounded-md border border-white/20 p-gutter-md shadow-lg flex items-start gap-gutter-md hover:border-emerald-300 transition-colors duration-state-change"
              >
                <span className="w-[40px] h-[40px] rounded-full bg-white/15 text-emerald-300 inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    local_library
                  </span>
                </span>
                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-sm text-emerald-300">Live Drop-Spot Activity</span>
                  <p className="font-body text-body-sm text-white/95 text-balance">{liveActivityText}</p>
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* 3. Transparent Split-Screen "How It Works" */}
        <section id="how-it-works" className="py-section-lg max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg lg:px-gutter-xl bg-transparent">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
            <div className="lg:col-span-5 lg:sticky lg:top-28 flex flex-col gap-gutter-lg">
              <div className="flex flex-col gap-gutter-sm">
                <span className="font-label text-label-md text-emerald-300 drop-shadow">How BookLoop Works</span>
                <h2 className="font-headline text-headline-lg-mobile md:text-headline-lg text-white text-balance drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                  Share a book in under 60 seconds.
                </h2>
                <p className="font-body text-body-md text-white/90 max-w-prose text-pretty drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)]">
                  No shipping boxes, no awkward DM scheduling, and no late fees. Just your neighborhood&apos;s everyday cafes, college lobbies, and public libraries.
                </p>
              </div>

              <ol className="flex flex-col gap-gutter-sm">
                <li className="bg-black/30 backdrop-blur-sm rounded-md border border-white/15 p-gutter-md flex items-start gap-gutter-md text-white">
                  <span className="font-mono text-mono-sm px-gutter-sm py-gutter-xs rounded bg-primary text-on-primary shrink-0 tabular-nums">
                    01
                  </span>
                  <div className="flex flex-col gap-gutter-xs">
                    <h3 className="font-body text-title-md text-white">Snap Your Shelf (10s AI Scan)</h3>
                    <p className="font-body text-body-sm text-white/85">
                      Point your phone at up to 5 book spines at once. BookLoop logs titles, editions, and digital backups automatically with Gemini AI.
                    </p>
                  </div>
                </li>
                <li className="bg-black/30 backdrop-blur-sm rounded-md border border-white/15 p-gutter-md flex items-start gap-gutter-md text-white">
                  <span className="font-mono text-mono-sm px-gutter-sm py-gutter-xs rounded bg-primary text-on-primary shrink-0 tabular-nums">
                    02
                  </span>
                  <div className="flex flex-col gap-gutter-xs">
                    <h3 className="font-body text-title-md text-white">Drop or Pick Up Nearby (No Meetups)</h3>
                    <p className="font-body text-body-sm text-white/85">
                      Leave books inside any labeled cafe, campus desk, or library crate on your daily walk.
                    </p>
                  </div>
                </li>
                <li className="bg-black/30 backdrop-blur-sm rounded-md border border-white/15 p-gutter-md flex items-start gap-gutter-md text-white">
                  <span className="font-mono text-mono-sm px-gutter-sm py-gutter-xs rounded bg-primary text-on-primary shrink-0 tabular-nums">
                    03
                  </span>
                  <div className="flex flex-col gap-gutter-xs">
                    <h3 className="font-body text-title-md text-white">Scan QR &amp; Leave a Margin Note</h3>
                    <p className="font-body text-body-sm text-white/85">
                      Scan the inside-cover QR Book Passport to check out, read previous neighbors&apos; notes, and pass it forward.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <div className="lg:col-span-7 flex flex-col gap-gutter-md">
              <article className="gsap-scroll-card reveal-on-scroll bg-black/30 backdrop-blur-sm rounded-xl border border-white/15 p-3 flex flex-col sm:flex-row items-center gap-4 text-white">
                <div className="w-full sm:w-40 h-28 rounded-lg overflow-hidden shrink-0">
                  <img
                    src={DESIGN_IMAGES.howScanShelf}
                    alt="Smartphone camera scanning five book spines on a wooden home shelf"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
                  <div>
                    <span className="font-label text-label-sm text-emerald-300">Step 01 • AI Spine Recognition</span>
                    <h3 className="font-title text-title-md text-white">5 spines cataloged in 10 seconds</h3>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenSnap}
                    className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs min-h-[38px] rounded-full bg-white/15 text-white border border-white/20 hover:bg-primary font-label text-label-md shrink-0 transition-colors whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      auto_awesome
                    </span>
                    Auto-ISBN Match
                  </button>
                </div>
              </article>

              <article className="gsap-scroll-card reveal-on-scroll bg-black/30 backdrop-blur-sm rounded-xl border border-white/15 p-3 flex flex-col sm:flex-row items-center gap-4 text-white">
                <div className="w-full sm:w-40 h-28 rounded-lg overflow-hidden shrink-0">
                  <img
                    src={DESIGN_IMAGES.howDropCrate}
                    alt="Hands placing a paperback into a wooden neighborhood cafe Drop-Spot crate with QR sticker"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
                  <div>
                    <span className="font-label text-label-sm text-emerald-300">Step 02 • Trusted Local Crates</span>
                    <h3 className="font-title text-title-md text-white">Drop at Banyan Brew Cafe or Oakwood Lobby</h3>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenMap}
                    className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs min-h-[38px] rounded-full bg-white/15 text-white border border-white/20 hover:bg-primary font-label text-label-md shrink-0 transition-colors whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      storefront
                    </span>
                    Zero Meetups
                  </button>
                </div>
              </article>

              <article className="gsap-scroll-card reveal-on-scroll bg-black/30 backdrop-blur-sm rounded-xl border border-white/15 p-3 flex flex-col sm:flex-row items-center gap-4 text-white">
                <div className="w-full sm:w-40 h-28 rounded-lg overflow-hidden shrink-0">
                  <img
                    src={DESIGN_IMAGES.howMarginNote}
                    alt="Open paperback on a wooden cafe table with a coffee cup and handwritten margin note"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
                  <div>
                    <span className="font-label text-label-sm text-emerald-300">Step 03 • QR Book Passport</span>
                    <h3 className="font-title text-title-md text-white">Read &amp; leave a Digital Margin Note</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPassport('rs-408')}
                    className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs min-h-[38px] rounded-full bg-white/15 text-white border border-white/20 hover:bg-primary font-label text-label-md shrink-0 transition-colors whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px] text-emerald-300" aria-hidden="true">
                      qr_code_2
                    </span>
                    Passport #BL-408
                  </button>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* 4. Live Neighborhood Bookshelf Grid */}
        <section id="nearby-books" className="py-section-lg bg-transparent border-y border-white/15">
          <div className="max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg lg:px-gutter-xl flex flex-col gap-gutter-xl">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-lg">
              <div className="flex flex-col gap-gutter-sm">
                <span className="font-label text-label-md text-emerald-300 drop-shadow">Live Community Catalog</span>
                <h2 className="font-headline text-headline-lg-mobile md:text-headline-lg text-white text-balance drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                  On shelves around Greenview Circle right now
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-gutter-sm">
                {selectedSpot && (
                  <button
                    type="button"
                    onClick={() => setSelectedSpot(null)}
                    className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-md rounded-full bg-secondary-container text-on-secondary-container font-label text-label-sm hover:opacity-90"
                  >
                    <span>Spot: {selectedSpot}</span>
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      close
                    </span>
                  </button>
                )}
                <p id="catalog-count" className="font-body text-body-md text-white/90 tabular-nums drop-shadow">
                  {searchQuery.trim()
                    ? `Showing ${filteredBooks.length} results for "${searchQuery.trim()}"`
                    : `Showing ${filteredBooks.length} ${filteredBooks.length === 1 ? 'book' : 'books'}`}
                </p>
              </div>
            </div>

            {/* Horizontal Filter Tabs */}
            <div
              className="flex items-center gap-gutter-sm overflow-x-auto pb-gutter-xs"
              role="group"
              aria-label="Filter neighborhood books"
            >
              {filterOptions.map((opt) => {
                const isActive = activeFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveFilter(opt.key)}
                    className={
                      isActive
                        ? 'inline-flex items-center justify-center min-h-[40px] px-gutter-md py-gutter-xs rounded-full bg-primary text-on-primary transition-colors duration-state-change ease-out shrink-0 whitespace-nowrap font-label text-label-md'
                        : 'inline-flex items-center justify-center min-h-[40px] px-gutter-md py-gutter-xs rounded-full bg-black/30 backdrop-blur-sm text-white border border-white/20 hover:bg-white/15 transition-colors duration-state-change ease-out shrink-0 whitespace-nowrap font-label text-label-md'
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Bookshelf Grid */}
            {filteredBooks.length === 0 ? (
              <div className="bg-black/30 backdrop-blur-sm rounded-md border border-white/15 p-gutter-xl text-center flex flex-col items-center gap-gutter-md text-white">
                <span className="material-symbols-outlined text-[36px] text-white/75" aria-hidden="true">
                  search_off
                </span>
                <div className="flex flex-col gap-gutter-xs">
                  <h3 className="font-title text-title-lg text-white">No matching books right now</h3>
                  <p className="font-body text-body-md text-white/80">
                    Try clearing your search or filter, or snap &amp; share a copy from your shelf.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveFilter('all');
                    setSelectedSpot(null);
                  }}
                  className="inline-flex items-center justify-center min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
                {filteredBooks.map((book, idx) => {
                  const isUnavailable =
                    book.status === 'checked_out' ||
                    book.status === 'borrowed' ||
                    book.status === 'exchanged' ||
                    book.status === 'donated';
                  const isReserved = book.status === 'reserved';

                  return (
                    <article
                      key={book.id}
                      style={{ transitionDelay: `${(idx % 4) * 40}ms` }}
                      className="reveal-on-scroll is-visible bg-black/30 backdrop-blur-sm rounded-xl border border-white/15 p-3 shadow-sm flex flex-col justify-between gap-2.5 h-full hover:-translate-y-1 hover:border-white/30 transition-all duration-300 text-white"
                    >
                      <div className="flex flex-col gap-2">
                        <div className="relative h-40 w-full overflow-hidden rounded-lg bg-black/20 text-left">
                          <button
                            type="button"
                            onClick={() => onOpenPassport(book.id)}
                            aria-label={`Open QR Book Passport for ${book.title}`}
                            className="w-full h-full block focus-visible:outline-none"
                          >
                            <BookCover
                              src={book.coverUrl}
                              title={book.title}
                              author={book.author}
                              className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300"
                            />
                          </button>

                          {/* Heart bookmark save button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleSaveBook(book.id);
                            }}
                            aria-label="Save book to bookmarks"
                            className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 backdrop-blur-sm border border-white/25 flex items-center justify-center hover:bg-black/70 transition-colors"
                          >
                            <span
                              className={`material-symbols-outlined text-[16px] ${
                                book.isSaved ? 'text-secondary font-fill' : 'text-white'
                              }`}
                            >
                              {book.isSaved ? 'favorite' : 'favorite_border'}
                            </span>
                          </button>

                          {/* Academic branch tag */}
                          {book.branch && (
                            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-primary/95 text-on-primary font-mono text-[10px] font-bold">
                              {book.branch} Sem {book.semester || 2}
                            </span>
                          )}

                          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-sm border border-white/20 font-mono text-[11px] text-white shadow-sm">
                            <span className="material-symbols-outlined text-[13px] text-emerald-300" aria-hidden="true">
                              qr_code_2
                            </span>
                            {book.passportCode}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-primary/80 text-white font-label text-[11px] uppercase font-semibold">
                            {book.listingType}
                          </span>

                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-white/90 font-label text-[11px] tabular-nums truncate max-w-full">
                            {isUnavailable
                              ? `${book.status.replace('_', ' ')} • ${book.dropSpot}`
                              : isReserved
                              ? `Held for Pickup • ${book.dropSpot}`
                              : `${book.distanceMeters}m • ${book.dropSpot}`}
                          </span>
                        </div>

                        <header>
                          <button
                            type="button"
                            onClick={() => onOpenPassport(book.id)}
                            className="text-left group focus-visible:outline-none"
                          >
                            <h3 className="font-title text-title-md text-white group-hover:text-emerald-300 transition-colors line-clamp-1">
                              {book.title}
                            </h3>
                          </button>
                          <p className="font-body text-body-sm text-white/75 truncate">
                            {book.author}
                          </p>
                        </header>
                      </div>

                      <footer className="flex flex-col gap-1.5 pt-1">
                        {isUnavailable ? (
                          <button
                            type="button"
                            onClick={() => handleBookDigitalClick(book)}
                            className="w-full inline-flex items-center justify-center min-h-[38px] px-3 py-1.5 rounded-full bg-white/10 text-emerald-300 border border-emerald-300/40 hover:bg-white/20 transition-colors duration-state-change ease-out whitespace-nowrap"
                          >
                            <span className="font-label text-label-md">Read Digital Backup</span>
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenPassport(book.id)}
                              className="flex-1 min-h-[38px] px-3 py-1.5 rounded-full bg-white/10 text-white border border-white/15 hover:bg-white/20 font-label text-label-sm transition-colors text-center"
                            >
                              Passport
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isReserved
                                  ? onOpenPassport(book.id)
                                  : book.listingType === 'borrow'
                                  ? onReserveBook(book)
                                  : onRequestBook(book)
                              }
                              className={`flex-1 inline-flex items-center justify-center min-h-[38px] px-3 py-1.5 rounded-full transition-colors duration-state-change ease-out whitespace-nowrap ${
                                isReserved
                                  ? 'bg-white/20 text-emerald-200 border border-emerald-300/50 hover:bg-white/25'
                                  : 'bg-primary text-on-primary hover:bg-primary-hover'
                              }`}
                            >
                              <span className="font-label text-label-sm">
                                {isReserved
                                  ? 'Held (24h)'
                                  : book.listingType === 'exchange'
                                  ? 'Exchange'
                                  : book.listingType === 'donate'
                                  ? 'Claim Free'
                                  : 'Reserve / Borrow'}
                              </span>
                            </button>
                          </div>
                        )}
                      </footer>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 5. Signature Showcase — "Follow a Book's Journey" */}
        <section className="py-section-lg bg-transparent border-b border-white/15 overflow-hidden">
          <div className="max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg lg:px-gutter-xl flex flex-col gap-gutter-xl">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-sm max-w-2xl">
                <span className="font-label text-label-md text-emerald-300 drop-shadow">QR Book Passport • #BL-408</span>
                <h2 className="font-headline text-headline-lg-mobile md:text-headline-lg text-white text-balance drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                  Follow a book&apos;s journey through the neighborhood.
                </h2>
                <p className="font-body text-body-md text-white/90 text-pretty drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)]">
                  Every paperback carries a quiet passport inside its cover—see which neighbors read it and what they left behind in the margins.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenPassport('rs-408')}
                className="inline-flex items-center justify-center gap-gutter-sm min-h-[44px] px-gutter-lg py-gutter-sm rounded-full bg-black/35 backdrop-blur-sm text-white border border-white/25 hover:bg-primary transition-colors duration-state-change shrink-0 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px] text-emerald-300" aria-hidden="true">
                  qr_code_2
                </span>
                <span className="font-label text-label-md">Open Passport #BL-408</span>
              </button>
            </div>

            {/* Horizontal Dotted Journey Trail */}
            <div className="gsap-scroll-card reveal-on-scroll bg-black/30 backdrop-blur-sm rounded-lg border border-white/15 p-gutter-lg sm:p-gutter-xl shadow-sm text-white">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-gutter-lg relative">
                <div className="flex items-start md:flex-col gap-gutter-md relative">
                  <div className="w-[44px] h-[44px] rounded-full bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      apartment
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-mono text-mono-sm text-emerald-300">STOP 1 • OCT 12</span>
                    <h3 className="font-body text-title-md text-white">Oakwood Lobby</h3>
                    <p className="font-body text-body-sm text-white/80">Shared by Mrs. Rao</p>
                  </div>
                </div>

                <div className="flex items-start md:flex-col gap-gutter-md relative">
                  <div className="w-[44px] h-[44px] rounded-full bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      school
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-mono text-mono-sm text-emerald-300">STOP 2 • NOV 04</span>
                    <h3 className="font-body text-title-md text-white">Campus Desk</h3>
                    <p className="font-body text-body-sm text-white/80">Borrowed by Aarav</p>
                  </div>
                </div>

                <div className="flex items-start md:flex-col gap-gutter-md relative">
                  <div className="w-[44px] h-[44px] rounded-full bg-primary text-on-primary inline-flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      bakery_dining
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-mono text-mono-sm text-emerald-300">STOP 3 • NOV 28</span>
                    <h3 className="font-body text-title-md text-white">Corner Bakery</h3>
                    <p className="font-body text-body-sm text-white/80">Picked up by Elena</p>
                  </div>
                </div>

                <div className="flex items-start md:flex-col gap-gutter-md relative">
                  <div className="w-[44px] h-[44px] rounded-full bg-secondary-container text-on-secondary-container border-2 border-secondary inline-flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      person_pin_circle
                    </span>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-mono text-mono-sm text-amber-300">STOP 4 • TODAY</span>
                    <h3 className="font-body text-title-md text-white">You</h3>
                    <p className="font-body text-body-sm text-white/80">Waiting at Corner Bakery</p>
                  </div>
                </div>
              </div>
            </div>

            {/* 3 Tilted Tactile Digital Margin Note Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg items-stretch">
              <article className="gsap-scroll-card reveal-on-scroll bg-black/30 backdrop-blur-sm text-white rounded-md border border-white/15 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md md:-rotate-1 hover:rotate-0 transition-transform duration-state-change">
                <div className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-mono text-mono-sm text-emerald-300">Stop #1 • Oakwood Lobby</span>
                    <span className="material-symbols-outlined text-[18px] text-secondary" aria-hidden="true">
                      format_quote
                    </span>
                  </div>
                  <p className="font-body text-body-md text-white/95 text-pretty">
                    &ldquo;Kept me company during Sunday morning chai on the balcony. Hope the next reader enjoys the dog-eared pages.&rdquo;
                  </p>
                </div>
                <p className="font-label text-label-md text-white/75">— Mrs. Rao, Resident</p>
              </article>

              <article
                className="gsap-scroll-card reveal-on-scroll bg-black/30 backdrop-blur-sm text-white rounded-md border border-white/15 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md md:rotate-1 hover:rotate-0 transition-transform duration-state-change"
              >
                <div className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-mono text-mono-sm text-emerald-300">Stop #2 • Campus Desk</span>
                    <span className="material-symbols-outlined text-[18px] text-secondary" aria-hidden="true">
                      format_quote
                    </span>
                  </div>
                  <p className="font-body text-body-md text-white/95 text-pretty">
                    &ldquo;The notes on Chapter 6 saved my semester exam—passing it forward!&rdquo;
                  </p>
                </div>
                <p className="font-label text-label-md text-white/75">— Aarav, Stop #2</p>
              </article>

              <article
                className="gsap-scroll-card reveal-on-scroll bg-black/30 backdrop-blur-sm text-white rounded-md border border-white/15 p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md md:-rotate-1 hover:rotate-0 transition-transform duration-state-change"
              >
                <div className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-mono text-mono-sm text-emerald-300">Stop #3 • Corner Bakery</span>
                    <span className="material-symbols-outlined text-[18px] text-secondary" aria-hidden="true">
                      format_quote
                    </span>
                  </div>
                  <p className="font-body text-body-md text-white/95 text-pretty">
                    &ldquo;Picked this up with a sourdough loaf. Left a small pencil underline on page 84 for whoever finds it next.&rdquo;
                  </p>
                </div>
                <p className="font-label text-label-md text-white/75">— Elena, Neighbor</p>
              </article>
            </div>
          </div>
        </section>

        {/* 6. Always-Open Digital Fallback */}
        <section id="drop-spots" className="py-section-lg max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg lg:px-gutter-xl bg-transparent">
          <div
            id="digital-library"
            className="bg-black/30 backdrop-blur-sm rounded-2xl border border-white/15 p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg text-white"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs max-w-2xl">
                <span className="font-label text-label-md text-emerald-300">Always-Open Digital Fallback</span>
                <h2 className="font-headline text-headline-lg-mobile md:text-headline-lg text-white text-balance">
                  Copy Checked Out? Read Free Now
                </h2>
                <p className="font-body text-body-md text-white/85 text-pretty">
                  Instant open-access public domain editions and neighbor-written exam summaries—no waitlist required.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
              {DIGITAL_RESOURCES.map((res) => (
                <div
                  key={res.id}
                  className="bg-black/35 rounded-xl border border-white/15 p-gutter-md flex items-center justify-between gap-gutter-md shadow-sm text-white"
                >
                  <div className="flex flex-col gap-gutter-xs min-w-0">
                    <h3 className="font-body text-title-md text-white truncate">{res.title}</h3>
                    <p className="font-body text-body-sm text-white/75 truncate">{res.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDigitalResource(res)}
                    className="inline-flex items-center justify-center min-h-[44px] px-gutter-md rounded-full bg-primary text-on-primary hover:bg-primary-hover transition-colors duration-state-change shrink-0 whitespace-nowrap"
                  >
                    <span className="font-label text-label-md">Read Now</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* 7. Minimalist Community Impact Footer */}
      <footer className="bg-black/30 backdrop-blur-sm border-t border-white/15 text-white">
        <div className="max-w-7xl mx-auto px-gutter-md sm:px-gutter-lg lg:px-gutter-xl py-section-sm flex flex-col gap-gutter-xl">
          <div className="bg-white/10 rounded-md border border-white/15 px-gutter-lg py-gutter-md flex flex-wrap items-center justify-center sm:justify-between gap-gutter-md text-center sm:text-left">
            <p className="font-body text-title-md text-white tabular-nums">
              {totalRelayCount} books in circulation <span className="text-white/60 px-gutter-xs">•</span>{' '}
              14 local Drop-Spots &amp; Libraries <span className="text-white/60 px-gutter-xs">•</span> ₹0 late fees
            </p>
            <span className="font-label text-label-md text-emerald-300 font-bold">
              BookLoop Community Platform
            </span>
          </div>

          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-gutter-lg">
            <div className="flex flex-col gap-gutter-sm">
              <div className="inline-flex items-center gap-gutter-sm">
                <span className="w-[32px] h-[32px] rounded-full bg-primary text-on-primary inline-flex items-center justify-center">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    all_inclusive
                  </span>
                </span>
                <span className="font-headline text-title-lg text-white">BookLoop</span>
                <span className="text-xs text-emerald-300 font-semibold tracking-wide">Read. Share. Repeat.</span>
              </div>
              <div className="flex flex-wrap items-center gap-gutter-lg">
                <button
                  type="button"
                  onClick={() => scrollToSection('nearby-books')}
                  className="min-h-[44px] inline-flex items-center font-label text-label-md text-white/80 hover:text-emerald-300"
                >
                  Nearby Books
                </button>
                <button
                  type="button"
                  onClick={onOpenAcademic}
                  className="min-h-[44px] inline-flex items-center font-label text-label-md text-white/80 hover:text-emerald-300"
                >
                  Engineering Library
                </button>
                <button
                  type="button"
                  onClick={onOpenMap}
                  className="min-h-[44px] inline-flex items-center font-label text-label-md text-white/80 hover:text-emerald-300"
                >
                  Google Map
                </button>
                <button
                  type="button"
                  onClick={onOpenLibraries}
                  className="min-h-[44px] inline-flex items-center font-label text-label-md text-white/80 hover:text-emerald-300"
                >
                  Drop-Spots
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('digital-library')}
                  className="min-h-[44px] inline-flex items-center font-label text-label-md text-white/80 hover:text-emerald-300"
                >
                  Digital Library
                </button>
              </div>
            </div>

            {/* Compact Scannable QR Card */}
            <button
              type="button"
              onClick={() => onOpenPassport('rs-408')}
              className="text-left bg-white/10 rounded-md border border-white/15 p-gutter-md flex items-center gap-gutter-md hover:border-emerald-300 transition-colors"
            >
              <div className="w-[56px] h-[56px] rounded bg-white border border-white/20 inline-flex items-center justify-center shrink-0 p-1">
                <QRCodeSVG
                  value={`${typeof window !== 'undefined' ? window.location.origin : ''}/#passport/rs-408`}
                  size={44}
                  fgColor="#1A1D1A"
                  bgColor="#FFFFFF"
                />
              </div>
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-white">
                  Open on your phone — no app install needed
                </span>
                <span className="font-body text-body-sm text-white/75">
                  Scan at any Greenview Drop-Spot crate
                </span>
              </div>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
