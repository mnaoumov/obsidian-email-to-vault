/**
 * @file
 *
 * Signs the user in to Google or Microsoft in their own browser, and keeps the access token the IMAP login needs.
 */

import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { App } from 'obsidian';

import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { Platform } from 'obsidian';

import type { PluginSettingsComponent } from '../../../plugin-settings-component.ts';
import type { ImapSignInMethod } from '../imap-sign-in-method.ts';
import type { OAuthProviderConfig } from './oauth-provider-config.ts';
import type { OAuthTokenSet } from './oauth-token-client.ts';

import { EmailProviderAuthenticationError } from '../../email-provider-authentication-error.ts';
import { EmailProviderRateLimitError } from '../../email-provider-rate-limit-error.ts';
import { EmailProviderServerError } from '../../email-provider-server-error.ts';
import {
  buildAuthorizeUrl,
  computeCodeChallenge,
  generateRandomToken,
  parseIdTokenEmail
} from './oauth-authorization.ts';
import { getOAuthProviderConfig } from './oauth-provider-config.ts';
import {
  checkOAuthTokenRevoked,
  isOAuthScopeGranted,
  OAuthTokenError,
  requestOAuthTokens
} from './oauth-token-client.ts';

// 5 minutes.
const SIGN_IN_TIMEOUT_IN_MILLISECONDS = 300_000;
// An access token this close to its end is refreshed first, so it does not die between the check and the login.
// 1 minute.
const EXPIRY_MARGIN_IN_MILLISECONDS = 60_000;
const HTTP_STATUS_INTERNAL_SERVER_ERROR = 500;
const HTTP_STATUS_TOO_MANY_REQUESTS = 429;
const MILLISECONDS_PER_SECOND = 1000;

// The answers to a refresh that only a new sign-in gets past.
const SIGN_IN_AGAIN_ERROR_CODES = new Set(['consent_required', 'interaction_required', 'invalid_grant']);

/**
 * What the IMAP login needs.
 */
export interface ImapOAuthCredentials {
  readonly accessToken: string;
  readonly email: string;
}

interface AccessToken {
  readonly expiresAt: number;
  readonly refreshToken: string;
  readonly value: string;
}

interface ImapOAuthComponentConstructorParams {
  readonly app: App;
  readonly pluginId: string;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface ImapOAuthComponentTranslateRefreshErrorParams {
  readonly config: OAuthProviderConfig;
  readonly error: unknown;
  readonly session: OAuthSession;
}

interface OAuthSession {
  readonly clientId: string;
  readonly email: string;
  readonly method: ImapSignInMethod;
  readonly refreshToken: string;
}

interface RefreshInFlight {
  readonly promise: Promise<string>;
  readonly refreshToken: string;
}

/**
 * Holds the OAuth session of the IMAP provider.
 *
 * The session is one entry of the device's own secret storage, and it names the service and the client that issued it:
 * a refresh token is worth nothing to another client, so after a change of either the device reads as signed out.
 */
export class ImapOAuthComponent extends ComponentEx {
  /**
   * Whether a sign-in is waiting for the browser.
   *
   * @returns Whether it is.
   */
  public get isSigningIn(): boolean {
    return this.signInAttempt !== null;
  }

  private accessToken: AccessToken | null = null;
  private readonly app: App;
  private readonly pluginId: string;
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private refreshInFlight: null | RefreshInFlight = null;
  private readonly sessionChangedHandlers = new Set<() => void>();
  private signInAttempt: AbortController | null = null;

  public constructor(params: ImapOAuthComponentConstructorParams) {
    super();
    this.app = params.app;
    this.pluginId = params.pluginId;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
  }

  /**
   * Cancels the sign-in that is waiting for the browser, if any.
   */
  public cancelSignIn(): void {
    this.signInAttempt?.abort();
    this.signInAttempt = null;
  }

  /**
   * Gets the client secret the user entered.
   *
   * @returns The client secret, or an empty string.
   */
  public getClientSecret(): string {
    return this.app.secretStorage.getSecret(this.getClientSecretKey()) ?? '';
  }

