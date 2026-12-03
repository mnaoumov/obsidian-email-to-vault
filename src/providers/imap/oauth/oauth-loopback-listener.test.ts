import type { IncomingHttpHeaders } from 'node:http';

import { request as httpRequest } from 'node:http';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';

import { OAuthLoopbackListener } from './oauth-loopback-listener.ts';

interface Answer {
  readonly headers: IncomingHttpHeaders;
  readonly status: number | undefined;
  readonly text: string;
}

let listener: OAuthLoopbackListener;
let port: number;

async function send(path: string, method = 'GET'): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ host: '127.0.0.1', method, path, port }, (response) => {
      let text = '';
      response.setEncoding('utf-8');
      response.on('data', (chunk: string) => {
        text += chunk;
      });
      response.on('end', () => {
        resolve({ headers: response.headers, status: response.statusCode, text });
      });
    });
    request.on('error', reject);
    request.end();
  });
}

describe('OAuthLoopbackListener', () => {
  beforeEach(async () => {
    listener = new OAuthLoopbackListener('state');
    port = await listener.listen();
  });

  afterEach(() => {
    listener.close(new Error('test ended'));
  });

  it('should hand over the code and tell the user to return to Obsidian', async () => {
    const answer = await send('/?state=state&code=abc');

    expect(answer).toMatchObject({ status: 200, text: 'You can close this tab and return to Obsidian.' });
    expect(answer.headers['content-type']).toBe('text/plain; charset=utf-8');
    await expect(listener.waitForCode()).resolves.toBe('abc');
  });

  it('should refuse a wrong state and a wrong path, and keep waiting', async () => {
    await expect(send('/?state=other&code=bad')).resolves.toMatchObject({ status: 400 });
    await expect(send('/favicon.ico')).resolves.toMatchObject({ status: 404 });
    await expect(send('/?state=state&code=bad', 'POST')).resolves.toMatchObject({ status: 404 });

    await send('/?state=state&code=good');

    await expect(listener.waitForCode()).resolves.toBe('good');
  });

  it('should reject with the error of the service', async () => {
    const codePromise = expect(listener.waitForCode()).rejects.toThrow('The user said no');

    const answer = await send('/?state=state&error=access_denied&error_description=The+user+said+no');

    expect(answer.text).toContain('The sign-in failed: The user said no');
    await codePromise;
  });

  it('should reject with the reason when closed, and stop listening', async () => {
    listener.close(new Error('cancelled'));

    await expect(listener.waitForCode()).rejects.toThrow('cancelled');
    await expect(send('/')).rejects.toThrow();
  });
});
