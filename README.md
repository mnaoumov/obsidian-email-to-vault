# Email to Vault

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-email-to-vault)](https://github.com/mnaoumov/obsidian-email-to-vault/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27email-to-vault%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/email-to-vault) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-email-to-vault?label=Obsidian)](https://github.com/mnaoumov/obsidian-email-to-vault/blob/main/manifest.json) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-email-to-vault)

Things worth keeping arrive by email — a receipt, a confirmation, a thread you want to think about — and getting them into [Obsidian](https://obsidian.md/) means copying, pasting and re-saving the attachments by hand. This plugin makes an email address the way into your vault: send or forward mail to it and each message becomes a note, with From, To, CC, Subject, Body and attachments preserved.

Use the built-in disposable mailbox (Mail.tm) for a one-click address that needs no account, or connect your own IMAP server — Gmail, Outlook, self-hosted — and keep everything on infrastructure you already trust. No backend and no paid service either way. Inspired by [`Save emails into Evernote`](<https://help.evernote.com/hc/en-us/articles/209005347-Save-emails-into-Evernote>).

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-desktop-1.png"><img src="images/screenshots/screenshot-desktop-1.png" alt="Mail it to your vault and it arrives as a note" width="600"></a>

<details>
<summary>More screenshots</summary>

<div>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-desktop-2.png"><img src="images/screenshots/screenshot-desktop-2.png" alt="Attachments come with it, saved into the vault" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-desktop-3.png"><img src="images/screenshots/screenshot-desktop-3.png" alt="Everything you forward, filed and searchable" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-desktop-4.png"><img src="images/screenshots/screenshot-desktop-4.png" alt="Templates decide the path and the note itself" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-desktop-5.png"><img src="images/screenshots/screenshot-desktop-5.png" alt="Fetch on demand, or let it check on a timer" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-mobile-1.png"><img src="images/screenshots/screenshot-mobile-1.png" alt="Mail it to your vault and it arrives as a note" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-mobile-2.png"><img src="images/screenshots/screenshot-mobile-2.png" alt="Attachments come with it, saved into the vault" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-mobile-3.png"><img src="images/screenshots/screenshot-mobile-3.png" alt="Everything you forward, filed and searchable" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-mobile-4.png"><img src="images/screenshots/screenshot-mobile-4.png" alt="Templates decide the path and the note itself" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-email-to-vault/blob/HEAD/images/screenshots/screenshot-mobile-5.png"><img src="images/screenshots/screenshot-mobile-5.png" alt="Fetch on demand, or let it check on a timer" width="270"></a>
</div>

</details>

<!-- markdownlint-enable MD033 -->

## Demo vault

**The documentation is a demo vault.** Every feature has a note explaining what it does and why you would want it, and walking you through it.

**[Start reading here](<./demo-vault/00 Start.md>)** — it is plain markdown, so it works on `GitHub` with nothing installed.

A copy of the vault ships with every release. You can access it via any of the following:

1. Running the `Email to Vault: Open demo vault` command, on desktop. The command is not available on mobile, so use the next option there.
2. Downloading `email-to-vault-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-email-to-vault/releases). It unzips into a single `email-to-vault-demo-vault-<version>` folder.
3. Browsing its source in [`demo-vault/`](./demo-vault/README.md) in this repository.

> [!NOTE]
>
> Unlike most demo vaults, this one cannot pre-bake its feature: it fetches real mail from a live service over the network. The notes walk you through configuring **your own** inbox instead.

## What it does

- **Two email modes** — a disposable Mail.tm mailbox created in one click, or your own IMAP server. IMAP is desktop only; Mail.tm works everywhere. [01 Create a mailbox](<./demo-vault/01 Create a mailbox.md>) · [02 IMAP mode](<./demo-vault/02 IMAP mode.md>)
- **Sign in with Google or Microsoft** — in IMAP mode, sign in to Gmail, Outlook.com or Microsoft 365 in your own browser instead of storing a password, which Microsoft no longer accepts. Microsoft works with no setup, through the plugin's own client. For Google you bring your own client ID, and the settings list the steps. [02 IMAP mode](<./demo-vault/02 IMAP mode.md>)
- **Automatic sync** — the plugin checks for new mail periodically and saves each message as a note, with full metadata and attachments. On desktop IMAP it also watches the mailbox, so a new email arrives in seconds rather than at the next check. [03 Email notes and commands](<./demo-vault/03 Email notes and commands.md>)
- **Test connection** — a command and a settings button log in with your settings and say in plain words whether it worked, so a wrong host, port or password is found at once. [03 Email notes and commands](<./demo-vault/03 Email notes and commands.md>)
- **See that the sync is working** — on desktop, a status bar item says when mail was last checked, how many notes that check saved, the last error if it failed, and when the next check is due. Click it to check now. [04 Settings](<./demo-vault/04 Settings.md>)
- **Keep the original email** — optionally save each message exactly as the server holds it, as an `.eml` file linked from its note, so nothing is lost when the note is reshaped later. [04 Settings](<./demo-vault/04 Settings.md>)
- **Re-render a note from its original** — after a template change, rebuild a note, or a whole folder of them, from the `.eml` file it links, with no server round trip. The note keeps its path, and an attachment it already has is not saved twice. [06 Import email files](<./demo-vault/06 Import email files.md>)
- **Notes shaped the way you want** — path and body come from templates, so an email can land anywhere under any name with whatever frontmatter you choose. [04 Settings](<./demo-vault/04 Settings.md>)
- **Preserve read state** — optionally leave messages untouched on the server, so they stay unread in your other email clients while still being archived here. [04 Settings](<./demo-vault/04 Settings.md>)
- **Empty the folder as you import** — in IMAP mode, optionally move each imported email to an archive folder on the server, read or unread as it was. [02 IMAP mode](<./demo-vault/02 IMAP mode.md>)
- **Import saved email files** — turn `.eml` files from any email client into the same notes, attachments included, with no mailbox: right-click them in the vault or pick them from your device. [06 Import email files](<./demo-vault/06 Import email files.md>)
- **Know where your mail goes.** Mail.tm routes messages through a third party; IMAP does not. The difference is spelled out rather than buried. [05 Privacy and data handling](<./demo-vault/05 Privacy and data handling.md>)

> [!WARNING]
>
> In Mail.tm mode, emails are routed through the third-party service [mail.tm](https://mail.tm/) and retained there for up to 7 days. **Do not send sensitive information — use at your own risk.** See [05 Privacy and data handling](<./demo-vault/05 Privacy and data handling.md>).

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

## Installation

The plugin is available in [the official Community Plugins repository](https://community.obsidian.md/plugins/email-to-vault).

### Beta versions

To install the latest beta release of this plugin (regardless if it is available in [the official Community Plugins repository](https://community.obsidian.md) or not), follow these steps:

1. Ensure you have the [BRAT plugin](https://community.obsidian.md/plugins/obsidian42-brat) installed and enabled.
2. Click [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-email-to-vault).
3. An Obsidian pop-up window should appear. In the window, click the `Add plugin` button once and wait a few seconds for the plugin to install.

## Debugging

By default, debug messages for this plugin (id: `email-to-vault`) are hidden.

If you need to enable them, refer to the [documentation](https://mnaoumov.dev/obsidian-lib/guides/debugging/).

## Changelog

All notable changes to this project will be documented in the [CHANGELOG](./CHANGELOG.md).

## Contributing

Contributions are welcome — see [CONTRIBUTING](./CONTRIBUTING.md) to get set up.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-email-to-vault/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the `Email to Vault: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-email-to-vault/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
