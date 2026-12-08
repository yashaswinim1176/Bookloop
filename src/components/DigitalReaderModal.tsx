import React from 'react';
import { DigitalResource } from '../types';

interface DigitalReaderModalProps {
  resource: DigitalResource | null;
  onClose: () => void;
}

export const DigitalReaderModal: React.FC<DigitalReaderModalProps> = ({
  resource,
  onClose,
}) => {
  if (!resource) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/60 backdrop-blur-sm flex items-center justify-center p-gutter-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reader-modal-title"
    >
      <div className="bg-surface-card rounded-lg border border-outline-variant max-w-2xl w-full max-h-[85vh] overflow-hidden shadow-xl flex flex-col">
        <div className="px-gutter-lg py-gutter-md border-b border-outline-variant bg-surface flex items-start justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm text-primary">
              Instant Digital Backup • {resource.readTime}
            </span>
            <h3 id="reader-modal-title" className="font-headline text-title-lg text-on-surface">
              {resource.title}
            </h3>
            <p className="font-body text-body-sm text-on-surface-variant">{resource.detailLabel}</p>
          </div>
          <button
            type="button"
            aria-label="Close reader"
            onClick={onClose}
            className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-gutter-lg py-gutter-lg flex flex-col gap-gutter-lg bg-surface-card">
          {resource.sections.map((section, idx) => (
            <section key={idx} className="flex flex-col gap-gutter-sm">
              <h4 className="font-headline text-title-md text-on-surface">{section.heading}</h4>
              {section.body.map((paragraph, pIdx) => (
                <p key={pIdx} className="font-body text-body-md text-on-surface-variant leading-relaxed">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>

        <div className="px-gutter-lg py-gutter-md border-t border-outline-variant bg-surface flex items-center justify-between gap-gutter-md">
          <span className="font-body text-body-sm text-on-surface-variant">
            Open-access community edition • ₹0 late fees
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg whitespace-nowrap"
          >
            Done Reading
          </button>
        </div>
      </div>
    </div>
  );
};
