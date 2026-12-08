import React, { useState, useMemo } from 'react';
import {
  Book,
  EngineeringBranch,
  AcademicResourceType,
  DigitalResource,
} from '../types';
import { BookCover } from './BookCover';

interface EngineeringLibraryViewProps {
  books: Book[];
  onSelectBook: (bookId: string) => void;
  onRequestBook: (book: Book) => void;
  onOpenDigitalResource: (resource: DigitalResource) => void;
  onAddAcademicBook: () => void;
}

const BRANCHES: { code: EngineeringBranch; name: string }[] = [
  { code: 'AIML', name: 'Artificial Intelligence & ML' },
  { code: 'CSE', name: 'Computer Science Engineering' },
  { code: 'ISE', name: 'Information Science & Eng' },
  { code: 'ECE', name: 'Electronics & Communication' },
  { code: 'EEE', name: 'Electrical & Electronics' },
  { code: 'ME', name: 'Mechanical Engineering' },
  { code: 'Civil', name: 'Civil Engineering' },
  { code: 'General', name: 'First Year & Core Sciences' },
];

const POPULAR_SUBJECTS = [
  'All Subjects',
  'Data Structures and Algorithms',
  'Operating Systems',
  'Machine Learning',
  'Python Programming',
  'C Programming',
  'Java Programming',
  'Database Management Systems',
  'Computer Networks',
  'Mathematics for Engineering',
  'Deep Learning',
  'Artificial Intelligence',
  'Web Development',
];

const UNIVERSITIES = ['All Universities', 'VTU', 'Autonomous', 'Bangalore University', 'General'];

