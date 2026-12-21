/**
 * @file
 *
 * What differs between the two services the IMAP provider can sign in to with OAuth 2.0.
 */

import type { PluginSettings } from '../../../plugin-settings.ts';

import { ImapSignInMethod } from '../imap-sign-in-method.ts';

/**
 * One OAuth 2.0 service.
 */
export interface OAuthProviderConfig {
  readonly authorizeUrl: string;
  /**
   * The client id the plugin ships. Empty means the user has to enter their own.
   */
  readonly builtInClientId: string;
  /**
   * The setting that overrides {@link OAuthProviderConfig.builtInClientId}.
   */
  readonly clientIdSettingName: keyof Pick<PluginSettings, 'imapGoogleClientId' | 'imapMicrosoftClientId'>;
  /**
   * Builds the redirect URI for the port the loopback listener got. It must match what the registered client lists.
   */
  readonly createRedirectUri: (port: number) => string;
  readonly extraAuthorizeParams: Readonly<Record<string, string>>;
  readonly imapHost: string;
  /**
   * Whether the token endpoint also wants a client secret. Google issues one even for a desktop app.
   */
  readonly isClientSecretRequired: boolean;
  /**
   * Whether the user types the address that signs in. The sign-in then asks for no identity scope, so the service says
   * nothing about the account.
   */
  readonly isEmailEntered: boolean;
  readonly method: ImapSignInMethod;
  readonly name: string;
  /**
   * What to check when the IMAP server refuses a token the service has just issued.
   */
  readonly refusedLoginHint: string;
  /**
   * The scope the IMAP login needs. A sign-in whose token lacks it is refused: the user may clear its box on the consent page.
   */
  readonly requiredScope: string;
  readonly revokeUrl: null | string;
  readonly scopes: readonly string[];
  /**
   * The description of the Sign in row.
   */
  readonly signInDescription: string;
  readonly signOutNotice: string;
  readonly tokenUrl: string;
}

/**
 * The IMAP port every supported service uses, with TLS.
 */
export const OAUTH_IMAP_PORT = 993;

const GOOGLE_CONFIG: OAuthProviderConfig = {
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  // The mail scope is a restricted one, so a shared client would need a paid yearly security assessment.
  builtInClientId: '',
  clientIdSettingName: 'imapGoogleClientId',
  createRedirectUri: (port) => `http://127.0.0.1:${String(port)}/`,
  // Google returns a refresh token only for offline access, and only when the consent screen was shown.
  extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
  imapHost: 'imap.gmail.com',
  isClientSecretRequired: true,
  // Google shows the mail scope as a box left empty when the sign-in also asks for `openid` or `email`, so the sign-in
  // asks for the mail scope alone, and the user types the address.
  isEmailEntered: true,
  method: ImapSignInMethod.Google,
  name: 'Google',
  refusedLoginHint: 'Check that the email address in the plugin settings is the Google account you signed in with, and that IMAP is enabled in Gmail: "Settings", "See all settings", "Forwarding and POP/IMAP". For a work or school account, an administrator may have turned it off.',
  requiredScope: 'https://mail.google.com/',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  scopes: ['https://mail.google.com/'],
  signInDescription: 'Opens your browser. On Google\'s page, tick the box that gives access to your Gmail email if it is not ticked: without it the sign-in fails. The plugin never sees your password, and you can take its access back at any time.',
  signOutNotice: 'Signed out of Google.',
  tokenUrl: 'https://oauth2.googleapis.com/token'
};

const MICROSOFT_CONFIG: OAuthProviderConfig = {
  authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  // The plugin's public client in Microsoft Entra, for work, school and personal accounts. It has no secret.
  builtInClientId: 'de269513-c31e-4a36-93a6-771273b72583',
  clientIdSettingName: 'imapMicrosoftClientId',
  // The client lists `http://localhost`, which matches any port but no other path, so there is no trailing slash.
  createRedirectUri: (port) => `http://localhost:${String(port)}`,
  extraAuthorizeParams: { prompt: 'select_account' },
  imapHost: 'outlook.office365.com',
  isClientSecretRequired: false,
  isEmailEntered: false,
  method: ImapSignInMethod.Microsoft,
  name: 'Microsoft',
  refusedLoginHint: 'Check that IMAP is turned on for this mailbox: in the Outlook.com settings, or, for a work or school account, by an administrator.',
  requiredScope: 'https://outlook.office.com/IMAP.AccessAsUser.All',
  revokeUrl: null,
  scopes: ['https://outlook.office.com/IMAP.AccessAsUser.All', 'offline_access', 'openid', 'email'],
  signInDescription: 'Opens your browser. The plugin never sees your password, and you can take its access back at any time.',
  signOutNotice: 'Signed out of Microsoft on this device. To remove the app from the account too, open https://account.live.com/consent/Manage (personal account) or https://myapps.microsoft.com (work or school account).',
  tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token'
};

/**
 * Gets the OAuth service of a sign-in method.
 *
 * @param method - The sign-in method.
 * @returns The service, or `null` for the password method.
 */
export function getOAuthProviderConfig(method: ImapSignInMethod): null | OAuthProviderConfig {
  switch (method) {
    case ImapSignInMethod.Google: {
      return GOOGLE_CONFIG;
    }
    case ImapSignInMethod.Microsoft: {
      return MICROSOFT_CONFIG;
    }
    default: {
      return null;
    }
  }
}

/**
 * Checks whether a server host is empty or one the plugin filled in, so filling in another loses nothing the user typed.
 *
 * @param host - The host in the settings.
 * @returns Whether the host may be replaced.
 */
export function isReplaceableImapHost(host: string): boolean {
  return ['', GOOGLE_CONFIG.imapHost, MICROSOFT_CONFIG.imapHost].includes(host.trim().toLowerCase());
}
