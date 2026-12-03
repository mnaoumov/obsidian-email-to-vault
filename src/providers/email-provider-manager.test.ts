import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { ReadonlyPluginSettingsState } from '@mnaoumov/obsidian-lib/components/plugin-settings-component';
import type { AsyncEventRef } from '@mnaoumov/typescript-lib/async-events';
import type { App } from 'obsidian';
import type { Promisable } from 'type-fest';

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

import type { PluginSettingsComponent } from '../plugin-settings-component.ts';
import type { PluginSettings } from '../plugin-settings.ts';
import type { EmailMessageFull } from './email-provider-types.ts';
import type { ImapOAuthComponent } from './imap/oauth/imap-oauth-component.ts';
import type { MailTmDomainManager } from './mail-tm/mail-tm-domain-manager.ts';

import { EmailProviderManagerComponent } from './email-provider-manager.ts';
import { EmailProviderType } from './email-provider-type.ts';

interface ObsidianComponentModule {
  readonly Component: new () => object;
}

const mocks = vi.hoisted(() => ({
  mockMailTmProviderInstance: null as null | Record<string, ReturnType<typeof vi.fn>>,
  mockStopWatch: vi.fn(),
  mockWatchNewMessages: vi.fn((_onNewMessages: () => void): () => void => mocks.mockStopWatch)
}));

vi.mock('./mail-tm/mail-tm-provider.ts', async () => {
  const { Component } = await vi.importActual<ObsidianComponentModule>('obsidian');
  class MockMailTmProviderComponent extends Component {
    public archiveMessage = vi.fn(async () => noopAsync());
    public deleteMessage = vi.fn(async () => noopAsync());

    public downloadAttachment = vi.fn(async () => {
      await noopAsync();
      return new ArrayBuffer(0);
    });

    public downloadMessageSource = vi.fn(async () => {
      await noopAsync();
      return new ArrayBuffer(0);
    });

    public getMessage = vi.fn(async () => {
      await noopAsync();
      return {} as EmailMessageFull;
    });

    public getMessages = vi.fn(async () => {
      await noopAsync();
      return [];
    });

    public markMessageAsSeen = vi.fn(async () => noopAsync());
    public testConnection = vi.fn(async () => noopAsync());
    public watchNewMessages = mocks.mockWatchNewMessages;

    public constructor() {
      super();
      mocks.mockMailTmProviderInstance = castTo<Record<string, ReturnType<typeof vi.fn>>>(this);
    }
  }
  return { MailTmProviderComponent: MockMailTmProviderComponent };
});

vi.mock('./imap/imap-provider.ts', async () => {
  const { Component } = await vi.importActual<ObsidianComponentModule>('obsidian');
  class MockImapProviderComponent extends Component {
    public readonly isImap = true;
    public watchNewMessages = mocks.mockWatchNewMessages;
  }
  return { ImapProviderComponent: MockImapProviderComponent };
});

interface CreateMockPluginSettingsComponentResult {
  readonly pluginSettingsComponent: PluginSettingsComponent;
  readonly triggerSaveSettings: (newState: ReadonlyPluginSettingsState<PluginSettings>, oldState: ReadonlyPluginSettingsState<PluginSettings>) => Promise<void>;
}

function createMockApp(): App {
  return strictProxy<App>({});
}

function createMockMailTmDomainManager(): MailTmDomainManager {
  return strictProxy<MailTmDomainManager>({});
}

function createMockPluginSettingsComponent(providerType: EmailProviderType = EmailProviderType.MailTm): CreateMockPluginSettingsComponentResult {
  type SaveSettingsCallback = (
    newState: ReadonlyPluginSettingsState<PluginSettings>,
    oldState: ReadonlyPluginSettingsState<PluginSettings>,
    context: unknown
  ) => Promisable<void>;
  let saveSettingsCallback: null | SaveSettingsCallback = null;

  const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({
    on: vi.fn((_name: string, callback: (...$arguments: unknown[]) => unknown) => {
      saveSettingsCallback = castTo<SaveSettingsCallback>(callback);
      return strictProxy<AsyncEventRef>({
        asyncEventSource: {},
        callback: vi.fn()
      });
    }) as PluginSettingsComponent['on'],
    settings: {
      emailProviderType: providerType
    }
  });

  return {
    pluginSettingsComponent,
    async triggerSaveSettings(newState: ReadonlyPluginSettingsState<PluginSettings>, oldState: ReadonlyPluginSettingsState<PluginSettings>): Promise<void> {
      if (saveSettingsCallback) {
        await saveSettingsCallback(newState, oldState, undefined);
      }
    }
  };
}

function createSettingsState(providerType: EmailProviderType): ReadonlyPluginSettingsState<PluginSettings> {
  return {
    effectiveValues: {
      emailProviderType: providerType
    },
    inputValues: {
      emailProviderType: providerType
    },
    validationMessages: {}
  } as ReadonlyPluginSettingsState<PluginSettings>;
}

