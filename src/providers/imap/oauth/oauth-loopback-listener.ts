/**
 * @file
 *
 * The one-shot HTTP listener the browser is redirected to at the end of a sign-in (RFC 8252). Desktop only: it needs
 * Node's `http`, so it is loaded only when a sign-in starts.
 */

import type {
  IncomingMessage,
  Server,
  ServerResponse
} from 'node:http';
import type { AddressInfo } from 'node:net';

import { noop } from '@mnaoumov/typescript-lib/function';
import { createServer } from 'node:http';

import { parseOAuthCallback } from './oauth-authorization.ts';

const HOST = '127.0.0.1';
const HTTP_STATUS_BAD_REQUEST = 400;
const HTTP_STATUS_NOT_FOUND = 404;
const HTTP_STATUS_OK = 200;

interface RespondParams {
  readonly response: ServerResponse;
  readonly statusCode: number;
  readonly text: string;
}

/**
 * Waits for the browser to bring the authorization code back.
 */
export class OAuthLoopbackListener {
  private readonly codePromise: Promise<string>;
  private rejectCode: (reason: Error) => void = noop;
  private resolveCode: (code: string) => void = noop;
  private readonly server: Server;
  private readonly state: string;

  public constructor(state: string) {
    this.state = state;
    this.codePromise = new Promise<string>((resolve, reject) => {
      this.resolveCode = resolve;
      this.rejectCode = reject;
    });
    // Closing before anyone waits must not surface as an unhandled rejection.
    this.codePromise.catch(noop);
    this.server = createServer((request, response) => {
      this.handleRequest(request, response);
    });
  }

  /**
   * Stops listening. A code still being waited for is rejected with the reason.
   *
   * @param reason - Why the wait ends.
   */
  public close(reason: Error): void {
    this.rejectCode(reason);
    this.server.close();
    this.server.closeIdleConnections();
  }

  /**
   * Starts listening on a free port the system picks.
   *
   * @returns The port.
   */
  public async listen(): Promise<number> {
    return new Promise<number>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, HOST, () => {
        resolve((this.server.address() as AddressInfo).port);
      });
    });
  }

  /**
   * Waits for the authorization code.
   *
   * @returns The code.
   */
  public async waitForCode(): Promise<string> {
    return this.codePromise;
  }

  private handleRequest(request: IncomingMessage, response: ServerResponse): void {
    const url = new URL(`http://${HOST}${String(request.url)}`);
    // Browsers also ask for things such as `/favicon.ico`, which must not use the one answer up.
    if (request.method !== 'GET' || url.pathname !== '/') {
      respond({ response, statusCode: HTTP_STATUS_NOT_FOUND, text: 'Not found.' });
      return;
    }

    const callback = parseOAuthCallback(url.searchParams, this.state);
    switch (callback.type) {
      case 'code': {
        respond({ response, statusCode: HTTP_STATUS_OK, text: 'You can close this tab and return to Obsidian.' });
        this.resolveCode(callback.code);
        break;
      }
      case 'error': {
        respond({ response, statusCode: HTTP_STATUS_OK, text: `The sign-in failed: ${callback.message}\n\nYou can close this tab and return to Obsidian.` });
        this.rejectCode(new Error(callback.message));
        break;
      }
      default: {
        // Any page can send a request here, so one that is not the answer is refused and the wait goes on.
        respond({ response, statusCode: HTTP_STATUS_BAD_REQUEST, text: 'This is not the answer to the current sign-in. Return to Obsidian and sign in again.' });
        break;
      }
    }
  }
}

// Plain text, so the service's words need no escaping.
function respond(params: RespondParams): void {
  const { response, statusCode, text } = params;
  response.writeHead(statusCode, {
    'Connection': 'close',
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(text);
}
