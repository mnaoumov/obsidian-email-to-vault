import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { TFile } from 'obsidian';

import { getOsAndObsidianUnsafePathCharsRegExp } from '@mnaoumov/obsidian-lib/validation';
import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { extractDefaultExportInterop } from '@mnaoumov/typescript-lib/object-utils';
import { getMandatoryNamedGroup } from '@mnaoumov/typescript-lib/reg-exp';
import { replaceAll } from '@mnaoumov/typescript-lib/string';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import {
  App,
  htmlToMarkdown,
  moment as momentLib
} from 'obsidian';

import type { PluginSettingsComponent } from './plugin-settings-component.ts';
import type {
  EmailAddress,
  EmailMessageFull,
  EmailMessageSummary
} from './providers/email-provider-types.ts';
import type { EmailProvider } from './providers/email-provider.ts';

import { ensureAttachmentFilenameExtension } from './attachment-filename.ts';

const FORWARD_PREFIX_PATTERN = /^(?:Fwd|FW|I|WG|TR|RV|ENC): ?/i;

const GMAIL_FORWARD_HEADER_PATTERN = /---------- Forwarded message ---------\s*\r?\n(?:.*\r?\n)*?\s*\r?\n/;

const OUTLOOK_HEADER_LINE_PATTERN = /^[ \t]*(?:\*\*)?(?<label>[^*:\r\n]+?)(?:\*\*)?:(?:\*\*)?[ \t]*(?<value>.*?)[ \t\r]*$/;

type OutlookHeaderField = 'cc' | 'from' | 'sent' | 'subject' | 'to';

// Outlook localizes the labels of the header block it writes above a forwarded message.
// cSpell:disable
const OUTLOOK_HEADER_LABELS: readonly (readonly [OutlookHeaderField, readonly string[]])[] = [
  ['cc', ['cc', 'copia', 'dw', 'kopie', 'копия']],
  ['from', ['da', 'de', 'from', 'od', 'van', 'von', 'от']],
  ['sent', ['data', 'date', 'enviado', 'enviado el', 'envoyé', 'gesendet', 'inviato', 'sent', 'verzonden', 'wysłane', 'отправлено']],
  ['subject', ['asunto', 'assunto', 'betreff', 'objet', 'oggetto', 'onderwerp', 'subject', 'temat', 'тема']],
  ['to', ['a', 'à', 'aan', 'an', 'do', 'para', 'to', 'кому']]
];
// cSpell:enable

const OUTLOOK_HEADER_FIELD_BY_LABEL = new Map<string, OutlookHeaderField>(
  OUTLOOK_HEADER_LABELS.flatMap(([field, labels]) => labels.map((label) => [label, field] as const))
);

const ORIGINAL_EMAIL_TOKEN_PATTERN = /\{\{originalEmail(?::[^}]+)?\}\}/;

const LEADING_BLANK_LINES_PATTERN = /^(?:[ \t]*\r?\n)+/;

const HEADER_FROM_PATTERN = /From: (?<value>.+)/;
const HEADER_SUBJECT_PATTERN = /Subject: (?<value>.+)/;
const HEADER_TO_PATTERN = /To: (?<value>.+)/;
const HEADER_CC_PATTERN = /Cc: (?<value>.+)/;
const HEADER_DATE_PATTERN = /Date: (?<value>.+)/;

interface CreatedNote {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Set once the note is created for its first attachment.
  file: null | TFile;
}

interface DownloadAttachmentsResult {
  readonly attachmentLinks: string;
  readonly savedAttachments: Map<string, string>;
}

interface EmailData {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Attachment links are filled after the note path is known.
  attachmentsString: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Forwarded headers, parse errors and inline attachments update the note body.
  body: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Forwarded email extraction replaces the recipient header.
  cc: string;
  readonly dateString: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Forwarded email extraction replaces the sender header.
  from: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The original email link is filled after the note path is known.
  originalEmailLink: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Forwarded email extraction replaces the subject header.
  subject: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Forwarded email extraction replaces the recipient header.
  to: string;
}

