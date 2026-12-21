import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { App } from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { Platform } from 'obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../../plugin-settings-component.ts';
import type { OAuthTokenSet } from './oauth-token-client.ts';

import { PluginSettings } from '../../../plugin-settings.ts';
import { getTransientNetworkErrorCode } from '../../../transient-network-error.ts';
import { EmailProviderAuthenticationError } from '../../email-provider-authentication-error.ts';
import { EmailProviderRateLimitError } from '../../email-provider-rate-limit-error.ts';
import { EmailProviderServerError } from '../../email-provider-server-error.ts';
import { ImapSignInMethod } from '../imap-sign-in-method.ts';
import { ImapOAuthComponent } from './imap-oauth-component.ts';
import { getOAuthProviderConfig } from './oauth-provider-config.ts';
import {
  checkOAuthTokenRevoked,
  OAuthTokenError,
  requestOAuthTokens
} from './oauth-token-client.ts';

const mocks = vi.hoisted(() => ({
  close: vi.fn<(reason: Error) => void>(),
  listen: vi.fn<() => Promise<number>>(),
  waitForCode: vi.fn<() => Promise<string>>()
}));

vi.mock('./oauth-loopback-listener.ts', () => ({
  OAuthLoopbackListener: class MockOAuthLoopbackListener {
    public close = mocks.close;
    public listen = mocks.listen;
    public waitForCode = mocks.waitForCode;
  }
}));

vi.mock('./oauth-token-client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./oauth-token-client.ts')>()),
  checkOAuthTokenRevoked: vi.fn(),
  requestOAuthTokens: vi.fn()
}));

const SESSION_KEY = 'email-to-vault-imap-oauth-session';
const SECRET_KEY = 'email-to-vault-google-client-secret';
const ID_TOKEN = `h.${btoa(JSON.stringify({ email: 'user@example.com' }))}.s`;

const mockRequestTokens = vi.mocked(requestOAuthTokens);
const checkTokenRevokedMock = vi.mocked(checkOAuthTokenRevoked);
const showNotice = vi.fn();
const openWindow = vi.fn();

let component: ImapOAuthComponent;
let secrets: Map<string, string>;
let settings: PluginSettings;

function createTokens(overrides?: Partial<OAuthTokenSet>): OAuthTokenSet {
  return { accessToken: 'access-1', expiresInSeconds: 3600, grantedScopes: null, idToken: ID_TOKEN, refreshToken: 'refresh-1', ...overrides };
}

function getStoredRefreshToken(): unknown {
  return (JSON.parse(secrets.get(SESSION_KEY) ?? '') as Record<string, unknown>)['refreshToken'];
}

// Makes the listener behave as the real one: closing it ends the wait with the reason.
function holdCode(): void {
  mocks.waitForCode.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      mocks.close.mockImplementation((reason) => {
        reject(reason);
      });
    })
  );
}

function storeSession(refreshToken = 'refresh-1'): void {
  secrets.set(SESSION_KEY, JSON.stringify({ clientId: 'ms-client', email: 'user@example.com', method: ImapSignInMethod.Microsoft, refreshToken }));
}

function useGoogle(): void {
  settings.imapSignInMethod = ImapSignInMethod.Google;
  settings.imapGoogleClientId = 'google-client';
  settings.emailAddress = ' user@gmail.com ';
  secrets.set(SECRET_KEY, 'google-secret');
}

async function waitForBrowser(): Promise<void> {
  await vi.waitFor(() => {
    expect(mocks.waitForCode).toHaveBeenCalled();
  });
}

