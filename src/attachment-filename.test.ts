import {
  describe,
  expect,
  it
} from 'vitest';

import { ensureAttachmentFilenameExtension } from './attachment-filename.ts';

describe('ensureAttachmentFilenameExtension', () => {
  it.each([
    ['noname', 'image/png', 'noname.png'],
    ['noname', 'image/jpeg', 'noname.jpg'],
    ['noname', 'IMAGE/GIF; name="x"', 'noname.gif'],
    ['attachment', 'application/pdf', 'attachment.pdf'],
    ['logo', 'image/svg+xml', 'logo.svg'],
    ['invite', 'text/calendar; method=REQUEST', 'invite.ics'],
    // cSpell:disable-next-line -- A MIME type name.
    ['report', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'report.docx']
  ])('should name %s of type %s as %s', (filename, contentType, expected) => {
    expect(ensureAttachmentFilenameExtension(filename, contentType)).toBe(expected);
  });

  it.each([
    ['photo.png', 'image/jpeg'],
    ['archive.tar.gz', 'application/gzip'],
    ['noname', 'application/octet-stream'],
    ['noname', 'application/x-pkcs7-signature'],
    ['noname', ''],
    ['.hidden', '']
  ])('should keep %s of type %s as it is', (filename, contentType) => {
    expect(ensureAttachmentFilenameExtension(filename, contentType)).toBe(filename);
  });

  it('should add an extension to a dotfile-like name with none of its own', () => {
    expect(ensureAttachmentFilenameExtension('.hidden', 'text/plain')).toBe('.hidden.txt');
  });
});
