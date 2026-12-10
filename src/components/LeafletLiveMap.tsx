import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Book, DropSpot } from '../types';
import { BookCover } from './BookCover';

export interface LiveNearbyPlace {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  googleMapsURI?: string;
}

interface LeafletLiveMapProps {
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  activeRegionLabel: string;
  visibleDropSpots: DropSpot[];
  visibleBooks: { book: Book; liveDistM: number }[];
  visibleLiveLibraries: LiveNearbyPlace[];
  selectedBookMarker: Book | null;
  selectedSpotMarker: DropSpot | null;
  selectedGooglePlace: LiveNearbyPlace | null;
  onSelectBookMarker: (book: Book | null) => void;
  onSelectSpotMarker: (spot: DropSpot | null) => void;
  onSelectGooglePlace: (place: LiveNearbyPlace | null) => void;
  onRequestBook: (book: Book) => void;
  onLiveLibrariesLoaded: (items: LiveNearbyPlace[], loading: boolean) => void;
  calculateDistance: (lat1: number, lon1: number, lat2: number, lon2: number) => number;
  formatDist: (meters: number) => string;
  getDirectionsUrl: (lat: number, lng: number) => string;
}

const INDIA_CENTER: [number, number] = [22.5937, 78.9629];

function getZoomForRadius(radiusKm: number): number {
  if (radiusKm === 0) return 5;
  if (radiusKm <= 1) return 15;
  if (radiusKm <= 2) return 14;
  if (radiusKm <= 5) return 13;
  if (radiusKm <= 10) return 12;
  return 11;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const LeafletLiveMap: React.FC<LeafletLiveMapProps> = ({
  centerLat,
  centerLng,
  radiusKm,
  activeRegionLabel,
  visibleDropSpots,
  visibleBooks,
  visibleLiveLibraries,
  selectedBookMarker,
  selectedSpotMarker,
  selectedGooglePlace,
  onSelectBookMarker,
  onSelectSpotMarker,
  onSelectGooglePlace,
  onRequestBook,
  onLiveLibrariesLoaded,
  calculateDistance,
  formatDist,
  getDirectionsUrl,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const fetchedKeyRef = useRef<string | null>(null);
  const callbackRef = useRef(onLiveLibrariesLoaded);
  callbackRef.current = onLiveLibrariesLoaded;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: radiusKm === 0 ? INDIA_CENTER : [centerLat, centerLng],
      zoom: getZoomForRadius(radiusKm),
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      circleRef.current = null;
    };
  }, []);

  // Update map center, zoom, and radius circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (radiusKm === 0) {
      map.setView(INDIA_CENTER, 5, { animate: true });
      if (circleRef.current) {
        circleRef.current.remove();
        circleRef.current = null;
      }
      return;
    }

    map.setView([centerLat, centerLng], getZoomForRadius(radiusKm), { animate: true });

    if (circleRef.current) {
      circleRef.current.setLatLng([centerLat, centerLng]);
      circleRef.current.setRadius(radiusKm * 1000);
    } else {
      circleRef.current = L.circle([centerLat, centerLng], {
        radius: radiusKm * 1000,
        color: '#1E5631',
        fillColor: '#1E5631',
        fillOpacity: 0.1,
        weight: 2,
      }).addTo(map);
    }
  }, [centerLat, centerLng, radiusKm]);

  // Real-time nearby libraries & bookshops via OpenStreetMap Overpass API
  useEffect(() => {
    if (radiusKm === 0) {
      callbackRef.current([], false);
      return;
    }

    const qLat = Math.round(centerLat * 1000) / 1000;
    const qLng = Math.round(centerLng * 1000) / 1000;
    const key = `${qLat},${qLng}|${radiusKm}`;
    if (fetchedKeyRef.current === key) return;

    let active = true;
    const controller = new AbortController();
    callbackRef.current([], true);

    const radiusMeters = Math.min(Math.max(radiusKm * 1000, 500), 15000);
    const overpassQuery = `[out:json][timeout:10];(node["amenity"="library"](around:${radiusMeters},${qLat},${qLng});node["shop"="books"](around:${radiusMeters},${qLat},${qLng}););out body 12;`;

    fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: overpassQuery,
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Overpass error'))))
      .then((data) => {
        if (!active) return;
        fetchedKeyRef.current = key;
        const elements = Array.isArray(data?.elements) ? data.elements : [];
        const mapped: LiveNearbyPlace[] = elements
          .filter((el: any) => typeof el.lat === 'number' && typeof el.lon === 'number')
          .map((el: any, idx: number) => {
            const tags = el.tags || {};
            const name = tags.name || (tags.amenity === 'library' ? 'Public Library' : 'Local Bookshop');
            const addrParts = [tags['addr:street'], tags['addr:suburb'], tags['addr:city']].filter(Boolean);
            return {
              id: `osm-${el.id || idx}`,
              name,
              address: addrParts.join(', ') || activeRegionLabel || 'India',
              lat: el.lat,
              lng: el.lon,
              googleMapsURI: `https://www.google.com/maps/search/?api=1&query=${el.lat},${el.lon}`,
            };
          });
        callbackRef.current(mapped, false);
      })
      .catch(() => {
        if (!active) return;
        fetchedKeyRef.current = key;
        callbackRef.current([], false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [centerLat, centerLng, radiusKm, activeRegionLabel]);

  // Render Drop-Spots, Books, Live Libraries, and Active Center markers
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (radiusKm !== 0) {
      const centerIcon = L.divIcon({
        className: '',
        html: `<div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
          <span style="width:18px;height:18px;border-radius:9999px;background:#C86D51;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);display:block;"></span>
        </div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([centerLat, centerLng], { icon: centerIcon, title: activeRegionLabel }).addTo(layer);
    }

    visibleDropSpots.forEach((spot) => {
      const isLibrary =
        spot.type === 'college_library' || spot.type === 'library' || spot.type === 'public_library';
      const icon = L.divIcon({
        className: '',
        html: `<div style="display:inline-flex;align-items:center;gap:4px;background:#FAF8F4;border:1.5px solid #1E5631;border-radius:9999px;padding:3px 8px;box-shadow:0 2px 6px rgba(0,0,0,0.22);white-space:nowrap;font-family:system-ui,sans-serif;">
          <span style="width:8px;height:8px;border-radius:9999px;background:${isLibrary ? '#0F766E' : '#1E5631'};display:inline-block;"></span>
          <span style="font-size:11px;font-weight:600;color:#1A1D1A;">${escapeHtml(spot.name)}</span>
        </div>`,
        iconSize: [140, 26],
        iconAnchor: [70, 13],
      });
      const marker = L.marker([spot.lat, spot.lng], { icon, title: spot.name });
      marker.on('click', () => {
        onSelectSpotMarker(spot);
        onSelectBookMarker(null);
        onSelectGooglePlace(null);
      });
      marker.addTo(layer);
    });

    visibleLiveLibraries.forEach((lib) => {
      const icon = L.divIcon({
        className: '',
        html: `<div style="display:inline-flex;align-items:center;gap:4px;background:#FFEDE8;border:1.5px solid #C86D51;border-radius:9999px;padding:2px 8px;box-shadow:0 2px 6px rgba(0,0,0,0.18);white-space:nowrap;font-family:system-ui,sans-serif;">
          <span style="width:7px;height:7px;border-radius:9999px;background:#C86D51;display:inline-block;"></span>
          <span style="font-size:11px;font-weight:600;color:#793019;">${escapeHtml(lib.name)}</span>
        </div>`,
        iconSize: [130, 24],
        iconAnchor: [65, 12],
      });
      const marker = L.marker([lib.lat, lib.lng], { icon, title: lib.name });
      marker.on('click', () => {
        onSelectGooglePlace(lib);
        onSelectSpotMarker(null);
        onSelectBookMarker(null);
      });
      marker.addTo(layer);
    });

    visibleBooks.forEach(({ book }) => {
      const pinColor =
        book.listingType === 'donate'
          ? '#2E7D32'
          : book.listingType === 'exchange'
          ? '#C86D51'
          : '#1E5631';
      const icon = L.divIcon({
        className: '',
        html: `<div style="width:20px;height:20px;border-radius:9999px 9999px 9999px 0;transform:rotate(-45deg);background:${pinColor};border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 20],
      });
      const marker = L.marker([book.location.lat, book.location.lng], {
        icon,
        title: `${book.title} by ${book.author}`,
      });
      marker.on('click', () => {
        onSelectBookMarker(book);
        onSelectSpotMarker(null);
        onSelectGooglePlace(null);
      });
      marker.addTo(layer);
    });
  }, [
    centerLat,
    centerLng,
    radiusKm,
    activeRegionLabel,
    visibleDropSpots,
    visibleLiveLibraries,
    visibleBooks,
    onSelectBookMarker,
    onSelectSpotMarker,
    onSelectGooglePlace,
  ]);

  return (
    <div className="relative w-full h-full min-h-[540px]">
      <div ref={containerRef} className="w-full h-full min-h-[540px] z-0" />

      {/* Selected Book Card */}
      {selectedBookMarker && (
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-[320px] z-[400] bg-surface-card rounded-xl border border-outline-variant shadow-xl p-3 font-body text-on-surface flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] text-primary font-semibold">
              {selectedBookMarker.passportCode}
            </span>
            <button
              type="button"
              onClick={() => onSelectBookMarker(null)}
              className="text-on-surface-variant hover:text-on-surface"
              aria-label="Close marker details"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
          <div className="flex items-start gap-2.5">
            <div className="w-[52px] h-[68px] rounded overflow-hidden bg-surface-container shrink-0">
              <BookCover
                src={selectedBookMarker.coverUrl}
                title={selectedBookMarker.title}
                author={selectedBookMarker.author}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-headline text-[15px] font-semibold text-on-surface leading-tight line-clamp-2">
                {selectedBookMarker.title}
              </h4>
              <p className="text-[12px] text-on-surface-variant truncate">{selectedBookMarker.author}</p>
              <div className="flex items-center gap-1 mt-1">
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-primary-container text-on-primary-container uppercase">
                  {selectedBookMarker.listingType}
                </span>
                <span className="text-[11px] text-on-surface-variant">
                  •{' '}
                  {formatDist(
                    calculateDistance(
                      centerLat,
                      centerLng,
                      selectedBookMarker.location.lat,
                      selectedBookMarker.location.lng
                    )
                  )}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 pt-1 border-t border-outline-variant">
            <button
              type="button"
              onClick={() => onRequestBook(selectedBookMarker)}
              className="flex-1 min-h-[34px] px-2 py-1 rounded-full bg-primary text-on-primary font-label text-[12px] hover:bg-primary-hover transition-colors"
            >
              Request Book
            </button>
            <a
              href={getDirectionsUrl(selectedBookMarker.location.lat, selectedBookMarker.location.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center w-[34px] h-[34px] rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors"
              title="Directions in Google Maps"
            >
              <span className="material-symbols-outlined text-[16px]">directions</span>
            </a>
          </div>
        </div>
      )}

      {/* Selected Drop-Spot Card */}
      {selectedSpotMarker && (
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-[320px] z-[400] bg-surface-card rounded-xl border border-outline-variant shadow-xl p-3 font-body text-on-surface flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-[11px] font-semibold text-primary uppercase">
              BookLoop Hub • {selectedSpotMarker.type.replace('_', ' ')}
            </span>
            <button
              type="button"
              onClick={() => onSelectSpotMarker(null)}
              className="text-on-surface-variant hover:text-on-surface"
              aria-label="Close hub details"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
          <h4 className="font-headline text-[16px] font-semibold text-on-surface">
            {selectedSpotMarker.name}
          </h4>
          <p className="text-[12px] text-on-surface-variant">{selectedSpotMarker.address}</p>
          <div className="flex items-center justify-between text-[12px] bg-surface-container px-2 py-1.5 rounded">
            <span>{selectedSpotMarker.hoursLabel}</span>
            <span className="font-semibold text-primary">
              {formatDist(
                calculateDistance(centerLat, centerLng, selectedSpotMarker.lat, selectedSpotMarker.lng)
              )}
            </span>
          </div>
          <div className="flex items-center gap-1.5 pt-1 border-t border-outline-variant">
            <a
              href={`tel:${selectedSpotMarker.contactPhone}`}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 px-2 py-1 rounded-full bg-surface-container text-on-surface font-label text-[12px] hover:bg-surface-container-high"
            >
              <span className="material-symbols-outlined text-[14px]">call</span>
              <span>Call Spot</span>
            </a>
            <a
              href={getDirectionsUrl(selectedSpotMarker.lat, selectedSpotMarker.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 px-2 py-1 rounded-full bg-primary text-on-primary font-label text-[12px] hover:bg-primary-hover"
            >
              <span className="material-symbols-outlined text-[14px]">directions</span>
              <span>Directions</span>
            </a>
          </div>
        </div>
      )}

      {/* Selected Live Nearby Library Card */}
      {selectedGooglePlace && (
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-[320px] z-[400] bg-surface-card rounded-xl border border-outline-variant shadow-xl p-3 font-body text-on-surface flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-[11px] font-semibold text-secondary uppercase">
              Live Nearby Library • Real-Time Discovery
            </span>
            <button
              type="button"
              onClick={() => onSelectGooglePlace(null)}
              className="text-on-surface-variant hover:text-on-surface"
              aria-label="Close library details"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
          <h4 className="font-headline text-[15px] font-semibold text-on-surface">
            {selectedGooglePlace.name}
          </h4>
          <p className="text-[12px] text-on-surface-variant">{selectedGooglePlace.address}</p>
          <p className="text-[12px] font-label text-primary font-semibold">
            {formatDist(
              calculateDistance(centerLat, centerLng, selectedGooglePlace.lat, selectedGooglePlace.lng)
            )}{' '}
            from selected location
          </p>
          <a
            href={
              selectedGooglePlace.googleMapsURI ||
              getDirectionsUrl(selectedGooglePlace.lat, selectedGooglePlace.lng)
            }
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[34px] inline-flex items-center justify-center gap-1 px-3 py-1 rounded-full bg-primary text-on-primary font-label text-[12px] hover:bg-primary-hover"
          >
            <span className="material-symbols-outlined text-[14px]">directions</span>
            <span>Open in Google Maps</span>
          </a>
        </div>
      )}
    </div>
  );
};