describe('EmailProviderManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('onload', () => {
    it('should activate Mail.tm provider when settings have MailTm type', () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });

      manager.load();

      expect(manager.getMailTmProvider()).not.toBeNull();
    });

    it('should activate IMAP provider when settings have Imap type', () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.Imap);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });

      manager.load();

      expect(manager.getMailTmProvider()).toBeNull();
    });

    it('should register saveSettings event listener', () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });

      manager.load();

      expect(pluginSettingsComponent.on).toHaveBeenCalledWith('saveSettings', expect.any(Function));
    });
  });

  describe('provider switching', () => {
    it('should swap provider when settings change', async () => {
      const { pluginSettingsComponent, triggerSaveSettings } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      const firstProvider = manager.getMailTmProvider();
      expect(firstProvider).not.toBeNull();

      await triggerSaveSettings(
        createSettingsState(EmailProviderType.MailTm),
        createSettingsState(EmailProviderType.Imap)
      );

      expect(manager.getMailTmProvider()).not.toBe(firstProvider);
    });

    it('should not swap provider when other settings change', async () => {
      const { pluginSettingsComponent, triggerSaveSettings } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      const firstProvider = manager.getMailTmProvider();

      await triggerSaveSettings(
        createSettingsState(EmailProviderType.MailTm),
        createSettingsState(EmailProviderType.MailTm)
      );

      expect(manager.getMailTmProvider()).toBe(firstProvider);
    });
  });

  describe('watchNewMessages', () => {
    interface LoadedManager extends CreateMockPluginSettingsComponentResult {
      readonly manager: EmailProviderManagerComponent;
    }

    function createLoadedManager(): LoadedManager {
      const result = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent: result.pluginSettingsComponent
      });
      manager.load();
      return { ...result, manager };
    }

    it('should not watch the provider before a handler subscribes', () => {
      createLoadedManager();

      expect(mocks.mockWatchNewMessages).not.toHaveBeenCalled();
    });

    it('should pass each announcement of the active provider to every handler', () => {
      const { manager } = createLoadedManager();
      const firstHandler = vi.fn();
      const secondHandler = vi.fn();

      manager.watchNewMessages(firstHandler);
      manager.watchNewMessages(secondHandler);
      mocks.mockWatchNewMessages.mock.lastCall?.[0]();

      expect(firstHandler).toHaveBeenCalledOnce();
      expect(secondHandler).toHaveBeenCalledOnce();
    });

    it('should watch the provider activated on load for a handler that subscribed before it', () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });

      manager.watchNewMessages(vi.fn());
      expect(mocks.mockWatchNewMessages).not.toHaveBeenCalled();
      manager.load();

      expect(mocks.mockWatchNewMessages).toHaveBeenCalledOnce();
    });

    it('should move the watch to the new provider on a switch', async () => {
      const { manager, triggerSaveSettings } = createLoadedManager();
      manager.watchNewMessages(vi.fn());
      mocks.mockStopWatch.mockClear();
      mocks.mockWatchNewMessages.mockClear();

      await triggerSaveSettings(createSettingsState(EmailProviderType.Imap), createSettingsState(EmailProviderType.MailTm));

      expect(mocks.mockStopWatch).toHaveBeenCalled();
      expect(mocks.mockWatchNewMessages).toHaveBeenCalledOnce();
    });

    it('should stop watching once the last handler unsubscribes', () => {
      const { manager } = createLoadedManager();
      const stop = manager.watchNewMessages(vi.fn());
      mocks.mockWatchNewMessages.mockClear();

      stop();

      expect(mocks.mockStopWatch).toHaveBeenCalled();
      expect(mocks.mockWatchNewMessages).not.toHaveBeenCalled();
    });
  });

  describe('delegation', () => {
    it('should delegate archiveMessage to active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      await manager.archiveMessage('msg-1');

      expect(mocks.mockMailTmProviderInstance?.['archiveMessage']).toHaveBeenCalledWith('msg-1');
    });

    it('should delegate deleteMessage to active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      await manager.deleteMessage('msg-1');

      expect(mocks.mockMailTmProviderInstance?.['deleteMessage']).toHaveBeenCalledWith('msg-1');
    });

    it('should delegate downloadAttachment to active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      await manager.downloadAttachment({ attachmentId: 'att-1', messageId: 'msg-1' });

      expect(mocks.mockMailTmProviderInstance?.['downloadAttachment']).toHaveBeenCalledWith({ attachmentId: 'att-1', messageId: 'msg-1' });
    });

    it('should delegate downloadMessageSource to active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      await manager.downloadMessageSource('msg-1');

      expect(mocks.mockMailTmProviderInstance?.['downloadMessageSource']).toHaveBeenCalledWith('msg-1');
    });

    it('should delegate getMessage to active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      await manager.getMessage('msg-1');

      expect(mocks.mockMailTmProviderInstance?.['getMessage']).toHaveBeenCalledWith('msg-1');
    });

    it('should delegate getMessages to active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      await manager.getMessages();

      expect(mocks.mockMailTmProviderInstance?.['getMessages']).toHaveBeenCalledOnce();
    });

    it('should delegate markMessageAsSeen to active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      await manager.markMessageAsSeen('msg-1');

      expect(mocks.mockMailTmProviderInstance?.['markMessageAsSeen']).toHaveBeenCalledWith('msg-1');
    });

    it('should delegate testConnection to active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      await manager.testConnection();

      expect(mocks.mockMailTmProviderInstance?.['testConnection']).toHaveBeenCalledOnce();
    });

    it('should throw when no active provider', async () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });

      await expect(manager.getMessages()).rejects.toThrow('No active email provider');
    });
  });

  describe('getMailTmProvider', () => {
    it('should return null when no provider is active', () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });

      expect(manager.getMailTmProvider()).toBeNull();
    });

    it('should return the MailTmProvider when active', () => {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent(EmailProviderType.MailTm);
      const manager = new EmailProviderManagerComponent({
        app: createMockApp(),
        imapOAuthComponent: strictProxy<ImapOAuthComponent>({}),
        mailTmDomainManager: createMockMailTmDomainManager(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({}),
        pluginSettingsComponent
      });
      manager.load();

      expect(manager.getMailTmProvider()).not.toBeNull();
    });
  });
});