interface EmailNoteCreatorConstructorParams {
  readonly app: App;
  readonly emailProvider: EmailProvider;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface EmailNoteCreatorDownloadAttachmentsParams {
  readonly ensureNoteExists: () => Promise<void>;
  readonly fullMessage: EmailMessageFull;
  readonly inlineAttachmentIds: ReadonlySet<string>;
  readonly notePath: string;
  readonly reusableFiles: readonly TFile[];
}

interface EmailNoteCreatorRenderContentParams {
  readonly emailData?: EmailData;
  /**
   * Called before a file is saved beside the note, so the note exists when its attachment folder is worked out.
   */
  readonly ensureNoteExists: () => Promise<void>;
  readonly fullMessage: EmailMessageFull;
  readonly getOriginalEmailLink: () => Promise<string>;
  readonly notePath: string;
  readonly reusableFiles: readonly TFile[];
}

interface EmailNoteCreatorRerenderNoteParams {
  /**
   * The email to render: the one message of the `.eml` file.
   */
  readonly message: EmailMessageSummary;
  /**
   * The note to rewrite in place. Its path is kept, so links into it keep working.
   */
  readonly note: TFile;
  /**
   * The `.eml` file the email was read from, which the rewritten note links.
   */
  readonly originalEmailFile: TFile;
  /**
   * Files the note already links. An attachment whose bytes equal one of them is linked to it instead of saved again.
   */
  readonly reusableFiles: readonly TFile[];
}

interface EmailNoteCreatorSaveAttachmentParams {
  readonly data: ArrayBuffer;
  readonly filename: string;
  readonly notePath: string;
}

interface EmailNoteCreatorSaveOriginalEmailParams {
  readonly ensureNoteExists: () => Promise<void>;
  readonly messageId: string;
  readonly notePath: string;
  readonly originalEmailFile: TFile | undefined;
}

export class EmailNoteCreator {
  private readonly app: App;
  private readonly emailProvider: EmailProvider;
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;

  public constructor(params: EmailNoteCreatorConstructorParams) {
    this.app = params.app;
    this.emailProvider = params.emailProvider;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
  }

  /**
   * Saves one email as a note, with its attachments.
   *
   * @param message - The email to save.
   * @param originalEmailFile - The `.eml` file already in the vault that the email was read from. With "Save
   * original email" on, the note links that file rather than saving a second copy of it.
   * @returns The note created.
   */
  public async rerenderNote(params: EmailNoteCreatorRerenderNoteParams): Promise<void> {
    const { message, note, originalEmailFile, reusableFiles } = params;
    const fullMessage = await this.emailProvider.getMessage(message.id);
    const content = await this.renderContent({
      // The note being re-rendered already exists.
      ensureNoteExists: noopAsync,
      fullMessage,
      getOriginalEmailLink: async (): Promise<string> => {
        await noopAsync();
        // The note was rebuilt from this file, so it keeps the link whatever "Save original email" says: without it
        // the note could never be re-rendered again.
        return this.app.fileManager.generateMarkdownLink(originalEmailFile, note.path);
      },
      notePath: note.path,
      reusableFiles
    });
    await this.app.vault.modify(note, content);
  }

  public async saveEmailAsNote(message: EmailMessageSummary, originalEmailFile?: TFile): Promise<TFile> {
    const fullMessage = await this.emailProvider.getMessage(message.id);
    const emailData = await this.extractEmailData(fullMessage);
    const basePath = fillTemplate({ emailData, isPathTemplate: true, template: this.pluginSettingsComponent.settings.emailNotePathTemplate });
    const filePath = this.app.vault.getAvailablePath(basePath, 'md');

    // An attachment folder is worked out from the note, and a note that does not exist yet cannot be looked up: an
    // attachment-location plugin then falls back to the active note and files the attachments under it. So the note is
    // created, empty, before the first file is saved for it, and filled once its content is known.
    const createdNote: CreatedNote = { file: null };
    const ensureNoteExists = async (): Promise<void> => {
      if (createdNote.file) {
        return;
      }
      await this.ensureFolderExists(filePath);
      const file = await this.app.vault.create(filePath, '');
      // eslint-disable-next-line require-atomic-updates -- Each caller awaits this before the next file is saved, so no two calls overlap.
      createdNote.file = file;
    };

    try {
      const content = await this.renderContent({
        emailData,
        ensureNoteExists,
        fullMessage,
        getOriginalEmailLink: async (): Promise<string> => this.saveOriginalEmail({ ensureNoteExists, messageId: fullMessage.id, notePath: filePath, originalEmailFile }),
        notePath: filePath,
        reusableFiles: []
      });

      if (createdNote.file) {
        await this.app.vault.modify(createdNote.file, content);
        return createdNote.file;
      }

      await this.ensureFolderExists(filePath);
      return await this.app.vault.create(filePath, content);
    } catch (error) {
      // An empty note left behind would read as an imported email, and the next check would not import it again.
      if (createdNote.file) {
        await this.app.fileManager.trashFile(createdNote.file);
      }
      throw error;
    }
  }

