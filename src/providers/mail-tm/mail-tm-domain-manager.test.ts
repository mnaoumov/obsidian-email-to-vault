import type { RequestUrlResponse } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { requestUrl } from 'obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import { EmailProviderNoAddressError } from '../email-provider-no-address-error.ts';
import { MailTmDomainManager } from './mail-tm-domain-manager.ts';

vi.mock('obsidian', async (importOriginal) => {
  const original = await importOriginal<typeof import('obsidian')>();
  return {
    ...original,
    requestUrl: vi.fn()
  };
});

const mockRequestUrl = vi.mocked(requestUrl);

describe('MailTmDomainManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getAvailableDomain', () => {
    it('should return the first active domain', async () => {
      const manager = new MailTmDomainManager();

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        json: { 'hydra:member': [{ domain: 'mail.tm', isActive: true }] }
      }));

      const result = await manager.getAvailableDomain();

      expect(result).toBe('mail.tm');
    });

    it.each([
      ['the domain list is empty', []],
      ['no domain is active', [{ domain: 'mail.tm', isActive: false }]]
    ])('should throw an error written for the user when %s', async (_name, domains) => {
      const manager = new MailTmDomainManager();

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        json: { 'hydra:member': domains }
      }));

      const error: unknown = await manager.getAvailableDomain().catch((error_: unknown) => error_);

      expect(error).toBeInstanceOf(EmailProviderNoAddressError);
      expect(error).toHaveProperty('message', expect.stringContaining('Mail.tm offers no new email addresses right now.'));
    });
  });
});
