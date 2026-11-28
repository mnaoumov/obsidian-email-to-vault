import type { ExistsEvent } from 'imapflow';
import type { MockInstance } from 'vitest';

import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { EventEmitter } from 'node:events';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type {
  ImapIdleClient,
  ImapIdleWatcherConstructorParams
} from './imap-idle-watcher.ts';

import { EmailProviderAuthenticationError } from '../email-provider-authentication-error.ts';
import { ImapIdleWatcher } from './imap-idle-watcher.ts';

const INITIAL_DELAY = 5000;
const MAX_IDLE_TIME = 25 * 60 * 1000;

interface CreateWatcherResult {
  readonly clients: MockClient[];
  readonly connect: ReturnType<typeof vi.fn<ImapIdleWatcherConstructorParams['connect']>>;
  readonly onNewMessages: ReturnType<typeof vi.fn>;
  readonly watcher: ImapIdleWatcher;
}

// ImapFlow is a Node EventEmitter, so the stand-in for it is one too.
// eslint-disable-next-line unicorn/prefer-event-target -- Mirrors the library's own base class.
class MockClient extends EventEmitter {
  public readonly close = vi.fn(() => {
    this.emit('close');
  });

  public readonly mailboxOpen = vi.fn(async (): Promise<void> => {
    await noopAsync();
  });

  public announce(count: number, previousCount: number): void {
    // eslint-disable-next-line unicorn/name-replacements -- \prevCount\ is the imapflow library's own field name.
    const existsEvent: ExistsEvent = { count, path: 'INBOX', prevCount: previousCount };
    this.emit('exists', existsEvent);
  }

  public asClient(): ImapIdleClient {
    return castTo<ImapIdleClient>(this);
  }

  public drop(): void {
    this.emit('close');
  }
}

