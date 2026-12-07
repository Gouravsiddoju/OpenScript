import React from 'react';

export const AdminNibLogo: React.FC<{ className?: string }> = ({ className = 'w-full h-full' }) => (
  <svg className={className} viewBox="0 0 100 100" fill="none" aria-hidden="true">
    <path d="M 48.8 15 L 26 54 C 23.5 58.5, 24.5 64, 28 67.5 L 48.8 73 Z" fill="#1B2A3D" />
    <path d="M 51.2 15 L 74 54 C 76.5 58.5, 75.5 64, 72 67.5 L 51.2 73 Z" fill="#D97706" />
    <circle cx="50" cy="44" r="4.5" fill="#FFFFFF" />
    <rect x="48.8" y="15" width="2.4" height="29" fill="#FFFFFF" />
    <rect x="34" y="78" width="32" height="6" rx="3" fill="#1B2A3D" />
    <rect x="41" y="87" width="18" height="2.5" rx="1.25" fill="#B45309" />
  </svg>
);
