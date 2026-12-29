import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AuthModal } from '../AuthModal';

describe('AuthModal Closed Beta / Coming Soon mode', () => {
  it('renders beta-request form without Google SSO, keeping theme toggle and Early Access Sign In inside the cinema shell', () => {
    const markup = renderToStaticMarkup(
      <AuthModal
        isOpen={true}
        isCompulsory={true}
        onClose={vi.fn()}
        onAuthSuccess={vi.fn()}
        comingSoonMode={true}
        enableGoogleOauth={true}
      />
    );

    expect(markup).toContain('Request access to OpenScript Studio');
    expect(markup).toContain('Request Beta Access');
    expect(markup).not.toContain('data-testid="google-sso-button"');
    expect(markup).not.toContain('Continue with Google');
    expect(markup).toContain('Early Access Sign In');
    expect(markup).toContain('Toggle studio theme');
    expect(markup).toContain('SSN Pictures');
    expect(markup).not.toContain('Offline-ready PWA');
    expect(markup).not.toContain('Fountain &amp; FDX');
  });

  it('still renders Google SSO on login mode when enableGoogleOauth is true', () => {
    const markup = renderToStaticMarkup(
      <AuthModal
        isOpen={true}
        isCompulsory={true}
        onClose={vi.fn()}
        onAuthSuccess={vi.fn()}
        defaultMode="login"
        comingSoonMode={false}
        enableGoogleOauth={true}
      />
    );

    expect(markup).toContain('data-testid="google-sso-button"');
    expect(markup).toContain('Continue with Google');
  });

  it('hides Google SSO button when enableGoogleOauth is false', () => {
    const markup = renderToStaticMarkup(
      <AuthModal
        isOpen={true}
        isCompulsory={true}
        onClose={vi.fn()}
        onAuthSuccess={vi.fn()}
        defaultMode="login"
        comingSoonMode={false}
        enableGoogleOauth={false}
      />
    );

    expect(markup).not.toContain('data-testid="google-sso-button"');
  });
});
