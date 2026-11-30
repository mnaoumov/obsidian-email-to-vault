import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type {
  TFile,
  TFolder
} from 'obsidian';

import { confirm } from '@mnaoumov/obsidian-lib/modals/confirm';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from './plugin-settings-component.ts';

import { EmlRerenderer } from './eml-rerenderer.ts';
import { PluginSettings } from './plugin-settings.ts';

vi.mock('@mnaoumov/obsidian-lib/modals/confirm', () => ({
  confirm: vi.fn()
}));

const NOTE_TEMPLATE = 'Re-rendered\nFrom: {{from}}\nSubject: {{subject}}\n{{originalEmail}}\n{{attachments}}\n{{body}}';

interface Context {
  readonly app: App;
  readonly rerenderer: EmlRerenderer;
  readonly settings: PluginSettings;
  readonly showNotice: ReturnType<typeof vi.fn>;
}

describe('EmlRerenderer', () => {
  let context: Context;

  beforeEach(() => {
    vi.mocked(confirm).mockReset();
    context = createContext();
  });

  describe('collectNotes', () => {
    it('should take a note that links an .eml file, skip any other file and walk a folder', async () => {
      const { app, rerenderer } = context;
      await app.vault.createFolder('Mail');
      await app.vault.createFolder('Mail/Nested');
      const eml = await createEmlFile(app, 'Mail/a.eml', buildEml({ subject: 'A' }));
      const first = await createNote(app, 'Mail/First.md', '[[a.eml]]');
      const second = await createNote(app, 'Mail/Nested/Second.md', '![[a.eml]]');
      const plain = await createNote(app, 'Mail/Plain.md', 'No link here.');
      const empty = await createNote(app, 'Mail/Empty.md', '');
      vi.spyOn(app.metadataCache, 'getFileCache').mockImplementation((file) => file.path === empty.path ? null : app.metadataCache.getCache(file.path));

      expect(rerenderer.collectNotes(first)).toEqual([first]);
      expect(rerenderer.collectNotes(plain)).toEqual([]);
      expect(rerenderer.collectNotes(empty)).toEqual([]);
      expect(rerenderer.collectNotes(eml)).toEqual([]);
      const folder = castTo<TFolder>(ensureNonNullable(app.vault.getFolderByPath('Mail')));
      expect(rerenderer.collectNotes(folder).map((file) => file.path).sort()).toEqual([first.path, second.path].sort());
    });
  });

  describe('rerenderNotes', () => {
    it('should say so when there is nothing to re-render', async () => {
      const { rerenderer, showNotice } = context;

      await rerenderer.rerenderNotes([]);

      expect(showNotice).toHaveBeenCalledWith('No email notes that link their original email.');
      expect(confirm).not.toHaveBeenCalled();
    });

    it('should leave the note alone when the confirmation is cancelled', async () => {
      const { app, rerenderer, showNotice } = context;
      await createEmlFile(app, 'mail.eml', buildEml({ subject: 'Hello' }));
      const note = await createNote(app, 'Hello.md', 'Old content\n[[mail.eml]]');
      vi.mocked(confirm).mockResolvedValue(false);

      await rerenderer.rerenderNotes([note]);

      expect(await readNote(app, note)).toBe('Old content\n[[mail.eml]]');
      expect(showNotice).not.toHaveBeenCalled();
    });

    it('should rebuild the note in place, keep its .eml link and reuse an attachment it already has', async () => {
      const { app, rerenderer, settings, showNotice } = context;
      // The note keeps the link to its original even with the setting off: it was rebuilt from that file.
      settings.shouldSaveOriginalEmail = false;
      const eml = await createEmlFile(app, 'mail.eml', buildEml({ attachment: 'notes.txt', subject: 'Hello' }));
      await createEmlFile(app, 'other.eml', buildEml({ subject: 'Other' }));
      // Same size as the attachment but other bytes, then another size: neither is the attachment.
      await app.vault.createBinary('same-size.txt', new TextEncoder().encode('detached').buffer);
      await app.vault.createBinary('other-size.txt', new TextEncoder().encode('longer content').buffer);
      await app.vault.createBinary('notes 1.txt', new TextEncoder().encode('attached').buffer);
      await createNote(app, 'Linked note.md', 'x');
      const note = await createNote(
        app,
        'Hello.md',
        'Old content\n[[mail.eml]]\n[[other.eml]]\n[[Linked note]]\n[[Missing]]\n![[same-size.txt]]\n![[other-size.txt]]\n![[notes 1.txt]]'
      );
      const filesBefore = app.vault.getFiles().length;
      vi.mocked(confirm).mockResolvedValue(true);
      const generateMarkdownLink = vi.spyOn(app.fileManager, 'generateMarkdownLink').mockReturnValue('[[mail.eml]]');

      await rerenderer.rerenderNotes([note]);

      const content = await readNote(app, note);
      expect(content).toBe('Re-rendered\nFrom: Alice <alice@example.com>\nSubject: Hello\n[[mail.eml]]\n![[notes 1.txt]]\nHello from an .eml file.');
      expect(generateMarkdownLink).toHaveBeenCalledWith(eml, 'Hello.md');
      expect(app.vault.getFiles()).toHaveLength(filesBefore);
      expect(showNotice).toHaveBeenCalledWith('Re-rendered 1 email note.');
      expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ okButtonText: 'Re-render', title: 'Re-render email notes' }));
    });

    it('should save an attachment the note does not have yet', async () => {
      const { app, rerenderer } = context;
      await createEmlFile(app, 'mail.eml', buildEml({ attachment: 'notes.txt', subject: 'Hello' }));
      const note = await createNote(app, 'Hello.md', 'Old content\n[[mail.eml]]');
      vi.mocked(confirm).mockResolvedValue(true);
      vi.spyOn(app.fileManager, 'generateMarkdownLink').mockReturnValue('[[mail.eml]]');

      await rerenderer.rerenderNotes([note]);

      expect(await readNote(app, note)).toContain('![[notes.txt]]');
      expect(app.vault.getFiles().map((file) => file.name)).toContain('notes.txt');
    });

    it('should re-render a batch and name the notes that failed', async () => {
      const { app, rerenderer, showNotice } = context;
      const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn());
      await createEmlFile(app, 'one.eml', buildEml({ subject: 'One' }));
      await createEmlFile(app, 'two.eml', buildEml({ subject: 'Two' }));
      const first = await createNote(app, 'One.md', '[[one.eml]]');
      const second = await createNote(app, 'Two.md', '[[two.eml]]');
      // The link is gone by the time the note's turn comes.
      const unlinked = await createNote(app, 'Unlinked.md', 'No link.');
      vi.mocked(confirm).mockResolvedValue(true);
      vi.spyOn(app.fileManager, 'generateMarkdownLink').mockReturnValue('[[link]]');

      await rerenderer.rerenderNotes([first, second, unlinked]);

      expect(await readNote(app, first)).toContain('Subject: One');
      expect(await readNote(app, second)).toContain('Subject: Two');
      expect(showNotice).toHaveBeenCalledWith('Re-rendered 2 email notes.\nCould not re-render Unlinked.md. The console has the details.');
      expect(consoleError).toHaveBeenCalledWith('Could not re-render the email note Unlinked.md', expect.any(Error));
    });

    it('should say so when every note fails', async () => {
      const { app, rerenderer, showNotice } = context;
      vi.spyOn(console, 'error').mockImplementation(vi.fn());
      const unlinked = await createNote(app, 'Unlinked.md', 'No link.');
      vi.mocked(confirm).mockResolvedValue(true);

      await rerenderer.rerenderNotes([unlinked]);

      expect(showNotice).toHaveBeenCalledWith('Could not re-render Unlinked.md. The console has the details.');
    });
  });
});

