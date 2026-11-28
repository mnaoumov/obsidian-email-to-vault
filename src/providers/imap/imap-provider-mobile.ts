import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';

import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';

import type {
  EmailMessageFull,
  EmailMessageSummary
} from '../email-provider-types.ts';
import type { EmailProvider } from '../email-provider.ts';

const IMAP_NOT_AVAILABLE_MESSAGE = 'IMAP is not available on mobile devices';

export class ImapProviderMobileComponent extends ComponentEx implements EmailProvider {
  public constructor(private readonly pluginNoticeComponent: PluginNoticeComponent) {
    super();
  }

  public async archiveMessage(): Promise<void> {
    this.showNotice();
    await noopAsync();
  }

  public async deleteMessage(): Promise<void> {
    this.showNotice();
    await noopAsync();
  }

  public async downloadAttachment(): Promise<ArrayBuffer> {
    this.showNotice();
    await noopAsync();
    return new ArrayBuffer(0);
  }

  public async downloadMessageSource(): Promise<ArrayBuffer> {
    this.showNotice();
    await noopAsync();
    return new ArrayBuffer(0);
  }

  public async getMessage(messageId: string): Promise<EmailMessageFull> {
    this.showNotice();
    await noopAsync();
    return createEmptyMessageFull(messageId);
  }

  public async getMessages(): Promise<EmailMessageSummary[]> {
    this.showNotice();
    await noopAsync();
    return [];
  }

  public async markMessageAsSeen(): Promise<void> {
    this.showNotice();
    await noopAsync();
  }

  // Unlike the other calls, a test must not report success after the notice, so it fails with the same words instead.
  public async testConnection(): Promise<void> {
    await noopAsync();
    throw new Error(IMAP_NOT_AVAILABLE_MESSAGE);
  }

  // Nothing to watch where IMAP cannot connect, and no notice either: this is called on load, not by the user.
  public watchNewMessages(): () => void {
    return noop;
  }

  private showNotice(): void {
    this.pluginNoticeComponent.showNotice(IMAP_NOT_AVAILABLE_MESSAGE);
  }
}

function createEmptyMessageFull(messageId: string): EmailMessageFull {
  return {
    attachments: [],
    cc: [],
    createdAt: '',
    from: { address: '', name: '' },
    hasAttachments: false,
    html: [],
    id: messageId,
    seen: false,
    subject: '',
    text: '',
    to: []
  };
}
