import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import {
  describe,
  expect,
  it
} from 'vitest';

import { ImapSignInMethod } from '../imap-sign-in-method.ts';
import {
  buildAuthorizeUrl,
  computeCodeChallenge,
  describeOAuthError,
  generateRandomToken,
  parseIdTokenEmail,
  parseOAuthCallback
} from './oauth-authorization.ts';
import {
  getOAuthProviderConfig,
  isReplaceableImapHost
} from './oauth-provider-config.ts';

function createIdToken(claims: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(claims));
  const payload = btoa(String.fromCodePoint(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `header.${payload}.signature`;
}

function getAuthorizeParams(method: ImapSignInMethod): URLSearchParams {
  const config = ensureNonNullable(getOAuthProviderConfig(method));
  return new URL(buildAuthorizeUrl({
    clientId: 'client',
    codeChallenge: 'challenge',
    config,
    redirectUri: config.createRedirectUri(1234),
    state: 'state'
  })).searchParams;
}

describe('provider config', () => {
  it('should have no service for the password method', () => {
    expect(getOAuthProviderConfig(ImapSignInMethod.Password)).toBeNull();
  });

  it('should replace only an empty host or one the plugin filled in', () => {
    expect(isReplaceableImapHost('')).toBe(true);
    expect(isReplaceableImapHost('IMAP.gmail.com ')).toBe(true);
    expect(isReplaceableImapHost('outlook.office365.com')).toBe(true);
    expect(isReplaceableImapHost('imap.example.com')).toBe(false);
  });
});

describe('buildAuthorizeUrl', () => {
  it('should ask Google for mail access and a refresh token', () => {
    expect(Object.fromEntries(getAuthorizeParams(ImapSignInMethod.Google))).toEqual({
      access_type: 'offline',
      client_id: 'client',
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
      prompt: 'consent',
      redirect_uri: 'http://127.0.0.1:1234/',
      response_type: 'code',
      scope: 'https://mail.google.com/ openid email',
      state: 'state'
    });
  });

  it('should ask Microsoft for IMAP access and a refresh token', () => {
    expect(Object.fromEntries(getAuthorizeParams(ImapSignInMethod.Microsoft))).toMatchObject({
      redirect_uri: 'http://localhost:1234',
      scope: 'https://outlook.office.com/IMAP.AccessAsUser.All offline_access openid email'
    });
  });
});

describe('PKCE', () => {
  it('should compute the challenge of the RFC 7636 example', async () => {
    await expect(computeCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).resolves.toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('should generate a different URL-safe value each time', () => {
    const token = generateRandomToken();

    expect(token).toMatch(/^[\w-]{43}$/u);
    expect(generateRandomToken()).not.toBe(token);
  });
});

describe('describeOAuthError', () => {
  it('should prefer the description, and fall back to the code', () => {
    expect(describeOAuthError('access_denied', ' Denied. ')).toBe('Denied.');
    expect(describeOAuthError('access_denied', '')).toBe('access_denied');
  });

  it.each(['AADSTS65001', 'AADSTS90094'])('should say an administrator has to approve the app on %s', (code) => {
    expect(describeOAuthError('consent_required', `${code}: needs approval.`)).toContain('An administrator of the organization has to approve the app');
  });
});

describe('parseOAuthCallback', () => {
  it('should read the code', () => {
    expect(parseOAuthCallback(new URLSearchParams('state=s&code=abc'), 's')).toEqual({ code: 'abc', type: 'code' });
  });

  it.each(['code=abc', 'state=other&code=abc', 'state=other&error=access_denied', 'state=s'])('should refuse %s', (query) => {
    expect(parseOAuthCallback(new URLSearchParams(query), 's')).toEqual({ type: 'refused' });
  });

  it('should read the error', () => {
    expect(parseOAuthCallback(new URLSearchParams('state=s&error=access_denied&error_description=No'), 's')).toEqual({ message: 'No', type: 'error' });
    expect(parseOAuthCallback(new URLSearchParams('state=s&error=access_denied'), 's')).toEqual({ message: 'access_denied', type: 'error' });
  });
});

describe('parseIdTokenEmail', () => {
  it('should read the email, or else the preferred username', () => {
    expect(parseIdTokenEmail(createIdToken({ email: 'юзер@example.com', preferred_username: 'other' }))).toBe('юзер@example.com');
    expect(parseIdTokenEmail(createIdToken({ email: '', preferred_username: 'user@example.com' }))).toBe('user@example.com');
  });

  it.each(['', 'a.%%%.c', createIdToken({}), createIdToken(null), createIdToken('text'), createIdToken({ email: 5 })])('should return null for %j', (idToken) => {
    expect(parseIdTokenEmail(idToken)).toBeNull();
  });
});
