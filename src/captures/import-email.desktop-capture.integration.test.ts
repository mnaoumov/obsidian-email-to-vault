/**
 * @file
 *
 * Records the README's hero film: a saved email in the vault is right-clicked, `Import email files` is chosen,
 * and the email opens as a note, its attachment saved beside it.
 *
 * It films the `.eml` import rather than a mailbox check on purpose. Both end in the same note, written by
 * the same templates, but a mailbox check waits on live mail crossing SMTP into a third-party service
 * (minutes on a slow day, see `scripts/capture-timings.ts`), so a film of it could not be re-recorded on
 * demand. The import needs no network and no account, which is also what the demo vault offers a reader.
 *
 * It writes PNG frames and a manifest into `demo-films/import-email/` through `startFilm()`, and
 * `npm run capture:films` encodes them into `images/films/` with `encode-demo-films`. The frames are ignored
 * by git; the GIF, the MP4 and the poster are committed.
 *
 * **The film ends on the frame it began with**, so the GIF does not jump when it repeats: the last step
 * deletes what the import wrote and opens the starting note again in a fresh tab, with every other tab
 * closed. `encode-demo-films --loop=fail` refuses the film otherwise.
 *
 * Excluded from `npm run test:integration` by its file name, and routed by file to the
 * `capture-films:desktop` project in `scripts/vitest-config.ts`.
 */

