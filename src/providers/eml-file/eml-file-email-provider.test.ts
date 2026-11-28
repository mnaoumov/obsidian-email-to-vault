import dedent from 'dedent';
import {
  describe,
  expect,
  it
} from 'vitest';

import {
  EML_FILE_MESSAGE_ID,
  EmlFileEmailProvider
} from './eml-file-email-provider.ts';

const FALLBACK_DATE = new Date('2026-05-06T07:08:09.000Z');

// Real `.eml` files end their lines with CRLF, as RFC 5322 requires.
const MULTIPART_EML = toCrlf(dedent`
  From: "Alice Sender" <alice@example.com>
  To: bob@example.com, Team: carol@example.com, "Dave" <dave@example.com>;
  Cc: erin@example.com
  Subject: Quarterly report
  Date: Tue, 03 Mar 2026 10:20:30 +0000
  MIME-Version: 1.0
  Content-Type: multipart/mixed; boundary="outer"

  --outer
  Content-Type: multipart/related; boundary="inner"

  --inner
  Content-Type: text/html; charset=utf-8

  <p>See <img src="cid:logo@example.com" alt="logo"> and <img src="CID:LOGO@EXAMPLE.COM" alt="again"></p>
  --inner
  Content-Type: image/png
  Content-ID: <logo@example.com>
  Content-Disposition: inline
  Content-Transfer-Encoding: base64

  iVBORw==
  --inner--
  --outer
  Content-Type: text/plain; name="notes.txt"
  Content-Disposition: attachment; filename="notes.txt"

  attached text
  --outer
  Content-Type: application/octet-stream
  Content-Disposition: attachment

  unnamed
  --outer--
`);

const PLAIN_EML = 'Subject: Plain\r\nDate: not a date\r\n\r\nJust text.\r\n';

const MINIMAL_EML = '\r\nBody only.\r\n';

describe('EmlFileEmailProvider', () => {
  it('should map the headers, the bodies and the attachments of a multipart message', async () => {
    const provider = await parse(MULTIPART_EML);

    const message = await provider.getMessage(EML_FILE_MESSAGE_ID);

    expect(message.id).toBe(EML_FILE_MESSAGE_ID);
    expect(message.from).toEqual({ address: 'alice@example.com', name: 'Alice Sender' });
    expect(message.to).toEqual([
      { address: 'bob@example.com', name: '' },
      { address: 'carol@example.com', name: '' },
      { address: 'dave@example.com', name: 'Dave' }
    ]);
    expect(message.cc).toEqual([{ address: 'erin@example.com', name: '' }]);
    expect(message.subject).toBe('Quarterly report');
    expect(message.createdAt).toBe('2026-03-03T10:20:30.000Z');
    expect(message.seen).toBe(false);
    expect(message.hasAttachments).toBe(true);
    expect(message.attachments).toEqual([
      { contentType: 'image/png', filename: 'attachment', id: '0' },
      { contentType: 'text/plain', filename: 'notes.txt', id: '1' },
      { contentType: 'application/octet-stream', filename: 'attachment', id: '2' }
    ]);
    expect(message.html).toEqual(['<p>See <img src="attachment:0" alt="logo"> and <img src="attachment:0" alt="again"></p>']);
  });

  it('should hand back the bytes of an attachment', async () => {
    const provider = await parse(MULTIPART_EML);

    const content = await provider.downloadAttachment({ attachmentId: '1', messageId: EML_FILE_MESSAGE_ID });

    expect(new TextDecoder().decode(content)).toBe('attached text');
  });

  it('should reject an attachment it does not hold', async () => {
    const provider = await parse(MULTIPART_EML);

    await expect(provider.downloadAttachment({ attachmentId: '9', messageId: EML_FILE_MESSAGE_ID })).rejects.toThrow(
      'Attachment 9 of message eml not found'
    );
    await expect(provider.downloadAttachment({ attachmentId: '0', messageId: 'other' })).rejects.toThrow(
      'Attachment 0 of message other not found'
    );
  });

  it('should hand back the source exactly as it was read', async () => {
    const source = new TextEncoder().encode(PLAIN_EML).buffer;
    const provider = await EmlFileEmailProvider.parse({ fallbackDate: FALLBACK_DATE, source });

    expect(await provider.downloadMessageSource(EML_FILE_MESSAGE_ID)).toBe(source);
  });

  it('should date a message with an unreadable Date header by the fallback date', async () => {
    const provider = await parse(PLAIN_EML);

    expect(provider.message.createdAt).toBe(FALLBACK_DATE.toISOString());
    expect(provider.message.html).toEqual([]);
    expect(provider.message.text).toBe('Just text.\n');
    expect(provider.message.hasAttachments).toBe(false);
  });

  it('should fill the fields a message without headers lacks', async () => {
    const provider = await parse(MINIMAL_EML);

    expect(provider.message.from).toEqual({ address: '', name: '' });
    expect(provider.message.to).toEqual([]);
    expect(provider.message.cc).toEqual([]);
    expect(provider.message.subject).toBe('');
    expect(provider.message.createdAt).toBe(FALLBACK_DATE.toISOString());
  });

  it('should list its one message', async () => {
    const provider = await parse(PLAIN_EML);

    expect(await provider.getMessages()).toEqual([provider.message]);
  });

  it('should reject any other message id', async () => {
    const provider = await parse(PLAIN_EML);

    await expect(provider.getMessage('other')).rejects.toThrow('Message other not found');
    await expect(provider.downloadMessageSource('other')).rejects.toThrow('Message other not found');
  });

  it('should refuse the mailbox operations an .eml file has no server for', async () => {
    const provider = await parse(PLAIN_EML);

    await expect(provider.archiveMessage()).rejects.toThrow('An email read from an .eml file cannot be archived: it is on no server.');
    await expect(provider.deleteMessage()).rejects.toThrow('An email read from an .eml file cannot be deleted: it is on no server.');
    await expect(provider.markMessageAsSeen()).rejects.toThrow('An email read from an .eml file cannot be marked as seen: it is on no server.');
    await expect(provider.testConnection()).rejects.toThrow('An email read from an .eml file has no connection to test: it is on no server.');
  });

  it('should return a watch stop function that does nothing, since a saved file gets no new mail', async () => {
    const provider = await parse(PLAIN_EML);

    const stop = provider.watchNewMessages();

    expect(stop).not.toThrow();
  });
});

async function parse(eml: string): Promise<EmlFileEmailProvider> {
  return EmlFileEmailProvider.parse({ fallbackDate: FALLBACK_DATE, source: new TextEncoder().encode(eml).buffer });
}

function toCrlf(text: string): string {
  return `${text.replaceAll('\n', '\r\n')}\r\n`;
}