  private async downloadAttachments(params: EmailNoteCreatorDownloadAttachmentsParams): Promise<DownloadAttachmentsResult> {
    const { ensureNoteExists, fullMessage, inlineAttachmentIds, notePath, reusableFiles } = params;
    const attachments = fullMessage.attachments;
    if (attachments.length === 0) {
      return { attachmentLinks: '', savedAttachments: new Map() };
    }

    const links: string[] = [];
    const savedAttachments = new Map<string, string>();
    for (const attachment of attachments) {
      const data = await this.emailProvider.downloadAttachment({ attachmentId: attachment.id, messageId: fullMessage.id });
      let filename = await this.findReusableFilename(data, reusableFiles);
      if (filename === null) {
        await ensureNoteExists();
        filename = await this.saveAttachment({
          data,
          filename: ensureAttachmentFilenameExtension(attachment.filename, attachment.contentType),
          notePath
        });
      }
      // The body already shows an inline part where it belongs; listing it again under the attachments doubles it.
      if (!inlineAttachmentIds.has(attachment.id)) {
        links.push(`![[${filename}]]`);
      }
      savedAttachments.set(attachment.id, filename);
    }

    return { attachmentLinks: links.join('\n'), savedAttachments };
  }

  private async ensureFolderExists(filePath: string): Promise<void> {
    const lastSlash = filePath.lastIndexOf('/');
    if (lastSlash === -1) {
      return;
    }
    const folderPath = filePath.slice(0, lastSlash);
    const folder = this.app.vault.getFolderByPath(folderPath);
    if (!folder) {
      await this.app.vault.createFolder(folderPath);
    }
  }

  private async extractEmailData(fullMessage: EmailMessageFull): Promise<EmailData> {
    const fromFormatted = formatAddress(fullMessage.from);
    const toFormatted = formatAddresses(fullMessage.to);
    const ccFormatted = formatAddresses(fullMessage.cc);

    const { body, hadHtmlParseError } = extractBody(fullMessage, {
      shouldStripHiddenElements: this.pluginSettingsComponent.settings.shouldStripHiddenElements
    });

    const data: EmailData = {
      attachmentsString: '',
      body,
      cc: ccFormatted,
      dateString: momentFunction(fullMessage.createdAt).format(),
      from: fromFormatted,
      originalEmailLink: '',
      subject: fullMessage.subject,
      to: toFormatted
    };

    if (this.pluginSettingsComponent.settings.shouldExtractForwardedEmail) {
      const rfc822Attachment = fullMessage.attachments.find((a) => a.contentType === 'message/rfc822');
      if (rfc822Attachment) {
        const attachmentData = await this.emailProvider.downloadAttachment({ attachmentId: rfc822Attachment.id, messageId: fullMessage.id });
        const emlContent = new TextDecoder().decode(attachmentData);
        return extractEmailFromRfc822(emlContent);
      }

      const extracted = extractForwardedEmail(data);
      if (hadHtmlParseError) {
        extracted.body = prependHtmlParseError(extracted.body, this.pluginNoticeComponent);
      }
      return extracted;
    }

    if (hadHtmlParseError) {
      data.body = prependHtmlParseError(data.body, this.pluginNoticeComponent);
    }
    return data;
  }

  // A re-render must not leave a second copy of every attachment: a file the note already links with the same bytes is
  // that attachment, whatever name the first render gave it.
  private async findReusableFilename(data: ArrayBuffer, reusableFiles: readonly TFile[]): Promise<null | string> {
    for (const file of reusableFiles) {
      if (file.stat.size === data.byteLength && checkBuffersEqual(await this.app.vault.readBinary(file), data)) {
        return file.name;
      }
    }
    return null;
  }

