import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { ReadonlyPluginSettingsState } from '@mnaoumov/obsidian-lib/components/plugin-settings-component';
import type { AsyncEventRef } from '@mnaoumov/typescript-lib/async-events';
import type { App } from 'obsidian';
import type { Promisable } from 'type-fest';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { Platform } from 'obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { PluginSettings } from '../../plugin-settings.ts';
import type {
  EmailMessageFull,
  EmailMessageSummary
} from '../email-provider-types.ts';
import type { EmailProvider } from '../email-provider.ts';
import type { ImapOAuthComponent } from './oauth/imap-oauth-component.ts';

import { ImapProviderComponent } from './imap-provider.ts';
import { ImapSignInMethod } from './imap-sign-in-method.ts';

const mocks = vi.hoisted(() => ({
  mockDesktopProvider: {
    archiveMessage: vi.fn(async () => noopAsync()),
    deleteMessage: vi.fn(async () => noopAsync()),
    downloadAttachment: vi.fn(async () => {
      await noopAsync();
      return new ArrayBuffer(0);
    }),
    downloadMessageSource: vi.fn(async () => {
      await noopAsync();
      return new ArrayBuffer(0);
    }),
    getMessage: vi.fn(async (): Promise<EmailMessageFull> => {
      await noopAsync();
      return {
        attachments: [],
        cc: [],
        createdAt: '',
        from: { address: '', name: '' },
        hasAttachments: false,
        html: [],
        id: '1',
        seen: false,
        subject: 'Desktop Message',
        text: '',
        to: []
      };
    }),
    getMessages: vi.fn(async (): Promise<EmailMessageSummary[]> => {
      await noopAsync();
      return [];
    }),
    markMessageAsSeen: vi.fn(async () => noopAsync()),
    testConnection: vi.fn(async () => noopAsync()),
    watchNewMessages: vi.fn((_onNewMessages: () => void): () => void => mocks.mockStopWatch)
  } satisfies EmailProvider,
  mockGetSignedInEmail: vi.fn((): null | string => null),
  mockMobileProvider: {
    archiveMessage: vi.fn(async () => noopAsync()),
    deleteMessage: vi.fn(async () => noopAsync()),
    downloadAttachment: vi.fn(async () => {
      await noopAsync();
      return new ArrayBuffer(0);
    }),
    downloadMessageSource: vi.fn(async () => {
      await noopAsync();
      return new ArrayBuffer(0);
    }),
    getMessage: vi.fn(async (): Promise<EmailMessageFull> => {
      await noopAsync();
      return {
        attachments: [],
        cc: [],
        createdAt: '',
        from: { address: '', name: '' },
        hasAttachments: false,
        html: [],
        id: '1',
        seen: false,
        subject: 'Mobile Message',
        text: '',
        to: []
      };
    }),
    getMessages: vi.fn(async (): Promise<EmailMessageSummary[]> => {
      await noopAsync();
      return [];
    }),
    markMessageAsSeen: vi.fn(async () => noopAsync()),
    testConnection: vi.fn(async () => noopAsync()),
    watchNewMessages: vi.fn((_onNewMessages: () => void): () => void => mocks.mockStopWatch)
  } satisfies EmailProvider,
  mockOnSessionChanged: vi.fn((_handler: () => void): () => void => vi.fn()),
  mockStopWatch: vi.fn()
}));

vi.mock('./imap-provider-desktop.ts', () => {
  return {
    ImapProviderDesktopComponent: class MockImapProviderDesktopComponent {
      public archiveMessage = mocks.mockDesktopProvider.archiveMessage;
      public deleteMessage = mocks.mockDesktopProvider.deleteMessage;
      public downloadAttachment = mocks.mockDesktopProvider.downloadAttachment;
      public downloadMessageSource = mocks.mockDesktopProvider.downloadMessageSource;
      public getMessage = mocks.mockDesktopProvider.getMessage;
      public getMessages = mocks.mockDesktopProvider.getMessages;
      public markMessageAsSeen = mocks.mockDesktopProvider.markMessageAsSeen;
      public testConnection = mocks.mockDesktopProvider.testConnection;
      public watchNewMessages = mocks.mockDesktopProvider.watchNewMessages;
    }
  };
});

vi.mock('./imap-provider-mobile.ts', () => {
  return {
    ImapProviderMobileComponent: class MockImapProviderMobileComponent {
      public archiveMessage = mocks.mockMobileProvider.archiveMessage;
      public deleteMessage = mocks.mockMobileProvider.deleteMessage;
      public downloadAttachment = mocks.mockMobileProvider.downloadAttachment;
      public downloadMessageSource = mocks.mockMobileProvider.downloadMessageSource;
      public getMessage = mocks.mockMobileProvider.getMessage;
      public getMessages = mocks.mockMobileProvider.getMessages;
      public markMessageAsSeen = mocks.mockMobileProvider.markMessageAsSeen;
      public testConnection = mocks.mockMobileProvider.testConnection;
      public watchNewMessages = mocks.mockMobileProvider.watchNewMessages;
    }
  };
});

