import React, { useState } from 'react';
import { Book, DropSpot, LibraryMembership, UserProfile } from '../types';

interface DropSpotsDirectoryViewProps {
  dropSpots: DropSpot[];
  books: Book[];
  currentUser: UserProfile | null;
  memberships: LibraryMembership[];
  onSelectDropSpotOnMap: (spotName: string) => void;
  onFilterBooksBySpot: (spotName: string) => void;
  onRegisterDeposit: (spotName: string) => void;
  onJoinLibrary: (dropSpotId: string) => void;
  onCreateDropSpot?: (payload: {
    name: string;
    type: DropSpot['type'];
    address: string;
    hoursLabel: string;
    lat: number;
    lng: number;
    contactPhone: string;
    contactEmail: string;
    acceptedDonations: boolean;
  }) => Promise<void>;
}

export const DropSpotsDirectoryView: React.FC<DropSpotsDirectoryViewProps> = ({
  dropSpots,
  books,
  currentUser,
  memberships,
  onSelectDropSpotOnMap,
  onFilterBooksBySpot,
  onRegisterDeposit,
  onJoinLibrary,
  onCreateDropSpot,
}) => {
  const [selectedType, setSelectedType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAddSpotForm, setShowAddSpotForm] = useState(false);
  const [spotName, setSpotName] = useState('');
  const [spotType, setSpotType] = useState<DropSpot['type']>('public_library');
  const [spotAddress, setSpotAddress] = useState('');
  const [spotHours, setSpotHours] = useState('Open 9 AM – 8 PM');
  const [spotLat, setSpotLat] = useState('12.9415');
  const [spotLng, setSpotLng] = useState('77.5675');
  const [spotPhone, setSpotPhone] = useState('');
  const [spotEmail, setSpotEmail] = useState('');
  const [acceptsDonations, setAcceptsDonations] = useState(true);
  const [submittingSpot, setSubmittingSpot] = useState(false);
  const [spotError, setSpotError] = useState<string | null>(null);

  const isAdmin =
    currentUser?.role === 'platform_admin' || currentUser?.role === 'library_admin';

  const membershipBySpot = new Map(memberships.map((m) => [m.dropSpotId, m]));

  const filteredSpots = dropSpots.filter((s) => {
    if (selectedType !== 'all' && s.type !== selectedType) {
      return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return s.name.toLowerCase().includes(q) || s.address.toLowerCase().includes(q);
    }
    return true;
  });

  const handleCreateSpot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateDropSpot) return;
    setSpotError(null);
    const lat = Number(spotLat);
    const lng = Number(spotLng);
    if (!spotName.trim() || !spotAddress.trim() || Number.isNaN(lat) || Number.isNaN(lng)) {
      setSpotError('Please provide a name, address, and valid latitude/longitude coordinates.');
      return;
    }
    setSubmittingSpot(true);
    try {
      await onCreateDropSpot({
        name: spotName.trim(),
        type: spotType,
        address: spotAddress.trim(),
        hoursLabel: spotHours.trim() || 'Open 9 AM – 8 PM',
        lat,
        lng,
        contactPhone: spotPhone.trim(),
        contactEmail: spotEmail.trim(),
        acceptedDonations: acceptsDonations,
      });
      setSpotName('');
      setSpotAddress('');
      setSpotPhone('');
      setSpotEmail('');
      setShowAddSpotForm(false);
    } catch (err: any) {
      setSpotError(err?.message || 'Could not register new Drop-Spot.');
    } finally {
      setSubmittingSpot(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg pb-section-sm">
      {/* Header Banner */}
      <div className="rounded-2xl border border-outline-variant bg-surface-card p-gutter-lg sm:p-gutter-xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-1 max-w-xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm self-start">
            <span className="material-symbols-outlined text-[16px] text-primary">storefront</span>
            <span>RelayShelf Physical Network</span>
          </div>
          <h2 className="font-headline text-display-lg-mobile md:text-headline-lg text-on-surface">
            Trusted Neighborhood Drop-Spots &amp; Libraries
          </h2>
          <p className="font-body text-body-md text-on-surface-variant">
            Deposit, pick up, or join participating public libraries, college reading rooms, NGOs, and cafe crates. Walk in, scan the QR code on the wooden crate, and read.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && onCreateDropSpot && (
            <button
              type="button"
              onClick={() => setShowAddSpotForm((prev) => !prev)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-gutter-md rounded-full bg-secondary-container text-on-secondary-container border border-secondary font-label text-label-md hover:opacity-90"
            >
              <span className="material-symbols-outlined text-[18px]">add_location_alt</span>
              <span>Register Library / Drop-Spot</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectDropSpotOnMap(dropSpots[0]?.name || '')}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover shadow-sm text-center"
          >
            <span className="material-symbols-outlined text-[18px]">map</span>
            <span>View All on Google Maps</span>
          </button>
        </div>
      </div>

      {/* Admin: Register New Library / Drop-Spot Form */}
      {isAdmin && showAddSpotForm && onCreateDropSpot && (
        <form
          onSubmit={handleCreateSpot}
          className="bg-surface-card rounded-2xl border border-primary p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-headline text-title-lg text-on-surface">
                Register New Library or Community Drop-Spot
              </h3>
              <p className="font-body text-body-sm text-on-surface-variant">
                Verified spots appear immediately on Google Maps and in the deposit directory.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddSpotForm(false)}
              className="w-9 h-9 rounded-full bg-surface-container text-on-surface inline-flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          {spotError && (
            <div className="rounded-lg bg-secondary-container border border-secondary px-3 py-2 text-on-secondary-container text-body-sm">
              {spotError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
            <div>
              <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                Library / Spot Name *
              </label>
              <input
                type="text"
                required
                value={spotName}
                onChange={(e) => setSpotName(e.target.value)}
                placeholder="e.g. Indiranagar Public Reading Room"
                className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
              />
            </div>
            <div>
              <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                Location Type
              </label>
              <select
                value={spotType}
                onChange={(e) => setSpotType(e.target.value as DropSpot['type'])}
                className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
              >
                <option value="public_library">Public Library</option>
                <option value="college_library">College Library</option>
                <option value="cafe">Neighborhood Cafe</option>
                <option value="community_center">Community Center / NGO</option>
                <option value="library">School / Institutional Library</option>
              </select>
            </div>
            <div>
              <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                Open Hours
              </label>
              <input
                type="text"
                value={spotHours}
                onChange={(e) => setSpotHours(e.target.value)}
                placeholder="Open 8 AM – 9 PM"
                className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                Street Address *
              </label>
              <input
                type="text"
                required
                value={spotAddress}
                onChange={(e) => setSpotAddress(e.target.value)}
                placeholder="Full street address and locality"
                className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Latitude *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={spotLat}
                  onChange={(e) => setSpotLat(e.target.value)}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
                />
              </div>
              <div>
                <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                  Longitude *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={spotLng}
                  onChange={(e) => setSpotLng(e.target.value)}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
                />
              </div>
            </div>
            <div>
              <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                Public Desk Phone
              </label>
              <input
                type="text"
                value={spotPhone}
                onChange={(e) => setSpotPhone(e.target.value)}
                placeholder="+91 80 2660 0000"
                className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
              />
            </div>
            <div>
              <label className="block font-label text-label-sm text-on-surface-variant mb-1">
                Public Contact Email
              </label>
              <input
                type="email"
                value={spotEmail}
                onChange={(e) => setSpotEmail(e.target.value)}
                placeholder="desk@library.org"
                className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="inline-flex items-center gap-2 font-label text-label-sm text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptsDonations}
                  onChange={(e) => setAcceptsDonations(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span>Accepts Open Book Donations</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddSpotForm(false)}
              className="min-h-[40px] px-4 rounded-full bg-surface-container text-on-surface font-label text-label-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingSpot}
              className="min-h-[40px] px-6 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-primary-hover disabled:opacity-60"
            >
              {submittingSpot ? 'Saving...' : 'Publish Verified Drop-Spot'}
            </button>
          </div>
        </form>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md shadow-sm flex flex-col sm:flex-row items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-2 bg-surface rounded-full border border-outline-variant px-gutter-md py-1 w-full sm:max-w-md">
          <span className="material-symbols-outlined text-[20px] text-on-surface-variant">search</span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search drop-spot or library..."
            className="w-full bg-transparent border-0 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-0 py-1"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto w-full sm:w-auto" role="group">
          {(
            [
              { key: 'all', label: 'All Locations' },
              { key: 'college_library', label: 'College Libraries' },
              { key: 'public_library', label: 'Public Libraries' },
              { key: 'cafe', label: 'Neighborhood Cafes' },
              { key: 'community_center', label: 'Community Lobbies' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSelectedType(t.key)}
              className={`min-h-[36px] px-gutter-md py-1 rounded-full font-label text-label-sm shrink-0 transition-colors ${
                selectedType === t.key
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface text-on-surface border border-outline-variant hover:bg-surface-container'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Spots Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg">
        {filteredSpots.map((spot) => {
          const availableInSpot = books.filter(
            (b) =>
              b.dropSpot.toLowerCase() === spot.name.toLowerCase() &&
              (b.status === 'available' || b.status === 'requested')
          );
          const membership = membershipBySpot.get(spot.id);

          return (
            <article
              key={spot.id}
              className="bg-surface-card rounded-2xl border border-outline-variant p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md hover:border-primary transition-colors"
            >
              <div className="flex flex-col gap-gutter-sm">
                <div className="flex items-start justify-between gap-gutter-xs">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container text-on-primary-container uppercase">
                    {spot.type.replace('_', ' ')}
                  </span>
                  <span className="font-label text-label-sm text-primary font-bold">
                    {spot.distanceMeters}m away
                  </span>
                </div>

                <div>
                  <h3 className="font-headline text-title-lg text-on-surface">{spot.name}</h3>
                  <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
                    {spot.address}
                  </p>
                </div>

                <div className="p-gutter-sm rounded-xl bg-surface-container flex flex-col gap-1 text-[12px] font-body">
                  <div className="flex items-center justify-between">
                    <span className="text-on-surface-variant">Hours:</span>
                    <span className="font-semibold text-on-surface">{spot.hoursLabel}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-on-surface-variant">Available Books:</span>
                    <span className="font-bold text-primary tabular-nums">
                      {availableInSpot.length} waiting on shelf
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-on-surface-variant">Accepts Donations:</span>
                    <span className="text-on-surface">
                      {spot.acceptedDonations ? 'Yes (Open Crate)' : 'Lending Only'}
                    </span>
                  </div>
                  {spot.contactPhone && (
                    <div className="flex items-center justify-between pt-1 border-t border-outline-variant">
                      <span className="text-on-surface-variant">Contact:</span>
                      <a href={`tel:${spot.contactPhone}`} className="text-primary hover:underline">
                        {spot.contactPhone}
                      </a>
                    </div>
                  )}
                </div>

                {membership && (
                  <div className="px-3 py-1.5 rounded-lg bg-primary-container/70 text-on-primary-container text-[12px] font-label flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <span className="material-symbols-outlined text-[15px] text-primary">
                        badge
                      </span>
                      Active Member
                    </span>
                    <span className="font-mono text-[11px]">{membership.memberCode}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5 pt-gutter-xs border-t border-outline-variant">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onFilterBooksBySpot(spot.name)}
                    className="flex-1 min-h-[38px] px-3 rounded-full bg-surface-container text-on-surface font-label text-label-sm hover:bg-surface-container-high transition-colors text-center"
                  >
                    View {availableInSpot.length} Books
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectDropSpotOnMap(spot.name)}
                    className="flex-1 min-h-[38px] px-3 rounded-full bg-primary text-on-primary font-label text-label-sm hover:bg-primary-hover transition-colors text-center"
                  >
                    Locate on Map
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onRegisterDeposit(spot.name)}
                    className="inline-flex items-center gap-1 py-1 text-primary hover:underline font-label text-[12px]"
                  >
                    <span className="material-symbols-outlined text-[15px]">inventory_2</span>
                    <span>Deposit Book Here</span>
                  </button>
                  {!membership && (
                    <button
                      type="button"
                      onClick={() => onJoinLibrary(spot.id)}
                      className="inline-flex items-center gap-1 py-1 text-secondary hover:underline font-label text-[12px] font-semibold"
                    >
                      <span className="material-symbols-outlined text-[15px]">how_to_reg</span>
                      <span>Join Library</span>
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
