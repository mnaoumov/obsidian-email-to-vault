// cSpell:words Stefano Ferri

/**
 * @file
 *
 * An email provider over one saved `.eml` file, so the note creator turns it into a note exactly as it does fetched mail.
 *
 * The mapping from the parsed message is adapted from Postbox (https://github.com/istefox/Postbox), `src/parser/eml.ts`:
 *
 * MIT License
 *
 * Copyright (c) 2026 Stefano Ferri
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import type {
  Address,
  Attachment,
  Email
} from 'postal-mime';

import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';
import PostalMime from 'postal-mime';

import type {
  EmailAddress,
  EmailAttachment,
  EmailMessageFull,
  EmailMessageSummary
} from '../email-provider-types.ts';
import type {
  EmailProvider,
  EmailProviderDownloadAttachmentParams
} from '../email-provider.ts';

/**
 * The id of the one message an `.eml` file holds.
 */
export const EML_FILE_MESSAGE_ID = 'eml';

interface EmlFileEmailProviderConstructorParams {
  readonly email: Email;
  readonly fallbackDate: Date;
  readonly source: ArrayBuffer;
}

interface EmlFileEmailProviderParseParams {
  /**
   * The date to give a message whose `Date` header is missing or unreadable: the file's own modification time.
   */
  readonly fallbackDate: Date;
  readonly source: ArrayBuffer;
}

export class EmlFileEmailProvider implements EmailProvider {
  public readonly message: EmailMessageFull;
  private readonly attachmentContents: readonly Attachment['content'][];
  private readonly source: ArrayBuffer;

  private constructor(params: EmlFileEmailProviderConstructorParams) {
    const { email, fallbackDate, source } = params;
    this.source = source;
    this.attachmentContents = email.attachments.map((attachment) => attachment.content);
    const attachments = email.attachments.map((attachment, index): EmailAttachment => ({
      contentType: attachment.mimeType,
      filename: attachment.filename ?? 'attachment',
      id: String(index)
    }));
    this.message = {
      attachments,
      cc: flattenAddresses(email.cc ?? []),
      createdAt: mapCreatedAt(email.date, fallbackDate),
      from: flattenAddresses(email.from ? [email.from] : [])[0] ?? { address: '', name: '' },
      hasAttachments: attachments.length > 0,
      html: email.html ? [linkInlineParts(email.html, email.attachments)] : [],
      id: EML_FILE_MESSAGE_ID,
      seen: false,
      subject: email.subject ?? '',
      text: email.text ?? '',
      to: flattenAddresses(email.to ?? [])
    };
  }

  /**
   * Parses the raw RFC 822 source of an `.eml` file.
   *
   * @param params - The source bytes and the date to fall back on.
   * @returns The provider holding the one parsed message.
   */
  public static async parse(params: EmlFileEmailProviderParseParams): Promise<EmlFileEmailProvider> {
    const { fallbackDate, source } = params;
    // A forwarded `message/rfc822` part with no disposition stays an attachment, as an IMAP server reports it, so the
    // "Extract forwarded email" setting finds it the same way.
    const email = await PostalMime.parse(source, { rfc822Attachments: true });
    return new EmlFileEmailProvider({ email, fallbackDate, source });
  }

  public archiveMessage(): Promise<void> {
    return rejectNotSupported('cannot be archived');
  }

  public deleteMessage(): Promise<void> {
    return rejectNotSupported('cannot be deleted');
  }

  // eslint-disable-next-line typescript-dev-toolkit/params-options-name-match -- Implements the shared EmailProvider interface contract, so the parameter object type is shared across all providers.
  public async downloadAttachment(params: EmailProviderDownloadAttachmentParams): Promise<ArrayBuffer> {
    await noopAsync();
    const content = this.attachmentContents[Number(params.attachmentId)];
    if (params.messageId !== EML_FILE_MESSAGE_ID || content === undefined) {
      throw new Error(`Attachment ${params.attachmentId} of message ${params.messageId} not found`);
    }
    return toArrayBuffer(content);
  }

  public async downloadMessageSource(messageId: string): Promise<ArrayBuffer> {
    await noopAsync();
    assertOwnMessage(messageId);
    return this.source;
  }

  public async getMessage(messageId: string): Promise<EmailMessageFull> {
    await noopAsync();
    assertOwnMessage(messageId);
    return this.message;
  }

  public async getMessages(): Promise<EmailMessageSummary[]> {
    await noopAsync();
    return [this.message];
  }

  public markMessageAsSeen(): Promise<void> {
    return rejectNotSupported('cannot be marked as seen');
  }

  public testConnection(): Promise<void> {
    return rejectNotSupported('has no connection to test');
  }

  public watchNewMessages(): () => void {
    // A saved file never receives new mail.
    return noop;
  }
}

function assertOwnMessage(messageId: string): void {
  if (messageId !== EML_FILE_MESSAGE_ID) {
    throw new Error(`Message ${messageId} not found`);
  }
}

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function flattenAddresses(addresses: readonly Address[]): EmailAddress[] {
  return addresses.flatMap((address) =>
    (address.group ?? [address]).map((mailbox) => ({
      address: mailbox.address,
      name: mailbox.name
    }))
  );
}

// An inline image is referenced from the HTML as `cid:<Content-ID>`. Rewriting that to `attachment:<id>` lets the note
// creator swap it for the embed of the saved file, as it already does for Mail.tm's inline attachments.
function linkInlineParts(html: string, attachments: readonly Attachment[]): string {
  let result = html;
  for (const [index, attachment] of attachments.entries()) {
    const contentId = attachment.contentId?.replace(/^<(?<id>.*)>$/, '$<id>').trim();
    if (!contentId) {
      continue;
    }
    result = result.replaceAll(new RegExp(`cid:${escapeRegExp(contentId)}`, 'gi'), () => `attachment:${String(index)}`);
  }
  return result;
}

function mapCreatedAt(date: string | undefined, fallbackDate: Date): string {
  // `postal-mime` hands back the raw header when it cannot read it as a date. `createdAt` must be an ISO time, as the
  // other providers give it, so such a message takes the file's own date instead.
  const parsedDate = new Date(date ?? '');
  return (Number.isNaN(parsedDate.getTime()) ? fallbackDate : parsedDate).toISOString();
}

async function rejectNotSupported(predicate: string): Promise<never> {
  await noopAsync();
  throw new Error(`An email read from an .eml file ${predicate}: it is on no server.`);
}

function toArrayBuffer(content: Attachment['content']): ArrayBuffer {
  /* v8 ignore start -- `parse` keeps the default `arraybuffer` attachment encoding, so the content is always an ArrayBuffer. */
  if (!(content instanceof ArrayBuffer)) {
    // Copies the bytes: a typed array can be a view into a larger buffer holding other data around it.
    return typeof content === 'string' ? new TextEncoder().encode(content).buffer : new Uint8Array(content).buffer;
  }
  /* v8 ignore stop */
  return content;
}
