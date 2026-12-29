import React from 'react';
import { ArrowLeft, Shield, FileText } from 'lucide-react';
import { OpenScriptLogo } from './OpenScriptLogo';

export type LegalDocType = 'terms' | 'privacy';

export function resolveLegalPathname(pathname: string): LegalDocType | null {
  const normalized = pathname.trim().toLowerCase().replace(/\/+$/, '');
  if (normalized === '/terms' || normalized === '/terms-of-service') return 'terms';
  if (normalized === '/privacy' || normalized === '/privacy-policy') return 'privacy';
  return null;
}

interface LegalDocumentViewProps {
  docType: LegalDocType;
  onNavigateBack: () => void;
  onSwitchDoc: (next: LegalDocType) => void;
}

export const LegalDocumentView: React.FC<LegalDocumentViewProps> = ({
  docType,
  onNavigateBack,
  onSwitchDoc,
}) => {
  const isTerms = docType === 'terms';

  return (
    <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col">
      <header className="sticky top-0 z-20 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/95 dark:bg-dark-surface-container/95 backdrop-blur">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onNavigateBack}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Studio</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <OpenScriptLogo />
            <span className="font-display text-sm font-semibold tracking-tight">OpenScript Studio</span>
          </div>
          <nav className="flex items-center gap-3 text-xs font-medium">
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onSwitchDoc('terms');
              }}
              className={
                isTerms
                  ? 'text-light-primary dark:text-dark-primary underline underline-offset-4'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:underline'
              }
            >
              Terms
            </a>
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onSwitchDoc('privacy');
              }}
              className={
                !isTerms
                  ? 'text-light-primary dark:text-dark-primary underline underline-offset-4'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:underline'
              }
            >
              Privacy
            </a>
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10">
        <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container p-6 sm:p-10 shadow-sm space-y-6">
          <div className="flex items-center gap-3 border-b border-light-outline-variant dark:border-dark-outline-variant pb-5">
            {isTerms ? (
              <FileText className="w-6 h-6 text-light-primary dark:text-dark-primary shrink-0" />
            ) : (
              <Shield className="w-6 h-6 text-light-primary dark:text-dark-primary shrink-0" />
            )}
            <div>
              <h1 className="font-display text-2xl font-semibold">
                {isTerms ? 'Terms of Service' : 'Privacy Policy'}
              </h1>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                OpenScript Studio by SSN Pictures · Last updated December 29, 2026
              </p>
            </div>
          </div>

          {isTerms ? (
            <div className="space-y-5 text-sm leading-relaxed text-light-on-surface/90 dark:text-dark-on-surface/90">
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  1. Proprietary Software &amp; License
                </h2>
                <p>
                  OpenScript Studio (&ldquo;Service&rdquo;) is proprietary software owned and operated by SSN Pictures
                  (&ldquo;we&rdquo;, &ldquo;us&rdquo;). Subject to these Terms, we grant you a limited, non-exclusive,
                  non-transferable, revocable license to access and use the Service for screenplay writing and
                  development. You may not copy, reverse-engineer, redistribute, resell, or attempt to extract source
                  code from the Service.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  2. Your Screenplays &amp; Intellectual Property
                </h2>
                <p>
                  <strong>You retain 100% ownership and copyright</strong> of all screenplays, treatments, notes, and
                  creative materials you write, import, or store in OpenScript Studio (&ldquo;User Content&rdquo;). SSN
                  Pictures claims no ownership rights over your User Content and does <strong>not</strong> use your
                  screenplays to train artificial intelligence or machine-learning models. You grant us only the limited
                  right to host, back up, format, export, and synchronize your User Content with collaborators you
                  explicitly invite.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  3. Accounts, Collaboration &amp; Acceptable Use
                </h2>
                <p>
                  You are responsible for maintaining the confidentiality of your credentials and for activity under your
                  account. When you share a project with collaborators, you control their assigned role (Owner,
                  Co-Writer, Commenter, or Reader). You agree not to misuse the Service, probe or bypass security
                  controls, send spam invitations, or upload unlawful content.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  4. Availability, Disclaimers &amp; Limitation of Liability
                </h2>
                <p>
                  The Service is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis. While we
                  maintain backups and offline draft safeguards, you should periodically export copies of critical work
                  (FDX, Fountain, or PDF). To the maximum extent permitted by applicable law, SSN Pictures is not liable
                  for indirect, incidental, or consequential damages, or loss of data or profits arising from your use of
                  the Service.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  5. Termination &amp; Governing Law
                </h2>
                <p>
                  We may suspend or terminate access that violates these Terms or poses a security risk. These Terms are
                  governed by the laws of India. For questions, contact{' '}
                  <a href="mailto:studio@ssnpictures.in" className="text-light-primary dark:text-dark-primary underline">
                    studio@ssnpictures.in
                  </a>
                  .
                </p>
              </section>
            </div>
          ) : (
            <div className="space-y-5 text-sm leading-relaxed text-light-on-surface/90 dark:text-dark-on-surface/90">
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  1. Information We Collect
                </h2>
                <p>
                  When you request early access, register, or sign in to OpenScript Studio, we collect your email
                  address, display name, authentication metadata (including Google account email and profile identifier if
                  you use Google Sign-In), and any optional role or project note you submit. While using the studio, we
                  store your screenplay documents, revisions, notes, collaborator memberships, and security audit logs
                  (such as IP address and login timestamps).
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  2. How We Use Your Data
                </h2>
                <p>
                  We use your information strictly to authenticate your account, persist and synchronize your screenplays
                  and collaborator edits, send transactional emails (such as invitations, beta approvals, and password
                  resets), and protect the platform against abuse. We do <strong>not</strong> sell your personal data,
                  and we do <strong>not</strong> use your scripts to train AI models.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  3. Google Sign-In &amp; Service Providers
                </h2>
                <p>
                  OpenScript Studio&rsquo;s use of information received from Google APIs adheres to the Google API
                  Services User Data Policy, including Limited Use requirements. To operate the Service, data is
                  processed by infrastructure providers including Cloudflare (edge routing &amp; hosting), Render
                  (application hosting), managed PostgreSQL (database storage), and transactional email providers
                  (Resend/Brevo).
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                  4. Browser Storage, Retention &amp; Deletion
                </h2>
                <p>
                  OpenScript Studio uses browser storage (`localStorage` and `sessionStorage`) to keep your session
                  active and preserve unsynced offline edits. We retain your account and script data while your account
                  is active or as needed to provide the Service. You may delete projects at any time from your
                  dashboard or request account and data deletion by emailing{' '}
                  <a href="mailto:studio@ssnpictures.in" className="text-light-primary dark:text-dark-primary underline">
                    studio@ssnpictures.in
                  </a>
                  .
                </p>
              </section>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
