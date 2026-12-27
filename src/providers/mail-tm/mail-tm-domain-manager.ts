import { EmailProviderNoAddressError } from '../email-provider-no-address-error.ts';
import { MAIL_TM_API_BASE_URL } from './mail-tm-constants.ts';
import { requestMailTm } from './mail-tm-request.ts';

interface MailTmDomain {
  readonly domain: string;
  readonly isActive: boolean;
}

interface MailTmDomainsResponse {
  readonly 'hydra:member': MailTmDomain[];
}

export class MailTmDomainManager {
  public async getAvailableDomain(): Promise<string> {
    const domains = await this.getAvailableDomains();
    const activeDomain = domains.find((d) => d.isActive);

    if (!activeDomain) {
      throw new EmailProviderNoAddressError(
        'Mail.tm offers no new email addresses right now. Try again later, or switch the "Email provider" setting to IMAP (desktop only) to use a mailbox of your own.'
      );
    }

    return activeDomain.domain;
  }

  private async getAvailableDomains(): Promise<MailTmDomain[]> {
    const response = await requestMailTm({
      method: 'GET',
      url: `${MAIL_TM_API_BASE_URL}/domains`
    });

    const data = response.json as MailTmDomainsResponse;
    return data['hydra:member'];
  }
}
