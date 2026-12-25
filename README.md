# Email to Vault

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-email-to-vault)](https://github.com/mnaoumov/obsidian-email-to-vault/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27email-to-vault%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/email-to-vault) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-email-to-vault?label=Obsidian)](https://github.com/mnaoumov/obsidian-email-to-vault/blob/main/manifest.json) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-email-to-vault)

Turns email into notes: send or forward mail to an address and each message lands in your vault, with its sender, recipients, body and attachments.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/films/import-email.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/mnaoumov/obsidian-email-to-vault/HEAD/images/films/import-email.png"><img src="images/films/import-email.gif" alt="A saved email is right-clicked in the file explorer, Import email files is chosen, and the email opens as a note with its sender, subject, body and attachment" width="600"></picture></a>

<!-- markdownlint-enable MD033 -->

- A free disposable mailbox in one click, with no account, or your own IMAP server: Gmail, Outlook, self-hosted.
- Sign in with Google or Microsoft in your own browser, instead of storing a password.
- New mail becomes a note on a timer, or within seconds on desktop IMAP, attachments included.
- Templates decide where each note lands and what it holds.
- Saved `.eml` files from any email client import into the same notes, and a note can be rebuilt from its original after a template change.

## Quick start

1. Install the plugin from [the official Community Plugins repository](https://community.obsidian.md/plugins/email-to-vault) and enable it.
2. Open the plugin's settings and click **Register new random email address** for a disposable Mail.tm address, or switch **Email provider** to IMAP and enter your own server.
3. Send or forward an email to that address, then run the `Email to Vault: Check emails` command. The email arrives as a note.

The documentation is a demo vault. You can open it by:

1. [Browsing it online](https://mnaoumov.dev/obsidian-email-to-vault/), with nothing installed.
2. Running the `Email to Vault: Open demo vault` command, on desktop.
3. Downloading `email-to-vault-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-email-to-vault/releases).

Unlike most demo vaults, this one cannot pre-bake its feature: it fetches real mail from a live service, so its notes walk you through connecting **your own** inbox.

> [!WARNING]
>
> In Mail.tm mode, emails are routed through the third-party service [mail.tm](https://mail.tm/) and kept there for up to 7 days. **Do not send sensitive information; use at your own risk.** See [Privacy and data handling](https://mnaoumov.dev/obsidian-email-to-vault/guides/privacy-and-data-handling/).

## Feature tour

### A mailbox in one click

The built-in Mail.tm provider creates a disposable address from the settings, with no signup, no backend and no paid service. It works on desktop and mobile, and it is the quickest way to see the plugin work.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-desktop-1.png"><img src="images/screenshots/screenshot-desktop-1.png" alt="Mail it to your vault and it arrives as a note" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Create a mailbox](https://mnaoumov.dev/obsidian-email-to-vault/guides/create-a-mailbox/)

### Your own IMAP server

Connect Gmail, Outlook or a self-hosted server and keep your mail on infrastructure you already trust; nothing passes through a third party. Sign in with Google or Microsoft in your own browser instead of a password, which Microsoft no longer accepts: Microsoft works with no setup, and for Google the settings list the steps to make your own client ID. IMAP is desktop only, and can move each imported email to an archive folder on the server.

More: [IMAP mode](https://mnaoumov.dev/obsidian-email-to-vault/guides/imap-mode/)

### Email notes

Each message becomes a note with From, To, CC, Subject and body, its attachments saved into the vault and linked. The plugin checks on a timer, and on desktop IMAP it also watches the mailbox, so new mail arrives in seconds. A status bar item says when mail was last checked and when the next check is due, and `Test connection` says in plain words whether your settings log in.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-desktop-2.png"><img src="images/screenshots/screenshot-desktop-2.png" alt="Attachments come with it, saved into the vault" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Email notes and commands](https://mnaoumov.dev/obsidian-email-to-vault/guides/email-notes-and-commands/)

### Templates and settings

Path and body templates decide where an email lands, under what name, with whatever properties you choose. Optionally keep each original as an `.eml` file linked from its note, and leave messages unread on the server for your other email clients.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-desktop-4.png"><img src="images/screenshots/screenshot-desktop-4.png" alt="Templates decide the path and the note itself" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Settings](https://mnaoumov.dev/obsidian-email-to-vault/guides/settings/)

### Saved email files

Right-click `.eml` files in the vault, or pick them from your device, and they become the same notes, attachments included, with no mailbox. After a template change, `Re-render email notes from original email` rebuilds a note, or a whole folder of them, from the `.eml` it links, keeping the note's path.

More: [Import email files](https://mnaoumov.dev/obsidian-email-to-vault/guides/import-email-files/)

## Documentation

- [Documentation](https://mnaoumov.dev/obsidian-email-to-vault/): the demo vault as a website, one guide per feature.
- [Settings](https://mnaoumov.dev/obsidian-email-to-vault/guides/settings/): every option.
- [Privacy and data handling](https://mnaoumov.dev/obsidian-email-to-vault/guides/privacy-and-data-handling/): where your mail goes in each mode, and what is stored on your device.
- [Debugging](https://mnaoumov.dev/obsidian-lib/guides/debugging/): debug messages for this plugin (id: `email-to-vault`) are hidden by default.
- [Changelog](https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/CHANGELOG.md)
- [Contributing](https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/CONTRIBUTING.md)
- [Beta versions](https://github.com/mnaoumov/obsidian-email-to-vault/releases): install the latest beta with [BRAT](https://community.obsidian.md/plugins/obsidian42-brat), by clicking [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-email-to-vault).

## See also

[My other Obsidian resources](https://mnaoumov.dev/obsidian/)

| Plugin | Features | How `Email to Vault` differs |
| --- | --- | --- |
| [`E-mail Importer (IMAP)`](https://community.obsidian.md/plugins/imap-mail-importer) | Scheduled unread IMAP mail import; per-message notes and attachments; connection test; status bar progress | Same IMAP goal; ready-made mailbox option; note path/body templates |
| [`Email Importer`](https://github.com/cedric-uden/obsidian-plugin-email-importer-via-imap) | Unlisted; desktop IMAP import; plain text only; no attachments | Same IMAP goal; adds HTML bodies, attachments, a ready-made mailbox option and note templates |
| [`Email Sync`](https://github.com/tobias-pook/obsidian-sync-mail) | Unlisted; desktop IMAP; several folders; days-back window; OAuth2 for Gmail and Outlook; age-based note cleanup | Same IMAP goal; ready-made mailbox option; note path/body templates; one folder; OAuth sign-in with no refresh token to copy by hand |
| [`Gmail Mailbox`](https://community.obsidian.md/plugins/gmail-mailbox) | Gmail API; label/thread indexes; Calendar sidebar; own OAuth client required | Alternative integration: IMAP and ready-made mailbox; not Gmail-only |
| [`gogoga Invoice Sync`](https://github.com/JackWeiGogoga/gogoga-invoice-sync) | Unlisted; desktop IMAP invoice mailbox; parses e-invoice XML; archives the invoice files; Bases overview | Broader than its invoice-only scope: any message becomes a note; no invoice parsing |
| [`Hints Flow`](https://community.obsidian.md/plugins/hints-plugin) | Hosted assistant; `Telegram`, WhatsApp, Slack, email and SMS; capture templates | Narrower focus: email-to-note; IMAP option |
| [`Mail as Notes`](https://community.obsidian.md/plugins/ob-mail-client) | Desktop IMAP/SMTP client; every received message stored as a note; several accounts; compose, reply and drafts | Narrower focus: import only, no sending or mail view; ready-made mailbox option; note path/body templates |
| [`mail-to-note`](https://community.obsidian.md/plugins/mail-to-note) | Hosted personal address; attachment import; name pattern; account/API key | Same forwarded-mail goal; own IMAP account option and note body templates |
| [`MailDump`](https://community.obsidian.md/plugins/maildump) | Scheduled IMAP folder exports; four accounts; digests and optional message notes | Alternative workflow: forwarded messages become individual notes |
| [`Mailstone`](https://community.obsidian.md/plugins/mailstone) | A server-side IMAP folder decides what becomes a note; original `.eml` kept beside the note; never marks mail read; SMTP sending; `.eml` file import | Same IMAP goal; ready-made mailbox option; note path/body templates; no sending; no `.eml` copy |
| [`Messager`](https://community.obsidian.md/plugins/messager) | Hosted WeChat, HTTP and email capture; account required; paid advanced features | Narrower focus: email-to-note; IMAP option |
| [`Obsidian Email Plugin`](https://github.com/vault-bridges/obsidian-email-plugin) | Unlisted alpha; self-hosted SMTP receiving service | Same email-to-note goal; ready-made mailbox or IMAP instead of self-hosted SMTP |
| [`Outlook Teams and Calendar`](https://community.obsidian.md/plugins/outlook-teams-calendar) | Microsoft Graph mail, events and Teams; desktop-only; Azure app required | Narrower focus: email-to-note; no Teams/calendar integration |
| [`Oxill Mail`](https://community.obsidian.md/plugins/oxill-mail) | Desktop IMAP/SMTP client; IMAP IDLE updates; several accounts; saves a message as a note on demand | Narrower focus: every new message becomes a note automatically; no mail client; ready-made mailbox option |
| [`Postbox`](https://community.obsidian.md/plugins/postbox) | Imports `.eml` and `.msg` files as notes with attachments and inline images | Alternative input: fetches mail from a mailbox instead of importing saved files |
| [`Power Desk`](https://community.obsidian.md/plugins/powerdesk) | Microsoft 365, Google, CalDAV and ICS calendars; Microsoft mail inbox; saves a message to a note | Narrower focus: email-to-note only; IMAP and ready-made mailbox; no calendar |
| [`PST Import`](https://community.obsidian.md/plugins/pst-import) | Imports Outlook `.pst` archives as notes with metadata and attachments | Alternative input: fetches new mail from a mailbox instead of importing an archive |
| [`Send Email into Vault`](https://community.obsidian.md/plugins/send-email-into-vault) | Hosted private address; attachments; desktop/mobile; paid after trial | Same forwarded-mail goal; ready-made mailbox or own IMAP account |
| [`Sync Emails`](https://community.obsidian.md/plugins/taskrobin) | Hosted forwarding alias; manual sync; attachments; subscription after trial | Same forwarded-mail goal; IMAP option and scheduled imports |

Last searched for similar plugins on 2026-11-27.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-email-to-vault/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the `Email to Vault: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in. `Email to Vault: Request a feature` opens the feature request form with the plugin version filled in, and `Email to Vault: Start a discussion` opens a new question in the repository's Discussions.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-email-to-vault/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