  /**
   * Gets the service of the selected sign-in method.
   *
   * @returns The service, or `null` for the password method.
   */
  public getConfig(): null | OAuthProviderConfig {
    return getOAuthProviderConfig(this.pluginSettingsComponent.settings.imapSignInMethod);
  }

  /**
   * Gets an access token that is good for at least another minute, refreshing it first when it is not.
   *
   * @param rejectedAccessToken - A token the mail server has just refused, which is then not returned again.
   * @returns The credentials.
   * @throws {@link EmailProviderAuthenticationError} when the user has to sign in.
   */
  public async getCredentials(rejectedAccessToken?: string): Promise<ImapOAuthCredentials> {
    const config = this.getConfig();
    const session = this.getSession();
    if (!config || !session) {
      throw new EmailProviderAuthenticationError(`Not signed in${config ? ` with ${config.name}` : ''}. Open the plugin settings and sign in.`);
    }

    const { accessToken } = this;
    return {
      accessToken: accessToken?.refreshToken === session.refreshToken
          && accessToken.value !== rejectedAccessToken
          && accessToken.expiresAt - Date.now() >= EXPIRY_MARGIN_IN_MILLISECONDS
        ? accessToken.value
        : await this.refreshOnce(config, session),
      email: session.email
    };
  }

  /**
   * Gets the address of the signed-in account.
   *
   * @returns The address, or `null` when signed out.
   */
  public getSignedInEmail(): null | string {
    return this.getSession()?.email ?? null;
  }

  /**
   * Checks whether a client ID or a client secret still has to be entered before signing in.
   *
   * @returns Whether one is missing.
   */
  public isClientMissing(): boolean {
    const config = this.getConfig();
    return !!config && (!this.getClientId(config) || (config.isClientSecretRequired && !this.getClientSecret()));
  }

  /**
   * Checks whether the email address still has to be entered before signing in, for a service that does not say it.
   *
   * @returns Whether it is missing.
   */
  public isEmailMissing(): boolean {
    return !!this.getConfig()?.isEmailEntered && !this.pluginSettingsComponent.settings.emailAddress.trim();
  }

  public override onload(): void {
    super.onload();
    this.register(() => {
      this.cancelSignIn();
    });
  }

  /**
   * Calls the handler each time the user signs in or out, or the session ends.
   *
   * @param handler - The handler.
   * @returns A function that stops the calls.
   */
  public onSessionChanged(handler: () => void): () => void {
    this.sessionChangedHandlers.add(handler);
    return () => {
      this.sessionChangedHandlers.delete(handler);
    };
  }

  /**
   * Saves the client secret. It belongs to the client the session came from, so a change signs the device out.
   *
   * @param clientSecret - The client secret.
   */
  public setClientSecret(clientSecret: string): void {
    this.app.secretStorage.setSecret(this.getClientSecretKey(), clientSecret.trim());
    this.forgetSession();
  }

