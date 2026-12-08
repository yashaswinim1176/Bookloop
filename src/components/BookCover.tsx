import React, { useState } from 'react';

interface BookCoverProps {
  src?: string;
  title: string;
  author: string;
  className?: string;
}

// Deterministic aesthetic cover themes for books without external images
const COVER_THEMES = [
  {
    bg: 'bg-gradient-to-br from-[#1E5631] to-[#12361e] text-[#FAF8F4]',
    accent: 'text-[#E8F5E9] border-[#A3D9A5]/40',
    spine: 'bg-[#A3D9A5]/20',
  },
  {
    bg: 'bg-gradient-to-br from-[#C86D51] to-[#8C3E28] text-[#FAF8F4]',
    accent: 'text-[#FFE0D6] border-[#FFAB91]/40',
    spine: 'bg-[#FFAB91]/20',
  },
  {
    bg: 'bg-gradient-to-br from-[#1F2937] to-[#111827] text-[#FAF8F4]',
    accent: 'text-[#E5E7EB] border-[#9CA3AF]/40',
    spine: 'bg-[#9CA3AF]/20',
  },
  {
    bg: 'bg-gradient-to-br from-[#1E3A8A] to-[#172554] text-[#FAF8F4]',
    accent: 'text-[#DBEAFE] border-[#93C5FD]/40',
    spine: 'bg-[#93C5FD]/20',
  },
  {
    bg: 'bg-gradient-to-br from-[#365314] to-[#1A2E05] text-[#FAF8F4]',
    accent: 'text-[#ECFCCB] border-[#BEF264]/40',
    spine: 'bg-[#BEF264]/20',
  },
  {
    bg: 'bg-gradient-to-br from-[#701A75] to-[#4A044E] text-[#FAF8F4]',
    accent: 'text-[#FDF4FF] border-[#F0ABFC]/40',
    spine: 'bg-[#F0ABFC]/20',
  },
];

export const BookCover: React.FC<BookCoverProps> = ({
  src,
  title,
  author,
  className = 'w-full h-full object-cover',
}) => {
  const [hasError, setHasError] = useState(false);

  // Deterministically select theme based on title characters
  const themeIndex = Math.abs(
    title.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0)
  ) % COVER_THEMES.length;
  const theme = COVER_THEMES[themeIndex];

  if (!src || hasError) {
    return (
      <div
        className={`w-full h-full ${theme.bg} flex flex-col justify-between p-3.5 sm:p-4 shadow-inner relative overflow-hidden ${className}`}
        aria-label={`${title} by ${author}`}
      >
        {/* Subtle decorative spine stripe */}
        <div className={`absolute top-0 bottom-0 left-0 w-2.5 ${theme.spine} border-r border-white/10`} />

        <div className="flex items-center justify-between pl-1">
          <span className={`font-mono text-[9px] uppercase tracking-widest font-semibold px-1.5 py-0.5 rounded border ${theme.accent}`}>
            BookLoop Edition
          </span>
          <span className="material-symbols-outlined text-[16px] opacity-75" aria-hidden="true">
            menu_book
          </span>
        </div>

        <div className="flex flex-col gap-1 pl-1 my-auto py-2">
          <p className="font-headline text-title-md font-semibold line-clamp-3 leading-snug drop-shadow-sm">
            {title}
          </p>
          <p className="font-body text-body-sm opacity-90 truncate">
            {author}
          </p>
        </div>

        <div className="flex items-center justify-between pl-1 pt-1 border-t border-white/15 text-[10px] opacity-75 font-label">
          <span>Read. Share. Repeat.</span>
          <span className="material-symbols-outlined text-[14px]">all_inclusive</span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${title} by ${author}`}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
};
