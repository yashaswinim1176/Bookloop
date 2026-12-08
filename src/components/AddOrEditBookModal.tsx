import React, { useState } from 'react';
import {
  Book,
  BookCategory,
  BookCondition,
  DropSpot,
  EngineeringBranch,
  ListingType,
  UserProfile,
} from '../types';
import { DROP_SPOTS } from '../data/seedData';

interface AddOrEditBookModalProps {
  currentUser: UserProfile;
  nextPassportNumber: number;
  initialAcademic?: boolean;
  initialBook?: Book | null;
  dropSpots?: DropSpot[];
  onClose: () => void;
  onSaveBook: (book: Book, isEdit: boolean) => void;
}

const BRANCH_OPTIONS: EngineeringBranch[] = [
  'AIML',
  'CSE',
  'ISE',
  'ECE',
  'EEE',
  'ME',
  'Civil',
  'General',
];

export const AddOrEditBookModal: React.FC<AddOrEditBookModalProps> = ({
  currentUser,
  nextPassportNumber,
  initialAcademic = false,
  initialBook = null,
  dropSpots = DROP_SPOTS,
  onClose,
  onSaveBook,
}) => {
  const isEdit = Boolean(initialBook);
  const [title, setTitle] = useState(initialBook?.title || '');
  const [author, setAuthor] = useState(initialBook?.author || '');
  const [isbn, setIsbn] = useState(initialBook?.isbn || '');
  const [description, setDescription] = useState(initialBook?.description || '');
  const [category, setCategory] = useState<BookCategory>(
    initialBook?.category || (initialAcademic ? 'engineering' : 'nonfiction')
  );
  const [listingType, setListingType] = useState<ListingType>(initialBook?.listingType || 'borrow');
  const [condition, setCondition] = useState<BookCondition>(initialBook?.condition || 'good');
  const [selectedDropSpotName, setSelectedDropSpotName] = useState(
    initialBook?.dropSpot || dropSpots[0]?.name || DROP_SPOTS[0].name
  );
  const [photoBase64, setPhotoBase64] = useState<string>(initialBook?.coverUrl || '');
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Engineering / Academic
  const [isAcademic, setIsAcademic] = useState(Boolean(initialBook?.isAcademic ?? initialAcademic));
  const [university, setUniversity] = useState(initialBook?.university || currentUser.university || 'VTU');
  const [college, setCollege] = useState(initialBook?.college || currentUser.college);
  const [branch, setBranch] = useState<EngineeringBranch>(
    initialBook?.branch || currentUser.branch || 'AIML'
  );
  const [semester, setSemester] = useState<number>(initialBook?.semester || currentUser.semester || 2);
  const [subject, setSubject] = useState(initialBook?.subject || '');

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setUploadError('Please upload a JPG, PNG, or WebP photograph.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setUploadError('Photo must be smaller than 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPhotoBase64(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !author.trim()) return;

    const matchedSpot =
      dropSpots.find((s) => s.name === selectedDropSpotName) || dropSpots[0] || DROP_SPOTS[0];

    const passportCode = initialBook?.passportCode || `#BL-${nextPassportNumber}`;
    const bookPayload: Book = {
      id: initialBook?.id || `book-${Date.now()}`,
      passportCode,
      title: title.trim(),
      author: author.trim(),
      isbn: isbn.trim() || undefined,
      description: description.trim() || undefined,
      coverUrl: photoBase64 || undefined,
      mode: listingType === 'borrow' ? 'return' : 'relay',
      listingType,
      status: initialBook?.status || 'available',
      category: isAcademic ? 'engineering' : category,
      condition,
      ownerId: initialBook?.ownerId || currentUser.id,
      ownerName: initialBook?.ownerName || currentUser.name,
      location: {
        name: matchedSpot.name,
        address: matchedSpot.address,
        lat: matchedSpot.lat,
        lng: matchedSpot.lng,
        dropSpotId: matchedSpot.id,
      },
      dropSpot: matchedSpot.name,
      distanceMeters: matchedSpot.distanceMeters,
      distanceTraveledKm: initialBook?.distanceTraveledKm ?? 0.1,
      hasDigitalBackup: initialBook?.hasDigitalBackup ?? false,
      isAcademic,
      university: isAcademic ? university : undefined,
      college: isAcademic ? college : undefined,
      branch: isAcademic ? branch : undefined,
      semester: isAcademic ? semester : undefined,
      subject: isAcademic ? subject.trim() : undefined,
      journey: initialBook?.journey || [
        {
          id: `stop-${Date.now()}`,
          stopNumber: 1,
          dateLabel: 'TODAY',
          location: matchedSpot.name,
          readerName: currentUser.name,
          statusLabel: 'Waiting Here',
          note: `Published by ${currentUser.name} (${listingType.toUpperCase()} mode). Waiting inside ${matchedSpot.name} crate.`,
          isCurrent: true,
          isOrigin: true,
        },
      ],
      createdAt: initialBook?.createdAt || new Date().toISOString(),
    };

    onSaveBook(bookPayload, isEdit);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/65 backdrop-blur-sm flex items-center justify-center p-gutter-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-book-title"
    >
      <div className="bg-surface-card rounded-2xl border border-outline-variant max-w-xl w-full p-gutter-lg shadow-2xl flex flex-col gap-gutter-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between pb-gutter-xs border-b border-outline-variant">
          <div>
            <span className="font-label text-label-sm text-primary uppercase">
              BookLoop Community Catalog
            </span>
            <h3 id="add-book-title" className="font-headline text-title-lg text-on-surface">
              {isEdit ? 'Edit Book Listing' : 'Share a Book on BookLoop'}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="w-[40px] h-[40px] rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high inline-flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {uploadError && (
          <div className="rounded-lg bg-secondary-container border border-secondary px-3 py-2 text-on-secondary-container text-body-sm">
            {uploadError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
          {/* Photo Upload */}
          <div className="flex items-center gap-gutter-md p-gutter-sm bg-surface rounded-xl border border-outline-variant">
            <div className="w-[64px] h-[86px] rounded bg-surface-container border border-outline-variant overflow-hidden flex items-center justify-center shrink-0">
              {photoBase64 ? (
                <img src={photoBase64} alt="Book preview" className="w-full h-full object-cover" />
              ) : (
                <span className="material-symbols-outlined text-[28px] text-on-surface-variant">
                  menu_book
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-label text-label-sm text-on-surface">Book Cover Photograph</label>
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="font-body text-body-sm text-on-surface-variant file:mr-2 file:py-1 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-primary-container file:text-on-primary-container hover:file:bg-surface-container-high"
              />
              <span className="text-[11px] text-on-surface-variant">
                Upload cover or spine for reader verification.
              </span>
            </div>
          </div>

          {/* Title & Author */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            <div className="flex flex-col gap-1">
              <label htmlFor="book-title" className="font-label text-label-sm text-on-surface">
                Book Title *
              </label>
              <input
                id="book-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Data Structures Using C"
                className="rounded-lg border border-outline-variant bg-surface px-gutter-md py-2 font-body text-body-sm text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="book-author" className="font-label text-label-sm text-on-surface">
                Author(s) *
              </label>
              <input
                id="book-author"
                type="text"
                required
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="e.g. Tenenbaum / James Clear"
                className="rounded-lg border border-outline-variant bg-surface px-gutter-md py-2 font-body text-body-sm text-on-surface"
              />
            </div>
          </div>

          {/* Listing Type & Condition */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            <div className="flex flex-col gap-1">
              <label htmlFor="listing-type" className="font-label text-label-sm text-on-surface">
                Listing Type
              </label>
              <select
                id="listing-type"
                value={listingType}
                onChange={(e) => setListingType(e.target.value as ListingType)}
                className="rounded-lg border border-outline-variant bg-surface px-gutter-md py-2 font-body text-body-sm text-on-surface"
              >
                <option value="borrow">Borrow (Return in 14-30 days)</option>
                <option value="exchange">Exchange (Trade for another book)</option>
                <option value="donate">Donate (Free Community Handoff)</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="book-condition" className="font-label text-label-sm text-on-surface">
                Book Condition
              </label>
              <select
                id="book-condition"
                value={condition}
                onChange={(e) => setCondition(e.target.value as BookCondition)}
                className="rounded-lg border border-outline-variant bg-surface px-gutter-md py-2 font-body text-body-sm text-on-surface"
              >
                <option value="new">Brand New</option>
                <option value="like_new">Like New / Lightly Read</option>
                <option value="good">Good (Clean pages)</option>
                <option value="fair">Fair (Readable / Underlined)</option>
              </select>
            </div>
          </div>

          {/* Academic Toggle */}
          <div className="p-gutter-sm rounded-xl bg-surface border border-outline-variant flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <label htmlFor="academic-toggle" className="font-label text-label-sm text-on-surface flex items-center gap-1.5 cursor-pointer">
                <span className="material-symbols-outlined text-[18px] text-primary">school</span>
                <span>Is this an Engineering / College Coursebook?</span>
              </label>
              <input
                id="academic-toggle"
                type="checkbox"
                checked={isAcademic}
                onChange={(e) => setIsAcademic(e.target.checked)}
                className="w-4 h-4 text-primary rounded"
              />
            </div>

            {isAcademic && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-xs pt-gutter-xs border-t border-outline-variant">
                <div>
                  <label className="text-[11px] font-label text-on-surface-variant">University</label>
                  <select
                    value={university}
                    onChange={(e) => setUniversity(e.target.value)}
                    className="w-full text-xs rounded border border-outline-variant bg-surface-card p-1.5"
                  >
                    <option value="VTU">VTU</option>
                    <option value="Autonomous">Autonomous</option>
                    <option value="Bangalore University">Bangalore Univ</option>
                    <option value="General">Other / General</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-label text-on-surface-variant">Branch</label>
                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value as EngineeringBranch)}
                    className="w-full text-xs rounded border border-outline-variant bg-surface-card p-1.5"
                  >
                    {BRANCH_OPTIONS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-label text-on-surface-variant">Semester</label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(Number(e.target.value))}
                    className="w-full text-xs rounded border border-outline-variant bg-surface-card p-1.5"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                      <option key={s} value={s}>
                        Sem {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[11px] font-label text-on-surface-variant">Course Subject</label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Data Structures, Operating Systems, Machine Learning"
                    className="w-full text-xs rounded border border-outline-variant bg-surface-card p-1.5"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Drop-Spot Selection */}
          <div className="flex flex-col gap-1">
            <label htmlFor="deposit-spot" className="font-label text-label-sm text-on-surface">
              Deposit / Pickup Drop-Spot Crate
            </label>
            <select
              id="deposit-spot"
              value={selectedDropSpotName}
              onChange={(e) => setSelectedDropSpotName(e.target.value)}
              className="rounded-lg border border-outline-variant bg-surface px-gutter-md py-2 font-body text-body-sm text-on-surface"
            >
              {dropSpots.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name} ({s.distanceMeters}m away • {s.type.replace('_', ' ')})
                </option>
              ))}
            </select>
          </div>

          {/* Description */}
          <div className="flex flex-col gap-1">
            <label htmlFor="book-desc" className="font-label text-label-sm text-on-surface">
              Description &amp; Reader Notes (Optional)
            </label>
            <textarea
              id="book-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Clean condition with highlighted syllabus notes for VTU Sem 2."
              className="rounded-lg border border-outline-variant bg-surface p-gutter-sm font-body text-body-sm text-on-surface"
            />
          </div>

          {/* Footer Submit */}
          <div className="flex items-center justify-end gap-gutter-sm pt-gutter-xs border-t border-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-gutter-md rounded-full bg-surface-container text-on-surface font-label text-label-md hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover shadow-sm"
            >
              {isEdit ? 'Save Book Changes' : 'Publish Book & Generate QR Passport'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
