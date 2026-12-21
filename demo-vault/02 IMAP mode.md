# IMAP mode

Instead of the disposable Mail.tm mailbox, you can connect `Email to Vault` directly to **your own** email account over IMAP — Gmail, Outlook, or any IMAP-compatible server. In this mode nothing is routed through a third party: the plugin talks straight to your mail server, and your password is kept in Obsidian's built-in secret storage.

> [!NOTE] Desktop only
>
> IMAP mode is available on desktop only. On mobile, use [01 Create a mailbox](<./01 Create a mailbox.md>) (Mail.tm) instead.

## Try it

**Step 1 — switch to IMAP and fill in the server.** Pick your provider's server; each button sets **Email provider** to **IMAP**, the **Server host**, port `993` with **Use TLS** on, and the `INBOX` mailbox.

```code-button
---
caption: Use IMAP with Gmail's server
---
await require('/demoSetup.ts').useImapServer(app, 'imap.gmail.com');
```

```code-button
---
caption: Use IMAP with Outlook's server
---
await require('/demoSetup.ts').useImapServer(app, 'outlook.office365.com');
```

**Step 2 — enter your login.** Open the settings and fill in **Email address** and **Email password**, or choose another **Sign-in method** (see the section "Sign in with Google or Microsoft" below). **This step is yours**: the password goes into Obsidian's secret storage, and no button types it for you.

```code-button
---
caption: Open the plugin's settings
---
require('/demoSetup.ts').openPluginSettings(app);
```

**Step 3 (optional) — delete what you import.** Turn on **Delete seen emails** to remove each message from the server once it has been saved.

```code-button
---
caption: Turn on Delete seen emails
---
await require('/demoSetup.ts').setDeleteSeenEmails(app, true);
```

```code-button
---
caption: Turn off Delete seen emails
---
await require('/demoSetup.ts').setDeleteSeenEmails(app, false);
```

**Step 4 — fetch.** Matching emails become notes in your vault.

```code-button
---
caption: Check emails
---
require('/demoSetup.ts').checkEmails(app);
```

**Reset.** Go back to the disposable Mail.tm mailbox, with **Delete seen emails** off:

```code-button
---
caption: Switch back to Mail.tm
---
await require('/demoSetup.ts').useMailTmProvider(app);
```

### Manual equivalent

1. Open **Settings -> Community plugins -> `Email to Vault`**.
2. Under **Provider**, set **Email provider** to **IMAP**.
3. Fill in the **IMAP** group with your server details:
   - **Server host**
     - e.g. `imap.gmail.com`.
   - **Server port**
     - usually `993`.
   - **Use TLS**
     - leave enabled for a secure connection.
   - **Mailbox**
     - the folder to read, e.g. `INBOX`.
   - **Sign-in method**
     - **Password**, or **Sign in with Google** / **Sign in with Microsoft** (see below).
   - **Email address**
     - your login username.
   - **Email password**
     - your password. For Gmail with 2FA, create an [App password](https://myaccount.google.com/apppasswords) rather than using your account password.
4. Optionally enable **Delete seen emails** to remove each message from the server once it has been saved, or set **Archive mailbox** to a folder that already exists, such as `Archive`, to move each message there instead. With an archive mailbox, every email in **Mailbox** is imported, read or not, and keeps its read state when it moves, so point **Mailbox** at a folder you file mail into rather than at a full inbox.
5. Leave **Watch for new mail** on to have new mail saved within seconds of arriving: the plugin keeps one connection open on **Mailbox** and imports as soon as the server announces a new message (IMAP IDLE). Turn it off to rely on the automatic check alone.
6. Run a fetch command (see [03 Email notes and commands](<./03 Email notes and commands.md>)) or wait for the automatic check. Matching emails become notes in your vault.

## Sign in with Google or Microsoft

Instead of a password, the plugin can use OAuth 2.0: you sign in in your own browser, and the plugin gets a token it can only use for mail. Outlook.com, Hotmail and Microsoft 365 accept nothing else over IMAP. Gmail also accepts an app password.

1. Set **Sign-in method** to **Sign in with Google** or **Sign in with Microsoft**. The server host, port and TLS are filled in, unless you had entered a server of your own.
2. For Google, enter a **Client ID** and its **Client secret**, and the **Email address** of the Google account: the settings ask for them above the **Sign in** button, with the steps to get the client, once per account you own, and the button stays disabled until all three are filled in. Once the sign-in works they fold into an **OAuth client** row, and **Change** opens them again. Microsoft needs nothing here: the plugin uses its own client, and **Change** on the **OAuth client** row lets you enter yours.
3. Press **Sign in**, finish in the browser, and return to Obsidian. On Google's page, tick the box that gives access to your Gmail email if it is not ticked: a sign-in without it is refused and revoked, and the notice asks you to sign in again. For Microsoft, the plugin fills in the email address. Then it tests the connection. **Cancel sign-in** stops waiting; after 5 minutes it stops by itself.
4. **Sign out** forgets the sign-in on this device. Google is also told to revoke it. Microsoft has no such call, so the notice says where to remove the app.

The sign-in is kept in this device's secret storage, so each device signs in separately. If it expires or is revoked, the plugin asks you to sign in again. A Google app left in **Testing** ends every sign-in after 7 days, so publish yours.

## Notes

- A live connection to your mail server is required; if the plugin cannot reach the server or the credentials are wrong, the fetch fails with a notice and no notes are created.
- With **Watch for new mail** on, the automatic check still runs on its interval, and catches anything that arrived while the watching connection was down. A dropped connection is reopened by itself, after a growing delay; a rejected login stops the watching until a connection setting is changed, so a wrong password is not retried over and over.
- Your password never leaves your machine except to authenticate with your own mail server. With a Google or Microsoft sign-in, the plugin never sees it.
- Fine-tune how notes are named and formatted in [03 Email notes and commands](<./03 Email notes and commands.md>) and [04 Settings](<./04 Settings.md>).
