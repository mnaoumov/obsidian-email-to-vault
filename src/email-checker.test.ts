import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { ReadonlyPluginSettingsState } from '@mnaoumov/obsidian-lib/components/plugin-settings-component';
import type { AsyncEventRef } from '@mnaoumov/typescript-lib/async-events';
import type { Promisable } from 'type-fest';

import {
  registerAsyncErrorEventHandler,
  startAsyncErrorIgnoreContext
} from '@mnaoumov/typescript-lib/error';
import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { setImmediate } from 'node:timers/promises';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { EmailNoteCreator } from './email-note-creator.ts';
import type { PluginSettingsComponent } from './plugin-settings-component.ts';
import type { PluginSettings } from './plugin-settings.ts';
import type { EmailMessageSummary } from './providers/email-provider-types.ts';
import type { EmailProvider } from './providers/email-provider.ts';

import { EmailCheckerComponent } from './email-checker.ts';
import { EmailProviderAuthenticationError } from './providers/email-provider-authentication-error.ts';
import { EmailProviderNoAddressError } from './providers/email-provider-no-address-error.ts';
import { EmailProviderRateLimitError } from './providers/email-provider-rate-limit-error.ts';
import { EmailProviderServerError } from './providers/email-provider-server-error.ts';
import { EmailProviderType } from './providers/email-provider-type.ts';

const mockShowNotice = vi.fn();

vi.stubGlobal('window', {
  clearInterval: vi.fn(),
  setInterval: vi.fn(() => 0),
  setTimeout: (callback: () => void, delay: number): number => Number(setTimeout(callback, delay))
});

