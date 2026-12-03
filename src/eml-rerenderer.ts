import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type {
  App,
  Reference,
  TAbstractFile
} from 'obsidian';

import { confirm } from '@mnaoumov/obsidian-lib/modals/confirm';
import {
  getLinkpath,
  TFile,
  TFolder
} from 'obsidian';

import type { PluginSettingsComponent } from './plugin-settings-component.ts';

import { EmailNoteCreator } from './email-note-creator.ts';
import { EML_EXTENSION } from './eml-importer.ts';
import { EmlFileEmailProvider } from './providers/eml-file/eml-file-email-provider.ts';

const MARKDOWN_EXTENSION = 'md';

interface EmlRerendererConstructorParams {
  readonly app: App;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface LinkedFiles {
  readonly originalEmailFile: null | TFile;
  readonly otherFiles: readonly TFile[];
}

/**
 * Rebuilds email notes from the `.eml` files they link, so a template or converter change reaches mail already imported,
 * with no server round trip.
 */
export class EmlRerenderer {
  private readonly app: App;
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;

  public constructor(params: EmlRerendererConstructorParams) {
    this.app = params.app;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
  }

  /**
   * Lists the notes a file-menu target holds that can be re-rendered: the note itself, or every such note under a folder.
   *
   * @param abstractFile - The file or folder.
   * @returns The notes that link an `.eml` file, in vault order.
   */
  public collectNotes(abstractFile: TAbstractFile): TFile[] {
    if (abstractFile instanceof TFile) {
      return abstractFile.extension === MARKDOWN_EXTENSION && this.getLinkedFiles(abstractFile).originalEmailFile ? [abstractFile] : [];
    }
    /* v8 ignore start -- A vault entry is always a file or a folder. */
    if (!(abstractFile instanceof TFolder)) {
      return [];
    }
    /* v8 ignore stop */
    return abstractFile.children.flatMap((child) => this.collectNotes(child));
  }

  /**
   * Rebuilds each note from the `.eml` file it links, in place, after one confirmation.
   *
   * @param notes - The notes to rebuild.
   */
  public async rerenderNotes(notes: readonly TFile[]): Promise<void> {
    if (notes.length === 0) {
      this.pluginNoticeComponent.showNotice('No email notes that link their original email.');
      return;
    }

    const isConfirmed = await confirm({
      app: this.app,
      message: `This rebuilds ${formatCount(notes.length)} from the original email, with the current templates and settings. `
        + 'Each note keeps its path, but its content is replaced, so edits made to it are lost. '
        + 'The File recovery core plugin, when it is on, keeps the previous version.',
      okButtonText: 'Re-render',
      title: 'Re-render email notes'
    });
    if (!isConfirmed) {
      return;
    }

    let rerenderedCount = 0;
    const failedPaths: string[] = [];
    for (const note of notes) {
      try {
        await this.rerenderNote(note);
        rerenderedCount++;
      } catch (error) {
        console.error(`Could not re-render the email note ${note.path}`, error);
        failedPaths.push(note.path);
      }
    }

    const messages: string[] = [];
    if (rerenderedCount > 0) {
      messages.push(`Re-rendered ${formatCount(rerenderedCount)}.`);
    }
    if (failedPaths.length > 0) {
      messages.push(`Could not re-render ${failedPaths.join(', ')}. The console has the details.`);
    }
    this.pluginNoticeComponent.showNotice(messages.join('\n'));
  }

  private getLinkedFiles(note: TFile): LinkedFiles {
    const cache = this.app.metadataCache.getFileCache(note);
    const references: Reference[] = [...(cache?.links ?? []), ...(cache?.embeds ?? []), ...(cache?.frontmatterLinks ?? [])];
    const files = new Set<TFile>();
    for (const reference of references) {
      const file = this.app.metadataCache.getFirstLinkpathDest(getLinkpath(reference.link), note.path);
      if (file) {
        files.add(file);
      }
    }

    let originalEmailFile: null | TFile = null;
    const otherFiles: TFile[] = [];
    for (const file of files) {
      if (file.extension.toLowerCase() === EML_EXTENSION) {
        originalEmailFile ??= file;
      } else if (file.extension !== MARKDOWN_EXTENSION) {
        otherFiles.push(file);
      }
    }
    return { originalEmailFile, otherFiles };
  }

  private async rerenderNote(note: TFile): Promise<void> {
    const { originalEmailFile, otherFiles } = this.getLinkedFiles(note);
    if (!originalEmailFile) {
      throw new Error(`The note ${note.path} no longer links an .eml file.`);
    }

    const emailProvider = await EmlFileEmailProvider.parse({
      fallbackDate: new Date(originalEmailFile.stat.mtime),
      source: await this.app.vault.readBinary(originalEmailFile)
    });
    const emailNoteCreator = new EmailNoteCreator({
      app: this.app,
      emailProvider,
      pluginNoticeComponent: this.pluginNoticeComponent,
      pluginSettingsComponent: this.pluginSettingsComponent
    });
    await emailNoteCreator.rerenderNote({
      message: emailProvider.message,
      note,
      originalEmailFile,
      reusableFiles: otherFiles
    });
  }
}

function formatCount(count: number): string {
  return count === 1 ? '1 email note' : `${String(count)} email notes`;
}
