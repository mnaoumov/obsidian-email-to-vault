import { waitForAllAsyncOperations } from '@mnaoumov/typescript-test-toolkit/async-operation-tracking';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  afterEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { EmlImporter } from '../eml-importer.ts';

import { ImportEmailFilesFromDeviceCommandHandler } from './import-email-files-from-device-command-handler.ts';

describe('ImportEmailFilesFromDeviceCommandHandler', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should have correct command properties', () => {
    const builtCommand = new ImportEmailFilesFromDeviceCommandHandler(createImporter()).buildCommand();

    expect(builtCommand.id).toBe('import-email-files-from-device');
    expect(builtCommand.name).toBe('Import email files from this device');
    expect(builtCommand.icon).toBe('mail-plus');
  });

  it('should import the files picked and remove the picker', async () => {
    const files = [new File(['x'], 'a.eml'), new File(['y'], 'b.eml')];
    const pickers: HTMLInputElement[] = [];
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
      pickers.push(this);
      Object.defineProperty(this, 'files', { value: files });
      this.dispatchEvent(new Event('change'));
    });
    const importer = createImporter();

    await runCommand(importer);

    const [picker] = pickers;
    expect(pickers).toHaveLength(1);
    expect(picker?.type).toBe('file');
    expect(picker?.accept).toBe('.eml,message/rfc822');
    expect(picker?.multiple).toBe(true);
    expect(picker?.isConnected).toBe(false);
    expect(importer.importDeviceFiles).toHaveBeenCalledWith(files);
  });

  it('should do nothing when the picker is closed without a choice', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
      this.dispatchEvent(new Event('cancel'));
    });
    const importer = createImporter();

    await runCommand(importer);

    expect(importer.importDeviceFiles).not.toHaveBeenCalled();
  });

  it('should treat a change with no file list as no choice', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
      Object.defineProperty(this, 'files', { value: null });
      this.dispatchEvent(new Event('change'));
    });
    const importer = createImporter();

    await runCommand(importer);

    expect(importer.importDeviceFiles).not.toHaveBeenCalled();
  });
});

function createImporter(): EmlImporter {
  return strictProxy<EmlImporter>({
    importDeviceFiles: vi.fn()
  });
}

async function runCommand(importer: EmlImporter): Promise<void> {
  new ImportEmailFilesFromDeviceCommandHandler(importer).buildCommand().checkCallback?.(false);
  await waitForAllAsyncOperations();
}
