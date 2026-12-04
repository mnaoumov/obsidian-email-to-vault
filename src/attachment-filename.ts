// Types whose usual extension is not their subtype. Every other type with a short plain subtype (`image/png`,
// `application/pdf`) uses the subtype itself.
// cSpell:disable -- MIME type names.
const EXTENSION_BY_CONTENT_TYPE = new Map<string, string>([
  ['application/gzip', 'gz'],
  ['application/msword', 'doc'],
  ['application/vnd.ms-excel', 'xls'],
  ['application/vnd.ms-powerpoint', 'ppt'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  ['application/x-zip-compressed', 'zip'],
  ['audio/mpeg', 'mp3'],
  ['image/jpeg', 'jpg'],
  ['image/svg+xml', 'svg'],
  ['message/rfc822', 'eml'],
  ['text/calendar', 'ics'],
  ['text/javascript', 'js'],
  ['text/markdown', 'md'],
  ['text/plain', 'txt'],
  ['video/quicktime', 'mov']
]);
// cSpell:enable

const PLAIN_TYPE_PATTERN = /^[a-z]+\/(?<subtype>[a-z0-9]{2,5})$/;
const FILENAME_EXTENSION_PATTERN = /[^.]\.[A-Za-z0-9]{1,10}$/;

/**
 * Gives an attachment file name an extension from its MIME type when it has none.
 *
 * Mail clients send inline parts with no file name, and a provider then names them `noname` or `attachment`. Saved as
 * is, such a file has no extension, so Obsidian neither indexes nor embeds it.
 *
 * @param filename - The file name the provider gave the attachment.
 * @param contentType - The attachment's MIME type, parameters allowed.
 * @returns The file name, with an extension added when it had none and the type names one.
 */
export function ensureAttachmentFilenameExtension(filename: string, contentType: string): string {
  if (FILENAME_EXTENSION_PATTERN.test(filename)) {
    return filename;
  }

  const extension = getExtensionForContentType(contentType);
  return extension ? `${filename}.${extension}` : filename;
}

function getExtensionForContentType(contentType: string): null | string {
  const [mimeType = ''] = contentType.split(';', 1);
  const normalized = mimeType.trim().toLowerCase();
  return EXTENSION_BY_CONTENT_TYPE.get(normalized) ?? PLAIN_TYPE_PATTERN.exec(normalized)?.groups?.['subtype'] ?? null;
}
