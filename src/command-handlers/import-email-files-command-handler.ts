import type { AbstractFileCommandHandlerShouldAddToAbstractFileMenuParams } from '@mnaoumov/obsidian-lib/command-handlers/abstract-file-command-handler';
import type { TAbstractFile } from 'obsidian';

import { AbstractFileCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/abstract-file-command-handler';

import type { EmlImporter } from '../eml-importer.ts';

import { collectEmlFiles } from '../eml-importer.ts';

/**
 * Imports the `.eml` files of a file-menu target: one `.eml` file, a folder holding some, or a selection of either.
 */
export class ImportEmailFilesCommandHandler extends AbstractFileCommandHandler {
  public constructor(private readonly emlImporter: EmlImporter) {
    super({
      icon: 'mail-plus',
      id: 'import-email-files',
      name: 'Import email files'
    });
  }

  protected override canExecuteAbstractFile(abstractFile: TAbstractFile): boolean {
    return collectEmlFiles(abstractFile).length > 0;
  }

  // A selection qualifies when any part of it holds an `.eml` file; the rest is skipped rather than refusing the lot.
  protected override canExecuteAbstractFiles(abstractFiles: TAbstractFile[]): boolean {
    return abstractFiles.some((abstractFile) => this.canExecuteAbstractFile(abstractFile));
  }

  protected override async executeAbstractFile(abstractFile: TAbstractFile): Promise<void> {
    await this.emlImporter.importVaultFiles(collectEmlFiles(abstractFile));
  }

  // One import for the whole selection, so it ends in one notice rather than one per selected item.
  protected override async executeAbstractFiles(abstractFiles: TAbstractFile[]): Promise<void> {
    const files = new Set(abstractFiles.flatMap((abstractFile) => collectEmlFiles(abstractFile)));
    await this.emlImporter.importVaultFiles([...files]);
  }

  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- Override must keep the base param type.
  protected override shouldAddToAbstractFileMenu(params: AbstractFileCommandHandlerShouldAddToAbstractFileMenuParams): boolean {
    super.shouldAddToAbstractFileMenu(params);
    // Saved email files are found in the file explorer, so its context menu is the way in; canExecuteAbstractFile picks the targets.
    return true;
  }
}
