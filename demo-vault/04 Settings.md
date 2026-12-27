# Settings

Open **Settings -> Community plugins -> `Email to Vault`** to configure the plugin. Each option below lists the setting key stored in the plugin's `data.json`. Which groups are visible depends on the selected provider (Mail.tm or IMAP).

## Provider

- `emailProviderType`
  - which provider to use: `Mail.tm` (disposable mailbox, desktop and mobile) or `IMAP` (your own server, desktop only). See [01 Create a mailbox](<./01 Create a mailbox.md>) and [02 IMAP mode](<./02 IMAP mode.md>).

## Account

- `emailAddress`
  - the mailbox address. In Mail.tm mode it is filled in when you register; in IMAP mode it is your login username.
- `emailPasswordSecretKey`
  - internal key under which your password is kept in Obsidian's secret storage (the password itself is never written to `data.json`).

## IMAP connection (IMAP mode only)

- `imapSignInMethod`
  - how to log in: `password` (the default), `google` or `microsoft`. See [02 IMAP mode](<./02 IMAP mode.md>).
- `imapGoogleClientId`, `imapMicrosoftClientId`
  - the OAuth client IDs the Google and Microsoft sign-ins use. The Google client secret and the sign-in itself are kept in Obsidian's secret storage, never in `data.json`.
- `imapHost`
  - hostname of your mail server, e.g. `imap.gmail.com`.
- `imapPort`
  - server port, usually `993`.
- `imapTls`
  - use TLS/SSL for the connection.
- `imapMailbox`
  - the mailbox folder to read, e.g. `INBOX`.
- `imapArchiveMailbox`
  - a folder to move each email to once it has been saved as a note, e.g. `Archive`. Empty, the default, keeps emails where they are. When set, every email in `imapMailbox` is imported, read or not, and is then moved with its read state kept, rather than marked as seen. The folder must already exist and must differ from `imapMailbox`. `shouldDeleteSeenEmails` still wins over it.
- `shouldWatchImapMailbox`
  - keep a connection open on `imapMailbox`, so new mail is saved as soon as the server announces it, instead of at the next check. On by default. The scheduled check still runs and catches anything missed while the connection was down. See [02 IMAP mode](<./02 IMAP mode.md>).
- **Test connection** (button)
  - logs in with the settings above and asks the server about `imapMailbox`, and about `imapArchiveMailbox` when it is set, so a wrong mailbox name is caught too. Nothing is imported. The registered Mail.tm group has the same button.

## Fetching

- `emailCheckIntervalInMinutes`
  - how often the plugin checks for new mail, in minutes. Set to `0` to disable automatic checking and fetch only via the commands (see [03 Email notes and commands](<./03 Email notes and commands.md>)).
- `shouldShowStatusBarItem`
  - show a status bar item (desktop only) saying when mail was last checked, how many notes that check saved, the last error if it failed, and when the next check is due; hover it for the details and click it to check now. On by default.
- `shouldMarkEmailsAsSeen`
  - flag each email as seen on the server after it is saved, so it is not imported again. Disable to leave mail untouched and track imported messages by date instead.
- `lastProcessedEmailTimestamp`
  - internal bookmark of the most recent email already imported (used when `shouldMarkEmailsAsSeen` is off, and not with `imapArchiveMailbox`).
- `shouldDeleteSeenEmails`
  - delete each email from the mailbox once it has been saved as a note.

## Note output

- `emailNotePathTemplate`
  - path/name template for saved notes. Default: `Emails/{{date:YYYY-MM-DD}} {{subject}}`.
- `emailNoteTemplate`
  - the content template for each note (properties, the YAML frontmatter at the top of the note, plus body and attachments).
- `shouldExtractForwardedEmail`
  - treat forwarded emails as direct messages by extracting the original sender, recipients, CC, and subject. It reads Gmail's forward header, and Outlook's in English, Italian, French, German, Spanish, Portuguese, Dutch, Polish and Russian.
- `shouldSaveOriginalEmail`
  - save each new email exactly as the server holds it (the raw RFC 822 message) as an `.eml` file named after the note, placed like the email's attachments, so the note can be rebuilt from it later. The note links it where `{{originalEmail}}` stands in the note template, otherwise at the top of `{{attachments}}`. Off by default, because the file keeps a second copy of the email's personal data in the vault.
- `shouldStripHiddenElements`
  - remove hidden HTML elements (`display:none`, `visibility:hidden`, `opacity:0`, `aria-hidden`) before converting the email to markdown.

## Commands and menus

The last sections of the settings tab govern the plugin's commands: the `Import email files` and `Re-render email notes from original email` entries of the file menu, and every command in the Command Palette. They are stored under `__obsidianLib.commandSwitches`:

- `hiddenCommandIds`
  - the commands taken out of the context menus. Empty by default. Turn a command's switch off to take its entry out, or click **Hide all in menus** to take out both; **Reset** puts them back. A command hidden here still runs from the Command Palette and its hotkeys.
- `hiddenPaletteCommandIds`
  - the commands taken out of the Command Palette. Empty by default. Turn a command's switch off, or click **Hide all in palette**. A command hidden here loses its hotkeys too, until it is shown again. Its context-menu entry stays.
- `shouldAddCommandsToSubmenu`
  - on or off. Off by default: each entry is in the menu itself. On: the entries are in a submenu named after the plugin.
