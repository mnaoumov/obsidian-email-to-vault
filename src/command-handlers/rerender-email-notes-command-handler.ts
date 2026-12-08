import type { AbstractFileCommandHandlerShouldAddToAbstractFileMenuParams } from '@mnaoumov/obsidian-lib/command-handlers/abstract-file-command-handler';
import type { TAbstractFile } from 'obsidian';

import { AbstractFileCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/abstract-file-command-handler';

import type { EmlRerenderer } from '../eml-rerenderer.ts';

/**
 * Rebuilds the email notes of a file-menu target from the `.eml` files they link: one note, a folder holding some, or a
 * selection of either.
 */
export class RerenderEmailNotesCommandHandler extends AbstractFileCommandHandler {
  public constructor(private readonly emlRerenderer: EmlRerenderer) {
    super({
      icon: 'mail-check',
      id: 'rerender-email-notes',
      name: 'Re-render email notes from original email'
    });
  }

  protected override canExecuteAbstractFile(abstractFile: TAbstractFile): boolean {
    return this.emlRerenderer.collectNotes(abstractFile).length > 0;
  }

  // A selection qualifies when any part of it holds an email note; the rest is skipped rather than refusing the lot.
  protected override canExecuteAbstractFiles(abstractFiles: TAbstractFile[]): boolean {
    return abstractFiles.some((abstractFile) => this.canExecuteAbstractFile(abstractFile));
  }

  protected override async executeAbstractFile(abstractFile: TAbstractFile): Promise<void> {
    await this.emlRerenderer.rerenderNotes(this.emlRerenderer.collectNotes(abstractFile));
  }

  // One confirmation and one notice for the whole selection, rather than one per selected item.
  protected override async executeAbstractFiles(abstractFiles: TAbstractFile[]): Promise<void> {
    const notes = new Set(abstractFiles.flatMap((abstractFile) => this.emlRerenderer.collectNotes(abstractFile)));
    await this.emlRerenderer.rerenderNotes([...notes]);
  }

  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- Override must keep the base param type.
  protected override shouldAddToAbstractFileMenu(params: AbstractFileCommandHandlerShouldAddToAbstractFileMenuParams): boolean {
    super.shouldAddToAbstractFileMenu(params);
    // A note, a folder or a selection is picked in the file explorer, so its context menu is the way in; canExecuteAbstractFile picks the targets.
    return true;
  }
}
