import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type {
  App as ObsidianApp,
  TFile,
  TFolder
} from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import {
  castTo,
  extractDefaultExportInterop
} from '@mnaoumov/typescript-lib/object-utils';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from './plugin-settings-component.ts';
import type {
  EmailMessageFull,
  EmailMessageSummary
} from './providers/email-provider-types.ts';
import type {
  EmailProvider,
  EmailProviderDownloadAttachmentParams
} from './providers/email-provider.ts';

import { EmailNoteCreator } from './email-note-creator.ts';
import { PluginSettings } from './plugin-settings.ts';

/**
 * The narrow no-break space Gmail puts between the time and AM/PM in a forwarded message header.
 */
const NARROW_NO_BREAK_SPACE = '\u{202F}';

const MOCK_UTC_OFFSET_MINUTES = 300;

const { moment: actualMoment } = await vi.importActual<typeof import('obsidian')>('obsidian');

/**
 * A forwarded header's `Date:` carries no time zone, so the plugin reads it as the machine's local
 * time. This builds the value expected for such a date the way the mocked `moment` below renders it,
 * so the expectation holds in every time zone (the CI runner is UTC) rather than only in the one the
 * test was written in.
 */
function formatLocalTime(localDateTime: string, format?: string): string {
  return extractDefaultExportInterop(actualMoment)(localDateTime).utcOffset(MOCK_UTC_OFFSET_MINUTES).format(format);
}

const htmlToMarkdownMock = vi.hoisted(() =>
  vi.fn((html: string) => {
    let result = html;
    result = result.replaceAll(/<img\s+src="(?<src>[^"]+)"\s+alt="(?<alt>[^"]*)"[^>]*>/g, '![$<alt>]($<src>)');
    result = result.replaceAll(/<\/?[^>]+>/g, '');
    return result.trim();
  })
);

vi.mock('obsidian', async (importOriginal) => {
  const original = await importOriginal<typeof import('obsidian')>();
  const realMoment = extractDefaultExportInterop(original.moment);
  function wrappedMoment(...$arguments: Parameters<typeof realMoment>): ReturnType<typeof realMoment> {
    return realMoment(...$arguments).utcOffset(MOCK_UTC_OFFSET_MINUTES);
  }
  Object.assign(wrappedMoment, original.moment);
  return {
    ...original,
    htmlToMarkdown: htmlToMarkdownMock,
    moment: wrappedMoment
  };
});

const mockShowNotice = vi.fn();

interface MockEmailProviderOverrides {
  readonly downloadAttachment?: EmailProvider['downloadAttachment'];
  readonly downloadMessageSource?: EmailProvider['downloadMessageSource'];
  readonly getMessage?: EmailProvider['getMessage'];
}

interface MockFullMessageOverrides {
  readonly subject?: string;
}

interface MockMessageOverrides {
  readonly id?: string;
  readonly seen?: boolean;
  readonly subject?: string;
}

interface MockPluginSettingsOverrides {
  readonly emailNotePathTemplate?: string;
  readonly emailNoteTemplate?: string;
  readonly shouldExtractForwardedEmail?: boolean;
  readonly shouldSaveOriginalEmail?: boolean;
  readonly shouldStripHiddenElements?: boolean;
}

function createFullMessage(overrides?: MockFullMessageOverrides): EmailMessageFull {
  return {
    attachments: [],
    cc: [],
    createdAt: '2026-01-01T00:00:00+00:00',

    from: { address: 'a@b.com', name: '' },
    hasAttachments: false,
    html: [],
    id: 'msg1',
    seen: false,

    subject: overrides?.subject ?? 'Test',
    text: 'body',
    to: []
  };
}

function createMessage(overrides?: MockMessageOverrides): EmailMessageSummary {
  return {
    createdAt: '2026-01-01T00:00:00+00:00',

    from: { address: 'a@b.com', name: '' },
    hasAttachments: false,
    id: overrides?.id ?? 'msg1',
    seen: overrides?.seen ?? false,

    subject: overrides?.subject ?? 'Test',
    to: []
  };
}

function createMockApp(): ObsidianApp {
  return strictProxy<ObsidianApp>({
    fileManager: {
      getAvailablePathForAttachment: vi.fn(async (filename: string) => {
        await noopAsync();
        return `Emails/${filename}`;
      }),
      trashFile: vi.fn()
    },
    vault: {
      create: vi.fn(async (path: string) => {
        await noopAsync();
        return castTo<TFile>({ path });
      }),
      createBinary: vi.fn(),
      createFolder: vi.fn(),
      getAvailablePath: vi.fn((path: string, extension: string) => `${path}.${extension}`),
      getFolderByPath: vi.fn(() => null),
      modify: vi.fn()
    }
  });
}

function createMockEmailProvider(overrides?: MockEmailProviderOverrides): EmailProvider {
  return strictProxy<EmailProvider>({
    downloadAttachment: overrides?.downloadAttachment ?? vi.fn(),
    downloadMessageSource: overrides?.downloadMessageSource ?? vi.fn(),
    getMessage: overrides?.getMessage ?? vi.fn()
  });
}