export const EngineeringLibraryView: React.FC<EngineeringLibraryViewProps> = ({
  books,
  onSelectBook,
  onRequestBook,
  onOpenDigitalResource,
  onAddAcademicBook,
}) => {
  const [selectedBranch, setSelectedBranch] = useState<EngineeringBranch | 'ALL'>('ALL');
  const [selectedSemester, setSelectedSemester] = useState<number | 'ALL'>('ALL');
  const [selectedUniversity, setSelectedUniversity] = useState<string>('All Universities');
  const [selectedSubject, setSelectedSubject] = useState<string>('All Subjects');
  const [selectedType, setSelectedType] = useState<AcademicResourceType | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Quick preset button for VTU AIML Sem 2 Data Structures (specifically requested in user prompt!)
  const handleApplyVtuAimlPreset = () => {
    setSelectedUniversity('VTU');
    setSelectedBranch('AIML');
    setSelectedSemester(2);
    setSelectedSubject('Data Structures');
  };

  const academicBooks = useMemo(() => {
    return books.filter((b) => {
      // Must be academic or exam category
      const isAcad = b.isAcademic || b.category === 'engineering' || b.category === 'exam';
      if (!isAcad) return false;

      // University filter
      if (selectedUniversity !== 'All Universities' && b.university !== selectedUniversity) {
        return false;
      }

      // Branch filter
      if (selectedBranch !== 'ALL' && b.branch !== selectedBranch) {
        return false;
      }

      // Semester filter
      if (selectedSemester !== 'ALL' && b.semester !== selectedSemester) {
        return false;
      }

      // Subject filter
      if (selectedSubject !== 'All Subjects') {
        const subMatch = (b.subject || '').toLowerCase().includes(selectedSubject.toLowerCase());
        const titleMatch = b.title.toLowerCase().includes(selectedSubject.toLowerCase());
        if (!subMatch && !titleMatch) return false;
      }

      // Resource type filter
      if (selectedType !== 'ALL' && b.academicType !== selectedType) {
        return false;
      }

      // Search query
      const q = searchQuery.trim().toLowerCase();
      if (q) {
        const haystack = `${b.title} ${b.author} ${b.subject || ''} ${b.college || ''} ${b.description || ''}`.toLowerCase();
        return haystack.includes(q);
      }

      return true;
    });
  }, [
    books,
    selectedUniversity,
    selectedBranch,
    selectedSemester,
    selectedSubject,
    selectedType,
    searchQuery,
  ]);

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Hero Banner for Engineering Library */}
      <div className="rounded-2xl border border-outline-variant bg-gradient-to-r from-primary-container via-surface to-secondary-container p-gutter-lg sm:p-gutter-xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs max-w-xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary text-on-primary font-label text-label-sm self-start">
            <span className="material-symbols-outlined text-[16px]">school</span>
            <span>Student-Centric Engineering Exchange</span>
          </div>
          <h2 className="font-headline text-display-lg-mobile md:text-headline-lg text-on-surface">
            Textbooks, Lab Manuals &amp; PYQs
          </h2>
          <p className="font-body text-body-md text-on-surface-variant">
            Save ₹1,000s every semester. Borrow or exchange VTU and university syllabus textbooks, previous question banks, and GATE notes with fellow campus seniors.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-gutter-sm shrink-0">
          <button
            type="button"
            onClick={handleApplyVtuAimlPreset}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-gutter-md rounded-full bg-surface-card border border-primary text-primary font-label text-label-md hover:bg-primary-container transition-colors shadow-sm text-center"
          >
            <span className="material-symbols-outlined text-[18px]">bolt</span>
            <span>VTU AIML Sem 2 Preset</span>
          </button>
          <button
            type="button"
            onClick={onAddAcademicBook}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover transition-colors shadow-sm text-center"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>List My Coursebook</span>
          </button>
        </div>
      </div>

      {/* Structured Filter Console */}
      <div className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md sm:p-gutter-lg shadow-sm flex flex-col gap-gutter-md">
        {/* Search & University selector */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-gutter-sm">
          <div className="sm:col-span-8 flex items-center gap-gutter-xs bg-surface rounded-full border border-outline-variant px-gutter-md py-1">
            <span className="material-symbols-outlined text-[20px] text-on-surface-variant">search</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by subject, author, topic (e.g. Data Structures, Cormen, OS)..."
              className="w-full bg-transparent border-0 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-0 py-1"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}
          </div>

          <div className="sm:col-span-4">
            <select
              aria-label="Filter by university"
              value={selectedUniversity}
              onChange={(e) => setSelectedUniversity(e.target.value)}
              className="w-full h-full min-h-[42px] rounded-full border border-outline-variant bg-surface px-gutter-md font-label text-label-sm text-on-surface"
            >
              {UNIVERSITIES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Branch Selection Pills */}
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-on-surface-variant">
            Engineering Department / Branch:
          </span>
          <div className="flex items-center gap-gutter-xs overflow-x-auto pb-1" role="group">
            <button
              type="button"
              onClick={() => setSelectedBranch('ALL')}
              className={`min-h-[36px] px-gutter-md py-1 rounded-full font-label text-label-sm shrink-0 transition-colors ${
                selectedBranch === 'ALL'
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface text-on-surface border border-outline-variant hover:bg-surface-container'
              }`}
            >
              All Branches
            </button>
            {BRANCHES.map((b) => (
              <button
                key={b.code}
                type="button"
                onClick={() => setSelectedBranch(b.code)}
                className={`min-h-[36px] px-gutter-md py-1 rounded-full font-label text-label-sm shrink-0 transition-colors ${
                  selectedBranch === b.code
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface text-on-surface border border-outline-variant hover:bg-surface-container'
                }`}
              >
                {b.code} • {b.name}
              </button>
            ))}
          </div>
        </div>

        {/* Semester & Resource Type Row */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-gutter-md pt-gutter-xs border-t border-outline-variant items-center">
          {/* Semester (1 - 8) */}
          <div className="md:col-span-7 flex items-center gap-1.5 flex-wrap">
            <span className="font-label text-label-sm text-on-surface-variant mr-1">Semester:</span>
            <button
              type="button"
              onClick={() => setSelectedSemester('ALL')}
              className={`px-3 py-1 rounded-full font-label text-label-sm transition-colors ${
                selectedSemester === 'ALL'
                  ? 'bg-primary-container text-on-primary-container font-semibold'
                  : 'bg-surface border border-outline-variant hover:bg-surface-container'
              }`}
            >
              All
            </button>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
              <button
                key={sem}
                type="button"
                onClick={() => setSelectedSemester(sem)}
                className={`w-[34px] h-[34px] rounded-full font-mono text-mono-sm transition-colors ${
                  selectedSemester === sem
                    ? 'bg-primary text-on-primary font-bold'
                    : 'bg-surface border border-outline-variant hover:bg-surface-container'
                }`}
              >
                {sem}
              </button>
            ))}
          </div>

          {/* Subject Dropdown */}
          <div className="md:col-span-5">
            <select
              aria-label="Filter by subject"
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full min-h-[38px] rounded-full border border-outline-variant bg-surface px-gutter-md font-label text-label-sm text-on-surface"
            >
              {POPULAR_SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between gap-gutter-md flex-wrap">
        <div className="flex items-center gap-2">
          <span className="font-headline text-title-lg text-on-surface">Available Coursebooks</span>
          <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-mono text-mono-sm">
            {academicBooks.length}
          </span>
        </div>

        {(selectedBranch !== 'ALL' ||
          selectedSemester !== 'ALL' ||
          selectedUniversity !== 'All Universities' ||
          selectedSubject !== 'All Subjects') && (
          <button
            type="button"
            onClick={() => {
              setSelectedBranch('ALL');
              setSelectedSemester('ALL');
              setSelectedUniversity('All Universities');
              setSelectedSubject('All Subjects');
              setSelectedType('ALL');
              setSearchQuery('');
            }}
            className="inline-flex items-center gap-1 font-label text-label-sm text-primary hover:underline"
          >
            <span className="material-symbols-outlined text-[16px]">restart_alt</span>
            <span>Clear Filters</span>
          </button>
        )}
      </div>

      {/* Book Grid */}
      {academicBooks.length === 0 ? (
        <div className="bg-surface-card rounded-xl border border-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-md">
          <span className="material-symbols-outlined text-[48px] text-on-surface-variant">school</span>
          <div className="flex flex-col gap-1">
            <h3 className="font-headline text-title-lg text-on-surface">No matching coursebooks found</h3>
            <p className="font-body text-body-md text-on-surface-variant max-w-md">
              No books currently match this branch and semester filter. Be the first student to list your copy or reset the filter.
            </p>
          </div>
          <button
            type="button"
            onClick={onAddAcademicBook}
            className="min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-md hover:bg-primary-hover"
          >
            List a Book for This Branch
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-lg items-stretch">
          {academicBooks.map((book) => {
            const isAvailable = book.status === 'available';

            return (
              <article
                key={book.id}
                className="bg-surface-card rounded-xl border border-outline-variant p-gutter-md shadow-sm flex flex-col justify-between gap-gutter-md hover:border-primary transition-colors"
              >
                <div className="flex flex-col gap-gutter-sm">
                  {/* Cover and top academic badges */}
                  <div className="relative aspect-[3/4] w-full overflow-hidden rounded bg-surface-container">
                    <BookCover
                      src={book.coverUrl}
                      title={book.title}
                      author={book.author}
                      className="w-full h-full object-cover"
                    />

                    {/* Academic badge overlay */}
                    <div className="absolute top-2 left-2 flex flex-col gap-1">
                      {book.university && (
                        <span className="px-2 py-0.5 rounded-full bg-surface/90 backdrop-blur-sm border border-outline-variant font-label text-[10px] font-bold text-on-surface">
                          {book.university}
                        </span>
                      )}
                      {book.branch && (
                        <span className="px-2 py-0.5 rounded-full bg-primary text-on-primary font-mono text-[10px] font-bold">
                          {book.branch} • Sem {book.semester || 2}
                        </span>
                      )}
                    </div>

                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-surface/90 backdrop-blur-sm border border-outline-variant font-mono text-[11px] text-on-surface">
                      {book.passportCode}
                    </span>
                  </div>

                  {/* Metadata Tags */}
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container font-semibold uppercase">
                      {book.listingType}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-outline-variant text-on-surface-variant capitalize">
                      Condition: {book.condition.replace('_', ' ')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-outline-variant text-on-surface-variant tabular-nums">
                      {book.distanceMeters}m • {book.dropSpot}
                    </span>
                  </div>

                  <header>
                    <h3 className="font-headline text-title-md text-on-surface line-clamp-2">
                      {book.title}
                    </h3>
                    <p className="font-body text-body-sm text-on-surface-variant truncate">
                      {book.author}
                    </p>
                    {book.subject && (
                      <p className="font-label text-[12px] text-primary mt-0.5">
                        Subject: {book.subject}
                      </p>
                    )}
                  </header>

                  <p className="font-body text-[12px] text-on-surface-variant line-clamp-2">
                    {book.description || 'Verified coursebook available for community student lending.'}
                  </p>
                </div>

                {/* Actions */}
                <footer className="flex flex-col gap-1.5 pt-gutter-xs border-t border-outline-variant">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectBook(book.id)}
                      className="flex-1 min-h-[40px] px-3 rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high font-label text-label-sm text-center"
                    >
                      Passport
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestBook(book)}
                      className="flex-1 min-h-[40px] px-3 rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-sm text-center"
                    >
                      {book.listingType === 'exchange'
                        ? 'Exchange'
                        : book.listingType === 'donate'
                        ? 'Claim Free'
                        : 'Request Borrow'}
                    </button>
                  </div>

                  {book.hasDigitalBackup && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenDigitalResource({
                          id: `acad-${book.id}`,
                          title: `${book.title} — Study Cheat-Sheet`,
                          subtitle: `${book.university || 'VTU'} ${book.branch || 'AIML'} Sem ${book.semester || 2} Reference`,
                          detailLabel: 'Campus Verified Study Guide',
                          readTime: '8 min reference',
                          sections: [
                            {
                              heading: 'Syllabus Highlights & Key Formulae',
                              body: [
                                `Authorized model exam questions and lab pointers for ${book.subject || book.title}.`,
                                'Shared by verified senior students across Greenview community drop-spots.',
                              ],
                            },
                          ],
                        });
                      }}
                      className="w-full inline-flex items-center justify-center gap-1 py-1 text-primary hover:underline font-label text-[12px]"
                    >
                      <span className="material-symbols-outlined text-[15px]">menu_book</span>
                      <span>Open Free Digital Study Notes</span>
                    </button>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
