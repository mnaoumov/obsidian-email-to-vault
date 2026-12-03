import type { RequestUrlResponse } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { requestUrl } from 'obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import {
  checkOAuthTokenRevoked,
  requestOAuthTokens
} from './oauth-token-client.ts';

vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<typeof import('obsidian')>()),
  requestUrl: vi.fn()
}));

const mockRequestUrl = vi.mocked(requestUrl);

const URL = 'https://example.com/token';

function mockAnswer(status: number, text: string): void {
  mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({ status, text }));
}

describe('requestOAuthTokens', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should post a form and return the tokens', async () => {
    mockAnswer(200, JSON.stringify({ access_token: 'a', expires_in: 3600, id_token: 'i', refresh_token: 'r' }));

    await expect(requestOAuthTokens(URL, { code: 'x y' })).resolves.toEqual({ accessToken: 'a', expiresInSeconds: 3600, idToken: 'i', refreshToken: 'r' });

    expect(mockRequestUrl).toHaveBeenCalledWith({
      body: 'code=x+y',
      contentType: 'application/x-www-form-urlencoded',
      method: 'POST',
      throw: false,
      url: URL
    });
  });

  it('should default the missing fields', async () => {
    mockAnswer(200, JSON.stringify({ access_token: 'a' }));

    await expect(requestOAuthTokens(URL, {})).resolves.toEqual({ accessToken: 'a', expiresInSeconds: 0, idToken: null, refreshToken: null });
  });

  it('should throw the error of the service', async () => {
    mockAnswer(400, JSON.stringify({ error: 'invalid_grant', error_description: 'Expired' }));

    await expect(requestOAuthTokens(URL, {})).rejects.toMatchObject({ errorCode: 'invalid_grant', message: 'Expired', status: 400 });
  });

  it.each(['<html>', '"text"', 'null'])('should name the status when the body is %s', async (text) => {
    mockAnswer(503, text);

    await expect(requestOAuthTokens(URL, {})).rejects.toMatchObject({ errorCode: 'HTTP 503', message: 'HTTP 503' });
  });

  it('should throw when there is no access token', async () => {
    mockAnswer(200, '{}');

    await expect(requestOAuthTokens(URL, {})).rejects.toThrow('no access token');
  });
});

describe('checkOAuthTokenRevoked', () => {
  it('should say whether the service accepted the request', async () => {
    mockAnswer(200, '');
    await expect(checkOAuthTokenRevoked(URL, 't')).resolves.toBe(true);
    mockAnswer(400, '');
    await expect(checkOAuthTokenRevoked(URL, 't')).resolves.toBe(false);
    mockRequestUrl.mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED'));
    await expect(checkOAuthTokenRevoked(URL, 't')).resolves.toBe(false);
  });
});