  private async renderContent(params: EmailNoteCreatorRenderContentParams): Promise<string> {
    const { ensureNoteExists, fullMessage, getOriginalEmailLink, notePath, reusableFiles } = params;
    const emailData = params.emailData ?? await this.extractEmailData(fullMessage);

    const { attachmentLinks, savedAttachments } = await this.downloadAttachments({
      ensureNoteExists,
      fullMessage,
      inlineAttachmentIds: collectInlineAttachmentIds(emailData.body),
      notePath,
      reusableFiles
    });
    emailData.body = replaceInlineAttachmentRefs(emailData.body, savedAttachments);

    const template = this.pluginSettingsComponent.settings.emailNoteTemplate;
    emailData.originalEmailLink = await getOriginalEmailLink();
    // A template that does not place the link itself still gets it, at the top of the attachments.
    const shouldListOriginalEmailInAttachments = !!emailData.originalEmailLink && !ORIGINAL_EMAIL_TOKEN_PATTERN.test(template);
    emailData.attachmentsString = shouldListOriginalEmailInAttachments
      ? [emailData.originalEmailLink, attachmentLinks].filter(Boolean).join('\n')
      : attachmentLinks;

    return fillTemplate({ emailData, template });
  }

  private async saveAttachment(params: EmailNoteCreatorSaveAttachmentParams): Promise<string> {
    const { data, filename, notePath } = params;
    const attachmentPath = await this.app.fileManager.getAvailablePathForAttachment(filename, notePath);
    await this.app.vault.createBinary(attachmentPath, data);
    return extractFilename(attachmentPath);
  }

  private async saveOriginalEmail(params: EmailNoteCreatorSaveOriginalEmailParams): Promise<string> {
    const { ensureNoteExists, messageId, notePath, originalEmailFile } = params;
    if (!this.pluginSettingsComponent.settings.shouldSaveOriginalEmail) {
      return '';
    }

    if (originalEmailFile) {
      return this.app.fileManager.generateMarkdownLink(originalEmailFile, notePath);
    }

    const source = await this.emailProvider.downloadMessageSource(messageId);
    // A provider that cannot reach the message (IMAP on mobile) hands back nothing; an empty file would only mislead.
    if (source.byteLength === 0) {
      return '';
    }

    await ensureNoteExists();

    const noteFilename = extractFilename(notePath);
    const emlFilename = `${noteFilename.slice(0, noteFilename.lastIndexOf('.'))}.eml`;
    const emlPath = await this.app.fileManager.getAvailablePathForAttachment(emlFilename, notePath);
    await this.app.vault.createBinary(emlPath, source);
    return `[[${extractFilename(emlPath)}]]`;
  }
}

function applyHeaderOverrides(data: EmailData, headerBlock: string): void {
  data.from = extractHeaderValue({ fallback: data.from, pattern: HEADER_FROM_PATTERN, text: headerBlock });
  data.to = extractHeaderValue({ fallback: data.to, pattern: HEADER_TO_PATTERN, text: headerBlock });
  data.cc = extractHeaderValue({ fallback: '', pattern: HEADER_CC_PATTERN, text: headerBlock });
  data.subject = extractHeaderValue({ fallback: data.subject, pattern: HEADER_SUBJECT_PATTERN, text: headerBlock });
}

function applyOutlookHeaderOverrides(data: EmailData, fields: ReadonlyMap<OutlookHeaderField, string>): void {
  // `findOutlookHeaderBlock` only returns a block that has the From and Subject lines.
  data.from = cleanHeaderValue(ensureNonNullable(fields.get('from')));
  data.to = normalizeAddressList(cleanHeaderValue(fields.get('to') ?? data.to));
  data.cc = normalizeAddressList(cleanHeaderValue(fields.get('cc') ?? ''));
  data.subject = cleanHeaderValue(ensureNonNullable(fields.get('subject')));
}

const INLINE_ATTACHMENT_PATTERN = /!\[(?<alt>[^\]]*)\]\(attachment:(?<attachId>[^)]+)\)/g;

interface ExtractBodyResult {
  readonly body: string;
  readonly hadHtmlParseError: boolean;
}

interface SanitizeOptions {
  readonly shouldStripHiddenElements: boolean;
}

function extractBody(fullMessage: EmailMessageFull, options: SanitizeOptions): ExtractBodyResult {
  const html = fullMessage.html.join('');
  if (html) {
    try {
      return { body: htmlToMarkdown(sanitizeEmailHtml(html, options)), hadHtmlParseError: false };
    } catch {
      return { body: fullMessage.text, hadHtmlParseError: true };
    }
  }
  return { body: fullMessage.text, hadHtmlParseError: false };
}

