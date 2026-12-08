import type {
  AbstractFileCommandHandlerShouldAddToAbstractFileMenuParams,
  AbstractFileCommandHandlerShouldAddToAbstractFilesMenuParams
} from '@mnaoumov/obsidian-lib/command-handlers/abstract-file-command-handler';
import type {
  TAbstractFile,
  TFile
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { EmlImporter } from '../eml-importer.ts';

import { ImportEmailFilesCommandHandler } from './import-email-files-command-handler.ts';

// Exposes the protected hooks the file and files menus call.
class TestableHandler extends ImportEmailFilesCommandHandler {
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

describe('ImportEmailFilesCommandHandler', () => {
  it('should have correct command properties', () => {
    const builtCommand = new ImportEmailFilesCommandHandler(createImporter()).buildCommand();

    expect(builtCommand.id).toBe('import-email-files');
    expect(builtCommand.name).toBe('Import email files');
    expect(builtCommand.icon).toBe('mail-plus');
  });

  it('should be offered in the file menu and the multi-file menu', () => {
    const handler = new TestableHandler(createImporter());

    // Right-clicking a saved email file is the way in, so the item must not be left out of the context menus.
    expect(handler.isMenuCommand()).toBe(true);
    expect(handler.isOfferedInFileMenus()).toBe(true);
  });

  it('should offer itself for an .eml file or a folder holding one, and nothing else', async () => {
    const { emlFile, emptyFolder, folder, markdownFile } = await createVault();
    const handler = new TestableHandler(createImporter());

    expect(handler.canExecuteFor(emlFile)).toBe(true);
    expect(handler.canExecuteFor(folder)).toBe(true);
    expect(handler.canExecuteFor(markdownFile)).toBe(false);
    expect(handler.canExecuteFor(emptyFolder)).toBe(false);
    expect(handler.canExecuteForAll([markdownFile, emlFile])).toBe(true);
    expect(handler.canExecuteForAll([markdownFile, emptyFolder])).toBe(false);
  });

  it('should import the .eml files of one target', async () => {
    const { emlFile, folder } = await createVault();
    const importer = createImporter();
    const handler = new TestableHandler(importer);

    await handler.executeFor(folder);

    expect(importer.importVaultFiles).toHaveBeenCalledWith([emlFile]);
  });

  it('should import a selection once, each file once', async () => {
    const { emlFile, folder, markdownFile } = await createVault();
    const importer = createImporter();
    const handler = new TestableHandler(importer);

    await handler.executeForAll([folder, emlFile, markdownFile]);

    expect(importer.importVaultFiles).toHaveBeenCalledOnce();
    expect(importer.importVaultFiles).toHaveBeenCalledWith([emlFile]);
  });
});

interface Vault {
  readonly emlFile: TFile;
  readonly emptyFolder: TAbstractFile;
  readonly folder: TAbstractFile;
  readonly markdownFile: TFile;
}

function createImporter(): EmlImporter {
  return strictProxy<EmlImporter>({
    importVaultFiles: vi.fn()
  });
}

async function createVault(): Promise<Vault> {
  const app = App.createConfigured__();
  await app.vault.createFolder('Mail');
  await app.vault.createFolder('Empty');
  const emlFile = castTo<TFile>(await app.vault.create('Mail/a.eml', 'x'));
  const markdownFile = castTo<TFile>(await app.vault.create('Mail/b.md', 'x'));
  return {
    emlFile,
    emptyFolder: castTo<TAbstractFile>(ensureNonNullable(app.vault.getFolderByPath('Empty'))),
    folder: castTo<TAbstractFile>(ensureNonNullable(app.vault.getFolderByPath('Mail'))),
    markdownFile
  };
}
