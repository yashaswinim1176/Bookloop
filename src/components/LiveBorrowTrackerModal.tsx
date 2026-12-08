import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Book, BorrowOrExchangeRequest } from '../types';
import { DEFAULT_MAP_CENTER } from '../data/seedData';
import { BookCover } from './BookCover';

interface LiveBorrowTrackerModalProps {
  book: Book | null;
  request?: BorrowOrExchangeRequest | null;
  initialUserLocation: { lat: number; lng: number } | null;
  onClose: () => void;
  onOpenPassport: (bookId: string) => void;
  onMarkBookRead: (book: Book) => Promise<void> | void;
  onOpenGmailSummary: () => void;
}

type TravelModeChoice = 'WALKING' | 'DRIVING';

interface RouteMetrics {
  distanceKm: number;
  durationMins: number;
  source: 'routes_api' | 'haversine';
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Inner map overlay that computes and draws live route polylines via modern Routes API (Route.computeRoutes)
const LiveRoutePolylineLayer: React.FC<{
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  travelMode: TravelModeChoice;
  onMetricsUpdate: (metrics: RouteMetrics) => void;
}> = ({ originLat, originLng, destLat, destLng, travelMode, onMetricsUpdate }) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps') as any;
  const routesLib = useMapsLibrary('routes') as any;