interface BuildEmlParams {
  readonly attachment?: string;
  readonly subject: string;
}

function buildEml(params: BuildEmlParams): string {
  const headers = [
    'From: "Alice" <alice@example.com>',
    'To: bob@example.com',
    `Subject: ${params.subject}`,
    'Date: Tue, 03 Mar 2026 10:20:30 +0000',
    'MIME-Version: 1.0'
  ];
  if (!params.attachment) {
    return [...headers, 'Content-Type: text/plain', '', 'Hello from an .eml file.', ''].join('\r\n');
  }
  return [
    ...headers,
    'Content-Type: multipart/mixed; boundary="b"',
    '',
    '--b',
    'Content-Type: text/plain',
    '',
    'Hello from an .eml file.',
    '--b',
    'Content-Type: text/plain',
    `Content-Disposition: attachment; filename="${params.attachment}"`,
    '',
    'attached',
    '--b--',
    ''
  ].join('\r\n');
}

function createContext(): Context {
  const app = App.createConfigured__();
  const settings = new PluginSettings();
  settings.emailNoteTemplate = NOTE_TEMPLATE;
  settings.shouldSaveOriginalEmail = true;
  settings.shouldExtractForwardedEmail = false;
  const showNotice = vi.fn();
  const rerenderer = new EmlRerenderer({
    app: app.asOriginalType__(),
    pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice }),
    pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings })
  });
  return { app, rerenderer, settings, showNotice };
}

async function createEmlFile(app: App, path: string, eml: string): Promise<TFile> {
  return castTo<TFile>(await app.vault.createBinary(path, new TextEncoder().encode(eml).buffer));
}

async function createNote(app: App, path: string, content: string): Promise<TFile> {
  return castTo<TFile>(await app.vault.create(path, content));
}

async function readNote(app: App, note: TFile): Promise<string> {
  return app.vault.read(castTo(note));
}
