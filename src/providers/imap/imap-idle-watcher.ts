import type {
  ExistsEvent,
  ImapFlow
} from 'imapflow';

import { convertAsyncToSync } from '@mnaoumov/typescript-lib/async';

import { EmailProviderAuthenticationError } from '../email-provider-authentication-error.ts';

// RFC 2177 asks a client to re-issue IDLE at least every 29 minutes, since a server may drop an IDLE held longer.
// 25 minutes.
const MAX_IDLE_TIME_IN_MILLISECONDS = 1_500_000;
// 5 seconds.
const INITIAL_RECONNECT_DELAY_IN_MILLISECONDS = 5000;
// 5 minutes.
const MAX_RECONNECT_DELAY_IN_MILLISECONDS = 300_000;
const RECONNECT_DELAY_GROWTH_FACTOR = 2;

/**
 * The part of an `ImapFlow` connection the watcher uses.
 */
export type ImapIdleClient = Pick<ImapFlow, 'close' | 'mailboxOpen' | 'on'>;

/**
 * What the watcher needs to hold one connection open on the mailbox.
 */
export interface ImapIdleWatcherConstructorParams {
  /**
   * Opens and logs in a new connection. A rejected login rejects with an {@link EmailProviderAuthenticationError}.
   */
  readonly connect: (maxIdleTimeInMilliseconds: number) => Promise<ImapIdleClient>;
  readonly mailbox: string;
  /**
   * Called each time the server announces that the mailbox holds more messages than it did.
   */
  readonly onNewMessages: () => void;
}

/**
 * Holds one IMAP connection with the mailbox selected, so the server can announce new mail at once.
 *
 * The imapflow library enters IDLE by itself once the connection has been quiet for a moment, and restarts it every
 * {@link MAX_IDLE_TIME_IN_MILLISECONDS}; on a server without IDLE it polls with NOOP instead, which still delivers the
 * `EXISTS` responses this listens for. A connection that drops is reopened with a growing delay. A rejected login stops
 * the watcher instead, because retrying a wrong password only risks the account being locked; the scheduled check still
 * runs and shows that error to the user. The approach follows the IDLE connection of the Oxill Mail plugin (MIT).
 */
export class ImapIdleWatcher {
  private client: ImapIdleClient | null = null;
  private readonly connect: ImapIdleWatcherConstructorParams['connect'];
  private generation = 0;
  private isStopped = false;
  private readonly mailbox: string;
  private readonly onNewMessages: () => void;
  private reconnectDelayInMilliseconds = INITIAL_RECONNECT_DELAY_IN_MILLISECONDS;
  private reconnectTimeoutId: null | number = null;
  private wasFailureReported = false;

  public constructor(params: ImapIdleWatcherConstructorParams) {
    this.connect = params.connect;
    this.mailbox = params.mailbox;
    this.onNewMessages = params.onNewMessages;
  }

  /**
   * Opens the connection. Failures are handled inside: they are logged and retried, never thrown.
   */
  public start(): void {
    this.isStopped = false;
    this.openConnection();
  }

  /**
   * Closes the connection and cancels any pending reconnect.
   */
  public stop(): void {
    this.isStopped = true;
    this.generation++;
    if (this.reconnectTimeoutId !== null) {
      window.clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = null;
    }
    this.closeClient();
  }

  private closeClient(): void {
    const client = this.client;
    this.client = null;
    client?.close();
  }

  private async connectAndSelect(generation: number): Promise<void> {
    let client: ImapIdleClient;
    try {
      client = await this.connect(MAX_IDLE_TIME_IN_MILLISECONDS);
    } catch (error) {
      this.handleConnectFailure(generation, error);
      return;
    }

    if (generation !== this.generation) {
      client.close();
      return;
    }

    this.client = client;
    // An unhandled `error` event would throw from the library's emitter; the `close` that always follows it reconnects.
    client.on('error', (error: Error) => {
      if (generation === this.generation) {
        this.reportFailure(error);
      }
    });
    client.on('close', () => {
      if (generation !== this.generation) {
        return;
      }

      this.client = null;
      this.scheduleReconnect();
    });
    client.on('exists', (existsEvent: ExistsEvent) => {
      if (generation === this.generation && existsEvent.count > existsEvent.prevCount) {
        this.onNewMessages();
      }
    });

    try {
      await client.mailboxOpen(this.mailbox, { readOnly: true });
    } catch (error) {
      if (generation !== this.generation) {
        return;
      }
      this.reportFailure(error);
      this.closeClient();
      this.scheduleReconnect();
      return;
    }

    if (generation !== this.generation) {
      return;
    }
    this.reconnectDelayInMilliseconds = INITIAL_RECONNECT_DELAY_IN_MILLISECONDS;
    this.wasFailureReported = false;
  }

  private handleConnectFailure(generation: number, error: unknown): void {
    if (generation !== this.generation) {
      return;
    }
    if (error instanceof EmailProviderAuthenticationError) {
      console.warn(`Email to Vault: stopped watching the IMAP mailbox for new mail. ${error.message}`);
      this.isStopped = true;
      return;
    }
    this.reportFailure(error);
    this.scheduleReconnect();
  }

  private openConnection(): void {
    this.generation++;
    this.closeClient();
    const generation = this.generation;
    convertAsyncToSync(() => this.connectAndSelect(generation))();
  }

  // One warning per run of failures, like the scheduled check: an offline device would otherwise fill the console.
  private reportFailure(error: unknown): void {
    if (this.wasFailureReported) {
      return;
    }
    this.wasFailureReported = true;
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(
      `Email to Vault: lost the connection that watches the IMAP mailbox for new mail (${reason}). It will keep reconnecting, and the scheduled check still runs.`
    );
  }

  private scheduleReconnect(): void {
    if (this.isStopped || this.reconnectTimeoutId !== null) {
      return;
    }
    const delay = this.reconnectDelayInMilliseconds;
    this.reconnectDelayInMilliseconds = Math.min(delay * RECONNECT_DELAY_GROWTH_FACTOR, MAX_RECONNECT_DELAY_IN_MILLISECONDS);
    this.reconnectTimeoutId = window.setTimeout(() => {
      this.reconnectTimeoutId = null;
      this.openConnection();
    }, delay);
  }
}