  // Store imperative polylines & request guards strictly in useRef
  const polylinesRef = useRef<any[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const onMetricsRef = useRef(onMetricsUpdate);
  onMetricsRef.current = onMetricsUpdate;

  // Quantize coordinates to ~15m grid so minor GPS jitter doesn't spam Routes API
  const qOriginLat = Math.round(originLat * 10000) / 10000;
  const qOriginLng = Math.round(originLng * 10000) / 10000;
  const qDestLat = Math.round(destLat * 10000) / 10000;
  const qDestLng = Math.round(destLng * 10000) / 10000;
  const requestKey = `${qOriginLat},${qOriginLng}->${qDestLat},${qDestLng}|${travelMode}`;

  useEffect(() => {
    if (!map || !mapsLib) return;
    const gMaps = (window as any).google?.maps;

    const clearExisting = () => {
      polylinesRef.current.forEach((p) => p?.setMap?.(null));
      polylinesRef.current = [];
    };

    const fitOriginDest = () => {
      if (!gMaps?.LatLngBounds) return;
      const bounds = new gMaps.LatLngBounds();
      bounds.extend({ lat: qOriginLat, lng: qOriginLng });
      bounds.extend({ lat: qDestLat, lng: qDestLng });
      map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
    };

    const drawFallbackPath = () => {
      clearExisting();
      const km = haversineKm(qOriginLat, qOriginLng, qDestLat, qDestLng);
      const speedKmh = travelMode === 'DRIVING' ? 22 : 4.8;
      const mins = Math.max(1, Math.round((km / speedKmh) * 60));

      const arrowPath = gMaps?.SymbolPath?.FORWARD_CLOSED_ARROW;
      const line = new mapsLib.Polyline({
        path: [
          { lat: qOriginLat, lng: qOriginLng },
          { lat: qDestLat, lng: qDestLng },
        ],
        geodesic: true,
        strokeColor: '#1E5631',
        strokeOpacity: 0.9,
        strokeWeight: 5,
        ...(arrowPath !== undefined
          ? {
              icons: [
                {
                  icon: {
                    path: arrowPath,
                    scale: 3,
                    strokeColor: '#C86D51',
                    fillColor: '#C86D51',
                    fillOpacity: 1,
                  },
                  offset: '55%',
                },
              ],
            }
          : {}),
      });
      line.setMap(map);
      polylinesRef.current = [line];
      fitOriginDest();

      onMetricsRef.current({
        distanceKm: Number(km.toFixed(2)),
        durationMins: mins,
        source: 'haversine',
      });
    };

    if (lastFetchedKeyRef.current === requestKey) {
      return;
    }

    // If modern Routes library (Route.computeRoutes) is ready, use it with strict latching
    const RouteClass = routesLib?.Route;
    if (!RouteClass || typeof RouteClass.computeRoutes !== 'function') {
      drawFallbackPath();
      return () => {
        clearExisting();
      };
    }

    if (inFlightRef.current?.key === requestKey) {
      return;
    }

    let active = true;
    const promise = (async () => {
      try {
        const res = await RouteClass.computeRoutes({
          origin: { lat: qOriginLat, lng: qOriginLng },
          destination: { lat: qDestLat, lng: qDestLng },
          travelMode,
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
          internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        });

        if (!active) return;
        lastFetchedKeyRef.current = requestKey;

        const firstRoute = res?.routes?.[0];
        if (firstRoute && typeof firstRoute.createPolylines === 'function') {
          clearExisting();
          const created: any[] = firstRoute.createPolylines({
            polylineOptions: {
              strokeColor: '#1E5631',
              strokeOpacity: 0.95,
              strokeWeight: 5,
            },
          });
          created.forEach((poly) => {
            poly?.setOptions?.({
              strokeColor: '#1E5631',
              strokeOpacity: 0.95,
              strokeWeight: 5,
            });
            poly?.setMap?.(map);
          });
          polylinesRef.current = created;

          if (firstRoute.viewport) {
            map.fitBounds(firstRoute.viewport, { top: 48, right: 48, bottom: 48, left: 48 });
          } else {
            fitOriginDest();
          }

          const distMeters =
            typeof firstRoute.distanceMeters === 'number'
              ? firstRoute.distanceMeters
              : haversineKm(qOriginLat, qOriginLng, qDestLat, qDestLng) * 1000;
          const durMs =
            typeof firstRoute.durationMillis === 'number'
              ? firstRoute.durationMillis
              : (distMeters / 1000 / (travelMode === 'DRIVING' ? 22 : 4.8)) * 3600000;

          onMetricsRef.current({
            distanceKm: Number((distMeters / 1000).toFixed(2)),
            durationMins: Math.max(1, Math.round(durMs / 60000)),
            source: 'routes_api',
          });
        } else {
          drawFallbackPath();
        }
      } catch {
        // Latch failed key immediately — NEVER auto-retry on 429/403/400
        if (!active) return;
        lastFetchedKeyRef.current = requestKey;
        drawFallbackPath();
      } finally {
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
      }
    })();

    inFlightRef.current = { key: requestKey, promise };

    return () => {
      active = false;
      clearExisting();
    };
  }, [map, mapsLib, routesLib, qOriginLat, qOriginLng, qDestLat, qDestLng, travelMode, requestKey]);

  return null;
};

const LiveBorrowTrackerInner: React.FC<LiveBorrowTrackerModalProps & { hasApiKey: boolean }> = ({
  book,
  request,
  initialUserLocation,
  hasApiKey,
  onClose,
  onOpenPassport,
  onMarkBookRead,
  onOpenGmailSummary,
}) => {
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number }>(
    initialUserLocation || DEFAULT_MAP_CENTER
  );
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'watching' | 'denied'>(
    initialUserLocation ? 'watching' : 'idle'
  );
  const [travelMode, setTravelMode] = useState<TravelModeChoice>('WALKING');
  const [markingRead, setMarkingRead] = useState(false);
  const [markedReadDone, setMarkedReadDone] = useState(false);

  const destLat = book?.location?.lat || DEFAULT_MAP_CENTER.lat;
  const destLng = book?.location?.lng || DEFAULT_MAP_CENTER.lng;

  const fallbackKm = useMemo(
    () => Number(haversineKm(liveCoords.lat, liveCoords.lng, destLat, destLng).toFixed(2)),
    [liveCoords.lat, liveCoords.lng, destLat, destLng]
  );

  const [metrics, setMetrics] = useState<RouteMetrics>(() => ({
    distanceKm: fallbackKm,
    durationMins: Math.max(1, Math.round((fallbackKm / 4.8) * 60)),
    source: 'haversine',
  }));