interface MockSettingsResult {
  readonly pluginSettingsComponent: PluginSettingsComponent;
  readonly settings: PluginSettings;
  readonly triggerSaveSettings: (changes: Partial<PluginSettings>) => Promise<void>;
}

function createMockApp(): App {
  return strictProxy<App>({});
}

function createMockImapOAuthComponent(): ImapOAuthComponent {
  return strictProxy<ImapOAuthComponent>({
    getSignedInEmail: mocks.mockGetSignedInEmail,
    onSessionChanged: mocks.mockOnSessionChanged
  });
}

function createMockPluginSettingsComponent(): PluginSettingsComponent {
  return createMockSettings().pluginSettingsComponent;
}

function createMockSettings(overrides: Partial<PluginSettings> = {}): MockSettingsResult {
  type SaveSettingsCallback = (
    newState: ReadonlyPluginSettingsState<PluginSettings>,
    oldState: ReadonlyPluginSettingsState<PluginSettings>
  ) => Promisable<void>;
  let saveSettingsCallback: null | SaveSettingsCallback = null;
  const values: Partial<PluginSettings> = {
    emailAddress: 'user@example.com',
    imapSignInMethod: ImapSignInMethod.Password,
    shouldWatchImapMailbox: true,
    ...overrides
  };
  const settings = castTo<PluginSettings>(values);
  const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({
    on: vi.fn((_name: string, callback: (...$arguments: unknown[]) => unknown) => {
      saveSettingsCallback = castTo<SaveSettingsCallback>(callback);
      return strictProxy<AsyncEventRef>({ asyncEventSource: { offref: vi.fn() }, callback: vi.fn() });
    }) as PluginSettingsComponent['on'],
    settings
  });
  return {
    pluginSettingsComponent,
    settings,
    async triggerSaveSettings(changes: Partial<PluginSettings>): Promise<void> {
      const oldState = castTo<ReadonlyPluginSettingsState<PluginSettings>>({ effectiveValues: { ...values } });
      Object.assign(settings, changes);
      const newState = castTo<ReadonlyPluginSettingsState<PluginSettings>>({ effectiveValues: { ...values } });
      await saveSettingsCallback?.(newState, oldState);
    }
  };
}

