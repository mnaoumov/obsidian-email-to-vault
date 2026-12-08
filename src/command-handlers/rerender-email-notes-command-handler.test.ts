import type {
  AbstractFileCommandHandlerShouldAddToAbstractFileMenuParams,
  AbstractFileCommandHandlerShouldAddToAbstractFilesMenuParams
} from '@mnaoumov/obsidian-lib/command-handlers/abstract-file-command-handler';
import type {
  TAbstractFile,
  TFile
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { EmlRerenderer } from '../eml-rerenderer.ts';

import { RerenderEmailNotesCommandHandler } from './rerender-email-notes-command-handler.ts';

// Exposes the protected hooks the file and files menus call.
class TestableHandler extends RerenderEmailNotesCommandHandler {
  public canExecuteFor(abstractFile: TAbstractFile): boolean {
    return this.canExecuteAbstractFile(abstractFile);
  }

  public canExecuteForAll(abstractFiles: TAbstractFile[]): boolean {
    return this.canExecuteAbstractFiles(abstractFiles);
  }

  public async executeFor(abstractFile: TAbstractFile): Promise<void> {
    await this.executeAbstractFile(abstractFile);
  }

  public async executeForAll(abstractFiles: TAbstractFile[]): Promise<void> {
    await this.executeAbstractFiles(abstractFiles);
  }

  public isOfferedInFileMenus(): boolean {
    return this.shouldAddToAbstractFileMenu(castTo<AbstractFileCommandHandlerShouldAddToAbstractFileMenuParams>({}))
      && this.shouldAddToAbstractFilesMenu(castTo<AbstractFileCommandHandlerShouldAddToAbstractFilesMenuParams>({ abstractFiles: [] }));
  }
}

const emailNote = castTo<TFile>({ path: 'Email.md' });
const otherNote = castTo<TFile>({ path: 'Other.md' });
const folder = castTo<TAbstractFile>({ path: 'Mail' });

describe('RerenderEmailNotesCommandHandler', () => {
  it('should have correct command properties', () => {
    const builtCommand = new RerenderEmailNotesCommandHandler(createRerenderer()).buildCommand();

    expect(builtCommand.id).toBe('rerender-email-notes');
    expect(builtCommand.name).toBe('Re-render email notes from original email');
    expect(builtCommand.icon).toBe('mail-check');
  });

  it('should be offered in the file menu and the multi-file menu', () => {
    const handler = new TestableHandler(createRerenderer());

    // Right-clicking an email note is the way in, so the item must not be left out of the context menus.
    expect(handler.isMenuCommand()).toBe(true);
    expect(handler.isOfferedInFileMenus()).toBe(true);
  });

  it('should offer itself only for a target holding an email note', () => {
    const handler = new TestableHandler(createRerenderer());

    expect(handler.canExecuteFor(emailNote)).toBe(true);
    expect(handler.canExecuteFor(folder)).toBe(true);
    expect(handler.canExecuteFor(otherNote)).toBe(false);
    expect(handler.canExecuteForAll([otherNote, emailNote])).toBe(true);
    expect(handler.canExecuteForAll([otherNote])).toBe(false);
  });

  it('should re-render the notes of one target', async () => {
    const rerenderer = createRerenderer();
    const handler = new TestableHandler(rerenderer);

    await handler.executeFor(folder);

    expect(rerenderer.rerenderNotes).toHaveBeenCalledWith([emailNote]);
  });

  it('should re-render a selection once, each note once', async () => {
    const rerenderer = createRerenderer();
    const handler = new TestableHandler(rerenderer);

    await handler.executeForAll([folder, emailNote, otherNote]);

    expect(rerenderer.rerenderNotes).toHaveBeenCalledOnce();
    expect(rerenderer.rerenderNotes).toHaveBeenCalledWith([emailNote]);
  });
});

function createRerenderer(): EmlRerenderer {
  return strictProxy<EmlRerenderer>({
    collectNotes: vi.fn((abstractFile: TAbstractFile) => abstractFile === otherNote ? [] : [emailNote]),
    rerenderNotes: vi.fn()
  });
}