function createWatcher(connectImpl?: ImapIdleWatcherConstructorParams['connect']): CreateWatcherResult {
  const clients: MockClient[] = [];
  const connect = vi.fn<ImapIdleWatcherConstructorParams['connect']>(
    connectImpl ?? (async (): Promise<ImapIdleClient> => {
      await noopAsync();
      const client = new MockClient();
      clients.push(client);
      return client.asClient();
    })
  );
  const onNewMessages = vi.fn();
  const watcher = new ImapIdleWatcher({ connect, mailbox: 'INBOX', onNewMessages });
  return { clients, connect, onNewMessages, watcher };
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

describe('ImapIdleWatcher', () => {
  let warnSpy: MockInstance<typeof console.warn>;

  beforeEach(() => {
    vi.useFakeTimers();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
      // Silenced: the tests read the calls.
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    warnSpy.mockRestore();
  });

  it('should connect with the IDLE restart time and open the mailbox read-only', async () => {
    const { clients, connect, watcher } = await startWatcher();

    expect(connect).toHaveBeenCalledWith(MAX_IDLE_TIME);
    expect(clients[0]?.mailboxOpen).toHaveBeenCalledWith('INBOX', { readOnly: true });
    watcher.stop();
  });

  it('should call the handler when the mailbox grows, and not when it shrinks', async () => {
    const { clients, onNewMessages, watcher } = await startWatcher();

    clients[0]?.announce(3, 2);
    clients[0]?.announce(2, 3);

    expect(onNewMessages).toHaveBeenCalledOnce();
    watcher.stop();
  });

  it('should reconnect after a dropped connection, with a growing delay', async () => {
    const { clients, connect, watcher } = await startWatcher();

    clients[0]?.emit('error', new Error('read ECONNRESET'));
    clients[0]?.drop();
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY);
    expect(connect).toHaveBeenCalledTimes(2);

    // A successful reconnect resets the delay.
    clients[1]?.drop();
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY);
    expect(connect).toHaveBeenCalledTimes(3);

    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.lastCall?.[0]).toContain('read ECONNRESET');
    watcher.stop();
  });

  it('should back off while connecting keeps failing, and warn once', async () => {
    const { connect, watcher } = createWatcher(async () => {
      await noopAsync();
      throw new Error('getaddrinfo ENOTFOUND');
    });
    watcher.start();
    await flush();
    expect(connect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(INITIAL_DELAY);
    expect(connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY);
    expect(connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY);
    expect(connect).toHaveBeenCalledTimes(3);

    expect(warnSpy).toHaveBeenCalledOnce();
    watcher.stop();
  });

  it('should cap the reconnect delay', async () => {
    const MAX_DELAY = 5 * 60 * 1000;
    const { connect, watcher } = createWatcher(async () => {
      await noopAsync();
      throw new Error('offline');
    });
    watcher.start();
    await flush();
    await vi.advanceTimersByTimeAsync(MAX_DELAY * 4);
    const callsBefore = connect.mock.calls.length;

    await vi.advanceTimersByTimeAsync(MAX_DELAY);

    expect(connect.mock.calls.length).toBe(callsBefore + 1);
    watcher.stop();
  });

  it('should stop for good on a rejected login', async () => {
    const { connect, watcher } = createWatcher(async () => {
      await noopAsync();
      throw new EmailProviderAuthenticationError('The IMAP server rejected the login.');
    });
    watcher.start();
    await flush();

    await vi.advanceTimersByTimeAsync(INITIAL_DELAY * 10);

    expect(connect).toHaveBeenCalledOnce();
    expect(warnSpy).toHaveBeenCalledWith('Email to Vault: stopped watching the IMAP mailbox for new mail. The IMAP server rejected the login.');
  });

  it('should close the connection and reconnect when the mailbox cannot be opened', async () => {
    const { clients, connect, watcher } = createWatcher();
    let isFirst = true;
    connect.mockImplementation(async () => {
      await noopAsync();
      const client = new MockClient();
      if (isFirst) {
        isFirst = false;
        client.mailboxOpen.mockRejectedValueOnce('Mailbox does not exist');
      }
      clients.push(client);
      return client.asClient();
    });
    watcher.start();
    await flush();

    expect(clients[0]?.close).toHaveBeenCalledOnce();
    expect(warnSpy.mock.lastCall?.[0]).toContain('Mailbox does not exist');
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY);
    expect(connect).toHaveBeenCalledTimes(2);
    watcher.stop();
  });

  it('should close the connection and not reconnect on stop', async () => {
    const { clients, connect, onNewMessages, watcher } = await startWatcher();

    watcher.stop();
    clients[0]?.announce(3, 2);
    clients[0]?.emit('error', new Error('late'));
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY * 10);

    expect(clients[0]?.close).toHaveBeenCalledOnce();
    expect(connect).toHaveBeenCalledOnce();
    expect(onNewMessages).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('should cancel a pending reconnect on stop', async () => {
    const { clients, connect, watcher } = await startWatcher();
    clients[0]?.drop();

    watcher.stop();
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY * 10);

    expect(connect).toHaveBeenCalledOnce();
  });

  it('should close a connection that opens after stop', async () => {
    const { clients, watcher } = createWatcher();
    watcher.start();
    watcher.stop();
    await flush();

    expect(clients[0]?.close).toHaveBeenCalledOnce();
    expect(clients[0]?.mailboxOpen).not.toHaveBeenCalled();
  });

  it('should ignore a connect failure that arrives after stop', async () => {
    const { connect, watcher } = createWatcher(async () => {
      await noopAsync();
      throw new Error('offline');
    });
    watcher.start();
    watcher.stop();
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY * 10);

    expect(connect).toHaveBeenCalledOnce();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('should ignore a mailbox that opens or fails after stop', async () => {
    const { clients, connect, watcher } = createWatcher();
    let rejectOpen: (reason: unknown) => void = noop;
    let resolveOpen: () => void = noop;
    connect.mockImplementation(async () => {
      await noopAsync();
      const client = new MockClient();
      const isFirstClient = clients.length === 0;
      client.mailboxOpen.mockImplementationOnce(async () =>
        new Promise<void>((resolve, reject) => {
          if (isFirstClient) {
            rejectOpen = reject;
          } else {
            resolveOpen = resolve;
          }
        })
      );
      clients.push(client);
      return client.asClient();
    });

    watcher.start();
    await flush();
    watcher.stop();
    rejectOpen(new Error('late failure'));
    await flush();

    watcher.start();
    await flush();
    watcher.stop();
    resolveOpen();
    await flush();
    await vi.advanceTimersByTimeAsync(INITIAL_DELAY * 10);

    expect(connect).toHaveBeenCalledTimes(2);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('should report a non-Error failure as text', async () => {
    const { watcher } = createWatcher(async () => {
      await noopAsync();
      throw castTo<Error>('socket hang up');
    });
    watcher.start();
    await flush();

    expect(warnSpy.mock.lastCall?.[0]).toContain('(socket hang up)');
    watcher.stop();
  });
});

async function startWatcher(): Promise<CreateWatcherResult> {
  const result = createWatcher();
  result.watcher.start();
  await flush();
  return result;
}
