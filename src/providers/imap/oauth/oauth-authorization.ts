/**
 * @file
 *
 * The browser half of the OAuth 2.0 authorization code flow with PKCE (RFC 6749, RFC 7636): the URL the browser opens,
 * and the answer it brings back.
 */

import type { OAuthProviderConfig } from './oauth-provider-config.ts';

// RFC 7636 asks for at least 32 random bytes behind a code verifier.
const RANDOM_BYTE_COUNT = 32;
// A JWT is `header.payload.signature`.
const JWT_HEADER_AND_PAYLOAD_PART_COUNT = 2;

/**
 * Params for {@link buildAuthorizeUrl}.
 */
export interface BuildAuthorizeUrlParams {
  readonly clientId: string;
  readonly codeChallenge: string;
  readonly config: OAuthProviderConfig;
  readonly redirectUri: string;
  readonly state: string;
}

/**
 * The answer the browser brought back.
 */
export type OAuthCallback = OAuthCallbackCode | OAuthCallbackError | OAuthCallbackRefused;

/**
 * The service granted access.
 */
export interface OAuthCallbackCode {
  readonly code: string;
  readonly type: 'code';
}

/**
 * The user or the service refused access.
 */
export interface OAuthCallbackError {
  readonly message: string;
  readonly type: 'error';
}

/**
 * The request is not the answer to this sign-in.
 */
export interface OAuthCallbackRefused {
  readonly type: 'refused';
}

/**
 * Builds the URL the browser opens to ask the user for access.
 *
 * @param params - The params.
 * @returns The URL.
 */
export function buildAuthorizeUrl(params: BuildAuthorizeUrlParams): string {
  const { clientId, codeChallenge, config, redirectUri, state } = params;
  const url = new URL(config.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: clientId,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: config.scopes.join(' '),
    state,
    ...config.extraAuthorizeParams
  }).toString();
  return url.href;
}

/**
 * Computes the PKCE code challenge of a code verifier with the `S256` method.
 *
 * @param codeVerifier - The code verifier.
 * @returns The code challenge.
 */
export async function computeCodeChallenge(codeVerifier: string): Promise<string> {
  const digest = await activeWindow.crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
  return toBase64Url(new Uint8Array(digest));
}

/**
 * Describes an OAuth error for the user, in the service's words, with what to do when an administrator blocked the app.
 *
 * @param errorCode - The `error` value.
 * @param errorDescription - The `error_description` value, or an empty string.
 * @returns The description.
 */
export function describeOAuthError(errorCode: string, errorDescription: string): string {
  const description = errorDescription.trim() || errorCode;
  return /AADSTS(?:65001|90094)\b/u.test(description)
    ? `${description} An administrator of the organization has to approve the app, or enter a client ID the organization registered, under "Advanced".`
    : description;
}

/**
 * Generates a random value for `state` or for the PKCE code verifier.
 *
 * @returns The value, safe in a URL.
 */
export function generateRandomToken(): string {
  return toBase64Url(activeWindow.crypto.getRandomValues(new Uint8Array(RANDOM_BYTE_COUNT)));
}

/**
 * Reads the email address of the signed-in account out of an `id_token`.
 *
 * The signature is not checked: the token came straight from the token endpoint over TLS, which OpenID Connect accepts
 * in place of that check.
 *
 * @param idToken - The token.
 * @returns The address, or `null` when the token names none.
 */
export function parseIdTokenEmail(idToken: string): null | string {
  const payload = idToken.split('.', JWT_HEADER_AND_PAYLOAD_PART_COUNT)[1] ?? '';
  let claims: unknown;
  try {
    const bytes = Uint8Array.from(atob(payload.replaceAll('-', '+').replaceAll('_', '/')), (char) => Number(char.codePointAt(0)));
    claims = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }

  if (typeof claims !== 'object' || claims === null) {
    return null;
  }
  const { email, preferred_username: preferredUsername } = claims as Record<string, unknown>;
  for (const value of [email, preferredUsername]) {
    if (typeof value === 'string' && value) {
      return value;
    }
  }
  return null;
}

/**
 * Reads the answer out of the query of the redirect URL.
 *
 * @param searchParams - The query.
 * @param state - The `state` this sign-in sent.
 * @returns The answer. An answer with another `state`, or none, is refused.
 */
// eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- The parameter is the platform's own query type.
export function parseOAuthCallback(searchParams: URLSearchParams, state: string): OAuthCallback {
  if (searchParams.get('state') !== state) {
    return { type: 'refused' };
  }

  const errorCode = searchParams.get('error');
  if (errorCode) {
    return { message: describeOAuthError(errorCode, searchParams.get('error_description') ?? ''), type: 'error' };
  }

  const code = searchParams.get('code');
  return code ? { code, type: 'code' } : { type: 'refused' };
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCodePoint(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