const HTML_PARSE_ERROR_MESSAGE = 'ERROR: Could not parse email HTML. Rolling back to text mode';

interface ExtractHeaderValueParams {
  readonly fallback: string;
  readonly pattern: RegExp;
  readonly text: string;
}

interface OutlookHeaderBlock {
  readonly endIndex: number;
  readonly fields: ReadonlyMap<OutlookHeaderField, string>;
}

interface OutlookHeaderLine {
  readonly field: OutlookHeaderField;
  readonly value: string;
}

interface TextLine {
  readonly index: number;
  readonly text: string;
}

// The caller has already compared the sizes, so equal bytes at every index of one buffer mean equal buffers.
function checkBuffersEqual(left: ArrayBuffer, right: ArrayBuffer): boolean {
  const leftBytes = new Uint8Array(left);
  const rightBytes = new Uint8Array(right);
  return leftBytes.every((byte, index) => byte === rightBytes[index]);
}

function checkIsDataTable(table: Element): boolean {
  return table.getAttribute('role') !== 'presentation' && Boolean(table.querySelector('th')) && !table.querySelector('table');
}

function cleanHeaderValue(value: string): string {
  return unescapeMarkdown(stripMarkdownFormatting(value.trim()));
}

function collectInlineAttachmentIds(body: string): Set<string> {
  return new Set(Array.from(body.matchAll(INLINE_ATTACHMENT_PATTERN), (match) => getMandatoryNamedGroup(match, 'attachId')));
}

function extractEmailFromRfc822(emlContent: string): EmailData {
  const headerBodySeparator = /\r?\n\r?\n/;
  const separatorMatch = headerBodySeparator.exec(emlContent);

  const headers = separatorMatch ? emlContent.slice(0, separatorMatch.index) : emlContent;
  const body = separatorMatch ? emlContent.slice(separatorMatch.index + separatorMatch[0].length) : '';

  return {
    attachmentsString: '',
    body,
    cc: HEADER_CC_PATTERN.exec(headers)?.groups?.['value'] ?? '',
    dateString: normalizeDate(HEADER_DATE_PATTERN.exec(headers)?.groups?.['value'] ?? ''),
    from: HEADER_FROM_PATTERN.exec(headers)?.groups?.['value'] ?? '',
    originalEmailLink: '',
    subject: HEADER_SUBJECT_PATTERN.exec(headers)?.groups?.['value'] ?? '',
    to: HEADER_TO_PATTERN.exec(headers)?.groups?.['value'] ?? ''
  };
}

function extractFilename(path: string): string {
  const lastSlash = path.lastIndexOf('/');
  return lastSlash === -1 ? path : path.slice(lastSlash + 1);
}

function extractForwardedEmail(data: EmailData): EmailData {
  const result = { ...data };

  result.subject = replaceAll({ $string: result.subject, replacer: '', searchValue: FORWARD_PREFIX_PATTERN });

  const gmailMatch = GMAIL_FORWARD_HEADER_PATTERN.exec(result.body);
  if (gmailMatch) {
    const headerBlock = gmailMatch[0];
    applyHeaderOverrides(result, headerBlock);
    result.dateString = normalizeDate((HEADER_DATE_PATTERN.exec(headerBlock)?.groups?.['value'] ?? result.dateString).trim());

    result.body = result.body.slice(gmailMatch.index + headerBlock.length);
    return result;
  }

  const outlookHeaderBlock = findOutlookHeaderBlock(result.body);
  if (outlookHeaderBlock) {
    applyOutlookHeaderOverrides(result, outlookHeaderBlock.fields);

    result.body = replaceAll({ $string: result.body.slice(outlookHeaderBlock.endIndex), replacer: '', searchValue: LEADING_BLANK_LINES_PATTERN });
    return result;
  }

  return result;
}

function extractHeaderValue(params: ExtractHeaderValueParams): string {
  const { fallback, pattern, text } = params;
  const raw = pattern.exec(text)?.groups?.['value'];
  return raw === undefined ? fallback : cleanHeaderValue(raw);
}