  useEffect(() => {
    setMetrics((prev) =>
      prev.source === 'haversine'
        ? {
            distanceKm: fallbackKm,
            durationMins: Math.max(
              1,
              Math.round((fallbackKm / (travelMode === 'DRIVING' ? 22 : 4.8)) * 60)
            ),
            source: 'haversine',
          }
        : prev
    );
  }, [fallbackKm, travelMode]);

  // Live GPS watchPosition when user enables tracking or browser already granted permission
  useEffect(() => {
    if (!book || !navigator.geolocation) return;
    let watchId: number | null = null;

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setLiveCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsStatus('watching');
      },
      () => {
        setGpsStatus('denied');
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 }
    );

    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    };
  }, [book?.id]);

  if (!book) return null;

  const centerPoint = {
    lat: (liveCoords.lat + destLat) / 2,
    lng: (liveCoords.lng + destLng) / 2,
  };

  // Determine live step index (Zomato / Swiggy order-style stages)
  const currentStage = markedReadDone
    ? 4
    : request?.status === 'returned' || request?.status === 'completed'
    ? 4
    : request?.status === 'accepted' || book.status === 'reserved' || book.status === 'borrowed'
    ? 3
    : 2;

  const stages = [
    {
      step: 1,
      title: 'Request Confirmed',
      subtitle: 'Logged in real time on BookLoop',
      icon: 'check_circle',
    },
    {
      step: 2,
      title: 'Book Waiting at Drop-Spot',
      subtitle: `${book.dropSpot} • ${book.passportCode}`,
      icon: 'inventory_2',
    },
    {
      step: 3,
      title: `Live Path Active (${metrics.distanceKm.toFixed(2)} km)`,
      subtitle: `~${metrics.durationMins} min ${travelMode === 'WALKING' ? 'walk' : 'ride'} from you`,
      icon: 'near_me',
    },
    {
      step: 4,
      title: 'Pickup & Completed Reading',
      subtitle: markedReadDone ? 'Marked as read & synced!' : 'Scan QR inside cover at pickup',
      icon: 'auto_stories',
    },
  ];

  const externalDirectionsUrl = `https://www.google.com/maps/dir/?api=1&origin=${liveCoords.lat},${liveCoords.lng}&destination=${destLat},${destLng}&travelmode=${travelMode.toLowerCase()}`;

  const handleMarkReadClick = async () => {
    if (markingRead) return;
    setMarkingRead(true);
    try {
      await onMarkBookRead(book);
      setMarkedReadDone(true);
    } finally {
      setMarkingRead(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="live-tracker-title"
    >
      <div className="bg-surface-card rounded-2xl border border-outline-variant w-full max-w-4xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[94vh]">
        {/* Zomato/Swiggy-Style Live Top Banner */}
        <div className="bg-primary text-on-primary px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-full bg-on-primary/15 inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">route</span>
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-label uppercase tracking-wider bg-on-primary/15 px-2.5 py-0.5 rounded-full">
                  <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
                  <span>Live Borrow Tracker</span>
                </span>
                <span className="text-[12px] font-mono opacity-85 hidden sm:inline">
                  {book.passportCode}
                </span>
              </div>
              <h2 id="live-tracker-title" className="font-headline text-title-md sm:text-title-lg truncate mt-0.5">
                {book.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close live tracker"
            className="w-9 h-9 rounded-full bg-on-primary/15 hover:bg-on-primary/25 text-on-primary inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto p-4 sm:p-6 flex flex-col gap-5">
          {/* Distance & ETA Hero Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-surface border border-outline-variant p-3.5 flex items-center gap-3">
              <span className="w-10 h-10 rounded-full bg-primary-container text-primary inline-flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]">distance</span>
              </span>
              <div>
                <p className="font-label text-[11px] text-on-surface-variant uppercase tracking-wide">
                  Nearest Distance
                </p>
                <p className="font-headline text-title-lg text-primary tabular-nums">
                  {metrics.distanceKm.toFixed(2)} km
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-surface border border-outline-variant p-3.5 flex items-center gap-3">
              <span className="w-10 h-10 rounded-full bg-secondary-container text-secondary inline-flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]">
                  {travelMode === 'WALKING' ? 'directions_walk' : 'two_wheeler'}
                </span>
              </span>
              <div>
                <p className="font-label text-[11px] text-on-surface-variant uppercase tracking-wide">
                  Estimated Arrival
                </p>
                <p className="font-headline text-title-lg text-on-surface tabular-nums">
                  {metrics.durationMins} mins
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-surface border border-outline-variant p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-label text-[11px] text-on-surface-variant uppercase tracking-wide">
                  Pickup Drop-Spot
                </p>
                <p className="font-headline text-[15px] text-on-surface truncate">{book.dropSpot}</p>
                <p className="font-body text-[11px] text-on-surface-variant truncate">
                  {gpsStatus === 'watching' ? 'Live GPS locked' : 'Bengaluru Center GPS'}
                </p>
              </div>
              <div className="flex flex-col gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setTravelMode('WALKING')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-label transition-colors ${
                    travelMode === 'WALKING'
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-container text-on-surface-variant'
                  }`}
                >
                  Walk
                </button>
                <button
                  type="button"
                  onClick={() => setTravelMode('DRIVING')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-label transition-colors ${
                    travelMode === 'DRIVING'
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-container text-on-surface-variant'
                  }`}
                >
                  Ride
                </button>
              </div>
            </div>
          </div>

          {/* Main Grid: Live Route Map + Order-Style Status Timeline */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Live Interactive Google Map with Route Polyline */}
            <div className="lg:col-span-7 rounded-2xl overflow-hidden border border-outline-variant bg-surface-container min-h-[300px] sm:min-h-[350px] relative">
              {hasApiKey ? (
                <GoogleMap
                  defaultCenter={centerPoint}
                  defaultZoom={14}
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  gestureHandling="greedy"
                  disableDefaultUI={false}
                  style={{ width: '100%', height: '100%', minHeight: '320px' }}
                >
                  <LiveRoutePolylineLayer
                    originLat={liveCoords.lat}
                    originLng={liveCoords.lng}
                    destLat={destLat}
                    destLng={destLng}
                    travelMode={travelMode}
                    onMetricsUpdate={setMetrics}
                  />

                  {/* User's Live Location Marker */}
                  <AdvancedMarker position={liveCoords} title="Your Live Location">
                    <div className="flex flex-col items-center">
                      <span className="px-2 py-0.5 rounded-full bg-secondary text-white text-[10px] font-bold shadow mb-1 whitespace-nowrap">
                        You (Live)
                      </span>
                      <div className="w-5 h-5 rounded-full bg-secondary border-2 border-white shadow-md flex items-center justify-center">
                        <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                      </div>
                    </div>
                  </AdvancedMarker>

                  {/* Book Pickup Drop-Spot Marker */}
                  <AdvancedMarker position={{ lat: destLat, lng: destLng }} title={book.dropSpot}>
                    <div className="flex flex-col items-center">
                      <span className="px-2.5 py-0.5 rounded-full bg-primary text-on-primary text-[11px] font-bold shadow-md mb-1 whitespace-nowrap">
                        {book.dropSpot}
                      </span>
                      <div className="w-9 h-9 rounded-full bg-primary text-on-primary border-2 border-white shadow-lg flex items-center justify-center">
                        <span className="material-symbols-outlined text-[18px]">menu_book</span>
                      </div>
                    </div>
                  </AdvancedMarker>
                </GoogleMap>
              ) : (
                <div className="w-full h-full min-h-[320px] flex flex-col items-center justify-center p-6 text-center gap-3">
                  <span className="material-symbols-outlined text-[42px] text-primary">route</span>
                  <p className="font-headline text-title-md text-on-surface">
                    {metrics.distanceKm.toFixed(2)} km to {book.dropSpot}
                  </p>
                  <p className="font-body text-body-sm text-on-surface-variant max-w-xs">
                    Estimated {metrics.durationMins} mins ({travelMode.toLowerCase()}). Open turn-by-turn directions in Google Maps below.
                  </p>
                </div>
              )}

              {/* Bottom Floating Route Badge */}
              <div className="absolute bottom-3 left-3 right-3 bg-surface-card/95 backdrop-blur-sm border border-outline-variant rounded-xl px-3.5 py-2 shadow-md flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" />
                  <span className="font-body text-on-surface truncate">
                    {book.location.address || book.dropSpot}
                  </span>
                </div>
                <a
                  href={externalDirectionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-label font-bold text-primary hover:underline shrink-0"
                >
                  <span>Directions</span>
                  <span className="material-symbols-outlined text-[15px]">open_in_new</span>
                </a>
              </div>
            </div>

            {/* Zomato/Swiggy Live Status Steps & Book Details */}
            <div className="lg:col-span-5 flex flex-col justify-between gap-4 bg-surface rounded-2xl border border-outline-variant p-4">
              {/* Book Mini-Card */}
              <div className="flex items-start gap-3 pb-3 border-b border-outline-variant">
                <div className="w-12 h-16 rounded overflow-hidden bg-surface-container shrink-0">
                  <BookCover
                    src={book.coverUrl}
                    title={book.title}
                    author={book.author}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-headline text-[15px] text-on-surface truncate">{book.title}</p>
                  <p className="font-body text-[12px] text-on-surface-variant truncate">{book.author}</p>
                  <p className="font-label text-[11px] text-primary mt-1">
                    Owner: {book.ownerName} • ₹0 Late Fees
                  </p>
                </div>
              </div>

              {/* Live Vertical Stepper */}
              <ol className="flex flex-col gap-3.5 flex-1">
                {stages.map((st) => {
                  const completed = st.step < currentStage;
                  const active = st.step === currentStage;
                  return (
                    <li key={st.step} className="flex items-start gap-3">
                      <span
                        className={`w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0 mt-0.5 ${
                          completed || active
                            ? 'bg-primary text-on-primary'
                            : 'bg-surface-container text-on-surface-variant border border-outline-variant'
                        } ${active ? 'ring-4 ring-primary/20' : ''}`}
                      >
                        <span className="material-symbols-outlined text-[16px]">{st.icon}</span>
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`font-label text-label-md ${
                            completed || active ? 'text-on-surface font-semibold' : 'text-on-surface-variant'
                          }`}
                        >
                          {st.title}
                        </p>
                        <p className="font-body text-[12px] text-on-surface-variant leading-snug">
                          {st.subtitle}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {/* Quick Live Actions */}
              <div className="flex flex-col gap-2 pt-3 border-t border-outline-variant">
                <button
                  type="button"
                  disabled={markingRead || markedReadDone}
                  onClick={handleMarkReadClick}
                  className={`w-full min-h-[42px] px-4 rounded-full font-label text-label-md inline-flex items-center justify-center gap-2 transition-colors ${
                    markedReadDone
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-secondary text-white hover:opacity-95'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {markedReadDone ? 'task_alt' : 'auto_stories'}
                  </span>
                  <span>
                    {markingRead
                      ? 'Updating Live Stats...'
                      : markedReadDone
                      ? 'Logged as Read in Real Time!'
                      : 'Mark This Book as Read (+1)'}
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenPassport(book.id)}
                    className="min-h-[40px] px-3 rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high font-label text-label-sm inline-flex items-center justify-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[16px]">qr_code_2</span>
                    <span>QR Passport</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenGmailSummary}
                    className="min-h-[40px] px-3 rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm inline-flex items-center justify-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[16px]">mail</span>
                    <span>Send to Gmail</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const LiveBorrowTrackerModal: React.FC<LiveBorrowTrackerModalProps> = (props) => {
  if (!props.book) return null;
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  if (!apiKey) {
    return <LiveBorrowTrackerInner {...props} hasApiKey={false} />;
  }
  return (
    <APIProvider apiKey={apiKey} libraries={['routes', 'geometry', 'maps']}>
      <LiveBorrowTrackerInner {...props} hasApiKey={true} />
    </APIProvider>
  );
};
