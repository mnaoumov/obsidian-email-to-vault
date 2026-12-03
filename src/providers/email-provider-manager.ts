import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { App } from 'obsidian';

import { registerAsyncEvent } from '@mnaoumov/obsidian-lib/components/async-events-component';
import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';

import type { PluginSettingsComponent } from '../plugin-settings-component.ts';
import type {
  EmailMessageFull,
  EmailMessageSummary
} from './email-provider-types.ts';
import type {
  EmailProvider,
  EmailProviderDownloadAttachmentParams
} from './email-provider.ts';
import type { ImapOAuthComponent } from './imap/oauth/imap-oauth-component.ts';
import type { MailTmDomainManager } from './mail-tm/mail-tm-domain-manager.ts';

import { EmailProviderType } from './email-provider-type.ts';
import { ImapProviderComponent } from './imap/imap-provider.ts';
import { MailTmProviderComponent } from './mail-tm/mail-tm-provider.ts';

interface EmailProviderManagerComponentConstructorParams {
  readonly app: App;
  readonly imapOAuthComponent: ImapOAuthComponent;
  readonly mailTmDomainManager: MailTmDomainManager;
  readonly pluginId: string;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

export class EmailProviderManagerComponent extends ComponentEx implements EmailProvider {
  private activeProvider: ComponentEx & EmailProvider | null = null;
  private readonly app: App;
  private readonly imapOAuthComponent: ImapOAuthComponent;
  private readonly mailTmDomainManager: MailTmDomainManager;
  private readonly newMessagesHandlers = new Set<() => void>();
  private readonly pluginId: string;
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private stopActiveProviderWatchHandler: (() => void) | null = null;

  public constructor(params: EmailProviderManagerComponentConstructorParams) {
    super();
    this.app = params.app;
    this.imapOAuthComponent = params.imapOAuthComponent;
    this.pluginId = params.pluginId;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.mailTmDomainManager = params.mailTmDomainManager;
  }

  public async archiveMessage(messageId: string): Promise<void> {
    return this.getActiveProvider().archiveMessage(messageId);
  }

  public async deleteMessage(messageId: string): Promise<void> {
    return this.getActiveProvider().deleteMessage(messageId);
  }

  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- Implements the shared EmailProvider interface contract, so the parameter object type is shared across all providers.
  public async downloadAttachment(params: EmailProviderDownloadAttachmentParams): Promise<ArrayBuffer> {
    const { attachmentId, messageId } = params;
    return this.getActiveProvider().downloadAttachment({ attachmentId, messageId });
  }

  public async downloadMessageSource(messageId: string): Promise<ArrayBuffer> {
    return this.getActiveProvider().downloadMessageSource(messageId);
  }

  public getMailTmProvider(): MailTmProviderComponent | null {
    return this.activeProvider instanceof MailTmProviderComponent ? this.activeProvider : null;
  }

  public async getMessage(messageId: string): Promise<EmailMessageFull> {
    return this.getActiveProvider().getMessage(messageId);
  }

  public async getMessages(): Promise<EmailMessageSummary[]> {
    return this.getActiveProvider().getMessages();
  }

  public async markMessageAsSeen(messageId: string): Promise<void> {
    return this.getActiveProvider().markMessageAsSeen(messageId);
  }

  public override onload(): void {
    super.onload();
    this.activateProvider(this.pluginSettingsComponent.settings.emailProviderType);
    registerAsyncEvent(
      this,
      this.pluginSettingsComponent.on('saveSettings', (newState, oldState) => {
        if (newState.effectiveValues.emailProviderType !== oldState.effectiveValues.emailProviderType) {
          this.activateProvider(newState.effectiveValues.emailProviderType);
        }
      })
    );
  }

  public async testConnection(): Promise<void> {
    return this.getActiveProvider().testConnection();
  }

  /**
   * Calls the handler when the active provider announces new mail, following the provider across a switch.
   *
   * @param onNewMessages - The handler.
   * @returns A function that stops the calls.
   */
  public watchNewMessages(onNewMessages: () => void): () => void {
    this.newMessagesHandlers.add(onNewMessages);
    this.watchActiveProvider();
    return () => {
      this.newMessagesHandlers.delete(onNewMessages);
      this.watchActiveProvider();
    };
  }

  private activateProvider(type: EmailProviderType): void {
    if (this.activeProvider) {
      this.stopActiveProviderWatch();
      this.removeChild(this.activeProvider);
      this.activeProvider = null;
    }

    switch (type) {
      case EmailProviderType.Imap: {
        this.activeProvider = this.addChild(
          new ImapProviderComponent({
            app: this.app,
            imapOAuthComponent: this.imapOAuthComponent,
            pluginNoticeComponent: this.pluginNoticeComponent,
            pluginSettingsComponent: this.pluginSettingsComponent
          })
        );
        break;
      }
      case EmailProviderType.MailTm: {
        this.activeProvider = this.addChild(
          new MailTmProviderComponent({
            app: this.app,
            mailTmDomainManager: this.mailTmDomainManager,
            pluginId: this.pluginId,
            pluginSettingsComponent: this.pluginSettingsComponent
          })
        );
        break;
      }
      /* v8 ignore start -- Exhaustive check for future enum values. */
      default: {
        throw new Error(`Unknown provider type: ${String(type)}`);
      }
        /* v8 ignore stop */
    }
    this.watchActiveProvider();
  }

  private getActiveProvider(): EmailProvider {
    if (!this.activeProvider) {
      throw new Error('No active email provider');
    }
    return this.activeProvider;
  }

  private stopActiveProviderWatch(): void {
    this.stopActiveProviderWatchHandler?.();
    this.stopActiveProviderWatchHandler = null;
  }

  private watchActiveProvider(): void {
    this.stopActiveProviderWatch();
    if (!this.activeProvider || this.newMessagesHandlers.size === 0) {
      return;
    }
    this.stopActiveProviderWatchHandler = this.activeProvider.watchNewMessages(() => {
      for (const handler of this.newMessagesHandlers) {
        handler();
      }
    });
  }
}