function findOutlookHeaderBlock(body: string): null | OutlookHeaderBlock {
  const lines = splitLines(body);
  for (const [startLineIndex, startLine] of lines.entries()) {
    const startHeaderLine = parseOutlookHeaderLine(startLine.text);
    if (startHeaderLine?.field !== 'from') {
      continue;
    }

    const fields = new Map<OutlookHeaderField, string>([[startHeaderLine.field, startHeaderLine.value]]);
    let lastLine = startLine;
    for (const line of lines.slice(startLineIndex + 1)) {
      const headerLine = parseOutlookHeaderLine(line.text);
      if (!headerLine || fields.has(headerLine.field)) {
        break;
      }
      fields.set(headerLine.field, headerLine.value);
      lastLine = line;
    }

    if (fields.has('sent') && fields.has('subject')) {
      return { endIndex: lastLine.index + lastLine.text.length, fields };
    }
  }

  return null;
}

function formatAddress(address: EmailAddress): string {
  return address.name
    ? `${address.name} <${address.address}>`
    : address.address;
}

function formatAddresses(addresses: EmailAddress[]): string {
  return addresses.map((a) => formatAddress(a)).join(', ');
}

function normalizeAddressList(value: string): string {
  return value.split(/\s*;\s*/).filter(Boolean).join(', ');
}

function parseOutlookHeaderLine(line: string): null | OutlookHeaderLine {
  const match = OUTLOOK_HEADER_LINE_PATTERN.exec(line);
  if (!match) {
    return null;
  }
  const field = OUTLOOK_HEADER_FIELD_BY_LABEL.get(getMandatoryNamedGroup(match, 'label').trim().toLowerCase());
  return field ? { field, value: getMandatoryNamedGroup(match, 'value') } : null;
}

function prependHtmlParseError(body: string, pluginNoticeComponent: PluginNoticeComponent): string {
  pluginNoticeComponent.showNotice(HTML_PARSE_ERROR_MESSAGE);
  return `${HTML_PARSE_ERROR_MESSAGE}\n\n${body}`;
}

function removeHiddenElements(doc: Document): void {
  for (const element of doc.querySelectorAll('[aria-hidden="true"], [style]')) {
    if (element.getAttribute('aria-hidden') === 'true') {
      element.remove();
      continue;
    }

    /* v8 ignore start -- selector [style] guarantees getAttribute returns non-null; ?? is for type safety only. */
    const style = element.getAttribute('style') ?? '';
    /* v8 ignore stop */
    if (checkHiddenByStyle(style)) {
      element.remove();
    }
  }
}

function replaceInlineAttachmentRefs(body: string, savedAttachments: Map<string, string>): string {
  return replaceAll({
    $string: body,
    replacer: ({ capturedGroupArguments: [alt = '', attachId = ''] }) => {
      const savedFilename = savedAttachments.get(attachId);
      return savedFilename ? `![[${savedFilename}]]` : `![[${alt || 'attachment'}]]`;
    },
    searchValue: INLINE_ATTACHMENT_PATTERN
  });
}

function sanitizeEmailHtml(html: string, options: SanitizeOptions): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  if (options.shouldStripHiddenElements) {
    removeHiddenElements(doc);
  }

  unwrapLayoutTables(doc);

  return doc.body.innerHTML;
}

// Splits on `\n` alone, keeping any `\r` on its line: a multiline `^`/`$` treats a lone `\r` as a line end too.
function splitLines(text: string): TextLine[] {
  let index = 0;
  return text.split('\n').map((lineText) => {
    const line = { index, text: lineText };
    index += lineText.length + 1;
    return line;
  });
}

