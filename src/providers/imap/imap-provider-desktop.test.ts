import type {
  CopyResponseObject,
  FetchMessageObject,
  ImapFlowOptions,
  MailboxLockObject,
  MailboxObject,
  MessageAddressObject,
  MessageStructureObject,
  StatusObject
} from 'imapflow';
import type { App } from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { ImapIdleWatcherConstructorParams } from './imap-idle-watcher.ts';
import type { ImapOAuthComponent } from './oauth/imap-oauth-component.ts';

import { EmailProviderAuthenticationError } from '../email-provider-authentication-error.ts';
import { ImapProviderDesktopComponent } from './imap-provider-desktop.ts';
import { ImapSignInMethod } from './imap-sign-in-method.ts';
import { getOAuthProviderConfig } from './oauth/oauth-provider-config.ts';

type MockMailbox = false | Pick<MailboxObject, 'exists'>;

vi.mock('obsidian', async (importOriginal) => {
  const original = await importOriginal<typeof import('obsidian')>();
  return {
    ...original,
    Notice: vi.fn()
  };
});

const mocks = vi.hoisted(() => ({
  mockClientDefaults: {
    connect: vi.fn(async () => noopAsync()),
    download: vi.fn(async () => {
      await noopAsync();
      return {
        content: {
          [Symbol.asyncIterator](): AsyncIterableIterator<Buffer> {
            let isDone = false;
            return {
              async next(): Promise<IteratorResult<Buffer>> {
                await noopAsync();
                if (!isDone) {
                  isDone = true;
                  return { done: false, value: Buffer.from('attachment-data') };
                }
                return { done: true, value: undefined };
              },
              [Symbol.asyncIterator](): AsyncIterableIterator<Buffer> {
                return this;
              }
            };
          }
        },
        meta: { contentType: 'application/octet-stream', expectedSize: 0 }
      };
    }),
    fetch: vi.fn((): AsyncIterableIterator<FetchMessageObject> => {
      return {
        async next(): Promise<IteratorResult<FetchMessageObject>> {
          await noopAsync();
          return { done: true, value: undefined };
        },
        [Symbol.asyncIterator](): AsyncIterableIterator<FetchMessageObject> {
          return this;
        }
      };
    }),
    fetchOne: vi.fn(async (): Promise<false | FetchMessageObject> => {
      await noopAsync();
      return false;
    }),
    getMailboxLock: vi.fn(async () => {
      await noopAsync();
      return { path: 'INBOX', release: vi.fn() } satisfies MailboxLockObject;
    }),
    logout: vi.fn(async () => noopAsync()),
    messageDelete: vi.fn(async () => {
      await noopAsync();
      return true;
    }),
    messageFlagsAdd: vi.fn(async () => {
      await noopAsync();
      return true;
    }),
    messageMove: vi.fn(async (): Promise<CopyResponseObject | false> => {
      await noopAsync();
      return { destination: 'Archive', path: 'INBOX' };
    }),
    status: vi.fn(async (): Promise<false | StatusObject> => {
      await noopAsync();
      return { messages: 3, path: 'INBOX' };
    })
  },
  mockGetMailbox: vi.fn((): MockMailbox => ({ exists: 1 })),
  mockLatestClient: null as null | Record<string, ReturnType<typeof vi.fn>>,
  mockLatestOptions: null as ImapFlowOptions | null,
  mockSimpleParser: vi.fn(),
  mockWatcherParams: null as ImapIdleWatcherConstructorParams | null,
  mockWatcherStart: vi.fn(),
  mockWatcherStop: vi.fn()
}));

vi.mock('imapflow', () => {
  class MockImapFlow {
    public connect: ReturnType<typeof vi.fn>;
    public download: ReturnType<typeof vi.fn>;
    public fetch: ReturnType<typeof vi.fn>;
    public fetchOne: ReturnType<typeof vi.fn>;
    public getMailboxLock: ReturnType<typeof vi.fn>;
    public logout: ReturnType<typeof vi.fn>;
    public mailbox: MockMailbox;
    public messageDelete: ReturnType<typeof vi.fn>;
    public messageFlagsAdd: ReturnType<typeof vi.fn>;
    public messageMove: ReturnType<typeof vi.fn>;
    public status: ReturnType<typeof vi.fn>;

    public constructor(options: ImapFlowOptions) {
      mocks.mockLatestOptions = options;
      this.connect = mocks.mockClientDefaults.connect;
      this.mailbox = mocks.mockGetMailbox();
      this.download = mocks.mockClientDefaults.download;
      this.fetch = mocks.mockClientDefaults.fetch;
      this.fetchOne = mocks.mockClientDefaults.fetchOne;
      this.getMailboxLock = mocks.mockClientDefaults.getMailboxLock;
      this.logout = mocks.mockClientDefaults.logout;
      this.messageDelete = mocks.mockClientDefaults.messageDelete;
      this.messageFlagsAdd = mocks.mockClientDefaults.messageFlagsAdd;
      this.messageMove = mocks.mockClientDefaults.messageMove;
      this.status = mocks.mockClientDefaults.status;
      mocks.mockLatestClient = castTo<Record<string, ReturnType<typeof vi.fn>>>(this);
    }
  }
  return { ImapFlow: MockImapFlow };
});

