import type {
  App,
  RequestUrlResponse
} from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { requestUrl } from 'obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { EmailMessageFull } from '../email-provider-types.ts';
import type { MailTmDomainManager } from './mail-tm-domain-manager.ts';

import { PluginSettings } from '../../plugin-settings.ts';
import { EmailProviderAuthenticationError } from '../email-provider-authentication-error.ts';
import { MailTmProviderComponent } from './mail-tm-provider.ts';

vi.mock('obsidian', async (importOriginal) => {
  const original = await importOriginal<typeof import('obsidian')>();
  return {
    ...original,
    Notice: vi.fn(),
    requestUrl: vi.fn()
  };
});

const mockRequestUrl = vi.mocked(requestUrl);

interface MockParams {
  readonly emailAddress?: string;
  readonly emailPasswordSecretKey?: string;
  readonly getAvailableDomain?: () => Promise<string>;
  readonly pluginId?: string;
  readonly secretStorageGetSecret?: (key: string) => null | string;
  readonly secretStorageSetSecret?: (key: string, value: string) => void;
  readonly settingsComponentEditAndSave?: (callback: (settings: PluginSettings) => void) => Promise<void>;
}

interface MockResult {
  readonly app: App;
  readonly mailTmDomainManager: MailTmDomainManager;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

function createManager(overrides?: MockParams): MailTmProviderComponent {
  const { app, mailTmDomainManager, pluginSettingsComponent } = createMocks(overrides);
  return new MailTmProviderComponent({
    app,
    mailTmDomainManager,
    pluginId: overrides?.pluginId ?? 'email-to-vault',
    pluginSettingsComponent
  });
}

function createMocks(overrides?: MockParams): MockResult {
  const settings = new PluginSettings();
  settings.emailAddress = overrides?.emailAddress ?? '';
  settings.emailPasswordSecretKey = overrides?.emailPasswordSecretKey ?? '';

  const app = strictProxy<App>({
    secretStorage: {
      getSecret: overrides?.secretStorageGetSecret ?? ((): null => null),
      setSecret: overrides?.secretStorageSetSecret ?? vi.fn()
    }
  });

  const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({
    editAndSave: overrides?.settingsComponentEditAndSave ?? (async (callback: (s: PluginSettings) => void): Promise<void> => {
      await noopAsync();
      callback(settings);
    }),
    settings
  });

  const mailTmDomainManager = strictProxy<MailTmDomainManager>({
    getAvailableDomain: overrides?.getAvailableDomain ?? vi.fn(async () => {
      await noopAsync();
      return 'mail.tm';
    })
  });

  return { app, mailTmDomainManager, pluginSettingsComponent };
}

describe('MailTmProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('archiveMessage', () => {
    it('should refuse, since a Mail.tm mailbox has no folders', async () => {
      const manager = createManager();

      await expect(manager.archiveMessage()).rejects.toThrow('A Mail.tm mailbox has no folders to move a message to.');
      expect(mockRequestUrl).not.toHaveBeenCalled();
    });
  });

  describe('deleteMessage', () => {
    it('should send DELETE request with auth token', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });

      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({}));

      await manager.deleteMessage('msg-to-delete');

      expect(mockRequestUrl).toHaveBeenCalledWith({
        headers: { Authorization: 'Bearer jwt-token' },
        method: 'DELETE',
        throw: false,
        url: 'https://api.mail.tm/messages/msg-to-delete'
      });
    });
  });

  describe('downloadAttachment', () => {
    it('should fetch attachment with auth token', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });

      const mockArrayBuffer = new ArrayBuffer(8);
      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          arrayBuffer: mockArrayBuffer
        }));

      const result = await manager.downloadAttachment({ attachmentId: 'att1', messageId: 'msg1' });

      expect(result).toBe(mockArrayBuffer);
      expect(mockRequestUrl).toHaveBeenCalledWith({
        headers: { Authorization: 'Bearer jwt-token' },
        method: 'GET',
        throw: false,
        url: 'https://api.mail.tm/messages/msg1/attachment/att1'
      });
    });
  });

  describe('downloadMessageSource', () => {
    it('should fetch the raw message from the download endpoint with auth token', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });

      const mockArrayBuffer = new ArrayBuffer(8);
      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          arrayBuffer: mockArrayBuffer
        }));

      const result = await manager.downloadMessageSource('msg1');

      expect(result).toBe(mockArrayBuffer);
      expect(mockRequestUrl).toHaveBeenCalledWith({
        headers: { Authorization: 'Bearer jwt-token' },
        method: 'GET',
        throw: false,
        url: 'https://api.mail.tm/messages/msg1/download'
      });
    });
  });

  describe('markMessageAsSeen', () => {
    it('should send PATCH request with seen: true', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });

      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({}));

      await manager.markMessageAsSeen('msg1');

      expect(mockRequestUrl).toHaveBeenCalledWith({
        body: JSON.stringify({ seen: true }),
        contentType: 'application/merge-patch+json',
        headers: { Authorization: 'Bearer jwt-token' },
        method: 'PATCH',
        throw: false,
        url: 'https://api.mail.tm/messages/msg1'
      });
    });
  });

  describe('registerRandomEmailAddress', () => {
    it('should create account and save credentials', async () => {
      const setSecretFunction = vi.fn();
      const editAndSaveFunction = vi.fn(async (callback: (s: PluginSettings) => void): Promise<void> => {
        await noopAsync();
        callback(new PluginSettings());
      });
      const manager = createManager({
        secretStorageSetSecret: setSecretFunction,
        settingsComponentEditAndSave: editAndSaveFunction
      });

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        status: 201
      }));

      await manager.registerRandomEmailAddress();

      expect(setSecretFunction).toHaveBeenCalledOnce();
      expect(editAndSaveFunction).toHaveBeenCalledOnce();
    });

    it('should throw when no active domains available', async () => {
      const manager = createManager({
        getAvailableDomain: vi.fn(async () => {
          await noopAsync();
          throw new Error('No active Mail.tm domains available');
        })
      });

      await expect(manager.registerRandomEmailAddress()).rejects.toThrow('No active Mail.tm domains available');
    });

    it('should throw when account creation fails', async () => {
      const manager = createManager();

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        status: 400
      }));

      await expect(manager.registerRandomEmailAddress()).rejects.toThrow('Mail.tm request failed with status 400: POST https://api.mail.tm/accounts');
    });

    it('should throw when account creation answers a success other than 201', async () => {
      const manager = createManager();

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        status: 200
      }));

      await expect(manager.registerRandomEmailAddress()).rejects.toThrow('Failed to create Mail.tm account: 200');
    });
  });

  describe('watchNewMessages', () => {
    it('should return a stop function that does nothing', () => {
      const stop = createManager().watchNewMessages();

      expect(stop).not.toThrow();
    });
  });

  describe('testConnection', () => {
    it('should ask for a token and nothing else', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });
      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({ json: { token: 'jwt-token' } }));

      await manager.testConnection();

      expect(mockRequestUrl).toHaveBeenCalledOnce();
      expect(mockRequestUrl).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST', url: 'https://api.mail.tm/token' }));
    });

    it('should fail in the user\'s words when Mail.tm rejects the password', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'wrong'
      });
      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({ status: 401 }));

      await expect(manager.testConnection()).rejects.toThrow('mail.tm did not accept the password saved on this device for me@mail.tm.');
    });
  });

  describe('unregisterEmailAddress', () => {
    it('should delete account without clearing secret when key is empty', async () => {
      const setSecretFunction = vi.fn();
      const editAndSaveFunction = vi.fn(async (callback: (s: PluginSettings) => void): Promise<void> => {
        await noopAsync();
        callback(new PluginSettings());
      });
      const manager = createManager({
        emailAddress: 'test@mail.tm',
        emailPasswordSecretKey: '',
        secretStorageGetSecret: () => 'password123',
        secretStorageSetSecret: setSecretFunction,
        settingsComponentEditAndSave: editAndSaveFunction
      });

      const TEST_JWT = `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ id: 'account-uuid-456' }))}.sig`;
      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: TEST_JWT }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({}));

      await manager.unregisterEmailAddress();

      expect(setSecretFunction).not.toHaveBeenCalled();
      expect(editAndSaveFunction).toHaveBeenCalledOnce();
    });

    it('should delete account, clear secret, and reset settings', async () => {
      const setSecretFunction = vi.fn();
      const editAndSaveFunction = vi.fn(async (callback: (s: PluginSettings) => void): Promise<void> => {
        await noopAsync();
        callback(new PluginSettings());
      });
      const manager = createManager({
        emailAddress: 'test@mail.tm',
        emailPasswordSecretKey: 'test-password-key',
        secretStorageGetSecret: () => 'password123',
        secretStorageSetSecret: setSecretFunction,
        settingsComponentEditAndSave: editAndSaveFunction
      });

      const TEST_JWT = `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ id: 'account-uuid-123' }))}.sig`;
      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: TEST_JWT }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({}));

      await manager.unregisterEmailAddress();

      expect(mockRequestUrl).toHaveBeenCalledWith(expect.objectContaining({
        method: 'DELETE',
        url: 'https://api.mail.tm/accounts/account-uuid-123'
      }));
      expect(setSecretFunction).toHaveBeenCalledWith('test-password-key', '');
      expect(editAndSaveFunction).toHaveBeenCalledOnce();
    });

    it('should report the server deletion', async () => {
      const manager = createManager({
        emailAddress: 'test@mail.tm',
        emailPasswordSecretKey: 'test-password-key',
        secretStorageGetSecret: () => 'password123'
      });

      const TEST_JWT = `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ id: 'account-uuid-789' }))}.sig`;
      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: TEST_JWT },
          status: 200
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({}));

      await expect(manager.unregisterEmailAddress()).resolves.toBe(true);
    });

    it('should forget the address on this device when Mail.tm rejects the saved password', async () => {
      const setSecretFunction = vi.fn();
      const editAndSaveFunction = vi.fn(async (callback: (s: PluginSettings) => void): Promise<void> => {
        await noopAsync();
        callback(new PluginSettings());
      });
      const manager = createManager({
        emailAddress: 'test@mail.tm',
        emailPasswordSecretKey: 'test-password-key',
        secretStorageGetSecret: () => 'wrong-password',
        secretStorageSetSecret: setSecretFunction,
        settingsComponentEditAndSave: editAndSaveFunction
      });

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        status: 401
      }));

      await expect(manager.unregisterEmailAddress()).resolves.toBe(false);

      expect(mockRequestUrl).toHaveBeenCalledOnce();
      expect(mockRequestUrl).toHaveBeenCalledWith(expect.objectContaining({
        throw: false,
        url: 'https://api.mail.tm/token'
      }));
      expect(setSecretFunction).toHaveBeenCalledWith('test-password-key', '');
      expect(editAndSaveFunction).toHaveBeenCalledOnce();
    });

    it('should forget the address on this device when this device has no password for it', async () => {
      const editAndSaveFunction = vi.fn(async (callback: (s: PluginSettings) => void): Promise<void> => {
        await noopAsync();
        callback(new PluginSettings());
      });
      const manager = createManager({
        emailAddress: 'test@mail.tm',
        emailPasswordSecretKey: 'test-password-key',
        settingsComponentEditAndSave: editAndSaveFunction
      });

      await expect(manager.unregisterEmailAddress()).resolves.toBe(false);

      expect(mockRequestUrl).not.toHaveBeenCalled();
      expect(editAndSaveFunction).toHaveBeenCalledOnce();
    });

    it('should keep the address when the token request fails for another reason', async () => {
      const editAndSaveFunction = vi.fn();
      const manager = createManager({
        emailAddress: 'test@mail.tm',
        emailPasswordSecretKey: 'test-password-key',
        secretStorageGetSecret: () => 'password123',
        settingsComponentEditAndSave: editAndSaveFunction
      });

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        headers: {},
        status: 500
      }));

      await expect(manager.unregisterEmailAddress()).rejects.toThrow('Mail.tm request failed with status 500: POST https://api.mail.tm/token');
      expect(editAndSaveFunction).not.toHaveBeenCalled();
    });
  });

  describe('getMessage', () => {
    it('should fetch a single message with auth token and map to canonical types', async () => {
      const apiResponse = {
        attachments: [],
        cc: [],
        createdAt: '2026-01-01T00:00:00+00:00',
        downloadUrl: '/messages/abc123/download',
        from: { address: 'sender@example.com', name: 'Sender' },
        hasAttachments: false,
        html: ['<p>Hello</p>'],
        id: 'abc123',
        seen: false,
        size: 100,
        subject: 'Test Subject',
        text: 'Hello',
        to: [{ address: 'me@mail.tm', name: '' }],
        updatedAt: '2026-01-01T00:00:00+00:00'
      };

      const expected: EmailMessageFull = {
        attachments: [],
        cc: [],
        createdAt: '2026-01-01T00:00:00+00:00',
        from: { address: 'sender@example.com', name: 'Sender' },
        hasAttachments: false,
        html: ['<p>Hello</p>'],
        id: 'abc123',
        seen: false,
        subject: 'Test Subject',
        text: 'Hello',
        to: [{ address: 'me@mail.tm', name: '' }]
      };

      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });

      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: apiResponse
        }));

      const result = await manager.getMessage('abc123');

      expect(result).toEqual(expected);
    });

    it('should default attachments to empty array when undefined in API response', async () => {
      const apiResponse = {
        cc: [],
        createdAt: '2026-01-01T00:00:00+00:00',
        downloadUrl: '',
        from: { address: 'a@b.com', name: '' },
        hasAttachments: false,
        html: [],
        id: 'msg1',
        seen: false,
        size: 0,
        subject: 'Test',
        text: 'body',
        to: [],
        updatedAt: ''
      };

      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });

      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: apiResponse
        }));

      const result = await manager.getMessage('msg1');

      expect(result.attachments).toEqual([]);
    });

    it('should default html, text and cc when the API response omits them', async () => {
      const apiResponse = {
        attachments: [{ contentType: 'application/pdf', filename: 'scan.pdf', id: 'ATTACH000001' }],
        createdAt: '2026-01-01T00:00:00+00:00',
        downloadUrl: '',
        from: { address: 'scanner@example.com', name: '' },
        hasAttachments: true,
        id: 'msg1',
        seen: false,
        size: 0,
        subject: 'Scan',
        to: [],
        updatedAt: ''
      };

      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });

      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: apiResponse
        }));

      const result = await manager.getMessage('msg1');

      expect(result.html).toEqual([]);
      expect(result.text).toBe('');
      expect(result.cc).toEqual([]);
    });
  });

  describe('getMessages', () => {
    it('should fetch message list with auth token and map to canonical types', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'secret-key',
        secretStorageGetSecret: () => 'password123'
      });

      const apiMessages = [
        {
          createdAt: '2026-01-01T00:00:00+00:00',
          downloadUrl: '',
          from: { address: 'a@b.com', name: '' },
          hasAttachments: false,
          id: '1',
          seen: false,
          size: 0,
          subject: 'Test',
          to: [],
          updatedAt: ''
        }
      ];

      const expected = [
        {
          createdAt: '2026-01-01T00:00:00+00:00',
          from: { address: 'a@b.com', name: '' },
          hasAttachments: false,
          id: '1',
          seen: false,
          subject: 'Test',
          to: []
        }
      ];

      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' }
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { 'hydra:member': apiMessages }
        }));

      const result = await manager.getMessages();

      expect(result).toEqual(expected);
    });

    it('should throw an authentication error when no address is configured', async () => {
      const manager = createManager({
        emailAddress: '',
        emailPasswordSecretKey: ''
      });

      const promise = manager.getMessages();
      await expect(promise).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow('No mail.tm email address is configured');
    });

    it('should throw an authentication error naming the address when this device has no password', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'key',
        secretStorageGetSecret: () => null
      });

      const promise = manager.getMessages();
      await expect(promise).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow('No password for me@mail.tm is saved on this device');
      expect(mockRequestUrl).not.toHaveBeenCalled();
    });

    it('should throw an authentication error and record the rejection when Mail.tm rejects the password', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'key',
        secretStorageGetSecret: () => 'x'
      });

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        status: 401
      }));

      expect(manager.isPasswordRejected).toBe(false);
      const promise = manager.getMessages();
      await expect(promise).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow('mail.tm did not accept the password saved on this device for me@mail.tm');
      expect(mockRequestUrl).toHaveBeenCalledOnce();
      expect(manager.isPasswordRejected).toBe(true);
    });

    it('should clear the recorded rejection once Mail.tm accepts the password', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'key',
        secretStorageGetSecret: () => 'password123'
      });

      mockRequestUrl
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          status: 401
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { token: 'jwt-token' },
          status: 200
        }))
        .mockResolvedValueOnce(castTo<RequestUrlResponse>({
          json: { 'hydra:member': [] }
        }));

      await expect(manager.getMessages()).rejects.toBeInstanceOf(EmailProviderAuthenticationError);
      expect(manager.isPasswordRejected).toBe(true);

      await expect(manager.getMessages()).resolves.toEqual([]);
      expect(manager.isPasswordRejected).toBe(false);
    });

    it('should not blame the password when the token request fails for another reason', async () => {
      const manager = createManager({
        emailAddress: 'me@mail.tm',
        emailPasswordSecretKey: 'key',
        secretStorageGetSecret: () => 'password123'
      });

      mockRequestUrl.mockResolvedValueOnce(castTo<RequestUrlResponse>({
        headers: {},
        status: 503
      }));

      const promise = manager.getMessages();
      await expect(promise).rejects.not.toBeInstanceOf(EmailProviderAuthenticationError);
      await expect(promise).rejects.toThrow('Mail.tm request failed with status 503: POST https://api.mail.tm/token');
      expect(manager.isPasswordRejected).toBe(false);
    });
  });
});
