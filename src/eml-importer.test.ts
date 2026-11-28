import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type {
  TFile,
  TFolder
} from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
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

import {
  collectEmlFiles,
  EmlImporter
} from './eml-importer.ts';
import { PluginSettings } from './plugin-settings.ts';

const PATH_TEMPLATE = 'Emails/{{subject}}';
const NOTE_TEMPLATE = 'From: {{from}}\nSubject: {{subject}}\nDate: {{date:YYYY-MM-DD}}\n{{originalEmail}}\n{{attachments}}\n{{body}}';

interface Context {
  readonly app: App;
  readonly importer: EmlImporter;
  readonly settings: PluginSettings;
  readonly showNotice: ReturnType<typeof vi.fn>;
}

describe('collectEmlFiles', () => {
  it('should take an .eml file, skip any other file and walk a folder', async () => {
    const { app } = createContext();
    await app.vault.createFolder('Mail');
    await app.vault.createFolder('Mail/Nested');
    const first = castTo<TFile>(await app.vault.create('Mail/a.eml', 'x'));
    const second = castTo<TFile>(await app.vault.create('Mail/Nested/b.EML', 'x'));
    const other = castTo<TFile>(await app.vault.create('Mail/c.md', 'x'));

    expect(collectEmlFiles(first)).toEqual([first]);
    expect(collectEmlFiles(other)).toEqual([]);
    const folder = castTo<TFolder>(ensureNonNullable(app.vault.getFolderByPath('Mail')));
    expect(collectEmlFiles(folder).map((file) => file.path).sort()).toEqual([first.path, second.path].sort());
  });
});

describe('EmlImporter', () => {
  let context: Context;

  beforeEach(() => {
    context = createContext();
  });

  it('should turn a vault .eml file into a note that links the file and opens', async () => {
    const { app, importer, showNotice } = context;
    const emlFile = await createEmlFile(app, 'receipt.eml', buildEml({ subject: 'Receipt' }));
    const openFile = vi.fn();
    vi.spyOn(app.workspace, 'getLeaf').mockReturnValue(castTo({ openFile }));
    // The real link keeps a non-markdown extension; the mock's drops it, so the link is pinned here.
    const generateMarkdownLink = vi.spyOn(app.fileManager, 'generateMarkdownLink').mockReturnValue('[[receipt.eml]]');

    await importer.importVaultFiles([emlFile]);

    const note = ensureNonNullable(app.vault.getFileByPath('Emails/Receipt.md'));
    const content = await app.vault.read(note);
    expect(content).toContain('From: Alice <alice@example.com>');
    expect(content).toContain('Subject: Receipt');
    expect(content).toContain('Date: 2026-03-03');
    expect(content).toContain('[[receipt.eml]]');
    expect(generateMarkdownLink).toHaveBeenCalledWith(emlFile, 'Emails/Receipt.md');
    expect(content).toContain('Hello from an .eml file.');
    expect(app.vault.getFiles().filter((file) => file.extension === 'eml')).toHaveLength(1);
    expect(showNotice).toHaveBeenCalledWith('Imported 1 email as notes.');
    expect(openFile).toHaveBeenCalledWith(note);
  });

  it('should save a copy of a device file and its attachments', async () => {
    const { app, importer, showNotice } = context;
    const openFile = vi.fn();
    vi.spyOn(app.workspace, 'getLeaf').mockReturnValue(castTo({ openFile }));
    const file = new File([buildEml({ attachment: 'notes.txt', subject: 'From device' })], 'device.eml', { lastModified: 0 });

    await importer.importDeviceFiles([file]);

    const note = ensureNonNullable(app.vault.getFileByPath('Emails/From device.md'));
    const content = await app.vault.read(note);
    expect(content).toContain('[[From device.eml]]');
    expect(content).toContain('![[notes.txt]]');
    const paths = app.vault.getFiles().map((vaultFile) => vaultFile.name);
    expect(paths).toContain('From device.eml');
    expect(paths).toContain('notes.txt');
    expect(showNotice).toHaveBeenCalledWith('Imported 1 email as notes.');
    expect(openFile).toHaveBeenCalledWith(note);
  });

  it('should leave the original out when Save original email is off', async () => {
    const { app, importer, settings } = context;
    settings.shouldSaveOriginalEmail = false;
    vi.spyOn(app.workspace, 'getLeaf').mockReturnValue(castTo({ openFile: vi.fn() }));
    const emlFile = await createEmlFile(app, 'plain.eml', buildEml({ subject: 'No link' }));

    await importer.importVaultFiles([emlFile]);

    const content = await app.vault.read(ensureNonNullable(app.vault.getFileByPath('Emails/No link.md')));
    expect(content).not.toContain('plain.eml');
  });

  it('should import a batch without opening a note and name the files that failed', async () => {
    const { app, importer, showNotice } = context;
    const getLeaf = vi.spyOn(app.workspace, 'getLeaf');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(vi.fn());
    const first = await createEmlFile(app, 'one.eml', buildEml({ subject: 'One' }));
    const second = await createEmlFile(app, 'two.eml', buildEml({ subject: 'Two' }));
    const broken = await createEmlFile(app, 'broken.eml', buildEml({ subject: 'Broken' }));
    vi.spyOn(app.vault, 'readBinary').mockImplementation(async (file) => {
      await noopAsync();
      if (file.path === broken.path) {
        throw new Error('unreadable');
      }
      return new TextEncoder().encode(buildEml({ subject: file.path === first.path ? 'One' : 'Two' })).buffer;
    });

    await importer.importVaultFiles([first, second, broken]);

    expect(app.vault.getFileByPath('Emails/One.md')).not.toBeNull();
    expect(app.vault.getFileByPath('Emails/Two.md')).not.toBeNull();
    expect(showNotice).toHaveBeenCalledWith('Imported 2 emails as notes.\nCould not import broken.eml. The console has the details.');
    expect(consoleError).toHaveBeenCalledWith('Could not import the email file broken.eml', expect.any(Error));
    expect(getLeaf).not.toHaveBeenCalled();
  });

  it('should say so when every file fails', async () => {
    const { importer, showNotice } = context;
    vi.spyOn(console, 'error').mockImplementation(vi.fn());
    const file = castTo<File>({
      arrayBuffer: vi.fn(async () => {
        await noopAsync();
        throw new Error('gone');
      }),
      lastModified: 0,
      name: 'gone.eml'
    });

    await importer.importDeviceFiles([file]);

    expect(showNotice).toHaveBeenCalledWith('Could not import gone.eml. The console has the details.');
  });

  it('should say so when there is nothing to import', async () => {
    const { importer, showNotice } = context;

    await importer.importVaultFiles([]);

    expect(showNotice).toHaveBeenCalledWith('No .eml files to import.');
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
  settings.emailNotePathTemplate = PATH_TEMPLATE;
  settings.emailNoteTemplate = NOTE_TEMPLATE;
  settings.shouldSaveOriginalEmail = true;
  settings.shouldExtractForwardedEmail = false;
  const showNotice = vi.fn();
  const importer = new EmlImporter({
    app: app.asOriginalType__(),
    pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice }),
    pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings })
  });
  return { app, importer, settings, showNotice };
}

async function createEmlFile(app: App, path: string, eml: string): Promise<TFile> {
  const file = await app.vault.createBinary(path, new TextEncoder().encode(eml).buffer);
  return castTo<TFile>(file);
}