vi.mock('./imap-idle-watcher.ts', () => ({
  ImapIdleWatcher: class MockImapIdleWatcher {
    public start = mocks.mockWatcherStart;
    public stop = mocks.mockWatcherStop;

    public constructor(params: ImapIdleWatcherConstructorParams) {
      mocks.mockWatcherParams = params;
    }
  }
}));

vi.mock('mailparser', () => ({
  simpleParser: mocks.mockSimpleParser
}));

interface MockPluginSettingsComponentOverrides {
  readonly emailAddress?: string;
  readonly emailPasswordSecretKey?: string;
  readonly imapArchiveMailbox?: string;
  readonly imapHost?: string;
  readonly imapMailbox?: string;
  readonly imapPort?: number;
  readonly imapSignInMethod?: ImapSignInMethod;
  readonly imapTls?: boolean;
}

function createAsyncIterable<T>(items: T[]): AsyncIterableIterator<T> {
  let index = 0;
  return {
    async next(): Promise<IteratorResult<T>> {
      await noopAsync();
      if (index < items.length) {
        const item = items[index];
        index++;
        return { done: false, value: item as T };
      }
      return { done: true, value: undefined };
    },
    [Symbol.asyncIterator](): AsyncIterableIterator<T> {
      return this;
    }
  };
}

function createMockApp(password: null | string = 'test-password'): App {
  return strictProxy<App>({
    secretStorage: {
      getSecret: vi.fn(() => password),
      setSecret: vi.fn()
    }
  });
}

function createMockPluginSettingsComponent(overrides?: MockPluginSettingsComponentOverrides): PluginSettingsComponent {
  return strictProxy<PluginSettingsComponent>({
    settings: {
      emailAddress: overrides?.emailAddress ?? 'user@example.com',
      emailPasswordSecretKey: overrides?.emailPasswordSecretKey ?? 'test-key',
      imapArchiveMailbox: overrides?.imapArchiveMailbox ?? '',
      imapHost: overrides?.imapHost ?? 'imap.example.com',
      imapMailbox: overrides?.imapMailbox ?? 'INBOX',
      imapPort: overrides?.imapPort ?? 993,
      imapSignInMethod: overrides?.imapSignInMethod ?? ImapSignInMethod.Password,
      imapTls: overrides?.imapTls ?? true
    }
  });
}

function createProvider(
  app: App,
  pluginSettingsComponent: PluginSettingsComponent,
  imapOAuthComponent = strictProxy<ImapOAuthComponent>({})
): ImapProviderDesktopComponent {
  return new ImapProviderDesktopComponent({ app, imapOAuthComponent, pluginSettingsComponent });
}

function createSampleFetchMessage(overrides?: Partial<FetchMessageObject>): FetchMessageObject {
  return {
    bodyStructure: {
      childNodes: [
        { part: '1', type: 'text/plain' },
        { part: '2', type: 'text/html' }
      ],
      type: 'multipart/mixed'
    },
    envelope: {
      cc: [{ address: 'cc@example.com', name: 'CC' }],
      date: new Date('2026-01-15T10:00:00Z'),
      from: [{ address: 'sender@example.com', name: 'Sender' }],
      subject: 'Test Email',
      to: [{ address: 'recipient@example.com', name: 'Recipient' }]
    },
    seq: 1,
    uid: 42,
    ...overrides
  };
}

function createSampleFetchMessageWithAttachment(): FetchMessageObject {
  const bodyStructure: MessageStructureObject = {
    childNodes: [
      { part: '1', type: 'text/plain' },
      {
        disposition: 'attachment',
        dispositionParameters: { filename: 'test.pdf' },
        part: '2',
        type: 'application/pdf'
      }
    ],
    type: 'multipart/mixed'
  };
  return createSampleFetchMessage({ bodyStructure });
}

