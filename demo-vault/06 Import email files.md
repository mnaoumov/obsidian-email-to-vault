# Import email files

Mail you saved from another email client, as `.eml` files, becomes notes too, with no mailbox and no account. `Email to Vault` reads each file and writes its note exactly as it writes a fetched email: the same **Email note path template**, the same **Email note template**, and the same attachments, inline images and forwarded-email extraction. See [03 Email notes and commands](<./03 Email notes and commands.md>) for what a note contains.

This is the one part of the plugin this vault can show with nothing set up: the `Sample emails` folder holds a saved email for you to import.

## Two ways to import

- **From the vault**
  - right-click an `.eml` file, a folder or a selection in the file explorer and choose **Import email files**. A folder imports every `.eml` file under it, in nested folders too.
- **From this device**
  - run **`Email to Vault`: Import email files from this device** from the Command Palette and pick one or more `.eml` files. They do not need to be in the vault first.

One imported email opens its note. A batch shows one notice saying how many were imported, and names any file that could not be read.

## The original file

With **Save original email** (`shouldSaveOriginalEmail`) on, `{{originalEmail}}` links the source file:

- an `.eml` file already in the vault is linked where it is, so no second copy is made.
- a file picked from the device is saved into the vault, next to the note's attachments, like the original of a fetched email.

## Re-render a note from its original

A note that links its `.eml` file can be rebuilt from it at any time, for example after you change the **Email note template**. Run **`Email to Vault`: Re-render email notes from original email** on the open note, or right-click a note, a folder or a selection and choose the same item.

- The note is rewritten in place, at the path it has now, so links to it keep working. The path template is not applied again.
- Its content is replaced, so edits you made to the note are lost. A dialog says so before anything changes, and the File recovery core plugin, when it is on, keeps the previous version.
- An attachment the note already links with the same bytes is linked again rather than saved a second time. Nothing is deleted.
- The rebuilt note keeps its link to the `.eml` file even with **Save original email** off, so it can be re-rendered again.

<!-- obsidian-dev-toolkit-disable-next-line demo-vault-validation/try-it-code-button -- The feature IS the folder's context-menu item, so pressing it yourself is the demonstration; a button would hide it. -->

## Try it

**Step 1.** In the file explorer, right-click the `Sample emails` folder.

**Step 2.** Choose **Import email files**.

**Step 3.** The note `A saved email, imported` opens, in the folder your **Email note path template** names (`Emails/` by default), with `packing-list.txt` saved beside it.

**Step 4.** To try re-rendering, turn on **Save original email** in [04 Settings](<./04 Settings.md>), delete that note, and import the folder again. The new note links `A saved email.eml`.

**Step 5.** Type a line of your own into that note, then run **`Email to Vault`: Re-render email notes from original email** and confirm. The note is rebuilt from `A saved email.eml`: your line is gone, and `packing-list.txt` is not saved a second time.

Works on desktop and mobile alike: on mobile, long-press the folder instead of right-clicking it.