interface CreateArchiveCheckerResult {
  readonly checker: EmailCheckerComponent;
  readonly emailProvider: EmailProvider;
  readonly noteCreator: EmailNoteCreator;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface CreateMockPluginSettingsComponentResult {
  readonly pluginSettingsComponent: PluginSettingsComponent;
  readonly triggerSaveSettings: (newState: ReadonlyPluginSettingsState<PluginSettings>, oldState: ReadonlyPluginSettingsState<PluginSettings>) => Promise<void>;
}

interface MockEmailProviderOverrides {
  readonly archiveMessage?: EmailProvider['archiveMessage'];
  readonly deleteMessage?: EmailProvider['deleteMessage'];
  readonly getMessages?: EmailProvider['getMessages'];
  readonly markMessageAsSeen?: EmailProvider['markMessageAsSeen'];
  readonly testConnection?: EmailProvider['testConnection'];
  readonly watchNewMessages?: EmailProvider['watchNewMessages'];
}

interface MockPluginSettingsComponentOverrides {
  readonly emailAddress?: string;
  readonly emailCheckIntervalInMinutes?: number;
  readonly emailProviderType?: EmailProviderType;
  readonly imapArchiveMailbox?: string;
  readonly imapMailbox?: string;
  readonly lastProcessedEmailTimestamp?: string;
  readonly shouldDeleteSeenEmails?: boolean;
  readonly shouldMarkEmailsAsSeen?: boolean;
}

function createMockEmailProvider(overrides?: MockEmailProviderOverrides): EmailProvider {
  return strictProxy<EmailProvider>({
    archiveMessage: overrides?.archiveMessage ?? vi.fn(),
    deleteMessage: overrides?.deleteMessage ?? vi.fn(),
    getMessages: overrides?.getMessages ?? vi.fn(async () => {
      await noopAsync();
      return [];
    }),
    markMessageAsSeen: overrides?.markMessageAsSeen ?? vi.fn(),
    testConnection: overrides?.testConnection ?? vi.fn(async () => noopAsync()),
    watchNewMessages: overrides?.watchNewMessages ?? vi.fn(() => noop)
  });
}

function createMockNoteCreator(): EmailNoteCreator {
  return strictProxy<EmailNoteCreator>({
    saveEmailAsNote: vi.fn()
  });
}

function createMockPluginSettingsComponent(overrides?: MockPluginSettingsComponentOverrides): CreateMockPluginSettingsComponentResult {
  type SaveSettingsCallback = (
    newState: ReadonlyPluginSettingsState<PluginSettings>,
    oldState: ReadonlyPluginSettingsState<PluginSettings>,
    context: unknown
  ) => Promisable<void>;
  let saveSettingsCallback: null | SaveSettingsCallback = null;

  const settings = castTo<PluginSettings>({
    emailAddress: overrides?.emailAddress ?? 'test@mail.tm',
    emailCheckIntervalInMinutes: overrides?.emailCheckIntervalInMinutes ?? 10,
    emailProviderType: overrides?.emailProviderType ?? EmailProviderType.MailTm,
    imapArchiveMailbox: overrides?.imapArchiveMailbox ?? '',
    imapMailbox: overrides?.imapMailbox ?? 'INBOX',
    lastProcessedEmailTimestamp: overrides?.lastProcessedEmailTimestamp ?? '',
    shouldDeleteSeenEmails: overrides?.shouldDeleteSeenEmails ?? false,
    shouldMarkEmailsAsSeen: overrides?.shouldMarkEmailsAsSeen ?? true
  });

  const component = strictProxy<PluginSettingsComponent>({
    editAndSave: vi.fn(async (editor: (settings: PluginSettings) => void) => {
      editor(settings);
      await noopAsync();
    }),
    on: vi.fn((_name: string, callback: (...$arguments: unknown[]) => unknown) => {
      saveSettingsCallback = castTo<SaveSettingsCallback>(callback);
      return strictProxy<AsyncEventRef>({
        asyncEventSource: { offref: vi.fn() },
        callback: vi.fn()
      });
    }) as PluginSettingsComponent['on'],
    registerInterval: vi.fn((id: number) => id),
    settings
  });

  return {
    pluginSettingsComponent: component,
    async triggerSaveSettings(newState: ReadonlyPluginSettingsState<PluginSettings>, oldState: ReadonlyPluginSettingsState<PluginSettings>): Promise<void> {
      if (saveSettingsCallback) {
        await saveSettingsCallback(newState, oldState, undefined);
      }
    }
  };
}

function createSettingsState(intervalInMinutes: number): ReadonlyPluginSettingsState<PluginSettings> {
  return {
    effectiveValues: {
      emailCheckIntervalInMinutes: intervalInMinutes
    },
    inputValues: {
      emailCheckIntervalInMinutes: intervalInMinutes
    },
    validationMessages: {}
  } as ReadonlyPluginSettingsState<PluginSettings>;
}

describe('EmailChecker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(window.setInterval).mockReturnValue(castTo<ReturnType<typeof window.setInterval>>(0));
  });

  describe('checkEmails', () => {
    it('should return early when no email address configured', async () => {
      const emailProvider = createMockEmailProvider();
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({ emailAddress: '' });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(emailProvider.getMessages).not.toHaveBeenCalled();
    });

    it('should show notice when no unseen messages', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-01T00:00:00+00:00',

              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: '1',
              seen: true,

              subject: 'Old',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent();
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(mockShowNotice).toHaveBeenCalledWith('No new emails');
    });

    it('should delegate to noteCreator.saveEmailAsNote for unseen messages', async () => {
      const unseenMessage = {
        createdAt: '2026-01-01T00:00:00+00:00',
        from: { address: 'sender@example.com', name: 'Sender' },
        hasAttachments: false,
        id: 'msg1',
        seen: false,
        subject: 'Test Email',
        to: [{ address: 'me@mail.tm', name: '' }]
      };
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [unseenMessage];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent();
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(noteCreator.saveEmailAsNote).toHaveBeenCalledWith(unseenMessage);
      expect(mockShowNotice).toHaveBeenCalledWith('Saved 1 new email(s)');
    });

    it('should delete message after save when shouldDeleteSeenEmails is enabled', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-01T00:00:00+00:00',

              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'msg1',
              seen: false,

              subject: 'Test',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({ shouldDeleteSeenEmails: true });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(emailProvider.deleteMessage).toHaveBeenCalledWith('msg1');
    });

    it('should mark message as seen when shouldDeleteSeenEmails is disabled', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-01T00:00:00+00:00',

              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'msg1',
              seen: false,

              subject: 'Test',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({ shouldDeleteSeenEmails: false });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(emailProvider.deleteMessage).not.toHaveBeenCalled();
      expect(emailProvider.markMessageAsSeen).toHaveBeenCalledWith('msg1');
    });

    describe('archive mailbox', () => {
      function createArchiveMessages(): EmailMessageSummary[] {
        return [
          {
            createdAt: '2026-01-01T00:00:00.000Z',
            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            id: 'read',
            seen: true,
            subject: 'Read',
            to: []
          },
          {
            createdAt: '2026-01-01T00:00:00.000Z',
            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            id: 'unread',
            seen: false,
            subject: 'Unread',
            to: []
          }
        ];
      }

      function createArchiveChecker(settingsOverrides: MockPluginSettingsComponentOverrides): CreateArchiveCheckerResult {
        const emailProvider = createMockEmailProvider({
          getMessages: vi.fn(async () => {
            await noopAsync();
            return createArchiveMessages();
          })
        });
        const { pluginSettingsComponent } = createMockPluginSettingsComponent({
          emailProviderType: EmailProviderType.Imap,
          imapArchiveMailbox: 'Archive',
          lastProcessedEmailTimestamp: '2026-06-01T00:00:00.000Z',
          ...settingsOverrides
        });
        const noteCreator = createMockNoteCreator();
        const checker = new EmailCheckerComponent({
          emailNoteCreator: noteCreator,
          emailProvider,
          pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
          pluginSettingsComponent
        });
        return { checker, emailProvider, noteCreator, pluginSettingsComponent };
      }

      it('should import every message, read or not, and move each one instead of marking it as seen', async () => {
        const { checker, emailProvider, noteCreator } = createArchiveChecker({});

        await checker.checkEmails();

        expect(noteCreator.saveEmailAsNote).toHaveBeenCalledTimes(2);
        expect(emailProvider.archiveMessage).toHaveBeenCalledWith('read');
        expect(emailProvider.archiveMessage).toHaveBeenCalledWith('unread');
        expect(emailProvider.markMessageAsSeen).not.toHaveBeenCalled();
        expect(emailProvider.deleteMessage).not.toHaveBeenCalled();
      });

      it('should ignore the date bookmark and leave it unchanged when marking as seen is off', async () => {
        const { checker, emailProvider, noteCreator, pluginSettingsComponent } = createArchiveChecker({ shouldMarkEmailsAsSeen: false });

        await checker.checkEmails();

        expect(noteCreator.saveEmailAsNote).toHaveBeenCalledTimes(2);
        expect(emailProvider.archiveMessage).toHaveBeenCalledTimes(2);
        expect(pluginSettingsComponent.editAndSave).not.toHaveBeenCalled();
      });

      it('should still delete instead of moving when deleting seen emails is on', async () => {
        const { checker, emailProvider } = createArchiveChecker({ shouldDeleteSeenEmails: true });

        await checker.checkEmails();

        expect(emailProvider.deleteMessage).toHaveBeenCalledWith('unread');
        expect(emailProvider.archiveMessage).not.toHaveBeenCalled();
      });

      it('should ignore the archive mailbox for Mail.tm', async () => {
        const { checker, emailProvider } = createArchiveChecker({ emailProviderType: EmailProviderType.MailTm });

        await checker.checkEmails();

        expect(emailProvider.archiveMessage).not.toHaveBeenCalled();
        expect(emailProvider.markMessageAsSeen).toHaveBeenCalledWith('unread');
      });

      it('should refuse an archive mailbox that is the mailbox itself, before reading any message', async () => {
        const { checker, emailProvider, noteCreator } = createArchiveChecker({ imapArchiveMailbox: 'INBOX' });

        await expect(checker.checkEmails()).rejects.toThrow('The "Archive mailbox" setting names the same folder as the "Mailbox" setting ("INBOX")');

        expect(emailProvider.getMessages).not.toHaveBeenCalled();
        expect(noteCreator.saveEmailAsNote).not.toHaveBeenCalled();
      });
    });
    it('should neither mark as seen nor delete when shouldMarkEmailsAsSeen is disabled', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-02T00:00:00.000Z',
              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'msg2',
              seen: false,
              subject: 'New',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({
        lastProcessedEmailTimestamp: '2026-01-01T00:00:00.000Z',
        shouldMarkEmailsAsSeen: false
      });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(noteCreator.saveEmailAsNote).toHaveBeenCalledTimes(1);
      expect(emailProvider.markMessageAsSeen).not.toHaveBeenCalled();
      expect(emailProvider.deleteMessage).not.toHaveBeenCalled();
    });

    it('should select messages strictly newer than the bookmark in timestamp mode', async () => {
      const olderMessage = {
        createdAt: '2026-01-01T00:00:00.000Z',
        from: { address: 'a@b.com', name: '' },
        hasAttachments: false,
        id: 'older',
        seen: false,
        subject: 'Older',
        to: []
      };
      const boundaryMessage = {
        createdAt: '2026-01-02T00:00:00.000Z',
        from: { address: 'a@b.com', name: '' },
        hasAttachments: false,
        id: 'boundary',
        seen: false,
        subject: 'Boundary',
        to: []
      };
      const newerMessage = {
        createdAt: '2026-01-03T00:00:00.000Z',
        from: { address: 'a@b.com', name: '' },
        hasAttachments: false,
        id: 'newer',
        seen: false,
        subject: 'Newer',
        to: []
      };
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [olderMessage, boundaryMessage, newerMessage];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({
        lastProcessedEmailTimestamp: '2026-01-02T00:00:00.000Z',
        shouldMarkEmailsAsSeen: false
      });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(noteCreator.saveEmailAsNote).toHaveBeenCalledTimes(1);
      expect(noteCreator.saveEmailAsNote).toHaveBeenCalledWith(newerMessage);
      expect(pluginSettingsComponent.settings.lastProcessedEmailTimestamp).toBe('2026-01-03T00:00:00.000Z');
    });

    it('should fall back to unseen selection on first run in timestamp mode and initialize the bookmark', async () => {
      const seenMessage = {
        createdAt: '2026-01-05T00:00:00.000Z',
        from: { address: 'a@b.com', name: '' },
        hasAttachments: false,
        id: 'seen',
        seen: true,
        subject: 'Already read',
        to: []
      };
      const unseenMessage = {
        createdAt: '2026-01-04T00:00:00.000Z',
        from: { address: 'a@b.com', name: '' },
        hasAttachments: false,
        id: 'unseen',
        seen: false,
        subject: 'Unread',
        to: []
      };
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [seenMessage, unseenMessage];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({
        lastProcessedEmailTimestamp: '',
        shouldMarkEmailsAsSeen: false
      });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(noteCreator.saveEmailAsNote).toHaveBeenCalledTimes(1);
      expect(noteCreator.saveEmailAsNote).toHaveBeenCalledWith(unseenMessage);
      expect(pluginSettingsComponent.settings.lastProcessedEmailTimestamp).toBe('2026-01-05T00:00:00.000Z');
    });

    it('should initialize the bookmark even when there are no unseen messages on first run', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-06T00:00:00.000Z',
              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'seen',
              seen: true,
              subject: 'Already read',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({
        lastProcessedEmailTimestamp: '',
        shouldMarkEmailsAsSeen: false
      });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(noteCreator.saveEmailAsNote).not.toHaveBeenCalled();
      expect(mockShowNotice).toHaveBeenCalledWith('No new emails');
      expect(pluginSettingsComponent.settings.lastProcessedEmailTimestamp).toBe('2026-01-06T00:00:00.000Z');
    });

    it('should not persist the bookmark when no message is newer in timestamp mode', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-01T00:00:00.000Z',
              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'old',
              seen: false,
              subject: 'Old',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({
        lastProcessedEmailTimestamp: '2026-01-01T00:00:00.000Z',
        shouldMarkEmailsAsSeen: false
      });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(noteCreator.saveEmailAsNote).not.toHaveBeenCalled();
      expect(pluginSettingsComponent.editAndSave).not.toHaveBeenCalled();
      expect(mockShowNotice).toHaveBeenCalledWith('No new emails');
    });

    it('should delete without marking as seen when both delete and mark-as-seen are configured accordingly', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-01T00:00:00.000Z',
              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'msg1',
              seen: false,
              subject: 'Test',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({
        shouldDeleteSeenEmails: true,
        shouldMarkEmailsAsSeen: false
      });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.checkEmails();

      expect(emailProvider.deleteMessage).toHaveBeenCalledWith('msg1');
      expect(emailProvider.markMessageAsSeen).not.toHaveBeenCalled();
      expect(pluginSettingsComponent.editAndSave).not.toHaveBeenCalled();
    });
  });

  describe('redownloadEmails', () => {
    it('should redownload all messages regardless of seen status', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-01T00:00:00+00:00',

              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'msg1',
              seen: true,

              subject: 'Test',
              to: []
            },
            {
              createdAt: '2026-01-01T00:00:00+00:00',

              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'msg2',
              seen: true,

              subject: 'Test2',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent();
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.redownloadEmails();

      expect(noteCreator.saveEmailAsNote).toHaveBeenCalledTimes(2);
      expect(mockShowNotice).toHaveBeenCalledWith('Redownloaded 2 email(s)');
    });

    it('should limit to count when specified', async () => {
      const emailProvider = createMockEmailProvider({
        getMessages: vi.fn(async () => {
          await noopAsync();
          return [
            {
              createdAt: '2026-01-01T00:00:00+00:00',

              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'msg1',
              seen: false,

              subject: 'Test',
              to: []
            },
            {
              createdAt: '2026-01-01T00:00:00+00:00',

              from: { address: 'a@b.com', name: '' },
              hasAttachments: false,
              id: 'msg2',
              seen: false,

              subject: 'Test2',
              to: []
            }
          ];
        })
      });
      const { pluginSettingsComponent } = createMockPluginSettingsComponent();
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await checker.redownloadEmails(1);

      expect(noteCreator.saveEmailAsNote).toHaveBeenCalledTimes(1);
      expect(mockShowNotice).toHaveBeenCalledWith('Redownloaded 1 email(s)');
    });
  });

  describe('testConnection', () => {
    function createChecker(testConnection: EmailProvider['testConnection'], emailProviderType = EmailProviderType.MailTm): EmailCheckerComponent {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({ emailProviderType });
      return new EmailCheckerComponent({
        emailNoteCreator: createMockNoteCreator(),
        emailProvider: createMockEmailProvider({ testConnection }),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
    }

    function rejectWith(error: unknown): EmailProvider['testConnection'] {
      return async () => {
        await noopAsync();
        throw error;
      };
    }

    it('should say it is testing, then that it connected', async () => {
      const testConnection = vi.fn(async () => noopAsync());

      await createChecker(testConnection).testConnection();

      expect(testConnection).toHaveBeenCalledOnce();
      expect(mockShowNotice.mock.calls).toEqual([
        ['Testing the connection to the Mail.tm server...'],
        ['Connected to the Mail.tm server as test@mail.tm.']
      ]);
    });

    it('should name the IMAP server for the IMAP provider', async () => {
      await createChecker(vi.fn(async () => noopAsync()), EmailProviderType.Imap).testConnection();

      expect(mockShowNotice).toHaveBeenLastCalledWith('Connected to the IMAP server as test@mail.tm.');
    });

    it('should show an authentication error as it is', async () => {
      await createChecker(rejectWith(new EmailProviderAuthenticationError('Paste the right password'))).testConnection();

      expect(mockShowNotice).toHaveBeenLastCalledWith('Paste the right password');
    });

    it('should say the server could not be reached', async () => {
      await createChecker(rejectWith(new Error('net::ERR_NAME_NOT_RESOLVED'))).testConnection();

      expect(mockShowNotice).toHaveBeenLastCalledWith(
        'Could not reach the Mail.tm server (net::ERR_NAME_NOT_RESOLVED). Check your internet connection and try again.'
      );
    });

    it('should show a service with no address to give out in the words of the error', async () => {
      await createChecker(rejectWith(new EmailProviderNoAddressError('No addresses right now'))).testConnection();

      expect(mockShowNotice).toHaveBeenLastCalledWith('No addresses right now');
    });

    it('should say the server refused for asking too often', async () => {
      await createChecker(rejectWith(new EmailProviderRateLimitError('Too many requests', null))).testConnection();

      expect(mockShowNotice).toHaveBeenLastCalledWith(
        'The Mail.tm server refused the request because it was asked too often (HTTP 429). Try again in a moment.'
      );
    });

    it('should show any other error instead of throwing it', async () => {
      await expect(createChecker(rejectWith(new Error('Unexpected answer'))).testConnection()).resolves.toBeUndefined();

      expect(mockShowNotice).toHaveBeenLastCalledWith('The connection test failed: Unexpected answer');
    });

    it('should add the server text the library kept apart from the message', async () => {
      const error = Object.assign(new Error('Command failed'), { responseText: 'Mailbox is locked ' });

      await createChecker(rejectWith(error)).testConnection();

      expect(mockShowNotice).toHaveBeenLastCalledWith('The connection test failed: Command failed (Mailbox is locked)');
    });

    it('should not repeat server text the message already holds', async () => {
      const error = Object.assign(new Error('Command failed: Mailbox is locked'), { responseText: 'Mailbox is locked' });

      await createChecker(rejectWith(error)).testConnection();

      expect(mockShowNotice).toHaveBeenLastCalledWith('The connection test failed: Command failed: Mailbox is locked');
    });

    it('should ignore blank or non-string server text', async () => {
      await createChecker(rejectWith(Object.assign(new Error('Blank'), { responseText: '  ' }))).testConnection();
      expect(mockShowNotice).toHaveBeenLastCalledWith('The connection test failed: Blank');

      await createChecker(rejectWith(Object.assign(new Error('Numeric'), { responseText: 42 }))).testConnection();
      expect(mockShowNotice).toHaveBeenLastCalledWith('The connection test failed: Numeric');
    });

    it('should show a thrown non-error value', async () => {
      await createChecker(rejectWith('plain failure')).testConnection();

      expect(mockShowNotice).toHaveBeenLastCalledWith('The connection test failed: plain failure');
    });
  });

  describe('authentication errors', () => {
    function createChecker(getMessages: EmailProvider['getMessages']): EmailCheckerComponent {
      const { pluginSettingsComponent } = createMockPluginSettingsComponent();
      return new EmailCheckerComponent({
        emailNoteCreator: createMockNoteCreator(),
        emailProvider: createMockEmailProvider({ getMessages }),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
    }

    async function rejectWithAuthenticationError(): Promise<never> {
      await noopAsync();
      throw new EmailProviderAuthenticationError('Paste the right password');
    }

    async function rejectWithOtherError(): Promise<never> {
      await noopAsync();
      throw new Error('Network down');
    }

    it('should show the message as a notice when checking emails', async () => {
      await expect(createChecker(rejectWithAuthenticationError).checkEmails()).resolves.toBeUndefined();
      expect(mockShowNotice).toHaveBeenLastCalledWith('Paste the right password');
    });

    it('should show the message as a notice when downloading emails again', async () => {
      await expect(createChecker(rejectWithAuthenticationError).redownloadEmails()).resolves.toBeUndefined();
      expect(mockShowNotice).toHaveBeenLastCalledWith('Paste the right password');
    });

    it('should rethrow any other error', async () => {
      await expect(createChecker(rejectWithOtherError).checkEmails()).rejects.toThrow('Network down');
      await expect(createChecker(rejectWithOtherError).redownloadEmails()).rejects.toThrow('Network down');
    });
  });
  describe('transient network errors', () => {
    const MANUAL_FAILURE_NOTICE = 'Could not reach the Mail.tm server (net::ERR_CONNECTION_CLOSED). Check your internet connection and try again.';

    async function flushPromises(): Promise<void> {
      await setImmediate();
    }

    async function rejectWithConnectionClosed(): Promise<never> {
      await noopAsync();
      throw new Error('net::ERR_CONNECTION_CLOSED');
    }

    interface ScheduledChecker {
      readonly checker: EmailCheckerComponent;
      readonly getMessages: ReturnType<typeof vi.fn<EmailProvider['getMessages']>>;
      readonly tick: () => Promise<void>;
    }

    function createScheduledChecker(emailProviderType = EmailProviderType.MailTm): ScheduledChecker {
      let tickCallback: (() => void) | null = null;
      vi.stubGlobal('window', {
        clearInterval: vi.fn(),
        setInterval: vi.fn((callback: () => void) => {
          tickCallback = callback;
          return 1;
        })
      });

      const getMessages = vi.fn<EmailProvider['getMessages']>(rejectWithConnectionClosed);
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({ emailProviderType });
      const checker = new EmailCheckerComponent({
        emailNoteCreator: createMockNoteCreator(),
        emailProvider: createMockEmailProvider({ getMessages }),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      checker.load();

      return {
        checker,
        getMessages,
        async tick(): Promise<void> {
          if (!tickCallback) {
            throw new Error('No interval was scheduled');
          }
          tickCallback();
          await flushPromises();
        }
      };
    }

    function getFailureNotices(): unknown[] {
      return mockShowNotice.mock.calls.map((call: unknown[]) => call[0]).filter((message) => message !== 'Checking emails...');
    }

    it('should not report an unhandled error when a scheduled check hits a dropped connection', async () => {
      const asyncErrors: unknown[] = [];
      using _handler = registerAsyncErrorEventHandler((asyncError) => {
        asyncErrors.push(asyncError);
      });
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(noop);
      const { tick } = createScheduledChecker();

      await tick();

      expect(asyncErrors).toEqual([]);
      expect(getFailureNotices()).toEqual([]);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toContain('Mail.tm server (net::ERR_CONNECTION_CLOSED)');
    });

    it.each([
      ['a broken TLS handshake', new Error('net::ERR_SSL_PROTOCOL_ERROR'), 'could not reach the Mail.tm server (net::ERR_SSL_PROTOCOL_ERROR)'],
      [
        'a failing server',
        new EmailProviderServerError({ message: 'failed', retryAfterInMilliseconds: null, status: 504 }),
        'was skipped: the Mail.tm server failed (HTTP 504)'
      ]
    ])('should not report an unhandled error when a scheduled check hits %s', async (_name, error, expectedWarning) => {
      const asyncErrors: unknown[] = [];
      using _handler = registerAsyncErrorEventHandler((asyncError) => {
        asyncErrors.push(asyncError);
      });
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(noop);
      const { getMessages, tick } = createScheduledChecker();
      getMessages.mockRejectedValue(error);

      await tick();

      expect(asyncErrors).toEqual([]);
      expect(getFailureNotices()).toEqual([]);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toContain(expectedWarning);
    });

    it('should tell the user when a manual check hits a failing server', async () => {
      const { checker, getMessages } = createScheduledChecker();
      getMessages.mockRejectedValue(new EmailProviderServerError({ message: 'failed', retryAfterInMilliseconds: 30_000, status: 504 }));

      await expect(checker.checkEmails()).resolves.toBeUndefined();

      expect(mockShowNotice).toHaveBeenLastCalledWith('The Mail.tm server failed (HTTP 504). Try again in 30 seconds.');
    });

    it('should run the next tick normally once the connection is back', async () => {
      vi.spyOn(console, 'warn').mockImplementation(noop);
      const { getMessages, tick } = createScheduledChecker();

      await tick();
      getMessages.mockImplementation(async () => {
        await noopAsync();
        return [];
      });
      await tick();

      expect(getMessages).toHaveBeenCalledTimes(2);
      expect(mockShowNotice).toHaveBeenLastCalledWith('No new emails');
    });

    it('should back off when scheduled checks keep failing, and warn once per run of failures', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(noop);
      const { getMessages, tick } = createScheduledChecker();

      const TICKS = 20;
      for (let index = 0; index < TICKS; index++) {
        await tick();
      }

      // Checks at ticks 1, 2, 4, 8, 16 (backoff 1, 2, 4, 8 intervals), then every 8th tick.
      const EXPECTED_CHECKS = 5;
      expect(getMessages).toHaveBeenCalledTimes(EXPECTED_CHECKS);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('should reset the backoff after a successful check', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(noop);
      const { getMessages, tick } = createScheduledChecker();

      // Failures at ticks 1 and 2, then tick 3 is skipped.
      await tick();
      await tick();
      await tick();
      expect(getMessages).toHaveBeenCalledTimes(2);

      getMessages.mockImplementation(async () => {
        await noopAsync();
        return [];
      });
      await tick();
      expect(getMessages).toHaveBeenCalledTimes(3);

      getMessages.mockImplementation(rejectWithConnectionClosed);
      await tick();
      await tick();
      expect(getMessages).toHaveBeenCalledTimes(5);
      expect(warnSpy).toHaveBeenCalledTimes(2);
    });

    it('should name the IMAP server when the IMAP provider is active', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(noop);
      const { tick } = createScheduledChecker(EmailProviderType.Imap);

      await tick();

      expect(warnSpy.mock.calls[0]?.[0]).toContain('IMAP server (net::ERR_CONNECTION_CLOSED)');
    });

    it('should still show an authentication error raised by a scheduled check', async () => {
      const { getMessages, tick } = createScheduledChecker();
      getMessages.mockImplementation(async () => {
        await noopAsync();
        throw new EmailProviderAuthenticationError('Paste the right password');
      });

      await tick();

      expect(mockShowNotice).toHaveBeenLastCalledWith('Paste the right password');
    });

    it('should still report any other error raised by a scheduled check', async () => {
      const asyncErrors: unknown[] = [];
      using _handler = registerAsyncErrorEventHandler((asyncError) => {
        asyncErrors.push(asyncError);
      });
      using _ignore = startAsyncErrorIgnoreContext();
      const { getMessages, tick } = createScheduledChecker();
      getMessages.mockImplementation(async () => {
        await noopAsync();
        throw new Error('Unexpected response');
      });

      await tick();

      expect(asyncErrors).toHaveLength(1);
    });

    it('should tell the user when a manual check hits a dropped connection', async () => {
      const { checker } = createScheduledChecker();

      await expect(checker.checkEmails()).resolves.toBeUndefined();

      expect(mockShowNotice).toHaveBeenLastCalledWith(MANUAL_FAILURE_NOTICE);
    });

    it('should tell the user when downloading emails again hits a dropped connection', async () => {
      const { checker } = createScheduledChecker();

      await expect(checker.redownloadEmails()).resolves.toBeUndefined();

      expect(mockShowNotice).toHaveBeenLastCalledWith(MANUAL_FAILURE_NOTICE);
    });
  });

  describe('rate limits', () => {
    const RATE_LIMIT_NOTICE_PREFIX = 'The Mail.tm server refused the request because it was asked too often (HTTP 429).';
    const SECONDS_PER_MINUTE = 60;
    const MILLISECONDS_PER_SECOND = 1000;

    function rejectWithRateLimit(retryAfterInMilliseconds: null | number): EmailProvider['getMessages'] {
      return async () => {
        await noopAsync();
        throw new EmailProviderRateLimitError('Mail.tm is limiting requests from this device (HTTP 429)', retryAfterInMilliseconds);
      };
    }

    interface ScheduledChecker {
      readonly checker: EmailCheckerComponent;
      readonly getMessages: ReturnType<typeof vi.fn<EmailProvider['getMessages']>>;
      readonly tick: () => Promise<void>;
    }

    function createScheduledChecker(retryAfterInMilliseconds: null | number): ScheduledChecker {
      let tickCallback: (() => void) | null = null;
      vi.stubGlobal('window', {
        clearInterval: vi.fn(),
        setInterval: vi.fn((callback: () => void) => {
          tickCallback = callback;
          return 1;
        })
      });

      const getMessages = vi.fn<EmailProvider['getMessages']>(rejectWithRateLimit(retryAfterInMilliseconds));
      const { pluginSettingsComponent } = createMockPluginSettingsComponent();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: createMockNoteCreator(),
        emailProvider: createMockEmailProvider({ getMessages }),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      checker.load();

      return {
        checker,
        getMessages,
        async tick(): Promise<void> {
          if (!tickCallback) {
            throw new Error('No interval was scheduled');
          }
          tickCallback();
          await setImmediate();
        }
      };
    }

    it('should skip a scheduled check that hits the rate limit without an unhandled error or a notice', async () => {
      const asyncErrors: unknown[] = [];
      using _handler = registerAsyncErrorEventHandler((asyncError) => {
        asyncErrors.push(asyncError);
      });
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(noop);
      const { tick } = createScheduledChecker(null);

      await tick();

      expect(asyncErrors).toEqual([]);
      expect(mockShowNotice.mock.calls.map((call: unknown[]) => call[0])).toEqual(['Checking emails...']);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toContain('was refused by the Mail.tm server for asking too often (HTTP 429)');
    });

    it('should back off like a dropped connection when the server gives no Retry-After', async () => {
      vi.spyOn(console, 'warn').mockImplementation(noop);
      const { getMessages, tick } = createScheduledChecker(null);

      // Failures at ticks 1 and 2, tick 3 skipped, failure at tick 4.
      const TICKS = 4;
      for (let index = 0; index < TICKS; index++) {
        await tick();
      }

      const EXPECTED_CHECKS = 3;
      expect(getMessages).toHaveBeenCalledTimes(EXPECTED_CHECKS);
    });

    it('should wait out a Retry-After longer than the backoff', async () => {
      vi.spyOn(console, 'warn').mockImplementation(noop);
      // 25 minutes against the 10-minute interval: the next check is three intervals later, at tick 4.
      const RETRY_AFTER_IN_MINUTES = 25;
      const { getMessages, tick } = createScheduledChecker(RETRY_AFTER_IN_MINUTES * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND);

      await tick();
      await tick();
      await tick();
      expect(getMessages).toHaveBeenCalledTimes(1);

      await tick();
      const EXPECTED_CHECKS = 2;
      expect(getMessages).toHaveBeenCalledTimes(EXPECTED_CHECKS);
    });

    it.each([
      { expected: 'Try again in 30 seconds.', retryAfterInMilliseconds: 29_001 },
      { expected: 'Try again in 1 second.', retryAfterInMilliseconds: 1000 },
      { expected: 'Try again in a moment.', retryAfterInMilliseconds: 0 },
      { expected: 'Try again in a moment.', retryAfterInMilliseconds: null }
    ])('should tell the user when a manual check hits the rate limit ($retryAfterInMilliseconds ms)', async ({ expected, retryAfterInMilliseconds }) => {
      const { checker } = createScheduledChecker(retryAfterInMilliseconds);

      await expect(checker.checkEmails()).resolves.toBeUndefined();

      expect(mockShowNotice).toHaveBeenLastCalledWith(`${RATE_LIMIT_NOTICE_PREFIX} ${expected}`);
    });

    it('should tell the user when downloading emails again hits the rate limit', async () => {
      const { checker } = createScheduledChecker(null);

      await expect(checker.redownloadEmails()).resolves.toBeUndefined();

      expect(mockShowNotice).toHaveBeenLastCalledWith(`${RATE_LIMIT_NOTICE_PREFIX} Try again in a moment.`);
    });
  });

  describe('onload', () => {
    it('should not schedule when interval is 0', () => {
      const emailProvider = createMockEmailProvider();
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({ emailCheckIntervalInMinutes: 0 });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      checker.load();

      expect(pluginSettingsComponent.registerInterval).not.toHaveBeenCalled();
    });

    it('should schedule with correct interval', () => {
      const mockSetInterval = vi.fn(() => 42);
      vi.stubGlobal('window', {
        clearInterval: vi.fn(),
        setInterval: mockSetInterval
      });

      const emailProvider = createMockEmailProvider();
      const { pluginSettingsComponent } = createMockPluginSettingsComponent({ emailCheckIntervalInMinutes: 5 });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      checker.load();

      const FIVE_MINUTES_IN_MS = 5 * 60 * 1000;
      expect(mockSetInterval).toHaveBeenCalledWith(expect.any(Function), FIVE_MINUTES_IN_MS);
    });

    it('should register saveSettings event listener', () => {
      const emailProvider = createMockEmailProvider();
      const { pluginSettingsComponent } = createMockPluginSettingsComponent();
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      checker.load();

      expect(pluginSettingsComponent.on).toHaveBeenCalledWith('saveSettings', expect.any(Function));
    });

    it('should reschedule when emailCheckIntervalInMinutes changes', async () => {
      const mockClearInterval = vi.fn();
      const mockSetInterval = vi.fn(() => 1);
      vi.stubGlobal('window', {
        clearInterval: mockClearInterval,
        setInterval: mockSetInterval
      });

      const emailProvider = createMockEmailProvider();
      const { pluginSettingsComponent, triggerSaveSettings } = createMockPluginSettingsComponent({ emailCheckIntervalInMinutes: 5 });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      checker.load();
      mockSetInterval.mockClear();

      const oldState = createSettingsState(5);
      const newState = createSettingsState(15);
      await triggerSaveSettings(newState, oldState);

      expect(mockClearInterval).toHaveBeenCalled();
      expect(mockSetInterval).toHaveBeenCalled();
    });

    it('should not reschedule when emailCheckIntervalInMinutes does not change', async () => {
      const mockSetInterval = vi.fn(() => 1);
      vi.stubGlobal('window', {
        clearInterval: vi.fn(),
        setInterval: mockSetInterval
      });

      const emailProvider = createMockEmailProvider();
      const { pluginSettingsComponent, triggerSaveSettings } = createMockPluginSettingsComponent({ emailCheckIntervalInMinutes: 5 });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      checker.load();
      mockSetInterval.mockClear();

      const state = createSettingsState(5);
      await triggerSaveSettings(state, state);

      expect(mockSetInterval).not.toHaveBeenCalled();
    });

    it('should clear previous interval before scheduling new one', async () => {
      const mockClearInterval = vi.fn();
      vi.stubGlobal('window', {
        clearInterval: mockClearInterval,
        setInterval: vi.fn(() => 1)
      });

      const emailProvider = createMockEmailProvider();
      const { pluginSettingsComponent, triggerSaveSettings } = createMockPluginSettingsComponent({ emailCheckIntervalInMinutes: 5 });
      const noteCreator = createMockNoteCreator();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: noteCreator,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      checker.load();

      const oldState = createSettingsState(5);
      const newState = createSettingsState(10);
      await triggerSaveSettings(newState, oldState);

      expect(mockClearInterval).toHaveBeenCalled();
    });
  });

  describe('status', () => {
    const NOW = new Date('2026-11-27T10:00:00.000Z');
    const TEN_MINUTES_IN_MILLISECONDS = 600_000;
    const UNSEEN_MESSAGE = {
      createdAt: '2026-01-01T00:00:00+00:00',
      from: { address: 'a@b.com', name: '' },
      hasAttachments: false,
      id: 'msg1',
      seen: false,
      subject: 'Test',
      to: []
    };

    interface StatusChecker {
      readonly checker: EmailCheckerComponent;
      readonly tick: () => Promise<void>;
      readonly triggerSaveSettings: CreateMockPluginSettingsComponentResult['triggerSaveSettings'];
    }

    interface StatusCheckerOptions {
      readonly emailAddress?: string;
      readonly emailCheckIntervalInMinutes?: number;
      readonly getMessages?: EmailProvider['getMessages'];
    }

    function createStatusChecker(options?: StatusCheckerOptions): StatusChecker {
      let tickCallback: (() => void) | null = null;
      let nextIntervalId = 1;
      vi.stubGlobal('window', {
        clearInterval: vi.fn(),
        setInterval: vi.fn((callback: () => void) => {
          tickCallback = callback;
          return nextIntervalId++;
        })
      });

      const { pluginSettingsComponent, triggerSaveSettings } = createMockPluginSettingsComponent({
        ...(options?.emailAddress !== undefined && { emailAddress: options.emailAddress }),
        ...(options?.emailCheckIntervalInMinutes !== undefined && { emailCheckIntervalInMinutes: options.emailCheckIntervalInMinutes })
      });
      const checker = new EmailCheckerComponent({
        emailNoteCreator: createMockNoteCreator(),
        emailProvider: createMockEmailProvider(options?.getMessages ? { getMessages: options.getMessages } : undefined),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      return {
        checker,
        async tick(): Promise<void> {
          if (!tickCallback) {
            throw new Error('No interval was scheduled');
          }
          tickCallback();
          await setImmediate();
        },
        triggerSaveSettings
      };
    }

    function rejectWith(error: unknown): EmailProvider['getMessages'] {
      return async () => {
        await noopAsync();
        throw error;
      };
    }

    beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
      return (): void => {
        vi.useRealTimers();
      };
    });

    it('should start with nothing checked and nothing scheduled', () => {
      const { checker } = createStatusChecker();

      expect(checker.getStatus()).toEqual({
        isChecking: false,
        lastCheckAt: null,
        lastError: null,
        lastNewEmailCount: null,
        nextCheckAt: null
      });
    });

    it('should schedule the next check one interval after load', () => {
      const { checker } = createStatusChecker();

      checker.load();

      expect(checker.getStatus().nextCheckAt).toEqual(new Date(NOW.getTime() + TEN_MINUTES_IN_MILLISECONDS));
    });

    it('should have no next check when automatic checks are off', () => {
      const { checker } = createStatusChecker({ emailCheckIntervalInMinutes: 0 });

      checker.load();

      expect(checker.getStatus().nextCheckAt).toBeNull();
    });

    it('should record a successful check and its new email count, saying it is checking meanwhile', async () => {
      const { checker } = createStatusChecker({
        getMessages: async () => {
          await noopAsync();
          return [UNSEEN_MESSAGE];
        }
      });
      const checkingStates: boolean[] = [];
      checker.onStatusChanged(() => {
        checkingStates.push(checker.getStatus().isChecking);
      });

      await checker.checkEmails();

      expect(checkingStates).toEqual([true, false]);
      expect(checker.getStatus()).toMatchObject({
        isChecking: false,
        lastCheckAt: NOW,
        lastError: null,
        lastNewEmailCount: 1
      });
    });

    it('should stop calling a handler once it is removed', async () => {
      const { checker } = createStatusChecker();
      const handler = vi.fn();
      const removeHandler = checker.onStatusChanged(handler);
      removeHandler();

      await checker.checkEmails();

      expect(handler).not.toHaveBeenCalled();
    });

    it('should leave the status alone when there is no email address', async () => {
      const { checker } = createStatusChecker({ emailAddress: '' });

      await checker.checkEmails();

      expect(checker.getStatus().lastCheckAt).toBeNull();
    });

    it.each([
      ['an authentication error', new EmailProviderAuthenticationError('Paste the right password'), 'Paste the right password'],
      [
        'a rate limit',
        new EmailProviderRateLimitError('limited', null),
        'the Mail.tm server refused the request because it was asked too often (HTTP 429)'
      ],
      [
        'a failing server',
        new EmailProviderServerError({ message: 'failed', retryAfterInMilliseconds: null, status: 504 }),
        'the Mail.tm server failed (HTTP 504)'
      ],
      ['a dropped connection', new Error('net::ERR_CONNECTION_CLOSED'), 'could not reach the Mail.tm server (net::ERR_CONNECTION_CLOSED)']
    ])('should record %s as the last error', async (_name, error, expectedError) => {
      const { checker } = createStatusChecker({ getMessages: rejectWith(error) });

      await checker.checkEmails();

      expect(checker.getStatus()).toMatchObject({ isChecking: false, lastCheckAt: NOW, lastError: expectedError });
    });

    it('should record an unexpected error and still throw it', async () => {
      const { checker } = createStatusChecker({ getMessages: rejectWith(new Error('Unexpected response')) });

      await expect(checker.checkEmails()).rejects.toThrow('Unexpected response');

      expect(checker.getStatus().lastError).toBe('Unexpected response');
    });

    it('should record a thrown value that is not an error', async () => {
      const { checker } = createStatusChecker({ getMessages: rejectWith('boom') });

      await expect(checker.checkEmails()).rejects.toBe('boom');

      expect(checker.getStatus().lastError).toBe('an unexpected error, see the developer console');
    });

    it('should clear the last error after a successful check', async () => {
      let shouldFail = true;
      const { checker } = createStatusChecker({
        getMessages: async () => {
          await noopAsync();
          if (shouldFail) {
            throw new EmailProviderAuthenticationError('Paste the right password');
          }
          return [];
        }
      });

      await checker.checkEmails();
      shouldFail = false;
      await checker.checkEmails();

      expect(checker.getStatus()).toMatchObject({ lastError: null, lastNewEmailCount: 0 });
    });

    it('should push the next check out by the backoff after scheduled failures', async () => {
      vi.spyOn(console, 'warn').mockImplementation(noop);
      const { checker, tick } = createStatusChecker({ getMessages: rejectWith(new Error('net::ERR_CONNECTION_CLOSED')) });
      checker.load();

      await tick();
      expect(checker.getStatus().nextCheckAt).toEqual(new Date(NOW.getTime() + TEN_MINUTES_IN_MILLISECONDS));
      expect(checker.getStatus().lastError).toBe('could not reach the Mail.tm server (net::ERR_CONNECTION_CLOSED)');

      await tick();
      expect(checker.getStatus().nextCheckAt).toEqual(new Date(NOW.getTime() + 2 * TEN_MINUTES_IN_MILLISECONDS));
    });

    it('should keep the next check a reschedule set while a scheduled check was running', async () => {
      let triggerReschedule: () => Promise<void> = noopAsync;
      const { checker, tick, triggerSaveSettings } = createStatusChecker({
        getMessages: async () => {
          await triggerReschedule();
          return [];
        }
      });
      checker.load();
      triggerReschedule = async (): Promise<void> => {
        vi.setSystemTime(new Date(NOW.getTime() + 1000));
        await triggerSaveSettings(createSettingsState(10), createSettingsState(5));
      };

      await tick();

      expect(checker.getStatus().nextCheckAt).toEqual(new Date(NOW.getTime() + 1000 + TEN_MINUTES_IN_MILLISECONDS));
    });
  });

  describe('new mail announced by the provider', () => {
    interface PushChecker {
      readonly checker: EmailCheckerComponent;
      readonly getMessages: ReturnType<typeof vi.fn<EmailProvider['getMessages']>>;
      readonly push: () => void;
      readonly releaseGetMessages: () => void;
      readonly stopWatch: ReturnType<typeof vi.fn>;
      readonly tick: () => void;
    }

    function createPushChecker(getMessagesImpl?: EmailProvider['getMessages']): PushChecker {
      let tickCallback: (() => void) | null = null;
      vi.stubGlobal('window', {
        clearInterval: vi.fn(),
        setInterval: vi.fn((callback: () => void) => {
          tickCallback = callback;
          return 1;
        }),
        setTimeout: (callback: () => void, delay: number): number => Number(setTimeout(callback, delay))
      });

      const releases: (() => void)[] = [];
      const getMessages = vi.fn<EmailProvider['getMessages']>(
        getMessagesImpl ?? (async (): Promise<EmailMessageSummary[]> =>
          new Promise<EmailMessageSummary[]>((resolve) => {
            releases.push(() => {
              resolve([]);
            });
          }))
      );
      let onNewMessages: (() => void) | null = null;
      const stopWatch = vi.fn();
      const { pluginSettingsComponent } = createMockPluginSettingsComponent();
      const checker = new EmailCheckerComponent({
        emailNoteCreator: createMockNoteCreator(),
        emailProvider: createMockEmailProvider({
          getMessages,
          watchNewMessages: vi.fn((handler: () => void) => {
            onNewMessages = handler;
            return stopWatch;
          })
        }),
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      checker.load();

      return {
        checker,
        getMessages,
        push(): void {
          if (!onNewMessages) {
            throw new Error('The checker did not subscribe');
          }
          onNewMessages();
        },
        releaseGetMessages(): void {
          releases.shift()?.();
        },
        stopWatch,
        tick(): void {
          if (!tickCallback) {
            throw new Error('No interval was scheduled');
          }
          tickCallback();
        }
      };
    }

    async function settle(): Promise<void> {
      const SETTLE_ROUNDS = 5;
      for (let index = 0; index < SETTLE_ROUNDS; index++) {
        await setImmediate();
      }
      // The deferred check waits on a zero-delay timer, which Node may run after the setImmediate rounds above.
      await new Promise((resolve) => {
        setTimeout(resolve, 1);
      });
      for (let index = 0; index < SETTLE_ROUNDS; index++) {
        await setImmediate();
      }
    }

    it('should run a check when new mail is announced', async () => {
      const { getMessages, push, releaseGetMessages } = createPushChecker();

      push();
      releaseGetMessages();
      await settle();

      expect(getMessages).toHaveBeenCalledOnce();
      expect(mockShowNotice).toHaveBeenCalledWith('No new emails');
    });

    it('should stop watching on unload', () => {
      const { checker, stopWatch } = createPushChecker();

      checker.unload();

      expect(stopWatch).toHaveBeenCalledOnce();
    });

    it('should run an announcement that lands during a check once that check ends, and only once', async () => {
      const { getMessages, push, releaseGetMessages } = createPushChecker();

      push();
      await settle();
      push();
      push();
      expect(getMessages).toHaveBeenCalledOnce();

      releaseGetMessages();
      await settle();
      expect(getMessages).toHaveBeenCalledTimes(2);

      releaseGetMessages();
      await settle();
      expect(getMessages).toHaveBeenCalledTimes(2);
    });

    it('should still run a deferred announcement when the check in flight fails', async () => {
      vi.spyOn(console, 'warn').mockImplementation(noop);
      let callCount = 0;
      let rejectFirst: (error: Error) => void = noop;
      const { getMessages, push } = createPushChecker(async () => {
        callCount++;
        if (callCount === 1) {
          return new Promise<EmailMessageSummary[]>((_resolve, reject) => {
            rejectFirst = reject;
          });
        }
        await noopAsync();
        return [];
      });

      push();
      await settle();
      push();
      rejectFirst(new Error('net::ERR_CONNECTION_CLOSED'));
      await settle();

      expect(getMessages).toHaveBeenCalledTimes(2);
    });

    it('should skip a scheduled tick while a check is in flight', async () => {
      const { getMessages, push, releaseGetMessages, tick } = createPushChecker();

      push();
      await settle();
      tick();
      await settle();

      expect(getMessages).toHaveBeenCalledOnce();
      releaseGetMessages();
      await settle();
    });
  });
});