  /**
   * Signs in to the service of the selected method in the user's browser.
   *
   * Every failure is shown as a notice, never thrown. A sign-in already waiting is cancelled first.
   *
   * @returns Whether the user is now signed in.
   */
  public async signIn(): Promise<boolean> {
    const config = this.getConfig();
    if (!config) {
      return false;
    }
    if (!Platform.isDesktop) {
      this.pluginNoticeComponent.showNotice('IMAP is not available on mobile devices');
      return false;
    }
    if (this.isClientMissing()) {
      this.pluginNoticeComponent.showNotice(
        `Enter ${config.isClientSecretRequired ? 'a client ID and a client secret' : 'a client ID'} in the plugin settings before signing in with ${config.name}.`
      );
      return false;
    }
    if (this.isEmailMissing()) {
      this.pluginNoticeComponent.showNotice(`Enter the email address of your ${config.name} account in the plugin settings before signing in.`);
      return false;
    }

    this.cancelSignIn();
    const attempt = new AbortController();
    this.signInAttempt = attempt;
    try {
      await this.runSignIn(config, attempt.signal);
      return true;
    } catch (error) {
      if (!attempt.signal.aborted) {
        this.pluginNoticeComponent.showNotice(`Could not sign in with ${config.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
      return false;
    } finally {
      if (this.signInAttempt === attempt) {
        this.signInAttempt = null;
      }
    }
  }

  /**
   * Signs out: forgets the session on this device, and revokes it where the service can.
   */
  public async signOut(): Promise<void> {
    const config = this.getConfig();
    const session = this.getSession();
    this.forgetSession();
    if (!config || !session) {
      return;
    }

    const isRevoked = config.revokeUrl === null || await checkOAuthTokenRevoked(config.revokeUrl, session.refreshToken);
    this.pluginNoticeComponent.showNotice(
      isRevoked
        ? config.signOutNotice
        : `Signed out on this device, but ${config.name} did not confirm that access was revoked. Check the apps connected to the account.`
    );
  }

  private buildClientParams(config: OAuthProviderConfig): Record<string, string> {
    const clientParams = { client_id: this.getClientId(config) };
    return config.isClientSecretRequired ? { ...clientParams, client_secret: this.getClientSecret() } : clientParams;
  }

  private forgetSession(): void {
    this.accessToken = null;
    this.app.secretStorage.setSecret(this.getSessionSecretKey(), '');
    this.notifySessionChanged();
  }

  private getClientId(config: OAuthProviderConfig): string {
    return this.pluginSettingsComponent.settings[config.clientIdSettingName].trim() || config.builtInClientId;
  }

  private getClientSecretKey(): string {
    return `${this.pluginId}-google-client-secret`;
  }

  private getSession(): null | OAuthSession {
    const config = this.getConfig();
    const json = this.app.secretStorage.getSecret(this.getSessionSecretKey());
    if (!config || !json) {
      return null;
    }
    const session = parseSession(json);
    return session?.method === config.method && session.clientId === this.getClientId(config) ? session : null;
  }

  private getSessionSecretKey(): string {
    return `${this.pluginId}-imap-oauth-session`;
  }

  private notifySessionChanged(): void {
    for (const handler of this.sessionChangedHandlers) {
      handler();
    }
  }

  private async refresh(config: OAuthProviderConfig, session: OAuthSession): Promise<string> {
    let tokens: OAuthTokenSet;
    try {
      tokens = await requestOAuthTokens(config.tokenUrl, {
        ...this.buildClientParams(config),
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken
      });
    } catch (error) {
      throw this.translateRefreshError({ config, error, session });
    }

    // The user may have signed out, or in again, while the request ran: that session must not come back.
    if (this.getSession()?.refreshToken === session.refreshToken) {
      const newSession = { ...session, refreshToken: tokens.refreshToken ?? session.refreshToken };
      this.storeSession(newSession, tokens);
    }
    return tokens.accessToken;
  }

  private async refreshOnce(config: OAuthProviderConfig, session: OAuthSession): Promise<string> {
    if (this.refreshInFlight?.refreshToken === session.refreshToken) {
      return this.refreshInFlight.promise;
    }
    const refreshInFlight: RefreshInFlight = { promise: this.refresh(config, session), refreshToken: session.refreshToken };
    this.refreshInFlight = refreshInFlight;
    try {
      return await refreshInFlight.promise;
    } finally {
      if (this.refreshInFlight === refreshInFlight) {
        this.refreshInFlight = null;
      }
    }
  }

  private async runSignIn(config: OAuthProviderConfig, signal: AbortSignal): Promise<void> {
    const clientId = this.getClientId(config);
    const clientParams = this.buildClientParams(config);
    const enteredEmail = this.pluginSettingsComponent.settings.emailAddress.trim();
    const state = generateRandomToken();
    const codeVerifier = generateRandomToken();
    const codeChallenge = await computeCodeChallenge(codeVerifier);
    // Loaded here rather than at the top: the module needs Node, which mobile lacks.
    const { OAuthLoopbackListener } = await import('./oauth-loopback-listener.ts');
    signal.throwIfAborted();

    const listener = new OAuthLoopbackListener(state);
    const timeoutId = window.setTimeout(() => {
      listener.close(new Error('no answer came back from the browser within 5 minutes. Try again.'));
    }, SIGN_IN_TIMEOUT_IN_MILLISECONDS);
    signal.addEventListener('abort', () => {
      listener.close(new Error('the sign-in was cancelled.'));
    });

    let code: string;
    let redirectUri: string;
    try {
      redirectUri = config.createRedirectUri(await listener.listen());
      signal.throwIfAborted();
      // Google refuses to sign in inside an embedded view, and the browser has the user's saved sign-in.
      window.open(buildAuthorizeUrl({ clientId, codeChallenge, config, redirectUri, state }), '_blank');
      this.pluginNoticeComponent.showNotice(
        `Your browser opened to sign in with ${config.name}. Finish there, or press "Cancel sign-in" in the plugin settings.`
      );
      code = await listener.waitForCode();
    } finally {
      window.clearTimeout(timeoutId);
      listener.close(new Error('the sign-in has ended.'));
    }

    const tokens = await requestOAuthTokens(config.tokenUrl, {
      ...clientParams,
      code,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri
    });
    signal.throwIfAborted();

    // Google lets the user clear the box of the mail scope on its consent page, and still issues a token without it.
    if (!isOAuthScopeGranted(tokens.grantedScopes, config.requiredScope)) {
      if (config.revokeUrl !== null) {
        await checkOAuthTokenRevoked(config.revokeUrl, tokens.refreshToken ?? tokens.accessToken);
      }
      throw new Error(
        `the access to your email was not granted. Sign in again, and on the ${config.name} page tick the box that gives access to your email.`
      );
    }

    const email = config.isEmailEntered ? enteredEmail : parseIdTokenEmail(tokens.idToken ?? '');
    if (email === null) {
      throw new Error(`${config.name} did not say which account signed in.`);
    }
    if (tokens.refreshToken === null) {
      throw new Error(`${config.name} returned no refresh token.`);
    }

    this.storeSession({ clientId, email, method: config.method, refreshToken: tokens.refreshToken }, tokens);
    await this.pluginSettingsComponent.editAndSave((settings) => {
      settings.emailAddress = email;
    });
    this.notifySessionChanged();
  }

  private storeSession(session: OAuthSession, tokens: OAuthTokenSet): void {
    this.app.secretStorage.setSecret(this.getSessionSecretKey(), JSON.stringify(session));
    this.accessToken = {
      expiresAt: Date.now() + tokens.expiresInSeconds * MILLISECONDS_PER_SECOND,
      refreshToken: session.refreshToken,
      value: tokens.accessToken
    };
  }

  private translateRefreshError(params: ImapOAuthComponentTranslateRefreshErrorParams): unknown {
    const { config, error, session } = params;
    if (!(error instanceof OAuthTokenError)) {
      return error;
    }
    if (SIGN_IN_AGAIN_ERROR_CODES.has(error.errorCode)) {
      if (this.getSession()?.refreshToken === session.refreshToken) {
        this.forgetSession();
      }
      return new EmailProviderAuthenticationError(
        `Your ${config.name} sign-in has expired or was revoked. Open the plugin settings and sign in again.`,
        { cause: error }
      );
    }
    if (error.status === HTTP_STATUS_TOO_MANY_REQUESTS) {
      return new EmailProviderRateLimitError(`${config.name} is limiting sign-in requests (HTTP 429)`, null);
    }
    // A refused request, such as a wrong client secret, is the user's to fix; a broken server is not.
    return error.status >= HTTP_STATUS_INTERNAL_SERVER_ERROR
      ? new EmailProviderServerError({
        cause: error,
        message: `The ${config.name} sign-in server failed: ${error.message}`,
        retryAfterInMilliseconds: null,
        status: error.status
      })
      : new EmailProviderAuthenticationError(`${config.name} refused to renew the sign-in: ${error.message}`, { cause: error });
  }
}

function parseSession(json: string): null | OAuthSession {
  try {
    return JSON.parse(json) as null | OAuthSession;
  } catch {
    return null;
  }
}