describe('ImapOAuthComponent', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    Object.defineProperty(Platform, 'isDesktop', { value: true, writable: true });
    vi.spyOn(window, 'open').mockImplementation(openWindow);
    mocks.listen.mockResolvedValue(1234);
    mocks.waitForCode.mockResolvedValue('code');
    mockRequestTokens.mockResolvedValue(createTokens());
    secrets = new Map();
    settings = new PluginSettings();
    settings.imapSignInMethod = ImapSignInMethod.Microsoft;
    settings.imapMicrosoftClientId = ' ms-client ';
    component = new ImapOAuthComponent({
      app: strictProxy<App>({
        secretStorage: {
          getSecret: (key: string) => secrets.get(key) ?? null,
          setSecret: (key: string, value: string) => {
            secrets.set(key, value);
          }
        }
      }),
      pluginId: 'email-to-vault',
      pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice }),
      pluginSettingsComponent: strictProxy<PluginSettingsComponent>({
        editAndSave: async (edit: (s: PluginSettings) => unknown) => {
          await edit(settings);
        },
        settings
      })
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(Platform, 'isDesktop', { value: true, writable: true });
  });

  describe('signIn', () => {
    it('should sign in with Microsoft, store the session and fill in the address', async () => {
      const handler = vi.fn();
      component.onSessionChanged(handler);

      const promise = component.signIn();
      expect(component.isSigningIn).toBe(true);
      await expect(promise).resolves.toBe(true);

      const url = new URL(String(openWindow.mock.calls[0]?.[0]));
      expect(url.hostname).toBe('login.microsoftonline.com');
      expect(url.searchParams.get('client_id')).toBe('ms-client');
      const form = mockRequestTokens.mock.calls[0]?.[1];
      expect(form).toMatchObject({ client_id: 'ms-client', code: 'code', grant_type: 'authorization_code', redirect_uri: 'http://localhost:1234' });
      expect(form).not.toHaveProperty('client_secret');
      expect(component.getSignedInEmail()).toBe('user@example.com');
      expect(settings.emailAddress).toBe('user@example.com');
      expect(handler).toHaveBeenCalledOnce();
      expect(component.isSigningIn).toBe(false);
      expect(showNotice).toHaveBeenCalledWith(expect.stringContaining('"Cancel sign-in"'));
    });

    it('should send the client secret to Google', async () => {
      useGoogle();

      await expect(component.signIn()).resolves.toBe(true);

      expect(mockRequestTokens.mock.calls[0]?.[1]).toMatchObject({ client_id: 'google-client', client_secret: 'google-secret' });
    });

    it('should ask Google for the mail scope alone, and sign in as the address the user typed', async () => {
      useGoogle();
      mockRequestTokens.mockResolvedValueOnce(createTokens({ grantedScopes: ['https://mail.google.com/'], idToken: null }));

      await expect(component.signIn()).resolves.toBe(true);

      const url = new URL(String(openWindow.mock.calls[0]?.[0]));
      expect(url.searchParams.get('scope')).toBe('https://mail.google.com/');
      expect(component.getSignedInEmail()).toBe('user@gmail.com');
      expect(settings.emailAddress).toBe('user@gmail.com');
    });

    it('should ask for the address before signing in with Google', async () => {
      useGoogle();
      settings.emailAddress = ' ';

      expect(component.isEmailMissing()).toBe(true);
      await expect(component.signIn()).resolves.toBe(false);

      expect(showNotice).toHaveBeenLastCalledWith('Enter the email address of your Google account in the plugin settings before signing in.');
      expect(openWindow).not.toHaveBeenCalled();
    });

    it('should not ask Microsoft users for the address', () => {
      expect(component.isEmailMissing()).toBe(false);
      settings.imapSignInMethod = ImapSignInMethod.Password;
      expect(component.isEmailMissing()).toBe(false);
    });

    it.each([
      ['the refresh token', 'refresh-1', createTokens({ grantedScopes: ['openid'] })],
      ['the access token when there is no refresh token', 'access-1', createTokens({ grantedScopes: [], refreshToken: null })]
    ])('should refuse a Google token without the mail scope, and revoke %s', async (_name, revokedToken, tokens) => {
      useGoogle();
      mockRequestTokens.mockResolvedValueOnce(tokens);

      await expect(component.signIn()).resolves.toBe(false);

      expect(checkTokenRevokedMock).toHaveBeenCalledWith('https://oauth2.googleapis.com/revoke', revokedToken);
      expect(showNotice).toHaveBeenLastCalledWith(
        'Could not sign in with Google: the access to your email was not granted. Sign in again, and on the Google page tick the box that gives access to your email.'
      );
      expect(component.getSignedInEmail()).toBeNull();
    });

    it('should refuse a Microsoft token without the IMAP scope, with nothing to revoke', async () => {
      mockRequestTokens.mockResolvedValueOnce(createTokens({ grantedScopes: ['openid', 'email'] }));

      await expect(component.signIn()).resolves.toBe(false);

      expect(checkTokenRevokedMock).not.toHaveBeenCalled();
      expect(showNotice).toHaveBeenLastCalledWith(expect.stringContaining('the access to your email was not granted'));
    });

    it('should do nothing for the password method', async () => {
      settings.imapSignInMethod = ImapSignInMethod.Password;

      await expect(component.signIn()).resolves.toBe(false);
      expect(component.isClientMissing()).toBe(false);
    });

    it('should refuse on mobile', async () => {
      Object.defineProperty(Platform, 'isDesktop', { value: false, writable: true });

      await expect(component.signIn()).resolves.toBe(false);
      expect(showNotice).toHaveBeenCalledWith('IMAP is not available on mobile devices');
    });

    it('should sign in with the built-in Microsoft client when no client ID is entered', async () => {
      settings.imapMicrosoftClientId = '';
      const builtInClientId = getOAuthProviderConfig(ImapSignInMethod.Microsoft)?.builtInClientId;
      expect(builtInClientId).toMatch(/^[0-9a-f-]{36}$/);

      expect(component.isClientMissing()).toBe(false);
      await expect(component.signIn()).resolves.toBe(true);

      expect(mockRequestTokens.mock.calls[0]?.[1]).toMatchObject({ client_id: builtInClientId });
    });

    it('should ask for the missing client', async () => {
      const microsoftConfig = getOAuthProviderConfig(ImapSignInMethod.Microsoft);
      const getConfigSpy = vi.spyOn(component, 'getConfig').mockReturnValue(microsoftConfig && { ...microsoftConfig, builtInClientId: '' });
      settings.imapMicrosoftClientId = '';
      await expect(component.signIn()).resolves.toBe(false);
      getConfigSpy.mockRestore();
      expect(showNotice).toHaveBeenLastCalledWith('Enter a client ID in the plugin settings before signing in with Microsoft.');

      useGoogle();
      secrets.delete(SECRET_KEY);
      await expect(component.signIn()).resolves.toBe(false);
      expect(showNotice).toHaveBeenLastCalledWith('Enter a client ID and a client secret in the plugin settings before signing in with Google.');
    });

    it.each([
      ['which account', createTokens({ idToken: null })],
      ['no refresh token', createTokens({ refreshToken: null })]
    ])('should fail when the service does not say %s', async (message, tokens) => {
      mockRequestTokens.mockResolvedValueOnce(tokens);

      await expect(component.signIn()).resolves.toBe(false);

      expect(showNotice).toHaveBeenLastCalledWith(expect.stringContaining(message));
      expect(component.getSignedInEmail()).toBeNull();
    });

    it('should quote a failure, whatever was thrown', async () => {
      mocks.waitForCode.mockRejectedValueOnce(new Error('The user said no'));
      await component.signIn();
      expect(showNotice).toHaveBeenLastCalledWith('Could not sign in with Microsoft: The user said no');

      mocks.waitForCode.mockRejectedValueOnce('text');
      await component.signIn();
      expect(showNotice).toHaveBeenLastCalledWith('Could not sign in with Microsoft: text');
    });

    it('should time out after 5 minutes', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      holdCode();
      const promise = component.signIn();
      await vi.waitUntil(() => mocks.waitForCode.mock.calls.length > 0);

      vi.advanceTimersByTime(300_000);

      await expect(promise).resolves.toBe(false);
      expect(showNotice).toHaveBeenLastCalledWith(expect.stringContaining('within 5 minutes'));
    });

    it('should cancel silently, on request and on unload', async () => {
      component.load();
      holdCode();
      const firstPromise = component.signIn();
      await waitForBrowser();
      component.cancelSignIn();
      await expect(firstPromise).resolves.toBe(false);

      mocks.waitForCode.mockClear();
      holdCode();
      const secondPromise = component.signIn();
      await waitForBrowser();
      component.unload();
      await expect(secondPromise).resolves.toBe(false);

      expect(showNotice).not.toHaveBeenCalledWith(expect.stringContaining('Could not sign in'));
    });

    it('should cancel a waiting sign-in when a second one starts', async () => {
      holdCode();
      const firstPromise = component.signIn();
      await waitForBrowser();
      const secondPromise = component.signIn();

      await expect(firstPromise).resolves.toBe(false);
      await expect(secondPromise).resolves.toBe(true);
    });

    it('should not store a session that arrives after the cancel', async () => {
      mockRequestTokens.mockImplementationOnce(async () => {
        component.cancelSignIn();
        await noopAsync();
        return createTokens();
      });

      await expect(component.signIn()).resolves.toBe(false);
      expect(component.getSignedInEmail()).toBeNull();
    });
  });

  describe('session', () => {
    it('should be gone for another method, another client, or unreadable data', () => {
      storeSession();
      expect(component.getSignedInEmail()).toBe('user@example.com');

      settings.imapMicrosoftClientId = 'other';
      expect(component.getSignedInEmail()).toBeNull();

      useGoogle();
      expect(component.getSignedInEmail()).toBeNull();

      secrets.set(SESSION_KEY, '{');
      expect(component.getSignedInEmail()).toBeNull();

      settings.imapSignInMethod = ImapSignInMethod.Password;
      expect(component.getSignedInEmail()).toBeNull();
    });

    it('should end when the client secret changes', () => {
      storeSession();

      component.setClientSecret(' new ');

      expect(component.getClientSecret()).toBe('new');
      expect(component.getSignedInEmail()).toBeNull();
    });

    it('should stop calling a handler that unsubscribed', () => {
      const handler = vi.fn();
      component.onSessionChanged(handler)();

      component.setClientSecret('new');

      expect(handler).not.toHaveBeenCalled();
      expect(component.getClientSecret()).toBe('new');
    });

    it('should have no client secret by default', () => {
      expect(component.getClientSecret()).toBe('');
    });
  });

  describe('signOut', () => {
    it('should forget a Microsoft session, which cannot be revoked', async () => {
      storeSession();

      await component.signOut();

      expect(component.getSignedInEmail()).toBeNull();
      expect(checkTokenRevokedMock).not.toHaveBeenCalled();
      expect(showNotice).toHaveBeenCalledWith(expect.stringContaining('https://account.live.com/consent/Manage'));
    });

    it('should revoke a Google session, and say so when that failed', async () => {
      useGoogle();
      await component.signIn();
      checkTokenRevokedMock.mockResolvedValueOnce(true);
      await component.signOut();
      expect(checkTokenRevokedMock).toHaveBeenCalledWith('https://oauth2.googleapis.com/revoke', 'refresh-1');
      expect(showNotice).toHaveBeenLastCalledWith('Signed out of Google.');

      await component.signIn();
      checkTokenRevokedMock.mockResolvedValueOnce(false);
      await component.signOut();
      expect(showNotice).toHaveBeenLastCalledWith(expect.stringContaining('did not confirm that access was revoked'));
    });

    it('should show nothing when there is no session', async () => {
      await component.signOut();

      expect(showNotice).not.toHaveBeenCalled();
    });
  });

  describe('getCredentials', () => {
    it('should ask to sign in when signed out', async () => {
      const promise = component.getCredentials();
      await expect(promise).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow('Not signed in with Microsoft.');

      settings.imapSignInMethod = ImapSignInMethod.Password;
      await expect(component.getCredentials()).rejects.toThrow('Not signed in. Open');
    });

    it('should refresh once for calls made at the same time, then reuse the token', async () => {
      storeSession();

      const credentials = await Promise.all([component.getCredentials(), component.getCredentials()]);
      await component.getCredentials();

      expect(credentials).toEqual([{ accessToken: 'access-1', email: 'user@example.com' }, { accessToken: 'access-1', email: 'user@example.com' }]);
      expect(mockRequestTokens).toHaveBeenCalledOnce();
      expect(mockRequestTokens.mock.calls[0]?.[1]).toEqual({ client_id: 'ms-client', grant_type: 'refresh_token', refresh_token: 'refresh-1' });
    });

    it('should refresh a token that is about to expire, or that the server rejected', async () => {
      storeSession();
      mockRequestTokens.mockResolvedValueOnce(createTokens({ expiresInSeconds: 59 }));
      await component.getCredentials();
      await component.getCredentials();
      expect(mockRequestTokens).toHaveBeenCalledTimes(2);

      await component.getCredentials('access-1');
      expect(mockRequestTokens).toHaveBeenCalledTimes(3);
    });

    it('should keep a rotated refresh token, or else the current one', async () => {
      storeSession();
      mockRequestTokens.mockResolvedValueOnce(createTokens({ refreshToken: 'refresh-2' }));
      await component.getCredentials();
      expect(getStoredRefreshToken()).toBe('refresh-2');

      mockRequestTokens.mockResolvedValueOnce(createTokens({ accessToken: 'access-2', refreshToken: null }));
      await expect(component.getCredentials('access-1')).resolves.toMatchObject({ accessToken: 'access-2' });
      expect(getStoredRefreshToken()).toBe('refresh-2');
    });

    it('should not bring back a session that ended during the refresh', async () => {
      storeSession();
      const promise = component.getCredentials();
      await component.signOut();
      await promise;

      expect(component.getSignedInEmail()).toBeNull();
    });

    it('should not let an older refresh end a newer one', async () => {
      const resolvers: ((tokens: OAuthTokenSet) => void)[] = [];
      mockRequestTokens.mockImplementation(async () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        })
      );
      storeSession('old');
      const firstCredentials = component.getCredentials();
      storeSession('new');
      const secondCredentials = component.getCredentials();

      resolvers[0]?.(createTokens({ accessToken: 'from-old', refreshToken: null }));
      await firstCredentials;
      const thirdCredentials = component.getCredentials();
      resolvers[1]?.(createTokens({ accessToken: 'from-new', refreshToken: null }));

      await expect(secondCredentials).resolves.toMatchObject({ accessToken: 'from-new' });
      await expect(thirdCredentials).resolves.toMatchObject({ accessToken: 'from-new' });
      expect(mockRequestTokens).toHaveBeenCalledTimes(2);
    });

    it('should end the session when the sign-in was revoked', async () => {
      storeSession();
      mockRequestTokens.mockRejectedValueOnce(new OAuthTokenError({ errorCode: 'invalid_grant', message: 'Revoked', status: 400 }));

      const promise = component.getCredentials();

      await expect(promise).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow('Your Microsoft sign-in has expired or was revoked. Open the plugin settings and sign in again.');
      expect(component.getSignedInEmail()).toBeNull();
    });

    it('should keep a newer session when the older one was revoked', async () => {
      storeSession('old');
      mockRequestTokens.mockImplementationOnce(async () => {
        await noopAsync();
        storeSession('new');
        throw new OAuthTokenError({ errorCode: 'invalid_grant', message: 'Revoked', status: 400 });
      });

      await expect(component.getCredentials()).rejects.toThrow('expired or was revoked');
      expect(getStoredRefreshToken()).toBe('new');
    });

    it('should tell the failures of the token endpoint apart', async () => {
      storeSession();
      mockRequestTokens.mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED'));
      const networkError: unknown = await component.getCredentials().catch((error: unknown) => error);
      expect(getTransientNetworkErrorCode(networkError)).toBe('net::ERR_INTERNET_DISCONNECTED');

      mockRequestTokens.mockRejectedValueOnce(new OAuthTokenError({ errorCode: 'HTTP 429', message: 'HTTP 429', status: 429 }));
      await expect(component.getCredentials()).rejects.toBeInstanceOf(EmailProviderRateLimitError);

      mockRequestTokens.mockRejectedValueOnce(new OAuthTokenError({ errorCode: 'HTTP 503', message: 'HTTP 503', status: 503 }));
      const serverError: unknown = await component.getCredentials().catch((error: unknown) => error);
      expect(serverError).toBeInstanceOf(EmailProviderServerError);
      expect(serverError).toMatchObject({ message: 'The Microsoft sign-in server failed: HTTP 503', status: 503 });

      mockRequestTokens.mockRejectedValueOnce(new OAuthTokenError({ errorCode: 'invalid_client', message: 'Wrong secret', status: 401 }));
      await expect(component.getCredentials()).rejects.toThrow('Microsoft refused to renew the sign-in: Wrong secret');
      expect(component.getSignedInEmail()).toBe('user@example.com');
    });
  });
});
