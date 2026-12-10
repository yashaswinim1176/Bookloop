import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Book, DropSpot } from '../types';
import { DEFAULT_MAP_CENTER } from '../data/seedData';
import { BookCover } from './BookCover';
import { LeafletLiveMap } from './LeafletLiveMap';

interface GoogleMapsDiscoveryViewProps {
  books: Book[];
  dropSpots: DropSpot[];
  userLocation: { lat: number; lng: number } | null;
  onSelectBook: (bookId: string) => void;
  onRequestBook: (book: Book) => void;
  onRequestLocationPermission: () => void;
}

export type MapFilterType = 'all' | 'borrow' | 'exchange' | 'donate' | 'library';

interface LiveGoogleLibrary {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  googleMapsURI?: string;
}

interface IndiaCityPreset {
  key: string;
  label: string;
  state: string;
  lat: number;
  lng: number;
}

const INDIA_CENTER = { lat: 22.5937, lng: 78.9629 };

const INDIA_CITIES: IndiaCityPreset[] = [
  { key: 'bengaluru', label: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 },
  { key: 'mumbai', label: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777 },
  { key: 'delhi', label: 'Delhi NCR', state: 'Delhi', lat: 28.6139, lng: 77.209 },
  { key: 'hyderabad', label: 'Hyderabad', state: 'Telangana', lat: 17.4326, lng: 78.4071 },
  { key: 'chennai', label: 'Chennai', state: 'Tamil Nadu', lat: 13.0163, lng: 80.2414 },
  { key: 'pune', label: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8415 },
  { key: 'kolkata', label: 'Kolkata', state: 'West Bengal', lat: 22.5754, lng: 88.3639 },
  { key: 'jaipur', label: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.802 },
  { key: 'kochi', label: 'Kochi', state: 'Kerala', lat: 9.9658, lng: 76.2421 },
  { key: 'ahmedabad', label: 'Ahmedabad', state: 'Gujarat', lat: 23.0365, lng: 72.5611 },
  { key: 'mysuru', label: 'Mysuru', state: 'Karnataka', lat: 12.3016, lng: 76.6335 },
  { key: 'srirangapatna', label: 'Srirangapatna', state: 'Karnataka', lat: 12.4181, lng: 76.6947 },
  { key: 'mandya', label: 'Mandya', state: 'Karnataka', lat: 12.5218, lng: 76.8951 },
  { key: 'maddur', label: 'Maddur', state: 'Karnataka', lat: 12.5847, lng: 77.0439 },
  { key: 'lucknow', label: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462 },
];

function getZoomForRadius(radiusKm: number): number {
  if (radiusKm === 0) return 5; // All India
  if (radiusKm <= 1) return 15;
  if (radiusKm <= 2) return 14;
  if (radiusKm <= 5) return 13;
  if (radiusKm <= 10) return 12;
  return 11;
}