function createMockPluginSettingsComponent(overrides?: MockPluginSettingsOverrides): PluginSettingsComponent {
  return strictProxy<PluginSettingsComponent>({
    settings: {
      emailNotePathTemplate: overrides?.emailNotePathTemplate ?? 'Emails/{{date:YYYY-MM-DD HH-mm}} {{subject}}',
      emailNoteTemplate: overrides?.emailNoteTemplate ?? new PluginSettings().emailNoteTemplate,
      shouldExtractForwardedEmail: overrides?.shouldExtractForwardedEmail ?? false,
      shouldSaveOriginalEmail: overrides?.shouldSaveOriginalEmail ?? false,
      shouldStripHiddenElements: overrides?.shouldStripHiddenElements ?? true
    }
  });
}

// A note with files of its own is created empty before the first one is saved, then filled; any other note is created
// with its content.
function getNoteContent(app: ObsidianApp): string {
  const modifyCall = vi.mocked(app.vault.modify).mock.calls.at(-1);
  return castTo<string>(modifyCall ? modifyCall[1] : vi.mocked(app.vault.create).mock.calls[0]?.[1]);
}

describe('EmailNoteCreator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('saveEmailAsNote', () => {
    it('should save unseen messages as notes', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [{ address: 'cc@example.com', name: 'CC User' }],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: 'Sender' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test Email',
            text: 'Hello body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Test Email' }));

      expect(app.vault.createFolder).toHaveBeenCalledWith('Emails');
      expect(app.vault.create).toHaveBeenCalledWith(
        expect.stringMatching(/^Emails\/\d{4}-\d{2}-\d{2} \d{2}-\d{2} Test Email\.md$/),
        expect.stringContaining('Hello body')
      );
    });

    it('should convert HTML body to markdown', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: ['<p>Hello <strong>world</strong></p>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Hello world',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Hello world'
      );
    });

    it('should fall back to plain text when htmlToMarkdown throws', async () => {
      htmlToMarkdownMock.mockImplementationOnce(() => {
        throw new TypeError('Cannot read properties of undefined (reading \'cells\')');
      });
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: ['<table role="presentation"><tbody><tr><td>Content</td></tr></tbody></table>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Plain text fallback',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'ERROR: Could not parse email HTML. Rolling back to text mode\n\nPlain text fallback'
      );
    });

    it('should preserve error message after forward extraction', async () => {
      htmlToMarkdownMock.mockImplementationOnce(() => {
        throw new TypeError('Cannot read properties of undefined (reading \'cells\')');
      });
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: ['<table><tbody></tbody></table>'],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Original Subject',
            text: '---------- Forwarded message ---------\nFrom: Original <orig@test.com>\nDate: Mon, 1 Jan 2024\nSubject: Original Subject\nTo: dest@test.com\n\nActual body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: '{{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Original Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'ERROR: Could not parse email HTML. Rolling back to text mode\n\nActual body'
      );
    });

    it('should strip empty tables with no rows before converting HTML to markdown', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: ['<table></table><p>Content</p>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Content',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(htmlToMarkdownMock).toHaveBeenCalledWith('<p>Content</p>');
    });

    it('should unwrap layout tables preserving cell content', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: ['<table role="presentation"><tbody><tr><td><p>Hello</p></td><td><p>World</p></td></tr></tbody></table>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Hello World',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(htmlToMarkdownMock).toHaveBeenCalledWith('<p>Hello</p><p>World</p>');
    });

    it('should preserve data tables with header cells', async () => {
      const dataTableHtml = '<table><thead><tr><th>Name</th><th>Price</th></tr></thead><tbody><tr><td>Apple</td><td>5</td></tr></tbody></table>';
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: [dataTableHtml],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Name Price Apple 5',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(htmlToMarkdownMock).toHaveBeenCalledWith(dataTableHtml);
    });

    it('should unwrap layout tables that have no header cells', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: ['<table><tbody><tr><td><p>A</p></td><td><p>B</p></td></tr></tbody></table>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'A B',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(htmlToMarkdownMock).toHaveBeenCalledWith('<p>A</p><p>B</p>');
    });

    it('should unwrap a layout table while preserving a nested data table', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: ['<table><tbody><tr><td><table><thead><tr><th>H</th></tr></thead><tbody><tr><td>V</td></tr></tbody></table></td></tr></tbody></table>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'H V',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(htmlToMarkdownMock).toHaveBeenCalledWith('<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>V</td></tr></tbody></table>');
    });

    it('should remove hidden elements from HTML before converting', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: ['<div style="display:none">hidden preheader</div><p>Visible</p><div aria-hidden="true">also hidden</div>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Visible',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(htmlToMarkdownMock).toHaveBeenCalledWith('<p>Visible</p>');
    });

    it('should preserve hidden elements when shouldStripHiddenElements is false', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: ['<div style="display:none">hidden preheader</div><p>Visible</p>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Visible',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: '{{body}}',
        shouldStripHiddenElements: false
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(htmlToMarkdownMock).toHaveBeenCalledWith('<div style="display:none">hidden preheader</div><p>Visible</p>');
    });

    it('should fall back to plain text when HTML is empty', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Plain text body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Plain text body'
      );
    });

    it('should use template with all variables', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [{ address: 'cc@example.com', name: '' }],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Subject Line',
            text: 'Body text',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{from}} {{to}} {{cc}} {{subject}} {{date}} {{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Subject Line' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'sender@example.com me@mail.tm cc@example.com Subject Line 2026-01-01T05:00:00+05:00 Body text'
      );
    });

    it('should format from address with name when available', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: 'John Doe' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: '',
            to: [{ address: 'me@mail.tm', name: 'Me' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{from}} | {{to}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'John Doe <sender@example.com> | Me <me@mail.tm>'
      );
    });

    it('should not create folder if it already exists', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      vi.mocked(app.vault.getFolderByPath).mockReturnValue(castTo<TFolder>({}));
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.createFolder).not.toHaveBeenCalled();
    });

    it('should sanitize subject in filename', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Re: [Tag] #topic/File<Name>',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Re: [Tag] #topic/File<Name>' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.stringContaining('Re_ _Tag_ _topic_File_Name_'),
        expect.any(String)
      );
    });

    it('should strip Obsidian-unsafe characters from filename', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Report #1 ^ref [draft]',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Report #1 ^ref [draft]' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.stringContaining('Report _1 _ref _draft_'),
        expect.any(String)
      );
    });

    it('should use custom path template', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test Email',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNotePathTemplate: 'Custom/{{subject}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Test Email' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        'Custom/Test Email.md',
        expect.any(String)
      );
    });

    it('should format date in path template', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-03-15T14:30:45+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test Email',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNotePathTemplate: '{{date:YYYY-MM-DD}}/{{subject}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Test Email' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.stringMatching(/^\d{4}-\d{2}-\d{2}\/Test Email\.md$/),
        expect.any(String)
      );
    });

    it('should use Untitled in path template when subject is empty', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: '',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNotePathTemplate: 'Notes/{{subject}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: '' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        'Notes/Untitled.md',
        expect.any(String)
      );
    });

    it('should not strip forward markers when disabled', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Original Subject',
            text: '---------- Forwarded message ---------\nFrom: Original <orig@test.com>\nDate: Mon, 1 Jan 2024\nSubject: Original Subject\nTo: dest@test.com\n\nActual body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{from}} {{subject}} {{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Original Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining('Forwarder <forwarder@example.com>')
      );
      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining('Fwd: Original Subject')
      );
    });

    it('should extract original sender from Gmail forward header', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Original Subject',
            text: '---------- Forwarded message ---------\nFrom: Original <orig@test.com>\nDate: Mon, 1 Jan 2024\nSubject: Original Subject\nTo: dest@test.com\n\nActual body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: '{{from}} | {{subject}} | {{date}} | {{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Original Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        `Original <orig@test.com> | Original Subject | ${formatLocalTime('2024-01-01T00:00:00')} | Actual body`
      );
    });

    it('should strip bold markdown from Gmail forward header values', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Bold Subject',
            text: '---------- Forwarded message ---------\nFrom: **John Doe** <john@test.com>\nDate: Mon, 1 Jan 2024\nSubject: **Bold Subject**\nTo: dest@test.com\n\nForwarded body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{from}} | {{subject}}', shouldExtractForwardedEmail: true });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Bold Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'John Doe <john@test.com> | Bold Subject'
      );
    });

    it('should strip link markdown from Gmail forward header values', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Linked Subject',
            text: '---------- Forwarded message ---------\nFrom: [Jane](mailto:jane@test.com)\nDate: Mon, 1 Jan 2024\nSubject: Linked Subject\nTo: [dest@test.com](mailto:dest@test.com)\n\nForwarded body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: '{{from}} | {{to}} | {{subject}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Linked Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Jane | dest@test.com | Linked Subject'
      );
    });

    it('should extract original sender from Outlook forward header', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'FW: Outlook Subject',
            text: 'From: Original Sender <orig@test.com>\nSent: Monday, January 1, 2024\nTo: dest@test.com\nSubject: Outlook Subject\n\nOutlook body content',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: '{{from}} | {{subject}} | {{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'FW: Outlook Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Original Sender <orig@test.com> | Outlook Subject | Outlook body content'
      );
    });

    it('should strip Fwd: prefix from subject', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Test',
            text: 'Plain body without forward headers',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{subject}}', shouldExtractForwardedEmail: true });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Test' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Test'
      );
    });

    it('should strip FW: prefix from subject', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'FW: Test',
            text: 'Plain body without forward headers',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{subject}}', shouldExtractForwardedEmail: true });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'FW: Test' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Test'
      );
    });

    it('should parse Gmail-style date in path template without warnings', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Original Subject',
            text: '---------- Forwarded message ---------\nFrom: Original <orig@test.com>\nDate: Tue, Apr 14, 2026 at 12:55 PM\nSubject: Original Subject\nTo: dest@test.com\n\nActual body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const consoleWarnSpy = vi.spyOn(console, 'warn');
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNotePathTemplate: '{{date:YYYY-MM-DD}}/{{subject}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Original Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        '2026-04-14/Original Subject.md',
        expect.any(String)
      );
      expect(consoleWarnSpy).not.toHaveBeenCalled();
      consoleWarnSpy.mockRestore();
    });

    it('should keep message as-is when no forward markers found', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'sender@example.com', name: 'Sender' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Regular Subject',
            text: 'Regular body without any forward markers',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: '{{from}} | {{subject}} | {{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Regular Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Sender <sender@example.com> | Regular Subject | Regular body without any forward markers'
      );
    });

    it('should handle rfc822 attachment with headers only and no body', async () => {
      const emlContent = 'Content-Type: text/plain';
      const emailProvider = createMockEmailProvider({
        downloadAttachment: vi.fn(async () => {
          await noopAsync();
          return new TextEncoder().encode(emlContent).buffer;
        }),
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [{ contentType: 'message/rfc822', filename: 'forwarded.eml', id: 'att1' }],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: true,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Headers Only',
            text: 'Forwarded.',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: '{{from}} | {{subject}} | {{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Headers Only' }));

      expect(getNoteContent(app)).toBe(' |  | ');
    });

    it('should extract original email from message/rfc822 attachment', async () => {
      const emlContent = 'From: original@test.com\r\nTo: dest@test.com\r\nCc: cc@test.com\r\nSubject: Original Subject\r\nDate: Mon, 1 Jan 2024 10:00:00 +0000\r\n\r\nOriginal body content';
      const emailProvider = createMockEmailProvider({
        downloadAttachment: vi.fn(async () => {
          await noopAsync();
          return new TextEncoder().encode(emlContent).buffer;
        }),
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [{ contentType: 'message/rfc822', filename: 'forwarded.eml', id: 'att1' }],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: true,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Original Subject',
            text: 'See the forwarded message attached.',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: '{{from}} | {{to}} | {{cc}} | {{subject}} | {{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Original Subject' }));

      expect(emailProvider.downloadAttachment).toHaveBeenCalledWith({ attachmentId: 'att1', messageId: 'msg1' });
      expect(getNoteContent(app)).toBe('original@test.com | dest@test.com | cc@test.com | Original Subject | Original body content');
    });

    it('should use Untitled when subject is empty', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: '',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: '' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.stringContaining('Untitled'),
        expect.any(String)
      );
    });

    it('should download and save attachments', async () => {
      const mockAttachmentData = new ArrayBuffer(8);
      const emailProvider = createMockEmailProvider({
        downloadAttachment: vi.fn(async () => {
          await noopAsync();
          return mockAttachmentData;
        }),
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [
              { contentType: 'image/png', filename: 'photo.png', id: 'att1' },
              { contentType: 'application/pdf', filename: 'doc.pdf', id: 'att2' }
            ],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: true,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'With Attachments',
            text: 'Body',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'With Attachments' }));

      expect(emailProvider.downloadAttachment).toHaveBeenCalledWith({ attachmentId: 'att1', messageId: 'msg1' });
      expect(emailProvider.downloadAttachment).toHaveBeenCalledWith({ attachmentId: 'att2', messageId: 'msg1' });
      expect(app.vault.createBinary).toHaveBeenCalledTimes(2);
    });

    it('should add attachment links to note content', async () => {
      const mockAttachmentData = new ArrayBuffer(8);
      const emailProvider = createMockEmailProvider({
        downloadAttachment: vi.fn(async () => {
          await noopAsync();
          return mockAttachmentData;
        }),
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [{ contentType: 'image/png', filename: 'photo.png', id: 'att1' }],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: true,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Body',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}\n{{attachments}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(getNoteContent(app)).toBe('Body\n![[photo.png]]');
    });

    it('should skip attachments when none present', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Body',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}{{attachments}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(emailProvider.downloadAttachment).not.toHaveBeenCalled();
      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Body'
      );
    });

    it('should use original date when Gmail forward header has no Date line', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Original Subject',
            text: '---------- Forwarded message ---------\nFrom: Original <orig@test.com>\nSubject: Original Subject\nTo: dest@test.com\n\nActual body',
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{date}}', shouldExtractForwardedEmail: true });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Original Subject' }));

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        '2026-01-01T05:00:00+05:00'
      );
    });

    it('should handle Gmail forward date with narrow no-break space before AM/PM', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-04-14T23:27:48+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd: Original Subject',
            text: `---------- Forwarded message ---------\nFrom: Original <orig@test.com>\nDate: Tue, Apr 14, 2026 at 5:16${NARROW_NO_BREAK_SPACE}AM\nSubject: Original Subject\nTo: dest@test.com\n\nBody content`,
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const consoleWarnSpy = vi.spyOn(console, 'warn');
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNotePathTemplate: 'Emails/{{date:YYYY-MM-DD HH-mm}} {{subject}}',
        emailNoteTemplate: '{{from}} | {{subject}} | {{date}} | {{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject: 'Fwd: Original Subject' }));

      expect(consoleWarnSpy).not.toHaveBeenCalled();
      consoleWarnSpy.mockRestore();

      expect(app.vault.create).toHaveBeenCalledWith(
        `Emails/${formatLocalTime('2026-04-14T05:16:00', 'YYYY-MM-DD HH-mm')} Original Subject.md`,
        expect.stringContaining('Original <orig@test.com>')
      );
      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining(`| ${formatLocalTime('2026-04-14T05:16:00')} |`)
      );
    });

    it('should handle Gmail forward with empty original subject', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-04-14T21:55:44+00:00',

            from: { address: 'mnaoumov@gmail.com', name: 'Michael Naumov' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Fwd:',
            text: 'Regards,\nMichael Naumov\n\n\n---------- Forwarded message ---------\nFrom: Leonid Naumov <leonid.naumov@colegiofinlandes.edu.mx>\nDate: Tue, Apr 14, 2026 at 12:55 PM\nSubject:\nTo: Michael Naumov <mnaoumov@gmail.com>\n\n\nнапечатай пж 4 на 10см',
            to: [{ address: 'email-to-vault-ohqlfltv1i@deltajohnsons.com', name: '' }]
          };
        })
      });
      const consoleWarnSpy = vi.spyOn(console, 'warn');
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNotePathTemplate: 'Emails/{{date:YYYY-MM-DD HH-mm}} {{subject}}',
        emailNoteTemplate: '{{from}} | {{subject}} | {{date}} | {{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ id: 'msg1', subject: 'Fwd:' }));

      expect(consoleWarnSpy).not.toHaveBeenCalled();
      consoleWarnSpy.mockRestore();

      expect(app.vault.create).toHaveBeenCalledWith(
        `Emails/${formatLocalTime('2026-04-14T12:55:00', 'YYYY-MM-DD HH-mm')} Untitled.md`,
        expect.stringContaining('Leonid Naumov <leonid.naumov@colegiofinlandes.edu.mx>')
      );
    });

    it('should replace inline attachment references with vault links', async () => {
      const mockAttachmentData = new ArrayBuffer(8);
      const emailProvider = createMockEmailProvider({
        downloadAttachment: vi.fn(async () => {
          await noopAsync();
          return mockAttachmentData;
        }),
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [{ contentType: 'image/png', filename: 'photo.png', id: 'ATTACH000001' }],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: true,
            html: ['<div><img src="attachment:ATTACH000001" alt="photo.png"><p>Text</p></div>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: '[image: photo.png]\nText',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      const content = getNoteContent(app);
      expect(content).toContain('![[photo.png]]');
      expect(content).not.toContain('attachment:');
    });

    it('should use alt text when inline attachment ID is not in saved attachments', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: ['<div><img src="attachment:UNKNOWN" alt="mystery.png"></div>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining('![[mystery.png]]')
      );
    });

    it('should handle attachment path without folder', async () => {
      const mockAttachmentData = new ArrayBuffer(8);
      const emailProvider = createMockEmailProvider({
        downloadAttachment: vi.fn(async () => {
          await noopAsync();
          return mockAttachmentData;
        }),
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [{ contentType: 'image/png', filename: 'photo.png', id: 'att1' }],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: true,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Body',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{attachments}}' });
      vi.mocked(app.fileManager.getAvailablePathForAttachment).mockResolvedValue('photo.png');
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(getNoteContent(app)).toBe('![[photo.png]]');
    });

    describe('a note with attachments', () => {
      interface SaveWithAttachmentsParams {
        readonly attachments: EmailMessageFull['attachments'];
        readonly downloadAttachment?: EmailProvider['downloadAttachment'];
        readonly html?: string[];
        readonly template?: string;
      }

      async function saveWithAttachments(params: SaveWithAttachmentsParams): Promise<ObsidianApp> {
        const emailProvider = createMockEmailProvider({
          downloadAttachment: params.downloadAttachment ?? vi.fn(async () => {
            await noopAsync();
            return new ArrayBuffer(8);
          }),
          getMessage: vi.fn(async () => {
            await noopAsync();
            return { ...createFullMessage(), attachments: params.attachments, hasAttachments: true, html: params.html ?? [] };
          })
        });
        const app = createMockApp();
        const noteCreator = new EmailNoteCreator({
          app,
          emailProvider,
          pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
          pluginSettingsComponent: createMockPluginSettingsComponent({
            emailNotePathTemplate: 'Emails/Note',
            emailNoteTemplate: params.template ?? '{{body}}\n{{attachments}}'
          })
        });

        await noteCreator.saveEmailAsNote(createMessage());
        return app;
      }

      it('should create the note before working out where its attachments go, then fill it', async () => {
        const app = await saveWithAttachments({ attachments: [{ contentType: 'image/png', filename: 'photo.png', id: 'att1' }] });

        expect(app.vault.create).toHaveBeenCalledOnce();
        expect(app.vault.create).toHaveBeenCalledWith('Emails/Note.md', '');
        const [createOrder] = vi.mocked(app.vault.create).mock.invocationCallOrder;
        const [attachmentPathOrder] = vi.mocked(app.fileManager.getAvailablePathForAttachment).mock.invocationCallOrder;
        expect(createOrder).toBeLessThan(ensureNonNullable(attachmentPathOrder));
        expect(app.fileManager.getAvailablePathForAttachment).toHaveBeenCalledWith('photo.png', 'Emails/Note.md');
        expect(app.vault.modify).toHaveBeenCalledWith({ path: 'Emails/Note.md' }, 'body\n![[photo.png]]');
      });

      it('should give a nameless part the extension of its type', async () => {
        const app = await saveWithAttachments({
          attachments: [
            { contentType: 'image/png', filename: 'noname', id: 'att1' },
            { contentType: 'application/octet-stream', filename: 'noname', id: 'att2' }
          ]
        });

        expect(app.fileManager.getAvailablePathForAttachment).toHaveBeenCalledWith('noname.png', 'Emails/Note.md');
        expect(app.fileManager.getAvailablePathForAttachment).toHaveBeenCalledWith('noname', 'Emails/Note.md');
        expect(getNoteContent(app)).toBe('body\n![[noname.png]]\n![[noname]]');
      });

      it('should not list an inline part again under the attachments', async () => {
        const app = await saveWithAttachments({
          attachments: [
            { contentType: 'image/png', filename: 'logo.png', id: 'ATTACH000001' },
            { contentType: 'application/pdf', filename: 'doc.pdf', id: 'ATTACH000002' }
          ],
          html: ['<div><img src="attachment:ATTACH000001" alt="logo.png"><p>Text</p></div>']
        });

        expect(getNoteContent(app)).toBe('![[logo.png]]Text\n![[doc.pdf]]');
      });

      it('should delete the note it created when saving an attachment fails', async () => {
        const downloadAttachment = vi.fn(async (params: EmailProviderDownloadAttachmentParams) => {
          await noopAsync();
          if (params.attachmentId === 'att2') {
            throw new Error('download failed');
          }
          return new ArrayBuffer(8);
        });

        const app = createMockApp();
        const noteCreator = new EmailNoteCreator({
          app,
          emailProvider: createMockEmailProvider({
            downloadAttachment,
            getMessage: vi.fn(async () => {
              await noopAsync();
              return {
                ...createFullMessage(),
                attachments: [
                  { contentType: 'image/png', filename: 'a.png', id: 'att1' },
                  { contentType: 'image/png', filename: 'b.png', id: 'att2' }
                ],
                hasAttachments: true
              };
            })
          }),
          pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
          pluginSettingsComponent: createMockPluginSettingsComponent({ emailNotePathTemplate: 'Emails/Note' })
        });

        await expect(noteCreator.saveEmailAsNote(createMessage())).rejects.toThrow('download failed');
        expect(app.fileManager.trashFile).toHaveBeenCalledWith({ path: 'Emails/Note.md' });
        expect(app.vault.modify).not.toHaveBeenCalled();
      });

      it('should not delete anything when it fails before the note exists', async () => {
        const app = createMockApp();
        const noteCreator = new EmailNoteCreator({
          app,
          emailProvider: createMockEmailProvider({
            downloadAttachment: vi.fn(async () => {
              await noopAsync();
              throw new Error('download failed');
            }),
            getMessage: vi.fn(async () => {
              await noopAsync();
              return { ...createFullMessage(), attachments: [{ contentType: 'image/png', filename: 'a.png', id: 'att1' }], hasAttachments: true };
            })
          }),
          pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
          pluginSettingsComponent: createMockPluginSettingsComponent()
        });

        await expect(noteCreator.saveEmailAsNote(createMessage())).rejects.toThrow('download failed');
        expect(app.vault.create).not.toHaveBeenCalled();
        expect(app.fileManager.trashFile).not.toHaveBeenCalled();
      });
    });

    it('should use fallback name when inline attachment has empty alt', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: ['<div><img src="attachment:UNKNOWN" alt=""></div>'],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: '',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body}}' });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining('![[attachment]]')
      );
    });

    it('should not create folder when path has no directory', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Body',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNotePathTemplate: '{{subject}}' });
      vi.mocked(app.vault.getAvailablePath).mockReturnValue('Test.md');
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.createFolder).not.toHaveBeenCalled();
      expect(app.vault.create).toHaveBeenCalledWith('Test.md', expect.any(String));
    });

    it('should use available path from vault when note file already exists', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'a@b.com', name: '' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject: 'Test',
            text: 'Body',
            to: []
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNotePathTemplate: 'Emails/{{subject}}' });
      vi.mocked(app.vault.getAvailablePath).mockReturnValue('Emails/Test 2.md');
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(app.vault.getAvailablePath).toHaveBeenCalledWith('Emails/Test', 'md');
      expect(app.vault.create).toHaveBeenCalledWith(
        'Emails/Test 2.md',
        expect.any(String)
      );
    });

    it('should expand date format in content template', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: 'Date: {{date:YYYY-MM-DD}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await creator.saveEmailAsNote(createMessage());

      expect(app.vault.create).toHaveBeenCalledWith(
        expect.any(String),
        'Date: 2026-01-01'
      );
    });

    it('should throw when attachments token has format', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{attachments:foo}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('Attachments token does not support format: foo');
    });

    it('should throw when attachments token is used in path template', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNotePathTemplate: '{{attachments}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('Attachments token is not supported in path template');
    });

    it('should throw when body token has format', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{body:foo}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('Body token does not support format: foo');
    });

    it('should throw when body token is used in path template', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNotePathTemplate: '{{body}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('Body token is not supported in path template');
    });

    it('should throw when cc token has format', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{cc:foo}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('CC token does not support format: foo');
    });

    it('should throw when from token has format', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{from:foo}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('From token does not support format: foo');
    });

    it('should throw when subject token has format', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{subject:foo}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('Subject token does not support format: foo');
    });

    it('should throw when to token has format', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{to:foo}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('To token does not support format: foo');
    });

    it('should throw when unknown token is used', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage({ subject: 'Test' });
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({ emailNoteTemplate: '{{unknown}}' });
      const creator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await expect(creator.saveEmailAsNote(createMessage())).rejects.toThrow('Unknown token: unknown');
    });
  });

  // cSpell:ignore Assunto Asunto Betreff Bianchi Gesendet Inviato Januar mercoledì Montag Oggetto Rossi settembre stoccaggio
  describe('forwarded email extraction', () => {
    interface SaveForwardedEmailParams {
      readonly subject?: string;
      readonly template?: string;
      readonly text: string;
    }

    async function saveForwardedEmail(params: SaveForwardedEmailParams): Promise<string> {
      const subject = params.subject ?? 'FW: Subject';
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return {
            attachments: [],
            cc: [{ address: 'forwarder-cc@example.com', name: '' }],
            createdAt: '2026-01-01T00:00:00+00:00',

            from: { address: 'forwarder@example.com', name: 'Forwarder' },
            hasAttachments: false,
            html: [],
            id: 'msg1',
            seen: false,

            subject,
            text: params.text,
            to: [{ address: 'me@mail.tm', name: '' }]
          };
        })
      });
      const app = createMockApp();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailNoteTemplate: params.template ?? '{{from}} | {{to}} | {{cc}} | {{subject}} | {{body}}',
        shouldExtractForwardedEmail: true
      });
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });

      await noteCreator.saveEmailAsNote(createMessage({ subject }));

      return castTo<string>(vi.mocked(app.vault.create).mock.calls[0]?.[1]);
    }

    it('should extract the original sender and recipients from an Italian Outlook forward converted from HTML', async () => {
      const content = await saveForwardedEmail({
        subject: 'I: sistema di stoccaggio',
        // The shape turndown gives Outlook's HTML header block: bold labels, hard breaks, and escaped `_` and `>`.
        text: [
          '  ',
          '',
          'Forwarder signature',
          '',
          '---',
          '',
          String.raw`**Da:** Mario Rossi <[mario.rossi@test.com](mailto:mario.rossi@test.com)\>  `,
          '**Inviato:** mercoledì 23 settembre 2026 09:07  ',
          String.raw`**A:** Luigi.Verdi <[luigi.verdi@test.com](mailto:luigi.verdi@test.com)\>; Forwarder <[forwarder@example.com](mailto:forwarder@example.com)\>  `,
          String.raw`**Cc:** Anna Bianchi <[anna\_bianchi@test.com](mailto:anna_bianchi@test.com)\>  `,
          '**Oggetto:** RE: sistema di stoccaggio',
          '',
          'Original content'
        ].join('\n')
      });

      expect(content).toBe(
        'Mario Rossi <mario.rossi@test.com> | Luigi.Verdi <luigi.verdi@test.com>, Forwarder <forwarder@example.com> | '
          + 'Anna Bianchi <anna_bianchi@test.com> | RE: sistema di stoccaggio | Original content'
      );
    });

    it('should extract the original sender and recipients from a macOS Outlook forward converted from HTML', async () => {
      const content = await saveForwardedEmail({
        subject: 'FW: Pilots and Handoffs',
        // The shape turndown gives macOS Outlook's HTML header block: Date rather than Sent, and a From line naming a delegate.
        text: [
          'Sharing for the second item in particular.',
          '',
          String.raw`**From:** Team List <list@test.com> on behalf of Jane Original <[jane\_original@test.com](mailto:jane_original@test.com)\>  `,
          '**Date:** Thursday, August 20, 2026 at 11:30 AM  ',
          String.raw`**To:** Its Team <[its@test.com](mailto:its@test.com)\>; Meg L <[meg@test.com](mailto:meg@test.com)\>  `,
          '**Subject:** Pilots and Handoffs',
          '',
          'Original content'
        ].join('\n')
      });

      expect(content).toBe(
        'Team List <list@test.com> on behalf of Jane Original <jane_original@test.com> | Its Team <its@test.com>, Meg L <meg@test.com> | '
          + ' | Pilots and Handoffs | Original content'
      );
    });

    it('should extract the Cc line from an English Outlook forward', async () => {
      const content = await saveForwardedEmail({
        text: 'From: Original <orig@test.com>\r\nSent: Monday, January 1, 2024\r\nTo: dest@test.com\r\nCc: copy@test.com\r\nSubject: Original Subject\r\n\r\nBody'
      });

      expect(content).toBe('Original <orig@test.com> | dest@test.com | copy@test.com | Original Subject | Body');
    });

    it('should read a label bolded without its colon', async () => {
      const content = await saveForwardedEmail({
        text: '**Von**: Original <orig@test.com>\n**Gesendet**: Montag, 1. Januar 2024\n**An**: dest@test.com\n**Betreff**: Betreff\n\nBody'
      });

      expect(content).toBe('Original <orig@test.com> | dest@test.com |  | Betreff | Body');
    });

    it('should clear the forwarder cc and keep the forwarder to when the original header has neither line', async () => {
      const content = await saveForwardedEmail({
        text: 'From: Original <orig@test.com>\nSent: Monday, January 1, 2024\nSubject: Original Subject\n\nBody'
      });

      expect(content).toBe('Original <orig@test.com> | me@mail.tm |  | Original Subject | Body');
    });

    it('should end the header block at a repeated field', async () => {
      const content = await saveForwardedEmail({
        text: 'From: Original <orig@test.com>\nSent: Monday, January 1, 2024\nSubject: Original Subject\nSubject: not a header\n\nBody'
      });

      expect(content).toBe('Original <orig@test.com> | me@mail.tm |  | Original Subject | Subject: not a header\n\nBody');
    });

    it('should skip a From line that does not start a full header block', async () => {
      const content = await saveForwardedEmail({
        text: 'From: someone mentioned in passing\nNote: unrelated\n\nFrom: Original <orig@test.com>\nSent: Monday, January 1, 2024\nSubject: Original Subject\nBody right after'
      });

      expect(content).toBe('Original <orig@test.com> | me@mail.tm |  | Original Subject | Body right after');
    });

    it('should keep the message as-is when no line of it is a forward header', async () => {
      const content = await saveForwardedEmail({
        subject: 'Plain',
        text: 'Hello\nFrom: someone\nThanks'
      });

      expect(content).toBe('Forwarder <forwarder@example.com> | me@mail.tm | forwarder-cc@example.com | Plain | Hello\nFrom: someone\nThanks');
    });

    it('should extract the Cc line from a Gmail forward header', async () => {
      const content = await saveForwardedEmail({
        subject: 'Fwd: Original Subject',
        text: '---------- Forwarded message ---------\nFrom: Original <orig@test.com>\nDate: Mon, 1 Jan 2024\nSubject: Original Subject\nTo: dest@test.com\nCc: copy@test.com\n\nBody'
      });

      expect(content).toBe('Original <orig@test.com> | dest@test.com | copy@test.com | Original Subject | Body');
    });

    it('should clear the forwarder cc when a Gmail forward header has no Cc line', async () => {
      const content = await saveForwardedEmail({
        subject: 'Fwd: Original Subject',
        text: '---------- Forwarded message ---------\nFrom: Original <orig@test.com>\nDate: Mon, 1 Jan 2024\nSubject: Original Subject\nTo: dest@test.com\n\nBody'
      });

      expect(content).toBe('Original <orig@test.com> | dest@test.com |  | Original Subject | Body');
    });

    it.each([
      ['I: Oggetto', 'Oggetto'],
      ['WG: Betreff', 'Betreff'],
      ['TR: Objet', 'Objet'],
      ['RV: Asunto', 'Asunto'],
      ['ENC: Assunto', 'Assunto'],
      ['fw: lower case', 'lower case']
    ])('should strip the forward prefix from %s', async (subject, expectedSubject) => {
      const content = await saveForwardedEmail({ subject, template: '{{subject}}', text: 'Plain body without forward headers' });

      expect(content).toBe(expectedSubject);
    });
  });

  describe('original email', () => {
    const EML_SOURCE = 'From: a@b.com\r\nSubject: Test\r\n\r\nbody';

    interface SaveWithOriginalEmailParams {
      readonly source?: string;
      readonly template: string;
    }

    interface SaveWithOriginalEmailResult {
      readonly app: ObsidianApp;
      readonly content: unknown;
      readonly emailProvider: EmailProvider;
    }

    async function saveWithOriginalEmail(params: SaveWithOriginalEmailParams): Promise<SaveWithOriginalEmailResult> {
      const emailProvider = createMockEmailProvider({
        downloadMessageSource: vi.fn(async () => {
          await noopAsync();
          return new TextEncoder().encode(params.source ?? EML_SOURCE).buffer;
        }),
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage();
        })
      });
      const app = createMockApp();
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({
          emailNotePathTemplate: 'Emails/Note',
          emailNoteTemplate: params.template,
          shouldSaveOriginalEmail: true
        })
      });

      await noteCreator.saveEmailAsNote(createMessage());

      return { app, content: getNoteContent(app), emailProvider };
    }

    it('should not download the source when the setting is off', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage();
        })
      });
      const app = createMockApp();
      const noteCreator = new EmailNoteCreator({
        app,
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailNoteTemplate: '[{{originalEmail}}] [{{attachments}}]' })
      });

      await noteCreator.saveEmailAsNote(createMessage());

      expect(emailProvider.downloadMessageSource).not.toHaveBeenCalled();
      expect(app.vault.createBinary).not.toHaveBeenCalled();
      expect(app.vault.create).toHaveBeenCalledWith(expect.any(String), '[] []');
    });

    it('should save the source as an .eml named after the note, placed like an attachment', async () => {
      const { app, emailProvider } = await saveWithOriginalEmail({ template: '{{body}}' });

      expect(emailProvider.downloadMessageSource).toHaveBeenCalledWith('msg1');
      expect(app.fileManager.getAvailablePathForAttachment).toHaveBeenCalledWith('Note.eml', 'Emails/Note.md');
      const [emlPath, emlData] = vi.mocked(app.vault.createBinary).mock.calls[0] ?? [];
      expect(emlPath).toBe('Emails/Note.eml');
      expect(new TextDecoder().decode(emlData)).toBe(EML_SOURCE);
    });

    it('should render the link where the originalEmail token stands, and keep it out of the attachments', async () => {
      const { content } = await saveWithOriginalEmail({ template: 'original: "{{originalEmail}}"\n[{{attachments}}]' });

      expect(content).toBe('original: "[[Note.eml]]"\n[]');
    });

    it('should list the link at the top of the attachments when the template has no originalEmail token', async () => {
      const { content } = await saveWithOriginalEmail({ template: '{{body}}\n\n{{attachments}}' });

      expect(content).toBe('body\n\n[[Note.eml]]');
    });

    it('should save nothing when the provider returns an empty source', async () => {
      const { app, content } = await saveWithOriginalEmail({ source: '', template: '[{{originalEmail}}] [{{attachments}}]' });

      expect(app.vault.createBinary).not.toHaveBeenCalled();
      expect(content).toBe('[] []');
    });

    it('should reject a format on the originalEmail token', async () => {
      await expect(saveWithOriginalEmail({ template: '{{originalEmail:X}}' })).rejects.toThrow('Original email token does not support format: X');
    });

    it('should reject the originalEmail token in the path template', async () => {
      const emailProvider = createMockEmailProvider({
        getMessage: vi.fn(async () => {
          await noopAsync();
          return createFullMessage();
        })
      });
      const noteCreator = new EmailNoteCreator({
        app: createMockApp(),
        emailProvider,
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailNotePathTemplate: 'Emails/{{originalEmail}}' })
      });

      await expect(noteCreator.saveEmailAsNote(createMessage())).rejects.toThrow('Original email token is not supported in path template');
    });
  });
});
