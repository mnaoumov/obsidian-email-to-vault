import { GlobalCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/global-command-handler';

import type { EmlImporter } from '../eml-importer.ts';

import { EML_EXTENSION } from '../eml-importer.ts';

/**
 * Imports `.eml` files picked from the device, so mail saved outside the vault needs no copying in first.
 */
export class ImportEmailFilesFromDeviceCommandHandler extends GlobalCommandHandler {
  public constructor(private readonly emlImporter: EmlImporter) {
    super({
      icon: 'mail-plus',
      id: 'import-email-files-from-device',
      name: 'Import email files from this device'
    });
  }

  public override async execute(): Promise<void> {
    const files = await pickFiles(activeDocument);
    // Closing the picker without choosing anything is a change of mind, not an empty import.
    if (files.length === 0) {
      return;
    }
    await this.emlImporter.importDeviceFiles(files);
  }
}

async function pickFiles(doc: Document): Promise<File[]> {
  const input = doc.body.createEl('input', {
    attr: {
      accept: `.${EML_EXTENSION},message/rfc822`,
      multiple: true
    },
    cls: 'email-to-vault-file-picker',
    type: 'file'
  });

  try {
    return await new Promise<File[]>((resolve) => {
      input.addEventListener('change', () => {
        resolve([...(input.files ?? [])]);
      });
      input.addEventListener('cancel', () => {
        resolve([]);
      });
      input.click();
    });
  } finally {
    input.remove();
  }
}
