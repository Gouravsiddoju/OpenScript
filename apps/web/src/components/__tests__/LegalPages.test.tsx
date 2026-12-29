import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LegalDocumentView, TermsAcceptanceGate, resolveLegalPathname } from '../LegalDocumentView';
import { AuthModal } from '../AuthModal';

describe('LegalDocumentView & public legal routes', () => {
  it('resolves /terms and /privacy pathnames cleanly', () => {
    expect(resolveLegalPathname('/terms')).toBe('terms');
    expect(resolveLegalPathname('/terms-of-service/')).toBe('terms');
    expect(resolveLegalPathname('/privacy')).toBe('privacy');
    expect(resolveLegalPathname('/privacy-policy')).toBe('privacy');
    expect(resolveLegalPathname('/admin')).toBeNull();
    expect(resolveLegalPathname('/')).toBeNull();
  });

  it('renders proprietary Terms of Service with 100% writer IP ownership and no AI training', () => {
    const markup = renderToStaticMarkup(
      <LegalDocumentView
        docType="terms"
        onNavigateBack={() => {}}
        onSwitchDoc={() => {}}
      />
    );
    expect(markup).toContain('Terms of Service');
    expect(markup).toContain('proprietary software owned and operated by SSN Pictures');
    expect(markup).toContain('You retain 100% ownership and copyright');
    expect(markup).toContain('train artificial intelligence');
  });

  it('renders Privacy Policy with Google API Limited Use and deletion contact', () => {
    const markup = renderToStaticMarkup(
      <LegalDocumentView
        docType="privacy"
        onNavigateBack={() => {}}
        onSwitchDoc={() => {}}
      />
    );
    expect(markup).toContain('Privacy Policy');
    expect(markup).toContain('Google API Services User Data Policy');
    expect(markup).toContain('studio@ssnpictures.in');
  });

  it('surfaces Terms of Service and Privacy Policy links on AuthModal', () => {
    const markup = renderToStaticMarkup(
      <AuthModal
        isOpen={true}
        isCompulsory={true}
        onClose={() => {}}
        onAuthSuccess={() => {}}
        defaultMode="login"
        allowPublicSignups={false}
        enableGoogleOauth={true}
        comingSoonMode={true}
      />
    );
    expect(markup).toContain('href="/terms"');
    expect(markup).toContain('href="/privacy"');
    expect(markup).toContain('Terms of Service');
    expect(markup).toContain('Privacy Policy');
    expect(markup).toContain('type="checkbox"');
  });

  it('renders TermsAcceptanceGate for existing logged-in users who have not accepted current terms', () => {
    const markup = renderToStaticMarkup(
      <TermsAcceptanceGate
        userDisplayName="Existing Writer"
        onAccept={() => {}}
        onOpenDoc={() => {}}
        onLogout={() => {}}
      />
    );
    expect(markup).toContain('Review &amp; Accept Terms');
    expect(markup).toContain('Existing Writer');
    expect(markup).toContain('Accept &amp; Continue');
    expect(markup).toContain('type="checkbox"');
    expect(markup).toContain('Log out');
  });
});
