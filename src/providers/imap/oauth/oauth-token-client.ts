/**
 * @file
 *
 * Talks to the OAuth 2.0 token and revoke endpoints through Obsidian's `requestUrl`, which no CORS policy applies to.
 */

import type { RequestUrlResponse } from 'obsidian';

import { requestUrl } from 'obsidian';

import { describeOAuthError } from './oauth-authorization.ts';

const HTTP_STATUS_BAD_REQUEST = 400;

/**
 * What the token endpoint answered.
 */
export interface OAuthTokenSet {
  readonly accessToken: string;
  readonly expiresInSeconds: number;
  readonly idToken: null | string;
  /**
   * A new refresh token, or `null` when the current one stays valid.
   */
  readonly refreshToken: null | string;
}

interface OAuthTokenErrorConstructorParams {
  readonly errorCode: string;
  readonly message: string;
  readonly status: number;
}

/**
 * The token endpoint refused the request. Its message is the service's own words.
 */
export class OAuthTokenError extends Error {
  public readonly errorCode: string;
  public override name = 'OAuthTokenError';
  public readonly status: number;

  public constructor(params: OAuthTokenErrorConstructorParams) {
    super(params.message);
    this.errorCode = params.errorCode;
    this.status = params.status;
  }
}

/**
 * Revokes a token, and checks whether the service accepted that.
 *
 * @param revokeUrl - The revoke endpoint.
 * @param token - The token.
 * @returns Whether the service accepted the request.
 */
export async function checkOAuthTokenRevoked(revokeUrl: string, token: string): Promise<boolean> {
  try {
    const response = await postForm(revokeUrl, { token });
    return response.status < HTTP_STATUS_BAD_REQUEST;
  } catch {
    return false;
  }
}

/**
 * Asks the token endpoint for tokens.
 *
 * @param tokenUrl - The token endpoint.
 * @param formParams - The form fields.
 * @returns The tokens.
 * @throws {@link OAuthTokenError} when the endpoint refuses. A dropped connection throws what `requestUrl` throws.
 */
export async function requestOAuthTokens(tokenUrl: string, formParams: Readonly<Record<string, string>>): Promise<OAuthTokenSet> {
  const response = await postForm(tokenUrl, formParams);
  const body = parseBody(response.text);

  if (response.status >= HTTP_STATUS_BAD_REQUEST) {
    const errorCode = getString(body, 'error') ?? `HTTP ${String(response.status)}`;
    throw new OAuthTokenError({
      errorCode,
      message: describeOAuthError(errorCode, getString(body, 'error_description') ?? ''),
      status: response.status
    });
  }

  const accessToken = getString(body, 'access_token');
  if (!accessToken) {
    throw new OAuthTokenError({ errorCode: 'invalid_response', message: 'the service returned no access token.', status: response.status });
  }
  const expiresInSeconds = Number(body['expires_in']);
  return {
    accessToken,
    expiresInSeconds: Number.isFinite(expiresInSeconds) ? expiresInSeconds : 0,
    idToken: getString(body, 'id_token'),
    refreshToken: getString(body, 'refresh_token')
  };
}

function getString(body: Readonly<Record<string, unknown>>, key: string): null | string {
  const value = body[key];
  return typeof value === 'string' && value ? value : null;
}

function parseBody(text: string): Record<string, unknown> {
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

async function postForm(url: string, formParams: Readonly<Record<string, string>>): Promise<RequestUrlResponse> {
  return requestUrl({
    body: new URLSearchParams(formParams).toString(),
    contentType: 'application/x-www-form-urlencoded',
    method: 'POST',
    throw: false,
    url
  });
}