// Camera + Translucent Radius Circle + Live Google Places Nearby Libraries (Place.searchNearby)
const MapViewportAndLivePlacesLayer: React.FC<{
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  onLiveLibrariesLoaded: (items: LiveGoogleLibrary[], loading: boolean) => void;
}> = ({ centerLat, centerLng, radiusKm, onLiveLibrariesLoaded }) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps') as any;
  const placesLib = useMapsLibrary('places') as any;

  const circleRef = useRef<any>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const callbackRef = useRef(onLiveLibrariesLoaded);
  callbackRef.current = onLiveLibrariesLoaded;

  // Quantize to ~100m grid so tiny re-renders don't trigger redundant Places API calls
  const qLat = Math.round(centerLat * 1000) / 1000;
  const qLng = Math.round(centerLng * 1000) / 1000;
  const requestKey = `${qLat},${qLng}|${radiusKm}`;

  // 1. Update map camera & translucent radius circle smoothly whenever center or radius changes
  useEffect(() => {
    if (!map || !mapsLib) return;

    if (radiusKm === 0) {
      map.panTo(INDIA_CENTER);
      map.setZoom(5);
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
      return;
    }

    map.panTo({ lat: centerLat, lng: centerLng });
    map.setZoom(getZoomForRadius(radiusKm));

    if (circleRef.current) {
      circleRef.current.setCenter({ lat: centerLat, lng: centerLng });
      circleRef.current.setRadius(radiusKm * 1000);
      circleRef.current.setMap(map);
    } else if (mapsLib.Circle) {
      circleRef.current = new mapsLib.Circle({
        map,
        center: { lat: centerLat, lng: centerLng },
        radius: radiusKm * 1000,
        fillColor: '#1E5631',
        fillOpacity: 0.08,
        strokeColor: '#1E5631',
        strokeOpacity: 0.45,
        strokeWeight: 1.5,
        clickable: false,
      });
    }

    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
    };
  }, [map, mapsLib, centerLat, centerLng, radiusKm]);

  // 2. Real-time Google Maps Place.searchNearby for real public libraries & bookstores anywhere in India
  useEffect(() => {
    if (radiusKm === 0) {
      callbackRef.current([], false);
      return;
    }
    const PlaceClass = placesLib?.Place;
    if (!PlaceClass || typeof PlaceClass.searchNearby !== 'function') {
      return;
    }
    if (lastFetchedKeyRef.current === requestKey || inFlightRef.current?.key === requestKey) {
      return;
    }

    let active = true;
    callbackRef.current([], true);

    const promise = (async () => {
      try {
        const radiusMeters = Math.min(Math.max(radiusKm * 1000, 500), 50000);
        const { places } = await PlaceClass.searchNearby({
          fields: ['displayName', 'location', 'formattedAddress', 'googleMapsURI'],
          locationRestriction: {
            center: { lat: qLat, lng: qLng },
            radius: radiusMeters,
          },
          includedPrimaryTypes: ['library', 'book_store'],
          maxResultCount: 10,
          internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        });

        if (!active) return;
        lastFetchedKeyRef.current = requestKey;

        const mapped: LiveGoogleLibrary[] = (places || [])
          .filter((p: any) => p?.location)
          .map((p: any, idx: number) => {
            const loc = p.location;
            const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
            const lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
            return {
              id: p.id || `gplace-${qLat}-${qLng}-${idx}`,
              name: p.displayName || 'Local Library / Book Hub',
              address: p.formattedAddress || 'India',
              lat,
              lng,
              googleMapsURI: p.googleMapsURI || undefined,
            };
          });

        callbackRef.current(mapped, false);
      } catch {
        // Latch failed key immediately so failed/quota requests never retry in a loop
        if (!active) return;
        lastFetchedKeyRef.current = requestKey;
        callbackRef.current([], false);
      } finally {
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
      }
    })();

    inFlightRef.current = { key: requestKey, promise };

    return () => {
      active = false;
    };
  }, [placesLib, qLat, qLng, radiusKm, requestKey]);

  return null;
};

