import React from 'react';

interface OpenScriptLogoProps {
  className?: string;
}

/**
 * Shared OpenScript Studio pen-nib mark and wordmark rendered identically across
 * authentication screens and the post-login studio dashboard.
 */
export const OpenScriptLogo: React.FC<OpenScriptLogoProps> = ({ className = '' }) => {
  return (
    <div className={`flex items-center gap-2.5 shrink-0 ${className}`.trim()}>
      <svg
        className="w-6 h-6 text-light-primary dark:text-dark-primary shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 19l7-7 3 3-7 7-3-3z" />
        <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
        <path d="M2 2l7.586 7.586" />
        <circle cx="11" cy="11" r="2" />
      </svg>
      <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
        <span className="sm:hidden">OpenScript</span><span className="hidden sm:inline">OpenScript Studio</span>
      </span>
    </div>
  );
};
