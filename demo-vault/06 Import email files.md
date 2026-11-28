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

<!-- obsidian-dev-toolkit-disable-next-line demo-vault-validation/try-it-code-button -- The feature IS the folder's context-menu item, so pressing it yourself is the demonstration; a button would hide it. -->

## Try it

**Step 1.** In the file explorer, right-click the `Sample emails` folder.

**Step 2.** Choose **Import email files**.

**Step 3.** The note `A saved email, imported` opens, in the folder your **Email note path template** names (`Emails/` by default), with `packing-list.txt` saved beside it.

Works on desktop and mobile alike: on mobile, long-press the folder instead of right-clicking it.