// Inner component using India-biased Google Places Autocomplete & Geocoding API
const PlacesSearchInput: React.FC<{
  value: string;
  onChange: (val: string) => void;
  onSelectPlace: (coords: { lat: number; lng: number }, label: string) => void;
  onRequestLocationPermission: () => void;
  dropSpots: DropSpot[];
}> = ({ value, onChange, onSelectPlace, onRequestLocationPermission, dropSpots }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const placesLib = useMapsLibrary('places');
  const geocodingLib = useMapsLibrary('geocoding');
  const [geocodingBusy, setGeocodingBusy] = useState(false);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSelectRef = useRef(onSelectPlace);
  onSelectRef.current = onSelectPlace;

  // Attach official Google Places Autocomplete restricted to India
  useEffect(() => {
    if (!placesLib || !inputRef.current) return;
    try {
      const autocomplete = new placesLib.Autocomplete(inputRef.current, {
        fields: ['geometry', 'name', 'formatted_address'],
        componentRestrictions: { country: 'in' },
      });
      const listener = autocomplete.addListener('place_changed', () => {
        const place = autocomplete.getPlace();
        if (place.geometry?.location) {
          const lat = place.geometry.location.lat();
          const lng = place.geometry.location.lng();
          const label = place.formatted_address || place.name || '';
          onChangeRef.current(label);
          onSelectRef.current({ lat, lng }, label);
        }
      });
      return () => {
        listener.remove();
      };
    } catch {
      // Fallback handled by manual submit + Geocoding API
    }
  }, [placesLib]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = value.trim();
    if (!q) return;
    const lower = q.toLowerCase();

    // 1. Check Indian city presets for instant jump
    const matchedCity = INDIA_CITIES.find(
      (c) => c.label.toLowerCase().includes(lower) || c.state.toLowerCase().includes(lower)
    );
    if (matchedCity) {
      onSelectPlace({ lat: matchedCity.lat, lng: matchedCity.lng }, `${matchedCity.label}, ${matchedCity.state}`);
      return;
    }

    // 2. Check registered Drop-Spots for instant jump
    const matchedSpot = dropSpots.find(
      (s) => s.name.toLowerCase().includes(lower) || s.address.toLowerCase().includes(lower)
    );
    if (matchedSpot) {
      onSelectPlace({ lat: matchedSpot.lat, lng: matchedSpot.lng }, matchedSpot.name);
      return;
    }

    // 3. Use official Google Geocoding API (biased to India), or Nominatim fallback when no API key is configured
    if (geocodingLib) {
      setGeocodingBusy(true);
      try {
        const geocoder = new geocodingLib.Geocoder();
        const result = await geocoder.geocode({
          address: q.toLowerCase().includes('india') ? q : `${q}, India`,
          region: 'IN',
        });
        const loc = result.results?.[0]?.geometry?.location;
        if (loc) {
          onSelectPlace(
            { lat: loc.lat(), lng: loc.lng() },
            result.results[0].formatted_address || q
          );
        }
      } catch {
        // Ignore geocode failure silently
      } finally {
        setGeocodingBusy(false);
      }
    } else {
      setGeocodingBusy(true);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?countrycodes=in&format=json&limit=1&q=${encodeURIComponent(q)}`
        );
        if (res.ok) {
          const results = (await res.json()) as { lat: string; lon: string; display_name?: string }[];
          if (results[0]) {
            onSelectPlace(
              { lat: parseFloat(results[0].lat), lng: parseFloat(results[0].lon) },
              results[0].display_name || q
            );
          }
        }
      } catch {
        // Ignore Nominatim failure silently
      } finally {
        setGeocodingBusy(false);
      }
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex-1 flex items-center gap-gutter-xs bg-surface rounded-full border border-outline-variant px-gutter-md py-gutter-xs"
    >
      <span className="material-symbols-outlined text-[20px] text-primary shrink-0" aria-hidden="true">
        location_on
      </span>
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search any city, pincode, college or area in India..."
        className="flex-1 bg-transparent border-0 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-0 py-1 min-w-0"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="text-on-surface-variant hover:text-on-surface text-[18px]"
          aria-label="Clear location search"
        >
          <span className="material-symbols-outlined text-[18px]">close</span>
        </button>
      )}
      <button
        type="submit"
        disabled={geocodingBusy}
        className="px-gutter-sm py-1 rounded-full bg-surface-container text-on-surface font-label text-label-sm hover:bg-surface-container-high transition-colors shrink-0"
      >
        {geocodingBusy ? '...' : 'Go'}
      </button>
      <button
        type="button"
        onClick={onRequestLocationPermission}
        className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm hover:bg-surface-container-high transition-colors shrink-0"
        title="Detect current GPS location"
      >
        <span className="material-symbols-outlined text-[16px]">my_location</span>
        <span className="hidden sm:inline">Use GPS</span>
      </button>
    </form>
  );
};

const GoogleMapsDiscoveryInner: React.FC<GoogleMapsDiscoveryViewProps & { hasApiKey: boolean }> = ({
  books,
  dropSpots,
  userLocation,
  onSelectBook,
  onRequestBook,
  onRequestLocationPermission,
  hasApiKey,
}) => {
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
  const [filterType, setFilterType] = useState<MapFilterType>('all');
  // 0 represents "All India"
  const [radiusKm, setRadiusKm] = useState<number>(10);
  const [selectedBookMarker, setSelectedBookMarker] = useState<Book | null>(null);
  const [selectedSpotMarker, setSelectedSpotMarker] = useState<DropSpot | null>(null);
  const [selectedGooglePlace, setSelectedGooglePlace] = useState<LiveGoogleLibrary | null>(null);
  const [searchLocationQuery, setSearchLocationQuery] = useState('');
  const [activeRegionLabel, setActiveRegionLabel] = useState<string>('Bengaluru, Karnataka');
  const [customCenter, setCustomCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [liveLibraries, setLiveLibraries] = useState<LiveGoogleLibrary[]>([]);
  const [loadingLivePlaces, setLoadingLivePlaces] = useState(false);

  const activeCenter = customCenter || userLocation || DEFAULT_MAP_CENTER;

  const handleLiveLibrariesLoaded = useCallback((items: LiveGoogleLibrary[], loading: boolean) => {
    setLoadingLivePlaces(loading);
    if (!loading) {
      setLiveLibraries(items);
    }
  }, []);

  // Keep selectedBookMarker synced with real-time book updates
  useEffect(() => {
    if (!selectedBookMarker) return;
    const latest = books.find((b) => b.id === selectedBookMarker.id);
    if (!latest || (latest.status !== 'available' && latest.status !== 'requested')) {
      setSelectedBookMarker(null);
    } else if (latest !== selectedBookMarker) {
      setSelectedBookMarker(latest);
    }
  }, [books, selectedBookMarker]);

  const calculateDistance = useCallback((lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371e3;
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return Math.round(R * c);
  }, []);

  const formatDist = useCallback((meters: number) => {
    if (meters < 1000) return `${meters} m`;
    return `${(meters / 1000).toFixed(1)} km`;
  }, []);

  // Filter books strictly by availability, listing type, and live radius (or All India when radiusKm === 0)
  const visibleBooks = useMemo(() => {
    return books
      .filter((book) => {
        if (book.status !== 'available' && book.status !== 'requested') {
          return false;
        }

        if (filterType !== 'all') {
          if (filterType === 'library') {
            if (
              !book.location.dropSpotId?.includes('library') &&
              !book.dropSpot.toLowerCase().includes('library') &&
              !book.dropSpot.toLowerCase().includes('campus')
            ) {
              return false;
            }
          } else if (book.listingType !== filterType) {
            return false;
          }
        }

        if (radiusKm === 0) return true; // All India

        const distM = calculateDistance(
          activeCenter.lat,
          activeCenter.lng,
          book.location.lat,
          book.location.lng
        );
        return distM <= radiusKm * 1000;
      })
      .map((book) => ({
        book,
        liveDistM: calculateDistance(
          activeCenter.lat,
          activeCenter.lng,
          book.location.lat,
          book.location.lng
        ),
      }))
      .sort((a, b) => a.liveDistM - b.liveDistM);
  }, [books, filterType, radiusKm, activeCenter, calculateDistance]);

  const visibleDropSpots = useMemo(() => {
    if (radiusKm === 0) return dropSpots; // All India
    return dropSpots.filter((spot) => {
      const distM = calculateDistance(activeCenter.lat, activeCenter.lng, spot.lat, spot.lng);
      return distM <= radiusKm * 1000;
    });
  }, [dropSpots, radiusKm, activeCenter, calculateDistance]);

  const visibleLiveLibraries = useMemo(() => {
    if (radiusKm === 0) return [];
    return liveLibraries.filter((lib) => {
      const distM = calculateDistance(activeCenter.lat, activeCenter.lng, lib.lat, lib.lng);
      return distM <= radiusKm * 1000;
    });
  }, [liveLibraries, radiusKm, activeCenter, calculateDistance]);

  const totalHubsCount = visibleDropSpots.length + visibleLiveLibraries.length;

  const getDirectionsUrl = (lat: number, lng: number) => {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  };

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* Top Controls: India Places Search, View Mode, Quick City Switcher, Filters & Dynamic Radius */}
      <div className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md shadow-sm flex flex-col gap-gutter-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
          <PlacesSearchInput
            value={searchLocationQuery}
            onChange={setSearchLocationQuery}
            onSelectPlace={(coords, label) => {
              setCustomCenter(coords);
              setActiveRegionLabel(label);
              if (radiusKm === 0) setRadiusKm(10);
            }}
            onRequestLocationPermission={() => {
              setCustomCenter(null);
              setActiveRegionLabel('Your Live GPS');
              if (radiusKm === 0) setRadiusKm(5);
              onRequestLocationPermission();
            }}
            dropSpots={dropSpots}
          />

          {/* View toggle (Map vs List) */}
          <div className="flex items-center gap-gutter-xs p-1 bg-surface-container rounded-full self-start md:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded-full font-label text-label-sm transition-colors ${
                viewMode === 'map'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">map</span>
              <span>Map View</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded-full font-label text-label-sm transition-colors ${
                viewMode === 'list'
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">list</span>
              <span>List View</span>
            </button>
          </div>
        </div>

        {/* Pan-India City & State Quick Jump Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="font-label text-[11px] uppercase tracking-wider text-on-surface-variant font-semibold shrink-0 mr-1">
            Explore India:
          </span>
          <button
            type="button"
            onClick={() => {
              setRadiusKm(0);
              setActiveRegionLabel('All India');
              setSearchLocationQuery('');
            }}
            className={`px-3 py-1 rounded-full font-label text-xs whitespace-nowrap transition-colors shrink-0 border ${
              radiusKm === 0
                ? 'bg-secondary text-white border-secondary font-semibold'
                : 'bg-surface text-on-surface border-outline-variant hover:border-primary'
            }`}
          >
            All India ({dropSpots.length} hubs)
          </button>
          {INDIA_CITIES.map((city) => {
            const isSelected =
              radiusKm !== 0 &&
              Math.abs(activeCenter.lat - city.lat) < 0.05 &&
              Math.abs(activeCenter.lng - city.lng) < 0.05;
            return (
              <button
                key={city.key}
                type="button"
                onClick={() => {
                  setCustomCenter({ lat: city.lat, lng: city.lng });
                  setActiveRegionLabel(`${city.label}, ${city.state}`);
                  setSearchLocationQuery(`${city.label}, ${city.state}`);
                  if (radiusKm === 0) setRadiusKm(10);
                }}
                className={`px-3 py-1 rounded-full font-label text-xs whitespace-nowrap transition-colors shrink-0 border ${
                  isSelected
                    ? 'bg-primary text-on-primary border-primary font-semibold'
                    : 'bg-surface text-on-surface border-outline-variant hover:border-primary'
                }`}
              >
                {city.label}
              </button>
            );
          })}
        </div>

        {/* Filter Chips & Dynamic Radius Selector */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-outline-variant">
          <div className="flex flex-wrap items-center gap-gutter-xs" role="group" aria-label="Map filters">
            {(
              [
                { key: 'all', label: 'All Items' },
                { key: 'borrow', label: 'Borrow' },
                { key: 'exchange', label: 'Exchange' },
                { key: 'donate', label: 'Free Donation' },
                { key: 'library', label: 'Libraries & Drops' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilterType(opt.key)}
                className={`min-h-[36px] px-gutter-md py-1 rounded-full font-label text-label-sm transition-colors ${
                  filterType === opt.key
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface text-on-surface border border-outline-variant hover:bg-surface-container'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-label-sm font-label text-on-surface-variant">
            <span className="font-semibold text-on-surface">Radius:</span>
            {[1, 2, 5, 10, 25].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRadiusKm(r)}
                className={`px-2.5 py-1 rounded-full transition-colors border ${
                  radiusKm === r
                    ? 'bg-primary text-on-primary border-primary font-semibold shadow-sm'
                    : 'bg-surface border-outline-variant text-on-surface hover:bg-surface-container'
                }`}
              >
                {r} km
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setRadiusKm(0);
                setActiveRegionLabel('All India');
              }}
              className={`px-2.5 py-1 rounded-full transition-colors border ${
                radiusKm === 0
                  ? 'bg-secondary text-white border-secondary font-semibold shadow-sm'
                  : 'bg-surface border-outline-variant text-on-surface hover:bg-surface-container'
              }`}
            >
              All India
            </button>
          </div>
        </div>
      </div>

      {/* Main Map / List Display */}
      {viewMode === 'map' ? (
        <div className="relative rounded-2xl border border-outline-variant overflow-hidden shadow-sm bg-surface-container min-h-[540px] h-[650px] w-full">
          {hasApiKey ? (
            <GoogleMap
              defaultCenter={activeCenter}
              defaultZoom={getZoomForRadius(radiusKm)}
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full min-h-[540px]"
              gestureHandling="greedy"
              disableDefaultUI={false}
            >
              <MapViewportAndLivePlacesLayer
                centerLat={activeCenter.lat}
                centerLng={activeCenter.lng}
                radiusKm={radiusKm}
                onLiveLibrariesLoaded={handleLiveLibrariesLoaded}
              />

              {/* Active Search / GPS Center Marker */}
              {radiusKm !== 0 && (
                <AdvancedMarker position={activeCenter} title={activeRegionLabel}>
                  <div className="relative flex items-center justify-center">
                    <span className="animate-ping absolute inline-flex h-7 w-7 rounded-full bg-secondary/40" />
                    <span className="relative inline-flex items-center justify-center rounded-full h-6 w-6 bg-secondary text-white border-2 border-surface shadow-md">
                      <span className="material-symbols-outlined text-[14px]">person_pin</span>
                    </span>
                  </div>
                </AdvancedMarker>
              )}

              {/* BookLoop Verified Drop-Spot & Library Markers */}
              {visibleDropSpots.map((spot) => (
                <AdvancedMarker
                  key={spot.id}
                  position={{ lat: spot.lat, lng: spot.lng }}
                  onClick={() => {
                    setSelectedSpotMarker(spot);
                    setSelectedBookMarker(null);
                    setSelectedGooglePlace(null);
                  }}
                  title={spot.name}
                >
                  <div className="group cursor-pointer transform hover:scale-105 transition-transform">
                    <div className="flex items-center gap-1 bg-surface/95 backdrop-blur-md px-2.5 py-1 rounded-full border border-primary shadow-md">
                      <span className="material-symbols-outlined text-[15px] text-primary">
                        {spot.type === 'college_library' || spot.type === 'library' || spot.type === 'public_library'
                          ? 'local_library'
                          : 'storefront'}
                      </span>
                      <span className="font-label text-[11px] font-semibold text-on-surface max-w-[115px] truncate">
                        {spot.name}
                      </span>
                    </div>
                  </div>
                </AdvancedMarker>
              ))}

              {/* Real-Time Google Maps Nearby Public Libraries & Bookstores anywhere in India */}
              {visibleLiveLibraries.map((lib) => (
                <AdvancedMarker
                  key={lib.id}
                  position={{ lat: lib.lat, lng: lib.lng }}
                  onClick={() => {
                    setSelectedGooglePlace(lib);
                    setSelectedSpotMarker(null);
                    setSelectedBookMarker(null);
                  }}
                  title={lib.name}
                >
                  <div className="group cursor-pointer transform hover:scale-105 transition-transform">
                    <div className="flex items-center gap-1 bg-secondary-container/95 backdrop-blur-md px-2 py-1 rounded-full border border-secondary shadow-md">
                      <span className="material-symbols-outlined text-[14px] text-secondary">
                        menu_book
                      </span>
                      <span className="font-label text-[11px] text-on-secondary-container max-w-[110px] truncate">
                        {lib.name}
                      </span>
                    </div>
                  </div>
                </AdvancedMarker>
              ))}

              {/* Book Markers */}
              {visibleBooks.map(({ book }) => {
                const isExchange = book.listingType === 'exchange';
                const isDonate = book.listingType === 'donate';

                return (
                  <AdvancedMarker
                    key={book.id}
                    position={{ lat: book.location.lat, lng: book.location.lng }}
                    onClick={() => {
                      setSelectedBookMarker(book);
                      setSelectedSpotMarker(null);
                      setSelectedGooglePlace(null);
                    }}
                    title={`${book.title} by ${book.author}`}
                  >
                    <Pin
                      background={isDonate ? '#2E7D32' : isExchange ? '#C86D51' : '#1E5631'}
                      borderColor="#FFFFFF"
                      glyphColor="#FFFFFF"
                      scale={1.05}
                    />
                  </AdvancedMarker>
                );
              })}

              {/* Book InfoWindow Popup */}
              {selectedBookMarker && (
                <InfoWindow
                  position={{
                    lat: selectedBookMarker.location.lat,
                    lng: selectedBookMarker.location.lng,
                  }}
                  onCloseClick={() => setSelectedBookMarker(null)}
                  headerContent={
                    <div className="flex items-center gap-1.5 pb-1 font-mono text-[11px] text-primary">
                      <span className="material-symbols-outlined text-[14px]">book</span>
                      <span>{selectedBookMarker.passportCode}</span>
                    </div>
                  }
                >
                  <div className="flex flex-col gap-2 max-w-[260px] p-1 font-body text-on-surface">
                    <div className="flex items-start gap-2">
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
                        <p className="text-[12px] text-on-surface-variant truncate">
                          {selectedBookMarker.author}
                        </p>
                        <div className="flex items-center gap-1 mt-1">
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-primary-container text-on-primary-container uppercase">
                            {selectedBookMarker.listingType}
                          </span>
                          <span className="text-[11px] text-on-surface-variant">
                            •{' '}
                            {formatDist(
                              calculateDistance(
                                activeCenter.lat,
                                activeCenter.lng,
                                selectedBookMarker.location.lat,
                                selectedBookMarker.location.lng
                              )
                            )}
                          </span>
                        </div>
                      </div>
                    </div>

                    <p className="text-[12px] text-on-surface-variant leading-snug line-clamp-2">
                      {selectedBookMarker.description ||
                        `Waiting at ${selectedBookMarker.dropSpot}. Clean copy ready for community sharing.`}
                    </p>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-outline-variant">
                      <button
                        type="button"
                        onClick={() => onRequestBook(selectedBookMarker)}
                        className="flex-1 min-h-[32px] px-2 py-1 rounded-full bg-primary text-on-primary font-label text-[12px] hover:bg-primary-hover transition-colors"
                      >
                        Request Book
                      </button>
                      <a
                        href={getDirectionsUrl(
                          selectedBookMarker.location.lat,
                          selectedBookMarker.location.lng
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center w-[32px] h-[32px] rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors"
                        title="Get directions in Google Maps"
                      >
                        <span className="material-symbols-outlined text-[16px]">directions</span>
                      </a>
                    </div>
                  </div>
                </InfoWindow>
              )}

              {/* BookLoop Drop-Spot InfoWindow Popup */}
              {selectedSpotMarker && (
                <InfoWindow
                  position={{
                    lat: selectedSpotMarker.lat,
                    lng: selectedSpotMarker.lng,
                  }}
                  onCloseClick={() => setSelectedSpotMarker(null)}
                  headerContent={
                    <span className="font-label text-[11px] font-semibold text-primary uppercase">
                      BookLoop Hub • {selectedSpotMarker.type.replace('_', ' ')}
                    </span>
                  }
                >
                  <div className="flex flex-col gap-2 max-w-[280px] p-1 font-body text-on-surface">
                    <h4 className="font-headline text-[16px] font-semibold text-on-surface">
                      {selectedSpotMarker.name}
                    </h4>
                    <p className="text-[12px] text-on-surface-variant">
                      {selectedSpotMarker.address}
                    </p>

                    <div className="flex items-center justify-between text-[12px] bg-surface-container px-2 py-1.5 rounded">
                      <span>{selectedSpotMarker.hoursLabel}</span>
                      <span className="font-semibold text-primary">
                        {formatDist(
                          calculateDistance(
                            activeCenter.lat,
                            activeCenter.lng,
                            selectedSpotMarker.lat,
                            selectedSpotMarker.lng
                          )
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-outline-variant">
                      <a
                        href={`tel:${selectedSpotMarker.contactPhone}`}
                        className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 px-2 py-1 rounded-full bg-surface-container text-on-surface font-label text-[12px] hover:bg-surface-container-high"
                      >
                        <span className="material-symbols-outlined text-[14px]">call</span>
                        <span>Call Spot</span>
                      </a>
                      <a
                        href={getDirectionsUrl(selectedSpotMarker.lat, selectedSpotMarker.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 px-2 py-1 rounded-full bg-primary text-on-primary font-label text-[12px] hover:bg-primary-hover"
                      >
                        <span className="material-symbols-outlined text-[14px]">directions</span>
                        <span>Directions</span>
                      </a>
                    </div>
                  </div>
                </InfoWindow>
              )}

              {/* Live Google Places Public Library / Bookstore InfoWindow */}
              {selectedGooglePlace && (
                <InfoWindow
                  position={{
                    lat: selectedGooglePlace.lat,
                    lng: selectedGooglePlace.lng,
                  }}
                  onCloseClick={() => setSelectedGooglePlace(null)}
                  headerContent={
                    <span className="font-label text-[11px] font-semibold text-secondary uppercase">
                      Live Nearby Library • Google Maps
                    </span>
                  }
                >
                  <div className="flex flex-col gap-2 max-w-[270px] p-1 font-body text-on-surface">
                    <h4 className="font-headline text-[15px] font-semibold text-on-surface">
                      {selectedGooglePlace.name}
                    </h4>
                    <p className="text-[12px] text-on-surface-variant">
                      {selectedGooglePlace.address}
                    </p>
                    <p className="text-[12px] font-label text-primary font-semibold">
                      {formatDist(
                        calculateDistance(
                          activeCenter.lat,
                          activeCenter.lng,
                          selectedGooglePlace.lat,
                          selectedGooglePlace.lng
                        )
                      )}{' '}
                      from selected location
                    </p>
                    <div className="flex items-center gap-1.5 pt-1 border-t border-outline-variant">
                      <a
                        href={
                          selectedGooglePlace.googleMapsURI ||
                          getDirectionsUrl(selectedGooglePlace.lat, selectedGooglePlace.lng)
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 px-2 py-1 rounded-full bg-primary text-on-primary font-label text-[12px] hover:bg-primary-hover"
                      >
                        <span className="material-symbols-outlined text-[14px]">directions</span>
                        <span>Open in Google Maps</span>
                      </a>
                    </div>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          ) : (
            <LeafletLiveMap
              centerLat={activeCenter.lat}
              centerLng={activeCenter.lng}
              radiusKm={radiusKm}
              activeRegionLabel={activeRegionLabel}
              visibleDropSpots={visibleDropSpots}
              visibleBooks={visibleBooks}
              visibleLiveLibraries={visibleLiveLibraries}
              selectedBookMarker={selectedBookMarker}
              selectedSpotMarker={selectedSpotMarker}
              selectedGooglePlace={selectedGooglePlace}
              onSelectBookMarker={setSelectedBookMarker}
              onSelectSpotMarker={setSelectedSpotMarker}
              onSelectGooglePlace={setSelectedGooglePlace}
              onRequestBook={onRequestBook}
              onLiveLibrariesLoaded={handleLiveLibrariesLoaded}
              calculateDistance={calculateDistance}
              formatDist={formatDist}
              getDirectionsUrl={getDirectionsUrl}
            />
          )}

          {/* Floating live summary chip */}
          <div className="absolute top-3 left-3 z-10 pointer-events-none max-w-[calc(100%-24px)]">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface/95 backdrop-blur-md border border-outline-variant font-label text-label-sm text-on-surface shadow-md">
              <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
                explore
              </span>
              <span className="truncate">
                {visibleBooks.length} available books • {totalHubsCount} hubs &amp; libraries{' '}
                {radiusKm === 0 ? 'across India' : `within ${radiusKm} km`}
                {loadingLivePlaces ? ' • scanning live...' : ''}
              </span>
            </span>
          </div>
        </div>
      ) : (
        /* List View */
        <div className="flex flex-col gap-gutter-md">
          {visibleBooks.length === 0 ? (
            <div className="bg-surface-card rounded-2xl border border-outline-variant p-gutter-xl text-center flex flex-col items-center gap-3">
              <span className="material-symbols-outlined text-[42px] text-primary">travel_explore</span>
              <h3 className="font-headline text-title-md text-on-surface">
                No BookLoop copies within {radiusKm} km of {activeRegionLabel}
              </h3>
              <p className="font-body text-body-sm text-on-surface-variant max-w-md">
                Try increasing your radius to 10 km or 25 km, switch to All India, or list the first book in your neighborhood!
              </p>
              <button
                type="button"
                onClick={() => setRadiusKm(0)}
                className="min-h-[40px] px-5 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-primary-hover"
              >
                Show All India Books
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
              {visibleBooks.map(({ book, liveDistM }) => (
                <article
                  key={book.id}
                  className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md shadow-sm flex flex-col justify-between gap-gutter-md hover:border-primary transition-colors"
                >
                  <div className="flex items-start gap-gutter-md">
                    <div className="w-[72px] h-[96px] rounded overflow-hidden bg-surface-container shrink-0">
                      <BookCover
                        src={book.coverUrl}
                        title={book.title}
                        author={book.author}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container text-on-primary-container uppercase">
                          {book.listingType}
                        </span>
                        <span className="font-mono text-mono-sm text-primary">
                          {book.passportCode}
                        </span>
                      </div>
                      <h4 className="font-headline text-title-md text-on-surface line-clamp-1">
                        {book.title}
                      </h4>
                      <p className="font-body text-body-sm text-on-surface-variant truncate">
                        {book.author}
                      </p>
                      <p className="font-body text-[12px] text-on-surface-variant flex items-center gap-1 mt-1">
                        <span className="material-symbols-outlined text-[14px] text-primary shrink-0">
                          storefront
                        </span>
                        <span className="truncate">{book.dropSpot}</span>
                        <span className="shrink-0 font-semibold text-primary">
                          • {formatDist(liveDistM)}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-gutter-sm pt-gutter-xs border-t border-outline-variant">
                    <button
                      type="button"
                      onClick={() => onSelectBook(book.id)}
                      className="flex-1 min-h-[38px] px-3 rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high font-label text-label-sm transition-colors text-center"
                    >
                      View Passport
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestBook(book)}
                      className="flex-1 min-h-[38px] px-3 rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm transition-colors text-center"
                    >
                      Request
                    </button>
                    <a
                      href={getDirectionsUrl(book.location.lat, book.location.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-[38px] h-[38px] rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high inline-flex items-center justify-center shrink-0"
                      title="Directions"
                    >
                      <span className="material-symbols-outlined text-[18px]">directions</span>
                    </a>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const GoogleMapsDiscoveryView: React.FC<GoogleMapsDiscoveryViewProps> = (props) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  if (!apiKey) {
    return <GoogleMapsDiscoveryInner {...props} hasApiKey={false} />;
  }
  return (
    <APIProvider apiKey={apiKey} libraries={['places', 'geocoding', 'maps']}>
      <GoogleMapsDiscoveryInner {...props} hasApiKey={true} />
    </APIProvider>
  );
};