function createSampleFetchMessageWithoutBodyStructure(source?: Buffer): FetchMessageObject {
  const message = createSampleFetchMessage();
  delete message.bodyStructure;
  if (source) {
    message.source = source;
  }
  return message;
}

describe('ImapProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockLatestClient = null;
    mocks.mockGetMailbox.mockReturnValue({ exists: 1 });
    mocks.mockSimpleParser.mockResolvedValue({
      html: '<p>Hello</p>',
      text: 'Hello'
    });
    mocks.mockClientDefaults.getMailboxLock.mockResolvedValue(
      {
        path: 'INBOX',
        release: vi.fn()
      } satisfies MailboxLockObject
    );
    mocks.mockClientDefaults.fetch.mockReturnValue({
      async next(): Promise<IteratorResult<FetchMessageObject>> {
        await noopAsync();
        return { done: true, value: undefined };
      },
      [Symbol.asyncIterator](): AsyncIterableIterator<FetchMessageObject> {
        return this;
      }
    });
    mocks.mockClientDefaults.fetchOne.mockResolvedValue(false);
  });

  describe('watchNewMessages', () => {
    it('should start a watcher on the configured mailbox, connecting with the IDLE restart time', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent({ imapMailbox: 'Forwarded' }));
      const onNewMessages = vi.fn();

      provider.watchNewMessages(onNewMessages);
      const params = mocks.mockWatcherParams;
      const client = await params?.connect(1500);

      expect(mocks.mockWatcherStart).toHaveBeenCalledOnce();
      expect(params?.mailbox).toBe('Forwarded');
      expect(params?.onNewMessages).toBe(onNewMessages);
      expect(client).toBe(mocks.mockLatestClient);
      expect(mocks.mockLatestOptions).toMatchObject({ host: 'imap.example.com', maxIdleTime: 1500 });
      expect(mocks.mockClientDefaults.logout).not.toHaveBeenCalled();
    });

    it('should stop the watcher when the returned function is called', () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());

      const stop = provider.watchNewMessages(vi.fn());
      stop();

      expect(mocks.mockWatcherStop).toHaveBeenCalledOnce();
    });
  });

  describe('getMessages', () => {
    it('should return empty array when no messages', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());

      const result = await provider.getMessages();

      expect(result).toEqual([]);
    });

    it('should return empty array without fetching when the mailbox is empty', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockGetMailbox.mockReturnValue({ exists: 0 });
      mocks.mockClientDefaults.fetch.mockImplementation(() => {
        throw new Error('Command failed');
      });

      const result = await provider.getMessages();

      expect(result).toEqual([]);
      expect(mocks.mockLatestClient?.['fetch']).not.toHaveBeenCalled();
      expect(mocks.mockLatestClient?.['logout']).toHaveBeenCalled();
    });

    it('should still fetch when no mailbox state is reported', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockGetMailbox.mockReturnValue(false);

      await provider.getMessages();

      expect(mocks.mockLatestClient?.['fetch']).toHaveBeenCalled();
    });

    it('should return mapped message summaries', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage();

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        createdAt: '2026-01-15T10:00:00.000Z',
        from: { address: 'sender@example.com', name: 'Sender' },
        hasAttachments: false,
        id: '42',
        seen: false,
        subject: 'Test Email',
        to: [{ address: 'recipient@example.com', name: 'Recipient' }]
      });
    });

    it('should detect attachments in body structure', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessageWithAttachment();

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.hasAttachments).toBe(true);
    });

    it('should detect seen flag', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({ flags: new Set([String.raw`\Seen`]) });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.seen).toBe(true);
    });

    it('should handle message with missing envelope fields', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          from: [{ address: '', name: '' }]
        }
      });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]).toEqual({
        createdAt: '',
        from: { address: '', name: '' },
        hasAttachments: false,
        id: '42',
        seen: false,
        subject: '',
        to: []
      });
    });

    it('should convert a string envelope date to an ISO timestamp', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          date: 'Thu, 15 Jan 2026 10:00:00 +0000',
          from: [{ address: 'sender@example.com', name: 'Sender' }]
        }
      });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.createdAt).toBe('2026-01-15T10:00:00.000Z');
    });

    it('should fallback to the internal date when the envelope date cannot be parsed', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          date: 'Whenever it was sent',
          from: [{ address: 'sender@example.com', name: 'Sender' }]
        },
        internalDate: new Date('2026-01-15T11:30:00Z')
      });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.createdAt).toBe('2026-01-15T11:30:00.000Z');
    });

    it('should fallback to an internal date handed back as a string', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          from: [{ address: 'sender@example.com', name: 'Sender' }]
        },
        internalDate: 'Thu, 15 Jan 2026 11:30:00 +0000'
      });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.createdAt).toBe('2026-01-15T11:30:00.000Z');
    });

    it('should prefer the envelope date over the internal date', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({ internalDate: new Date('2026-01-15T11:30:00Z') });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.createdAt).toBe('2026-01-15T10:00:00.000Z');
    });

    it('should fallback to an empty createdAt when neither date can be read', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          date: 'Whenever it was sent',
          from: [{ address: 'sender@example.com', name: 'Sender' }]
        },
        internalDate: 'Whenever it arrived'
      });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.createdAt).toBe('');
    });

    it('should request the internal date so the fallback has something to fall back to', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());

      await provider.getMessages();

      expect(mocks.mockLatestClient?.['fetch']).toHaveBeenCalledWith('1:*', {
        bodyStructure: true,
        envelope: true,
        flags: true,
        internalDate: true,
        uid: true
      });
    });

    it('should fallback to an empty createdAt for an invalid Date instead of throwing', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          date: new Date('Whenever it was sent'),
          from: [{ address: 'sender@example.com', name: 'Sender' }]
        }
      });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.createdAt).toBe('');
    });

    it('should fallback to empty strings when address fields are undefined', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          from: [castTo<MessageAddressObject>({})],
          to: [castTo<MessageAddressObject>({})]
        }
      });

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.from).toEqual({ address: '', name: '' });
      expect(result[0]?.to).toEqual([{ address: '', name: '' }]);
    });

    it('should handle messages without bodyStructure', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessageWithoutBodyStructure();

      mocks.mockClientDefaults.fetch.mockReturnValue(createAsyncIterable([message]));

      const result = await provider.getMessages();

      expect(result[0]?.hasAttachments).toBe(false);
    });

    it('should release lock even on error', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const releaseFunction = vi.fn();
      mocks.mockClientDefaults.getMailboxLock.mockResolvedValue({ path: 'INBOX', release: releaseFunction });
      mocks.mockClientDefaults.fetch.mockImplementation(() => {
        throw new Error('Fetch failed');
      });

      await expect(provider.getMessages()).rejects.toThrow('Fetch failed');

      expect(releaseFunction).toHaveBeenCalledOnce();
    });

    it('should logout even on error', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.getMailboxLock.mockRejectedValue(new Error('Lock failed'));

      await expect(provider.getMessages()).rejects.toThrow('Lock failed');

      expect(mocks.mockLatestClient?.['logout']).toHaveBeenCalledOnce();
    });
  });

  describe('getMessage', () => {
    it('should fetch and parse a full message', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({ source: Buffer.from('raw email') });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result).toEqual({
        attachments: [],
        cc: [{ address: 'cc@example.com', name: 'CC' }],
        createdAt: '2026-01-15T10:00:00.000Z',
        from: { address: 'sender@example.com', name: 'Sender' },
        hasAttachments: false,
        html: ['<p>Hello</p>'],
        id: '42',
        seen: false,
        subject: 'Test Email',
        text: 'Hello',
        to: [{ address: 'recipient@example.com', name: 'Recipient' }]
      });
    });

    it('should throw when message not found', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(false);

      await expect(provider.getMessage('999')).rejects.toThrow('Message 999 not found');
    });

    it('should collect attachments from body structure', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessageWithAttachment();
      message.source = Buffer.from('raw');
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.attachments).toEqual([{
        contentType: 'application/pdf',
        filename: 'test.pdf',
        id: '2'
      }]);
      expect(result.hasAttachments).toBe(true);
    });

    it('should handle message without bodyStructure', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessageWithoutBodyStructure(Buffer.from('raw'));
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.attachments).toEqual([]);
    });

    it('should use parameters name as filename fallback', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const bodyStructure: MessageStructureObject = {
        childNodes: [
          {
            disposition: 'attachment',
            parameters: { name: 'fallback.txt' },
            part: '1',
            type: 'text/plain'
          }
        ],
        type: 'multipart/mixed'
      };
      const message = createSampleFetchMessage({ bodyStructure, source: Buffer.from('raw') });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.attachments[0]?.filename).toBe('fallback.txt');
    });

    it('should use default attachment filename when no name provided', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const bodyStructure: MessageStructureObject = {
        childNodes: [
          {
            disposition: 'attachment',
            part: '1',
            type: 'application/octet-stream'
          }
        ],
        type: 'multipart/mixed'
      };
      const message = createSampleFetchMessage({ bodyStructure, source: Buffer.from('raw') });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.attachments[0]?.filename).toBe('attachment');
    });

    it('should handle message with missing source and envelope fields', async () => {
      mocks.mockSimpleParser.mockResolvedValue({ html: false, text: undefined });
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          from: [{ address: '', name: '' }]
        }
      });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.createdAt).toBe('');
      expect(result.from).toEqual({ address: '', name: '' });
      expect(result.seen).toBe(false);
      expect(result.subject).toBe('');
      expect(result.text).toBe('');
      expect(result.html).toEqual([]);
      expect(mocks.mockSimpleParser).toHaveBeenCalledWith(Buffer.alloc(0));
    });

    it('should convert a string envelope date to an ISO timestamp', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          date: 'Thu, 15 Jan 2026 10:00:00 +0000',
          from: [{ address: 'sender@example.com', name: 'Sender' }]
        },
        source: Buffer.from('raw')
      });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.createdAt).toBe('2026-01-15T10:00:00.000Z');
    });

    it('should fallback to the internal date when the envelope date cannot be parsed', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          date: 'Whenever it was sent',
          from: [{ address: 'sender@example.com', name: 'Sender' }]
        },
        internalDate: new Date('2026-01-15T11:30:00Z'),
        source: Buffer.from('raw')
      });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.createdAt).toBe('2026-01-15T11:30:00.000Z');
    });

    it('should fallback to an empty createdAt when neither date can be read', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({
        envelope: {
          date: 'Whenever it was sent',
          from: [{ address: 'sender@example.com', name: 'Sender' }]
        },
        source: Buffer.from('raw')
      });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.createdAt).toBe('');
    });

    it('should request the internal date so the fallback has something to fall back to', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({ source: Buffer.from('raw') });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      await provider.getMessage('42');

      expect(mocks.mockLatestClient?.['fetchOne']).toHaveBeenCalledWith(
        '42',
        {
          bodyStructure: true,
          envelope: true,
          flags: true,
          internalDate: true,
          source: true
        },
        { uid: true }
      );
    });

    it('should handle empty html in parsed result', async () => {
      mocks.mockSimpleParser.mockResolvedValue({ html: false, text: 'Plain text' });
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      const message = createSampleFetchMessage({ source: Buffer.from('raw') });
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(message);

      const result = await provider.getMessage('42');

      expect(result.html).toEqual([]);
      expect(result.text).toBe('Plain text');
    });
  });

  describe('downloadAttachment', () => {
    it('should download attachment content', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());

      const result = await provider.downloadAttachment({ attachmentId: '2', messageId: '42' });

      expect(mocks.mockLatestClient?.['download']).toHaveBeenCalledWith('42', '2', { uid: true });
      expect(new Uint8Array(result)).toEqual(new Uint8Array(Buffer.from('attachment-data')));
    });

    it('should throw when attachment not found', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      // What imapflow's `download()` resolves with for a missing message or part: no `content`.
      mocks.mockClientDefaults.download.mockResolvedValueOnce(castTo<Awaited<ReturnType<typeof mocks.mockClientDefaults.download>>>({}));

      await expect(provider.downloadAttachment({ attachmentId: '9', messageId: '42' })).rejects.toThrow('Attachment 9 of message 42 not found');
    });
  });

  describe('downloadMessageSource', () => {
    it('should return the full message source', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(createSampleFetchMessage({ source: Buffer.from('From: a@b.com\r\n\r\nbody') }));

      const result = await provider.downloadMessageSource('42');

      expect(mocks.mockLatestClient?.['fetchOne']).toHaveBeenCalledWith('42', { source: true }, { uid: true });
      expect(new TextDecoder().decode(result)).toBe('From: a@b.com\r\n\r\nbody');
    });

    it('should throw when the message is not found', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(false);

      await expect(provider.downloadMessageSource('42')).rejects.toThrow('Message 42 not found');
    });

    it('should throw when the server returns no source', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.fetchOne.mockResolvedValue(createSampleFetchMessage());

      await expect(provider.downloadMessageSource('42')).rejects.toThrow('Message 42 not found');
    });
  });

  describe('markMessageAsSeen', () => {
    it(String.raw`should add \Seen flag`, async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());

      await provider.markMessageAsSeen('42');

      expect(mocks.mockLatestClient?.['messageFlagsAdd']).toHaveBeenCalledWith('42', [String.raw`\Seen`], { uid: true });
    });
  });

  describe('archiveMessage', () => {
    it('should move the message by UID from the mailbox to the archive mailbox', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent({ imapArchiveMailbox: 'Archive' }));

      await provider.archiveMessage('42');

      expect(mocks.mockLatestClient?.['getMailboxLock']).toHaveBeenCalledWith('INBOX');
      expect(mocks.mockLatestClient?.['messageMove']).toHaveBeenCalledWith('42', 'Archive', { uid: true });
      expect(mocks.mockLatestClient?.['messageFlagsAdd']).not.toHaveBeenCalled();
    });

    it('should name the setting when the server will not move the message', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent({ imapArchiveMailbox: 'Nope' }));
      mocks.mockClientDefaults.messageMove.mockResolvedValueOnce(false);

      await expect(provider.archiveMessage('42')).rejects.toThrow(
        'The IMAP server would not move the email to the mailbox "Nope". Check that the "Archive mailbox" setting names a folder that exists.'
      );
    });
  });

  describe('deleteMessage', () => {
    it('should delete message by UID', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());

      await provider.deleteMessage('42');

      expect(mocks.mockLatestClient?.['messageDelete']).toHaveBeenCalledWith('42', { uid: true });
    });
  });

  describe('testConnection', () => {
    it('should ask STATUS of the configured mailbox and log out', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent({ imapMailbox: 'Archive' }));

      await provider.testConnection();

      expect(mocks.mockLatestClient?.['status']).toHaveBeenCalledWith('Archive', { messages: true });
      expect(mocks.mockLatestClient?.['logout']).toHaveBeenCalledOnce();
      expect(mocks.mockLatestClient?.['fetch']).not.toHaveBeenCalled();
    });

    it('should name a mailbox the server does not have', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent({ imapMailbox: 'Nope' }));
      mocks.mockClientDefaults.status.mockRejectedValueOnce(Object.assign(new Error('Mailbox doesn\'t exist: Nope'), { code: 'NotFound' }));

      await expect(provider.testConnection()).rejects.toThrow('The IMAP server has no mailbox named "Nope". Check the "Mailbox" setting.');
    });

    it('should also ask STATUS of the archive mailbox when one is set', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent({ imapArchiveMailbox: 'Archive' }));

      await provider.testConnection();

      expect(mocks.mockLatestClient?.['status']).toHaveBeenCalledWith('INBOX', { messages: true });
      expect(mocks.mockLatestClient?.['status']).toHaveBeenCalledWith('Archive', { messages: true });
    });

    it('should name the archive mailbox setting when the server has no such mailbox', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent({ imapArchiveMailbox: 'Nope' }));
      mocks.mockClientDefaults.status
        .mockResolvedValueOnce({ messages: 3, path: 'INBOX' })
        .mockRejectedValueOnce(Object.assign(new Error('Mailbox doesn\'t exist: Nope'), { code: 'NotFound' }));

      await expect(provider.testConnection()).rejects.toThrow('The IMAP server has no mailbox named "Nope". Check the "Archive mailbox" setting.');
    });

    it('should rethrow any other STATUS error', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.status.mockRejectedValueOnce(new Error('Connection not available'));

      await expect(provider.testConnection()).rejects.toThrow('Connection not available');
    });

    it('should fail when the server will not report on the mailbox', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.status.mockResolvedValueOnce(false);

      await expect(provider.testConnection()).rejects.toThrow('The IMAP server accepted the login but would not report on the mailbox "INBOX".');
    });
  });

  describe('withConnection', () => {
    it('should throw an authentication error when credentials are missing', async () => {
      const provider = createProvider(createMockApp(null), createMockPluginSettingsComponent());

      const promise = provider.getMessages();
      await expect(promise).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow('Email address or password not configured');
    });

    it('should say which server rejected the login, quoting its text', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(
        Object.assign(new Error('Command failed'), { authenticationFailed: true, responseText: ' Invalid credentials (Failure) ' })
      );

      const promise = provider.testConnection();
      await expect(promise).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow(
        'The IMAP server imap.example.com rejected the login for user@example.com: "Invalid credentials (Failure)". Check the email address and password in the plugin settings.'
      );
    });

    it('should quote a string response when there is no response text', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(
        Object.assign(new Error('Authentication failed'), { authenticationFailed: true, response: 'AUTHENTICATE failed' })
      );

      await expect(provider.getMessages()).rejects.toThrow('rejected the login for user@example.com: "AUTHENTICATE failed".');
    });

    it('should leave the quote out when the server said nothing readable', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(Object.assign(new Error('Authentication failed'), { authenticationFailed: true, response: {} }));

      await expect(provider.getMessages()).rejects.toThrow('rejected the login for user@example.com. Check the email address');
    });

    it('should rethrow a connect error that is not a rejected login', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent());
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }));

      await expect(provider.getMessages()).rejects.toThrow('getaddrinfo ENOTFOUND');
    });

    it('should throw when email address is empty', async () => {
      const provider = createProvider(createMockApp(), createMockPluginSettingsComponent({ emailAddress: '' }));

      await expect(provider.getMessages()).rejects.toThrow('Email address or password not configured');
    });
  });

  describe('OAuth sign-in', () => {
    const REFUSAL = { authenticationFailed: true, response: 'AUTHENTICATE failed' };
    const mockGetCredentials = vi.fn<ImapOAuthComponent['getCredentials']>();
    const mockGetConfig = vi.fn<ImapOAuthComponent['getConfig']>(() => getOAuthProviderConfig(ImapSignInMethod.Microsoft));

    function createOAuthProvider(): ImapProviderDesktopComponent {
      return createProvider(
        createMockApp(null),
        createMockPluginSettingsComponent({ imapSignInMethod: ImapSignInMethod.Microsoft }),
        strictProxy<ImapOAuthComponent>({ getConfig: mockGetConfig, getCredentials: mockGetCredentials })
      );
    }

    beforeEach(() => {
      mockGetCredentials.mockReset();
      mockGetCredentials.mockResolvedValueOnce({ accessToken: 'token-1', email: 'user@outlook.com' });
      mockGetCredentials.mockResolvedValueOnce({ accessToken: 'token-2', email: 'user@outlook.com' });
    });

    it('should log in with the access token and no password', async () => {
      await createOAuthProvider().testConnection();

      expect(mocks.mockLatestOptions).toMatchObject({ auth: { accessToken: 'token-1', user: 'user@outlook.com' } });
      expect(mocks.mockLatestOptions?.auth).not.toHaveProperty('pass');
    });

    it('should get a new token and retry once when the server refuses the first', async () => {
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(Object.assign(new Error('no'), REFUSAL));

      await createOAuthProvider().testConnection();

      expect(mockGetCredentials).toHaveBeenLastCalledWith('token-1');
      expect(mocks.mockLatestOptions).toMatchObject({ auth: { accessToken: 'token-2' } });
    });

    it('should say what to check when the server refuses the new token too', async () => {
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(Object.assign(new Error('no'), REFUSAL));
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(Object.assign(new Error('no'), REFUSAL));

      const promise = createOAuthProvider().testConnection();

      await expect(promise).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow('rejected the sign-in for user@outlook.com: "AUTHENTICATE failed". Check that IMAP is turned on');
      expect(mockGetCredentials).toHaveBeenCalledTimes(2);
    });

    it('should leave the hint out when the method changed meanwhile', async () => {
      mockGetConfig.mockReturnValueOnce(null);
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(Object.assign(new Error('no'), REFUSAL));
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(Object.assign(new Error('no'), REFUSAL));

      await expect(createOAuthProvider().testConnection()).rejects.toThrow('rejected the sign-in');
    });

    it('should rethrow a connection error, on the first try or the second', async () => {
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(new Error('first'));
      await expect(createOAuthProvider().testConnection()).rejects.toThrow('first');

      mocks.mockClientDefaults.connect.mockRejectedValueOnce(Object.assign(new Error('no'), REFUSAL));
      mocks.mockClientDefaults.connect.mockRejectedValueOnce(new Error('second'));
      mockGetCredentials.mockResolvedValueOnce({ accessToken: 'token-3', email: 'user@outlook.com' });
      await expect(createOAuthProvider().testConnection()).rejects.toThrow('second');
    });
  });
});