function unescapeMarkdown(text: string): string {
  return replaceAll({
    $string: text,
    replacer: ({ capturedGroupArguments: [character] }) => ensureNonNullable(character),
    searchValue: /\\(?<character>[\\`*_[\]#+\-.!>~|])/g
  });
}

function unwrapLayoutTable(table: Element): void {
  for (const element of table.querySelectorAll('tbody, thead, tfoot, tr, td, th')) {
    if (element.closest('table') === table) {
      unwrapElement(element);
    }
  }
  unwrapElement(table);
}

function unwrapLayoutTables(doc: Document): void {
  for (const table of doc.querySelectorAll('table')) {
    if (!table.querySelector('tr')) {
      table.remove();
      continue;
    }
    if (checkIsDataTable(table)) {
      continue;
    }
    unwrapLayoutTable(table);
  }
}

const HIDDEN_STYLE_PATTERN = /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0/i;

function checkHiddenByStyle(style: string): boolean {
  return HIDDEN_STYLE_PATTERN.test(style);
}

function stripMarkdownFormatting(text: string): string {
  const withoutBold = replaceAll({
    $string: text,
    replacer: ({ capturedGroupArguments: [content] }) => ensureNonNullable(content),
    searchValue: /\*\*(?<content>[^*]+)\*\*/g
  });
  return replaceAll({
    $string: withoutBold,
    replacer: ({ capturedGroupArguments: [label] }) => ensureNonNullable(label),
    searchValue: /\[(?<label>[^\]]+)\]\([^)]+\)/g
  });
}

function unwrapElement(element: Element): void {
  const parent = element.parentNode;
  /* v8 ignore start -- querySelectorAll always returns elements with a parent; this guard is defensive only. */
  if (!parent) {
    return;
  }
  /* v8 ignore stop */
  while (element.firstChild) {
    parent.insertBefore(element.firstChild, element);
  }
  parent.removeChild(element);
}

const momentFunction = extractDefaultExportInterop(momentLib);

const KNOWN_DATE_FORMATS = [
  'ddd, MMM D, YYYY [at] h:mm A',
  'ddd, D MMM YYYY'
];

interface ExtractTokenValueParams {
  readonly emailData: EmailData;
  readonly format: string;
  readonly isPathTemplate: boolean;
  readonly token: string;
}

interface FillTemplateParams {
  readonly emailData: EmailData;
  readonly isPathTemplate?: boolean;
  readonly template: string;
}

function assertNotInPathTemplate(tokenLabel: string, isPathTemplate: boolean): void {
  if (isPathTemplate) {
    throw new Error(`${tokenLabel} token is not supported in path template`);
  }
}

function assertNoTokenFormat(tokenLabel: string, format: string): void {
  if (format) {
    throw new Error(`${tokenLabel} token does not support format: ${format}`);
  }
}

function extractTokenValue(params: ExtractTokenValueParams): string {
  const { emailData, format, isPathTemplate, token } = params;
  let value: string;
  switch (token) {
    case 'attachments': {
      assertNoTokenFormat('Attachments', format);
      assertNotInPathTemplate('Attachments', isPathTemplate);
      value = emailData.attachmentsString;
      break;
    }
    case 'body': {
      assertNoTokenFormat('Body', format);
      assertNotInPathTemplate('Body', isPathTemplate);
      value = emailData.body;
      break;
    }
    case 'cc': {
      assertNoTokenFormat('CC', format);
      value = emailData.cc;
      break;
    }
    case 'date': {
      value = momentFunction(emailData.dateString).format(format);
      break;
    }
    case 'from': {
      assertNoTokenFormat('From', format);
      value = emailData.from;
      break;
    }
    case 'originalEmail': {
      assertNoTokenFormat('Original email', format);
      assertNotInPathTemplate('Original email', isPathTemplate);
      value = emailData.originalEmailLink;
      break;
    }
    case 'subject': {
      assertNoTokenFormat('Subject', format);
      value = emailData.subject || (isPathTemplate ? 'Untitled' : '');
      break;
    }
    case 'to': {
      assertNoTokenFormat('To', format);
      value = emailData.to;
      break;
    }
    default: {
      throw new Error(`Unknown token: ${token}`);
    }
  }
  return isPathTemplate ? sanitizeFileName(value) : value;
}

function fillTemplate(params: FillTemplateParams): string {
  const { emailData, isPathTemplate = false, template } = params;
  const TOKEN_PATTERN = /\{\{(?<Token>\w+)(?::(?<Format>[^}]+))?\}\}/g;

  return replaceAll({
    $string: template,
    replacer: ({ capturedGroupArguments: [token = '', format = ''] }) => {
      return extractTokenValue({ emailData, format, isPathTemplate, token });
    },
    searchValue: TOKEN_PATTERN
  });
}

function normalizeDate(dateString: string): string {
  const normalized = normalizeWhitespace(dateString);
  const parsed = momentFunction(normalized, KNOWN_DATE_FORMATS, true);
  return parsed.isValid() ? parsed.format() : dateString;
}

function normalizeWhitespace($string: string): string {
  return replaceAll({ $string, replacer: ' ', searchValue: /\s/g });
}

function sanitizeFileName(name: string): string {
  return replaceAll({ $string: name, replacer: '_', searchValue: getOsAndObsidianUnsafePathCharsRegExp(true) }).trim();
}
