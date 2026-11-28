import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { App } from 'obsidian';

import { registerAsyncEvent } from '@mnaoumov/obsidian-lib/components/async-events-component';
import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import { Platform } from 'obsidian';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type {
  EmailMessageFull,
  EmailMessageSummary
} from '../email-provider-types.ts';
import type {
  EmailProvider,
  EmailProviderDownloadAttachmentParams
} from '../email-provider.ts';

// The settings the IDLE connection is opened with: a change to any of them reopens it.
const WATCH_SETTING_NAMES = [
  'emailAddress',
  'emailPasswordSecretKey',
  'imapHost',
  'imapMailbox',
  'imapPort',
  'imapTls',
  'shouldWatchImapMailbox'
] as const;

interface ImapProviderComponentConstructorParams {
  readonly app: App;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

export class ImapProviderComponent extends ComponentEx implements EmailProvider {
  private _platformImapProvider?: EmailProvider;
  private readonly app: App;
  private readonly newMessagesHandlers = new Set<() => void>();
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private stopPlatformWatch: (() => void) | null = null;

  private get platformImapProvider(): EmailProvider {
    return ensureNonNullable(this._platformImapProvider);
  }

  public constructor(params: ImapProviderComponentConstructorParams) {
    super();
    this.app = params.app;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
  }

  public async archiveMessage(messageId: string): Promise<void> {
    await this.platformImapProvider.archiveMessage(messageId);
  }

  public async deleteMessage(messageId: string): Promise<void> {
    await this.platformImapProvider.deleteMessage(messageId);
  }

  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- Implements the shared EmailProvider interface contract, so the parameter object type is shared across all providers.
  public async downloadAttachment(params: EmailProviderDownloadAttachmentParams): Promise<ArrayBuffer> {
    const { attachmentId, messageId } = params;
    return this.platformImapProvider.downloadAttachment({ attachmentId, messageId });
  }

  public async downloadMessageSource(messageId: string): Promise<ArrayBuffer> {
    return this.platformImapProvider.downloadMessageSource(messageId);
  }

  public async getMessage(messageId: string): Promise<EmailMessageFull> {
    return this.platformImapProvider.getMessage(messageId);
  }

  public async getMessages(): Promise<EmailMessageSummary[]> {
    return this.platformImapProvider.getMessages();
  }

  public async markMessageAsSeen(messageId: string): Promise<void> {
    await this.platformImapProvider.markMessageAsSeen(messageId);
  }

  public override async onloadAsync(): Promise<void> {
    if (Platform.isDesktop) {
      const desktopModule = await import('./imap-provider-desktop.ts');
      this._platformImapProvider = new desktopModule.ImapProviderDesktopComponent(this.app, this.pluginSettingsComponent);
    } else {
      const mobileModule = await import('./imap-provider-mobile.ts');
      this._platformImapProvider = new mobileModule.ImapProviderMobileComponent(this.pluginNoticeComponent);
    }
    this.restartWatch();
    registerAsyncEvent(
      this,
      this.pluginSettingsComponent.on('saveSettings', (newState, oldState) => {
        if (WATCH_SETTING_NAMES.some((name) => newState.effectiveValues[name] !== oldState.effectiveValues[name])) {
          this.restartWatch();
        }
      })
    );
    this.register(() => {
      this.stopWatch();
    });
  }

  public async testConnection(): Promise<void> {
    await this.platformImapProvider.testConnection();
  }

  /**
   * Calls the handler when the server announces new mail, while "Watch for new mail" is on.
   *
   * The connection opens once the platform provider has loaded, and reopens whenever a setting it depends on changes.
   *
   * @param onNewMessages - The handler.
   * @returns A function that stops the calls.
   */
  public watchNewMessages(onNewMessages: () => void): () => void {
    this.newMessagesHandlers.add(onNewMessages);
    this.restartWatch();
    return () => {
      this.newMessagesHandlers.delete(onNewMessages);
      this.restartWatch();
    };
  }

  private restartWatch(): void {
    this.stopWatch();
    const settings = this.pluginSettingsComponent.settings;
    if (!this._platformImapProvider || this.newMessagesHandlers.size === 0 || !settings.shouldWatchImapMailbox || !settings.emailAddress) {
      return;
    }
    this.stopPlatformWatch = this._platformImapProvider.watchNewMessages(() => {
      for (const handler of this.newMessagesHandlers) {
        handler();
      }
    });
  }

  private stopWatch(): void {
    this.stopPlatformWatch?.();
    this.stopPlatformWatch = null;
  }
}
