# AGENTS.md

## Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-email-to-vault/issues/new/choose), not as blank issues.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-email-to-vault/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## Project Overview

`obsidian-email-to-vault` — An Obsidian plugin that lets users create a free email mailbox with one click and automatically syncs incoming emails as notes in their vault. Inspired by Evernote's "email to notebook" feature.

## Key Design Decisions

### Plugin Name

- **Repo**: `obsidian-email-to-vault`
- **Display name**: TBD (e.g., `Email to Vault`, `Mail to Vault`)
- Checked for conflicts — no existing plugin uses this name
- Existing similar plugins (all have significant drawbacks our plugin avoids):
  - `obsidian-email-to-note` (OliverStaub) — empty repo, no implementation
  - `obsidian-email-plugin` (vault-bridges) — requires self-hosted SMTP server
  - `email2obsidian` (marr00n) — requires paid email2obsidian.com service
  - `obsidian-email-to-para` (mriechers) — only syncs starred/flagged from Gmail/Outlook

### Core Differentiators

1. **Free** — no paid service or backend required
2. **One-click mailbox creation** — no external setup needed

### Email Backend

- Uses [Mail.tm free API](https://docs.mail.tm/)
  - No API key required
  - REST API for: creating mailboxes, polling messages, fetching content
  - Completely free, no paid tiers

### Architecture (Planned)

1. User clicks "Create Mailbox" in plugin settings → calls Mail.tm API → gets address like `user123@mail.tm`
2. Plugin stores credentials in plugin settings (encrypted)
3. Plugin periodically polls Mail.tm for new emails
4. New emails are saved as markdown notes in a configured vault folder

### Caveats

- Disposable email domains may be blocked by some senders — fine for personal forwarding use case

### Known Limitations

- **Layout tables are unwrapped; only flat data tables survive**: Before converting to markdown, the plugin classifies each `<table>`. Layout tables (marked `role="presentation"`, lacking `<th>` header cells, or containing a nested `<table>`) are unwrapped — their cell content is preserved but the tabular structure is dropped — because Obsidian's turndown cannot handle nested layout tables (produces garbage escaped pipes). A table is only kept intact as a real markdown table when it is a genuine **data table**: not `role="presentation"`, has at least one `<th>`, and contains no nested `<table>`. A data table nested inside a layout table is preserved (the outer layout wrapper is unwrapped around it). Remaining limitation: a data table that itself contains a nested `<table>` is treated as a layout container and unwrapped, so its structure is lost.
- **A scheduled check that cannot reach the server is skipped, not reported**: `getTransientNetworkErrorCode` (`src/transient-network-error.ts`) recognizes dropped connections, timeouts, DNS failures and offline devices: Chromium's `net::ERR_*` from `requestUrl`, Node's socket codes, and `imapflow`'s connection and timeout codes, through the `cause` chain. `net::ERR_SSL_PROTOCOL_ERROR` counts (a VPN or proxy switching breaks the handshake), and `net::ERR_CERT_*` deliberately does not, since it can mean an intercepted connection. On the interval timer such a failure logs one `console.warn` per run of failures, shows no notice, and backs off: 1, 2, 4, then at most 8 intervals between attempts, reset by a success or a new interval setting. The `Check emails` and redownload commands show a notice naming the code instead. Authentication errors keep their notice on both paths, and every other error still propagates as an unhandled async error, deliberately, so real bugs stay visible.
- **A Mail.tm rate-limit answer (HTTP 429) is skipped and backed off the same way**: every Mail.tm call goes through `requestMailTm` (`src/providers/mail-tm/mail-tm-request.ts`), which calls `requestUrl` with `throw: false` and turns a 429 into an `EmailProviderRateLimitError` carrying the `Retry-After` delay (seconds or an HTTP date; `null` when the server sends none). A 5xx becomes an `EmailProviderServerError` (the OAuth token endpoint's 5xx too), which every path treats the same way, with a notice saying the server failed. Any other status of 400 or above becomes a plain error, unless the caller lists it as allowed (the token call allows 401). On the interval timer the checker treats the rate-limit error like a dropped connection: one `console.warn`, no notice, the same 1/2/4/8 backoff, and when `Retry-After` covers more check intervals than the backoff, it waits that long instead. The `Check emails` and redownload commands show a notice saying the server refused the request because it was asked too often, and when to try again (`in N seconds`, or `in a moment` with no delay given). IMAP needs none of this: `imapflow` reports a throttling server as `ETHROTTLE`, which is already one of the transient codes above, so it is skipped and backed off without a `Retry-After`.
- **An IMAP email whose `Date` header cannot be read is dated by the server's receipt time instead**: imapflow hands back `envelope.date` as a `Date` when it could parse the header and as the raw header string when it could not, so the desktop IMAP provider parses whatever it gets; when nothing parses it falls back to `internalDate`, the INTERNALDATE the server recorded when it accepted the message, which both fetch queries ask for. **That changes what `createdAt` MEANS for such a message** — receipt time, not send time — so its `{{date}}` can differ from the header a reader would see in another client, and it orders among the other messages by arrival. That is deliberate: the alternative is not a cosmetic gap. `createdAt` is compared lexicographically against the last-processed bookmark (see the next bullet), an empty string loses that comparison to every real timestamp, and so with "Mark emails as seen" off an undated message would never be imported at all rather than merely imported undated. Passing the raw header through instead is worse again — a non-ISO value sorts against real timestamps arbitrarily. An empty `createdAt` now survives only for a message with neither a readable header nor an internal date, which a real server should not produce. Real mail from a real server parses its header anyway — this is the malformed-header path, not the common one.
- **An archive mailbox imports everything in the checked mailbox, and a failed move re-imports**: with `imapArchiveMailbox` set (IMAP only, and only while `shouldDeleteSeenEmails` is off), `email-checker` imports every message in `imapMailbox`, seen or not, then moves each to the archive with imapflow's `messageMove` (`UID MOVE`, or COPY + `\Deleted` + EXPUNGE on a server without MOVE), which keeps the flags. Nothing is marked seen and the date bookmark below is neither read nor written, since an imported message leaves the folder. The cost of that design: if the note is written but the move then fails, the message is still in the mailbox and the next check imports it again. An archive mailbox equal to `imapMailbox` is refused before any fetch, or each check would import the same mail forever. The setting's behavior was specified clean-room from Mailstone's public README (AGPL-3.0), never from its source, so do not open that repo when changing this code.
- **"Mark emails as seen" off uses a date bookmark, which can drop same-second mail**: When `shouldMarkEmailsAsSeen` is off (and `shouldDeleteSeenEmails` is off), the plugin does not flag emails as seen on the server. Instead it tracks already-imported mail with a single `lastProcessedEmailTimestamp` bookmark and, on each poll, imports only emails whose `createdAt` is strictly greater than the bookmark. The first poll in this mode (empty bookmark) falls back to seen-based selection so it does not re-import the whole mailbox, then initializes the bookmark to the newest existing email's `createdAt`. Consequences: an email arriving in the exact same second as the last processed one may be skipped; the single bookmark is shared across providers, so switching provider (IMAP ↔ Mail.tm) can skip or re-import until the bookmark is caught up. This trade-off was chosen deliberately over a per-message processed-ID set.
- **Google and Microsoft sign-in (OAuth 2.0, `src/providers/imap/oauth/`) is clean-room**: it was built from a behavior spec, the RFCs and the Google and Microsoft docs, never from Email Sync's source (its license files contradict each other), so do not open that repo when changing this code. The flow is authorization code with PKCE in the system browser, and a one-shot listener on `127.0.0.1`. The session (method, client id, email, refresh token) is ONE secret-storage entry per device, and it counts only while its method and client id match the settings, so a changed client reads as signed out. The access token lives in memory. A login the server refuses gets one new token and one retry. `invalid_grant` clears the session and is an authentication error; an unreachable token endpoint stays a transient network error. **Both built-in client ids are empty** (`builtInClientId` in `oauth-provider-config.ts`), so the user must enter one. Google's stays empty on purpose: its mail scope is restricted, and a shared client would need a paid yearly security assessment. Microsoft's redirect URI has no trailing slash, because the registered `http://localhost` matches any port but no other path. The listener imports `node:http` statically inside a module that is itself loaded dynamically: a dynamic `import('node:http')` survives bundling, and the renderer cannot resolve it. No live sign-in runs in any suite, since it needs a person; the desktop integration test covers everything up to the account.
- **A note with files of its own is created empty first, then filled**: `saveEmailAsNote` creates the note, with no content, just before it saves the first attachment or `.eml` for it, and writes the content with `vault.modify` once every file is saved. An attachment folder is worked out from the note, and core passes a missing note on as `null`, so an attachment-location plugin fell back to the ACTIVE note and filed an e-mail's files under whatever note was open. If saving fails after that, the empty note is trashed, so the next check imports the e-mail again. A note with no files is still created in one write. A part with no file name (`noname`, `attachment`) gets an extension from its MIME type (`src/attachment-filename.ts`), and an attachment the body already shows inline is not listed again under `{{attachments}}`.
- **Re-rendering finds the `.eml` through the note's own links, and rewrites the note in place**: `EmlRerenderer` (`src/eml-rerenderer.ts`) takes the first link, embed or frontmatter link in the note that resolves to an `.eml` file, so a note re-renders only while it still links its original, which a note gets only when Save original email was on at import. It deliberately keeps the note's path (the path template is not applied again, so links into the note survive), replaces the whole content after one confirmation (edits are lost; Obsidian's File recovery is the undo), reuses any non-markdown file the note links whose bytes equal an attachment's instead of saving it again, and never deletes a file. The rebuilt note keeps its `.eml` link even with Save original email off, because without it the note could never be re-rendered again.

## Testing notes

### Both capture suites wait on live mail, and every wait that does so says so

Every frame that photographs a delivered email waits on a real message: sent over SMTP by the `.env` account, delivered to the disposable Mail.tm mailbox, then fetched by the plugin. **Measured on 2026-09-20, that delivery took 261 s** — sent from the `.env` account to a Mail.tm mailbox and polled until it appeared, with the account creation and the token call both answering in under a second, so the whole 261 s was inbound delivery. Against the 180 s per-test budget of the day, a run on a slow day could not finish.

**The budgets now live in one place, `scripts/capture-timings.ts`, and the per-test budget is DERIVED rather than written down:**

| Constant | Value | What it bounds |
| --- | --- | --- |
| `DELIVERY_BUDGET_IN_MILLISECONDS` | 450 s | `fetchEmails` — one message crossing SMTP into the Mail.tm mailbox. 1.7x the measured 261 s. |
| `REDOWNLOAD_BUDGET_IN_MILLISECONDS` | 90 s | `waitForNoteUnder` — `redownload-all-emails` re-writing mail ALREADY in the vault. Nothing crosses the network. |
| `CAPTURE_TEST_TIMEOUT_IN_MILLISECONDS` | 600 s | The `vitest` per-test budget, `= DELIVERY + 150 s of overhead`. |

Deriving the last one is the point, and it is not tidiness. **A helper's own budget has to be strictly under the per-test budget, or the helper's message can never be printed.** Before this, `fetchEmails` looped 24 attempts at 5 s — each also running a `check-emails` whose in-Obsidian settle alone is 4 s, so ~230 s of loop against a 180 s test — and its `The plugin never created a note for: …` was **unreachable by construction**: `vitest` always expired first and reported the `it`. Raise a wait budget and the per-test budget now rises with it, so that cannot silently come back.

The two waits carry **different budgets on purpose**, and the diagnostic says which kind of failure you have: a `fetchEmails` timeout names inbound delivery, which this repo does not control and which you should time by hand before calling it a regression; a `waitForNoteUnder` timeout says outright that it **is** a defect here, most likely the settings write or the plugin reload in `applyCustomTemplates`. Each message carries what it waited for, how long, the mailbox, the poll count and the notes actually in the vault.

Shot `3` was the third face of the same cause and now names it too. It photographs a folder that has FILLED, so it needs the notes shots `1` and `2` produced as well as its own; when mail was slow it failed on a bare `expected 2 to be greater than 2` that read as a defect in shot `3`. Its assertion now carries a message saying it is an earlier shot's mail that never arrived. (`4` and `5` never waited on new mail and passed throughout.)

**The Mail.tm no-app suite (`mail-tm-provider.no-app.integration.test.ts`) waits on the same delivery and shares `DELIVERY_BUDGET_IN_MILLISECONDS`.** Its polls used to allow 60 s under the `integration-tests:no-app` project's 45 s default, so on a slow day all eight delivery tests failed as bare `Test timed out in 45000ms`. Its per-test budget is now derived in the file (`DELIVERY + 90 s`, set on the top `describe`), and each group's message-count wait is shared, so an undelivered message fails the rest of its group at once with the same diagnostic instead of each test sitting out 450 s.

**The IMAP no-app suite (`imap-provider-desktop.no-app.integration.test.ts`) has its own, much smaller delivery budget**, because it is a different route: the `.env` SMTP account sending to the `.env` IMAP mailbox (Gmail to itself), measured on 2026-10-29 at 1.2-5.7 s over ten sends. It waits in `beforeAll` hooks rather than in tests, so each sending hook gets a timeout derived from its sends plus that budget, and a hook waits for all its messages under one budget rather than one per message. **Each poll opens a fresh IMAP connection on purpose**: a connection that keeps INBOX selected never saw mail delivered after it selected (18 searches over 30 s found nothing that a fresh connection then found at once), so the old held-connection poll only worked when the mail beat its first search. Do not "optimize" the poll back onto one connection.

`registerMailbox` is NOT part of this: it was moved onto `pollInObsidian`, so a registration that fails says so with the service's own error rather than expiring as a transport timeout.

The timings module lives in `scripts/` rather than `src/` deliberately — the coverage `include` is `src/**/*.ts`, so a constants module there would be counted by the coverage report and never loaded by the unit suites that produce it.

### The mobile screenshot capture suite

The mobile frames are captured by **two different routes**, and which route a frame takes is a decision about that frame rather than a style choice:

- **A frame whose subject is not a focused field captures the PAGE** (`captureObsidianScreenshot`), which is byte-reproducible: no status bar and no clock, so re-capturing an unchanged frame leaves no diff. A real phone shows no keyboard on such a screen either, so raising one would make the frame *less* true.
- **A frame whose subject IS a focused field captures the DEVICE** (`captureDeviceScreenshot`), with the soft keyboard raised first. A page capture cannot show a keyboard: it drives Appium in the WebView context, so it photographs the page, and the IME is a system window that is not part of the page. That left the command-palette frame as a search field over a large empty band, with the caption band — drawn across the bottom of the image — landing on the field and clipping the typed text. **The cost is that the switched frame is no longer byte-reproducible**, since the status-bar clock and the battery indicator are in it. Do not "fix" that churn by putting it back on the page capture, and do not switch the other frames over for consistency.
- **Raising the keyboard takes TWO things**, which is why both belong to `obsidian-integration-testing` rather than being copied in here. The AVD is built with a hardware keyboard attached, so Android suppresses the on-screen one entirely — `withSoftKeyboardEnabled` lifts that for the duration of a shot and restores the device exactly, including restoring a setting that had never been written, which takes a delete rather than a write. And a WebView will not ask for an IME on programmatic focus alone: `raiseSoftKeyboard` lands a real touch on the field and then proves geometrically that it lifted, because nothing in the page reports the keyboard — `innerHeight`, `visualViewport` and the modal container all keep their full height with it shown. A failure writes the device framebuffer and the device's own input-method state to `dist/screenshots/`, because a bare assertion failure here is unreadable.
- **A passing lift check is not the same as a good frame.** The check asks whether the FIELD moved clear of the bottom; it cannot tell you the keyboard covered the thing the shot is evidence for. So look at a switched frame, every time, rather than trusting the measurement alone.
- **The field it touches is read off the suite, not assumed.** The command palette renders `.prompt input`, which is not the `.prompt-input` a suggester renders.
