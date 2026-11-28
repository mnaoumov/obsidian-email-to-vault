import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type {
  App,
  TAbstractFile
} from 'obsidian';

import {
  TFile,
  TFolder
} from 'obsidian';

import type { PluginSettingsComponent } from './plugin-settings-component.ts';

import { EmailNoteCreator } from './email-note-creator.ts';
import { EmlFileEmailProvider } from './providers/eml-file/eml-file-email-provider.ts';

/**
 * The extension of a saved email file, as Obsidian reports `TFile.extension`: no dot.
 */
export const EML_EXTENSION = 'eml';

interface EmlImporterConstructorParams {
  readonly app: App;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface EmlSource {
  readonly fallbackDate: Date;
  readonly name: string;
  readonly readSource: () => Promise<ArrayBuffer>;
  // The vault file the email was read from, or `undefined` when it came from outside the vault.
  readonly vaultFile: TFile | undefined;
}

/**
 * Turns saved `.eml` files into email notes, through the same note path and body templates as fetched mail.
 */
export class EmlImporter {
  private readonly app: App;
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;

  public constructor(params: EmlImporterConstructorParams) {
    this.app = params.app;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
  }

  /**
   * Imports `.eml` files picked from the device. They are not in the vault, so "Save original email" saves a copy.
   *
   * @param files - The picked files.
   */
  public async importDeviceFiles(files: readonly File[]): Promise<void> {
    await this.importSources(files.map((file) => ({
      fallbackDate: new Date(file.lastModified),
      name: file.name,
      readSource: async (): Promise<ArrayBuffer> => file.arrayBuffer(),
      vaultFile: undefined
    })));
  }

  /**
   * Imports `.eml` files already in the vault. "Save original email" links each file where it is.
   *
   * @param files - The vault files.
   */
  public async importVaultFiles(files: readonly TFile[]): Promise<void> {
    await this.importSources(files.map((file) => ({
      fallbackDate: new Date(file.stat.mtime),
      name: file.path,
      readSource: async (): Promise<ArrayBuffer> => this.app.vault.readBinary(file),
      vaultFile: file
    })));
  }

  private async importSource(source: EmlSource): Promise<TFile> {
    const emailProvider = await EmlFileEmailProvider.parse({ fallbackDate: source.fallbackDate, source: await source.readSource() });
    const emailNoteCreator = new EmailNoteCreator({
      app: this.app,
      emailProvider,
      pluginNoticeComponent: this.pluginNoticeComponent,
      pluginSettingsComponent: this.pluginSettingsComponent
    });
    return emailNoteCreator.saveEmailAsNote(emailProvider.message, source.vaultFile);
  }

  private async importSources(sources: readonly EmlSource[]): Promise<void> {
    if (sources.length === 0) {
      this.pluginNoticeComponent.showNotice('No .eml files to import.');
      return;
    }

    const notes: TFile[] = [];
    const failedNames: string[] = [];
    for (const source of sources) {
      try {
        notes.push(await this.importSource(source));
      } catch (error) {
        console.error(`Could not import the email file ${source.name}`, error);
        failedNames.push(source.name);
      }
    }

    const messages: string[] = [];
    if (notes.length > 0) {
      messages.push(`Imported ${formatCount(notes.length)} as notes.`);
    }
    if (failedNames.length > 0) {
      messages.push(`Could not import ${failedNames.join(', ')}. The console has the details.`);
    }
    this.pluginNoticeComponent.showNotice(messages.join('\n'));

    // One email imported is one note to read, so it opens. A batch would open a tab per email, so it does not.
    const [onlyNote] = notes;
    if (notes.length === 1 && onlyNote) {
      await this.app.workspace.getLeaf('tab').openFile(onlyNote);
    }
  }
}

/**
 * Lists the `.eml` files a file-menu target holds: the file itself, or every `.eml` file anywhere under a folder.
 *
 * @param abstractFile - The file or folder.
 * @returns The `.eml` files, in vault order.
 */
export function collectEmlFiles(abstractFile: TAbstractFile): TFile[] {
  if (abstractFile instanceof TFile) {
    return checkIsEmlFileName(abstractFile.name) ? [abstractFile] : [];
  }
  /* v8 ignore start -- A vault entry is always a file or a folder. */
  if (!(abstractFile instanceof TFolder)) {
    return [];
  }
  /* v8 ignore stop */
  return abstractFile.children.flatMap((child) => collectEmlFiles(child));
}

function checkIsEmlFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(`.${EML_EXTENSION}`);
}

function formatCount(count: number): string {
  return count === 1 ? '1 email' : `${String(count)} emails`;
}
