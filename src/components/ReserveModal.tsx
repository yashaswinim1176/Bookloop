import React from 'react';
import { Book } from '../types';

interface ReserveModalProps {
  book: Book | null;
  onClose: () => void;
  onOpenPassport: (bookId: string) => void;
}

export const ReserveModal: React.FC<ReserveModalProps> = ({
  book,
  onClose,
  onOpenPassport,
}) => {
  if (!book) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/60 backdrop-blur-sm flex items-center justify-center p-gutter-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reserve-modal-title"
    >
      <div className="bg-surface-card rounded-lg border border-outline-variant max-w-md w-full p-gutter-lg shadow-xl flex flex-col gap-gutter-md">
        <div className="flex items-start justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm text-primary">24-Hour Shelf Hold</span>
            <h3 id="reserve-modal-title" className="font-headline text-title-lg text-on-surface">
              Reserved: {book.title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <p className="font-body text-body-md text-on-surface-variant">
          Your copy is held at {book.dropSpot} ({book.distanceMeters}m away). Scan the QR Book Passport ({book.passportCode}) on the wooden crate when you pick it up—zero late fees.
        </p>

        <div className="flex flex-wrap items-center justify-end gap-gutter-sm pt-gutter-sm">
          <button
            type="button"
            onClick={() => {
              const id = book.id;
              onClose();
              onOpenPassport(id);
            }}
            className="inline-flex items-center justify-center min-h-[44px] px-gutter-md rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high font-label text-label-md whitespace-nowrap"
          >
            Open QR Passport
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