import { startFilm } from '@mnaoumov/obsidian-dev-toolkit/demo-films/film-recorder';
import dedent from 'dedent';
import { join } from 'node:path';
import process from 'node:process';
import {
  applyObsidianTheme,
  captureObsidianScreenshot,
  evalInObsidian,
  pollInObsidian,
  readPngDimensions
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

/**
 * Where a frame's pointer is drawn, and the point of the menu item it marks.
 */
interface MenuItemPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * The README film shape: 1200x720 CSS pixels, shown at width 600.
 */
const WIDTH_IN_PIXELS = 1200;
const HEIGHT_IN_PIXELS = 720;

const FILMS_DIRECTORY = join(process.cwd(), 'demo-films');
const FILM_NAME = 'import-email';

const START_NOTE_PATH = 'Reading list.md';
const EML_FOLDER = 'Saved mail';
const EML_PATH = `${EML_FOLDER}/Booking confirmed.eml`;
const EMAILS_FOLDER = 'Emails';
const SUBJECT = 'Booking confirmed: 14 March, 19:30';
const ATTACHMENT_FILE_NAME = 'booking.txt';
const MENU_ITEM_TITLE = 'Import email files';

/**
 * A saved email, as another email client writes it: an HTML body and one attachment.
 */
const EML_CONTENT = dedent`
  From: "Harbour Bistro" <bookings@example.com>
  To: you@example.com
  Subject: ${SUBJECT}
  Date: Sat, 07 Mar 2026 10:15:00 +0000
  MIME-Version: 1.0
  Content-Type: multipart/mixed; boundary="film-boundary"

  --film-boundary
  Content-Type: text/html; charset=utf-8

  <p>Your table for two is booked for <strong>14 March at 19:30</strong>.</p>
  <p>The booking details are attached. Reply to this email to change it.</p>
  --film-boundary
  Content-Type: text/plain; charset=utf-8
  Content-Disposition: attachment; filename="${ATTACHMENT_FILE_NAME}"

  Harbour Bistro
  Table for two
  14 March 2026, 19:30
  --film-boundary--

`;

/**
 * A render settle: a poll can say the state behind a frame has arrived, never that its pixels have.
 */
const SETTLE_DELAY_IN_MILLISECONDS = 1500;

const WAIT_TIMEOUT_IN_MILLISECONDS = 20_000;

beforeAll(async () => {
  const vault = getTemporaryVault();

  vault.populate({
    [EML_PATH]: EML_CONTENT,
    'Projects/Website redesign.md': '# Website redesign\n\nWaiting on the invoice.\n',
    [START_NOTE_PATH]: '# Reading list\n\n- Thinking, Fast and Slow\n- The Pragmatic Programmer\n'
  });
  await vault.syncToDevice();

  await applyObsidianTheme({ theme: 'dark', vaultPath: vaultPath() });

  await evalInObsidian({
    async callback({ app, emlPath, lib: { useVaultConfig, waitUntil } }): Promise<void> {
      // A saved email is listed in the file explorer only when Obsidian shows files it cannot open. The capture
      // vault is thrown away after the run, so the override is never restored.
      await useVaultConfig({ values: { showInlineTitle: false, showUnsupportedFiles: true } });
      app.updateInlineTitleDisplay();

      await waitUntil({
        message: 'the staged email to appear in the vault',
        predicate: () => Boolean(app.vault.getFileByPath(emlPath)),
        timeoutInMilliseconds: 20_000
      });
    },
    input: { emlPath: EML_PATH },
    vaultPath: vaultPath()
  });
});

describe('desktop demo film', () => {
  it('import-email - a saved email becomes a note', async () => {
    await resetToStart();

    const film = await startFilm({ filmsFolder: FILMS_DIRECTORY, name: FILM_NAME, theme: 'dark' });

    await film.shot(await shoot(), { caption: 'A saved email, in the vault', hold: 1.5 });

    const menuItemPoint = await openFileMenu();
    await film.shot(await shoot(), {
      caption: 'Right-click it: Import email files',
      hold: 2,
      pointer: { kind: 'cursor', ...menuItemPoint }
    });

    const notePath = await importFromMenu();
    expect(notePath.startsWith(`${EMAILS_FOLDER}/`)).toBe(true);
    const content = await evalInObsidian({
      async callback({ app, path }): Promise<string> {
        const file = app.vault.getFileByPath(path);
        return file ? await app.vault.read(file) : '';
      },
      input: { path: notePath },
      vaultPath: vaultPath()
    });
    expect(content).toContain(SUBJECT);
    expect(content).toContain(ATTACHMENT_FILE_NAME);
    await film.shot(await shoot(), { caption: 'It opens as a note, with its attachment', hold: 3 });

    await resetToStart();
    await film.shot(await shoot(), { caption: 'A saved email, in the vault', hold: 0.5 });

    const manifest = await film.finish();
    expect(manifest.frames).toHaveLength(4);
  });
});

/**
 * Clicks the menu's `Import email files` item, and waits until the note the import wrote is open.
 *
 * @returns The path of the note.
 */
async function importFromMenu(): Promise<string> {
  const notePath = await pollInObsidian({
    input: { emailsFolder: EMAILS_FOLDER, menuItemTitle: MENU_ITEM_TITLE },
    poll({ app, emailsFolder }): string {
      const path = app.workspace.getActiveFile()?.path ?? '';
      return path.startsWith(`${emailsFolder}/`) ? path : '';
    },
    async start({ lib: { clickElement }, menuItemTitle }): Promise<void> {
      const items = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')];
      const item = items.find((menuItem) => menuItem.querySelector('.menu-item-title')?.textContent === menuItemTitle);
      if (!item) {
        throw new Error(`The file menu has no "${menuItemTitle}" item`);
      }
      await clickElement({ element: item });
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the imported email note never opened',
    until: (path: string): boolean => path !== '',
    vaultPath: vaultPath()
  });

  await evalInObsidian({
    async callback({ app, lib: { moveMouse }, settleDelayInMilliseconds }): Promise<void> {
      for (const noticeEl of document.querySelectorAll('.notice')) {
        noticeEl.detach();
      }

      // The note opens in Reading view, so no caret blinks in the frame.
      const leaf = app.workspace.getMostRecentLeaf();
      const file = app.workspace.getActiveFile();
      if (leaf && file) {
        await leaf.setViewState({ active: true, state: { file: file.path, mode: 'preview', source: false }, type: 'markdown' });
      }

      await moveMouse({ x: 1150, y: 680 });
      await sleep(settleDelayInMilliseconds);
    },
    input: { settleDelayInMilliseconds: SETTLE_DELAY_IN_MILLISECONDS },
    vaultPath: vaultPath()
  });

  return notePath;
}

/**
 * Right-clicks the saved email in the file explorer and hovers the menu's `Import email files` item.
 *
 * @returns Where the pointer is drawn: the center of the hovered item.
 */
async function openFileMenu(): Promise<MenuItemPoint> {
  return await evalInObsidian({
    async callback({ emlPath, lib: { clickElement, hoverElement, waitUntil }, menuItemTitle, settleDelayInMilliseconds }): Promise<MenuItemPoint> {
      const row = document.querySelector<HTMLElement>(`.nav-file-title[data-path="${CSS.escape(emlPath)}"]`);
      if (!row) {
        throw new Error(`The file explorer does not list ${emlPath}`);
      }

      await clickElement({ button: 'right', element: row });

      let item: HTMLElement | undefined;
      await waitUntil({
        message: `the file menu to show "${menuItemTitle}"`,
        predicate: () => {
          const items = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')];
          item = items.find((menuItem) => menuItem.querySelector('.menu-item-title')?.textContent === menuItemTitle);
          return item !== undefined;
        },
        timeoutInMilliseconds: 10_000
      });

      if (!item) {
        throw new Error(`The file menu has no "${menuItemTitle}" item`);
      }

      await hoverElement({ element: item });
      await sleep(settleDelayInMilliseconds);

      const rect = item.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    },
    input: { emlPath: EML_PATH, menuItemTitle: MENU_ITEM_TITLE, settleDelayInMilliseconds: SETTLE_DELAY_IN_MILLISECONDS },
    vaultPath: vaultPath()
  });
}

/**
 * Puts the vault back as the film begins: deletes every file the import wrote, closes every tab, opens the
 * starting note in a fresh one, and shows the file explorer with the saved email's folder open.
 */
async function resetToStart(): Promise<void> {
  await pollInObsidian({
    input: { emailsFolder: EMAILS_FOLDER, emlPath: EML_PATH, startNotePath: START_NOTE_PATH },
    poll({ app }): string {
      return app.workspace.getActiveFile()?.path ?? '';
    },
    async start({ app, emailsFolder, emlPath, lib: { moveMouse }, startNotePath }): Promise<void> {
      for (const noticeEl of document.querySelectorAll('.notice')) {
        noticeEl.detach();
      }

      const emailsFolderFile = app.vault.getFolderByPath(emailsFolder);
      if (emailsFolderFile) {
        await app.vault.delete(emailsFolderFile, true);
      }

      // The staged vault holds no text file, so every one is the attachment an import saved.
      for (const file of app.vault.getFiles()) {
        if (file.extension === 'txt') {
          await app.vault.delete(file);
        }
      }

      app.workspace.rightSplit.collapse();
      app.workspace.leftSplit.expand();
      const fileExplorerLeaf = app.workspace.getLeavesOfType('file-explorer')[0];
      if (fileExplorerLeaf) {
        await app.workspace.revealLeaf(fileExplorerLeaf);
      }

      /*
       * A fresh tab, and every other tab closed: a tab that has shown another note keeps it in its history,
       * and its lit back arrow would make the last frame differ from the first.
       */
      const startLeaf = app.workspace.getLeaf('tab');
      const staleLeaves: typeof startLeaf[] = [];
      app.workspace.iterateRootLeaves((leaf) => {
        if (leaf !== startLeaf) {
          staleLeaves.push(leaf);
        }
      });
      for (const staleLeaf of staleLeaves) {
        staleLeaf.detach();
      }

      await startLeaf.setViewState({
        active: true,
        state: { file: startNotePath, mode: 'preview', source: false },
        type: 'markdown'
      });

      // Revealing the saved email expands its folder, so the frame shows it.
      const emlFile = app.vault.getFileByPath(emlPath);
      if (emlFile) {
        app.internalPlugins.getEnabledPluginById('file-explorer')?.revealInFolder(emlFile);
      }

      await moveMouse({ x: 1150, y: 680 });
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the starting note never opened',
    until: (path: string): boolean => path === START_NOTE_PATH,
    vaultPath: vaultPath()
  });

  await evalInObsidian({
    async callback({ settleDelayInMilliseconds }): Promise<void> {
      await sleep(settleDelayInMilliseconds);
    },
    input: { settleDelayInMilliseconds: SETTLE_DELAY_IN_MILLISECONDS },
    vaultPath: vaultPath()
  });
}

async function shoot(): Promise<Uint8Array> {
  const bytes = await captureObsidianScreenshot({
    heightInPixels: HEIGHT_IN_PIXELS,
    vaultPath: vaultPath(),
    widthInPixels: WIDTH_IN_PIXELS
  });

  expect(readPngDimensions(bytes)).toStrictEqual({
    heightInPixels: HEIGHT_IN_PIXELS,
    widthInPixels: WIDTH_IN_PIXELS
  });

  return bytes;
}

function vaultPath(): string {
  return getTemporaryVault().path;
}