describe('ImapProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(Platform, 'isDesktop', { value: true, writable: true });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'isDesktop', { value: true, writable: true });
  });

  describe('onload', () => {
    it('should create desktop provider when on desktop', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });

      await provider.loadWithPromises();
      const result = await provider.getMessages();

      expect(result).toEqual([]);
      expect(mocks.mockDesktopProvider.getMessages).toHaveBeenCalledOnce();
    });

    it('should create mobile provider when on mobile', async () => {
      Object.defineProperty(Platform, 'isDesktop', { value: false, writable: true });

      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });

      await provider.loadWithPromises();
      const result = await provider.getMessages();

      expect(result).toEqual([]);
      expect(mocks.mockMobileProvider.getMessages).toHaveBeenCalledOnce();
    });
  });

  describe('delegation', () => {
    it('should delegate getMessages to platform provider', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });
      await provider.loadWithPromises();

      await provider.getMessages();

      expect(mocks.mockDesktopProvider.getMessages).toHaveBeenCalledOnce();
    });

    it('should delegate getMessage to platform provider', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });
      await provider.loadWithPromises();

      await provider.getMessage('42');

      expect(mocks.mockDesktopProvider.getMessage).toHaveBeenCalledWith('42');
    });

    it('should delegate downloadAttachment to platform provider', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });
      await provider.loadWithPromises();

      await provider.downloadAttachment({ attachmentId: '2', messageId: '42' });

      expect(mocks.mockDesktopProvider.downloadAttachment).toHaveBeenCalledWith({ attachmentId: '2', messageId: '42' });
    });

    it('should delegate downloadMessageSource to platform provider', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });
      await provider.loadWithPromises();

      await provider.downloadMessageSource('42');

      expect(mocks.mockDesktopProvider.downloadMessageSource).toHaveBeenCalledWith('42');
    });

    it('should delegate markMessageAsSeen to platform provider', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });
      await provider.loadWithPromises();

      await provider.markMessageAsSeen('42');

      expect(mocks.mockDesktopProvider.markMessageAsSeen).toHaveBeenCalledWith('42');
    });

    it('should delegate testConnection to platform provider', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });
      await provider.loadWithPromises();

      await provider.testConnection();

      expect(mocks.mockDesktopProvider.testConnection).toHaveBeenCalledOnce();
    });

    it('should delegate archiveMessage to platform provider', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });
      await provider.loadWithPromises();

      await provider.archiveMessage('42');

      expect(mocks.mockDesktopProvider.archiveMessage).toHaveBeenCalledWith('42');
    });

    it('should delegate deleteMessage to platform provider', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });
      await provider.loadWithPromises();

      await provider.deleteMessage('42');

      expect(mocks.mockDesktopProvider.deleteMessage).toHaveBeenCalledWith('42');
    });
  });

  describe('watchNewMessages', () => {
    interface LoadedProvider extends MockSettingsResult {
      readonly provider: ImapProviderComponent;
    }

    async function createLoadedProvider(overrides: Partial<PluginSettings> = {}): Promise<LoadedProvider> {
      const mockSettings = createMockSettings(overrides);
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: mockSettings.pluginSettingsComponent
      });
      await provider.loadWithPromises();
      return { ...mockSettings, provider };
    }

    it('should start watching once a handler subscribes, and pass each announcement to every handler', async () => {
      const { provider } = await createLoadedProvider();
      const firstHandler = vi.fn();
      const secondHandler = vi.fn();

      provider.watchNewMessages(firstHandler);
      provider.watchNewMessages(secondHandler);
      const platformHandler = mocks.mockDesktopProvider.watchNewMessages.mock.lastCall?.[0];
      platformHandler?.();

      expect(firstHandler).toHaveBeenCalledOnce();
      expect(secondHandler).toHaveBeenCalledOnce();
    });

    it('should not watch before any handler subscribes', async () => {
      await createLoadedProvider();

      expect(mocks.mockDesktopProvider.watchNewMessages).not.toHaveBeenCalled();
    });

    it('should start a watch for a handler that subscribed before the platform provider loaded', async () => {
      const mockSettings = createMockSettings();
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: mockSettings.pluginSettingsComponent
      });

      provider.watchNewMessages(vi.fn());
      expect(mocks.mockDesktopProvider.watchNewMessages).not.toHaveBeenCalled();
      await provider.loadWithPromises();

      expect(mocks.mockDesktopProvider.watchNewMessages).toHaveBeenCalledOnce();
    });

    it('should not watch when "Watch for new mail" is off', async () => {
      const { provider } = await createLoadedProvider({ shouldWatchImapMailbox: false });

      provider.watchNewMessages(vi.fn());

      expect(mocks.mockDesktopProvider.watchNewMessages).not.toHaveBeenCalled();
    });

    it('should not watch when no email address is configured', async () => {
      const { provider } = await createLoadedProvider({ emailAddress: '' });

      provider.watchNewMessages(vi.fn());

      expect(mocks.mockDesktopProvider.watchNewMessages).not.toHaveBeenCalled();
    });

    it('should watch with OAuth only while signed in, and start again when the session changes', async () => {
      const { provider } = await createLoadedProvider({ imapSignInMethod: ImapSignInMethod.Google });
      provider.watchNewMessages(vi.fn());
      expect(mocks.mockDesktopProvider.watchNewMessages).not.toHaveBeenCalled();

      mocks.mockGetSignedInEmail.mockReturnValueOnce('user@gmail.com');
      mocks.mockOnSessionChanged.mock.lastCall?.[0]();

      expect(mocks.mockDesktopProvider.watchNewMessages).toHaveBeenCalledOnce();
    });

    it('should reopen the watch when a connection setting changes', async () => {
      const { provider, triggerSaveSettings } = await createLoadedProvider();
      provider.watchNewMessages(vi.fn());

      await triggerSaveSettings({ imapMailbox: 'Forwarded' });

      expect(mocks.mockStopWatch).toHaveBeenCalledOnce();
      expect(mocks.mockDesktopProvider.watchNewMessages).toHaveBeenCalledTimes(2);
    });

    it('should leave the watch alone when an unrelated setting changes', async () => {
      const { provider, triggerSaveSettings } = await createLoadedProvider();
      provider.watchNewMessages(vi.fn());

      await triggerSaveSettings({ emailCheckIntervalInMinutes: 5 });

      expect(mocks.mockStopWatch).not.toHaveBeenCalled();
      expect(mocks.mockDesktopProvider.watchNewMessages).toHaveBeenCalledOnce();
    });

    it('should stop the watch when the last handler unsubscribes', async () => {
      const { provider } = await createLoadedProvider();
      const stop = provider.watchNewMessages(vi.fn());

      stop();

      expect(mocks.mockStopWatch).toHaveBeenCalledOnce();
      expect(mocks.mockDesktopProvider.watchNewMessages).toHaveBeenCalledOnce();
    });

    it('should stop the watch on unload', async () => {
      const { provider } = await createLoadedProvider();
      provider.watchNewMessages(vi.fn());

      provider.unload();

      expect(mocks.mockStopWatch).toHaveBeenCalledOnce();
    });
  });

  describe('before onload', () => {
    it('should throw when accessing platform provider before onload', async () => {
      const provider = new ImapProviderComponent({
        app: createMockApp(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: createMockPluginSettingsComponent()
      });

      await expect(provider.getMessages()).rejects.toThrow();
    });
  });
});
