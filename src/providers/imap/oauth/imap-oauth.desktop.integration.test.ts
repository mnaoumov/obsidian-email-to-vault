import type { Plugin } from 'obsidian';

import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  describe,
  expect,
  it
} from 'vitest';

interface OAuthSettings {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The integration test changes the address through the settings component.
  emailAddress: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The integration test changes the provider through the settings component.
  emailProviderType: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The integration test changes the client through the settings component.
  imapGoogleClientId: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The integration test changes the sign-in method through the settings component.
  imapSignInMethod: string;
}

interface OAuthSettingsComponent {
  readonly editAndSave: (callback: (settings: OAuthSettings) => void) => Promise<void>;
  readonly settings: Readonly<OAuthSettings>;
}

interface PluginWithSettingsComponent extends Plugin {
  readonly pluginSettingsComponent: OAuthSettingsComponent;
}

interface SignInResult {
  readonly answerStatus: number;
  readonly answerText: string;
  readonly buttonAfter: boolean;
  readonly clientIdVisibleAtFirst: boolean;
  readonly isAdvancedRowShown: boolean;
  readonly notice: string;
  readonly redirectUri: string;
  readonly rowNamesAtFirst: readonly string[];
  readonly scope: string;
}

// A settings rebuild is near instant, and the closure's waits together must stay under the transport's 30 s cap.
const SETTINGS_RENDER_TIMEOUT_IN_MILLISECONDS = 2000;

const PLUGIN_ID = 'email-to-vault';

describe('IMAP sign-in with Google', () => {
  // Everything up to the account itself: a real sign-in needs a person at a browser, so the browser is stood in for by
  // a request that brings back a refusal, as it does when the user presses Cancel.
  it('should open the browser, take the answer on the loopback listener and show the refusal', async () => {
    const result = await evalInObsidian({
      async callback({ app, lib: { waitUntil }, obsidianModule: { requestUrl }, pluginId, settingsRenderTimeoutInMilliseconds }): Promise<SignInResult> {
        const plugin = app.plugins.getPlugin(pluginId) as PluginWithSettingsComponent;
        const originalOpen = window.open.bind(window);
        let openedUrl = '';
        window.open = (url): null => {
          openedUrl = String(url);
          return null;
        };
        const secretKey = `${pluginId}-google-client-secret`;
        const originalEmailAddress = plugin.pluginSettingsComponent.settings.emailAddress;

        try {
          // Opened first: Obsidian builds the rows ahead, and a change while the tab is closed does not rebuild them.
          app.setting.open();
          app.setting.openTabById(pluginId);
          app.secretStorage.setSecret(secretKey, '');
          await plugin.pluginSettingsComponent.editAndSave((settings) => {
            settings.emailAddress = '';
            settings.emailProviderType = 'imap';
            settings.imapGoogleClientId = '';
            settings.imapSignInMethod = 'google';
          });
          await waitUntil({ message: 'The disabled sign-in button never showed', predicate: () => !!findButton('Sign in', true), timeoutInMilliseconds: settingsRenderTimeoutInMilliseconds });

          const isClientIdVisibleAtFirst = isClientIdRowVisible();
          const rowNamesAtFirst = getVisibleRowNames();
          const isAdvancedRowShown = rowNamesAtFirst.includes('Advanced');

          app.secretStorage.setSecret(secretKey, 'test-secret');
          await plugin.pluginSettingsComponent.editAndSave((settings) => {
            settings.emailAddress = 'user@gmail.com';
            settings.imapGoogleClientId = 'test-client';
          });
          await waitUntil({ message: 'The sign-in button was never enabled', predicate: () => !!findButton('Sign in'), timeoutInMilliseconds: settingsRenderTimeoutInMilliseconds });
          findButton('Sign in')?.click();
          await waitUntil({ message: 'The browser was never opened', predicate: () => openedUrl !== '' });
          await waitUntil({ message: 'The cancel button never showed', predicate: () => !!findButton('Cancel sign-in') });

          const { searchParams } = new URL(openedUrl);
          const redirectUri = searchParams.get('redirect_uri') ?? '';
          const answer = await requestUrl({
            throw: false,
            url: `${redirectUri}?state=${searchParams.get('state') ?? ''}&error=access_denied&error_description=Denied+by+the+test`
          });
          await waitUntil({ message: 'The refusal was never shown', predicate: () => findNotice() !== '' });
          await waitUntil({ message: 'The sign-in button never came back', predicate: () => !!findButton('Sign in') });

          return {
            answerStatus: answer.status,
            answerText: answer.text,
            buttonAfter: !findButton('Cancel sign-in'),
            clientIdVisibleAtFirst: isClientIdVisibleAtFirst,
            isAdvancedRowShown,
            notice: findNotice(),
            redirectUri,
            rowNamesAtFirst,
            scope: searchParams.get('scope') ?? ''
          };
        } finally {
          window.open = originalOpen;
          app.secretStorage.setSecret(secretKey, '');
          await plugin.pluginSettingsComponent.editAndSave((settings) => {
            settings.emailAddress = originalEmailAddress;
            settings.emailProviderType = 'mail-tm';
            settings.imapGoogleClientId = '';
            settings.imapSignInMethod = 'password';
          });
          // Closed last, so the restored provider's rows are rebuilt for the tests that follow.
          app.setting.close();
        }

        function findButton(text: string, isDisabled = false): HTMLButtonElement | null {
          const buttons = app.setting.activeTab?.containerEl.querySelectorAll('button') ?? [];
          return [...buttons].find((button) => button.textContent === text && button.isShown() && button.disabled === isDisabled) ?? null;
        }

        function getVisibleRowNames(): string[] {
          const names = app.setting.activeTab?.containerEl.querySelectorAll<HTMLElement>('.setting-item-name') ?? [];
          return [...names].filter((el) => el.isShown()).map((el) => el.textContent);
        }

        function findNotice(): string {
          const notices = [...activeDocument.querySelectorAll('.notice')].map((el) => el.textContent);
          return notices.find((text) => text.includes('Could not sign in with Google')) ?? '';
        }

        function isClientIdRowVisible(): boolean {
          const names = app.setting.activeTab?.containerEl.querySelectorAll<HTMLElement>('.setting-item-name') ?? [];
          return [...names].some((el) => el.textContent === 'Client ID' && el.isShown());
        }
      },
      input: { pluginId: PLUGIN_ID, settingsRenderTimeoutInMilliseconds: SETTINGS_RENDER_TIMEOUT_IN_MILLISECONDS },
      vaultPath: getTemporaryVault().path
    });

    expect(result.clientIdVisibleAtFirst).toBe(true);
    expect(result.isAdvancedRowShown).toBe(false);
    // The fields the sign-in needs come before its button, in the order the user fills them in.
    expect(result.rowNamesAtFirst.indexOf('Client ID')).toBeLessThan(result.rowNamesAtFirst.indexOf('Client secret'));
    expect(result.rowNamesAtFirst.indexOf('Client secret')).toBeLessThan(result.rowNamesAtFirst.indexOf('Email address'));
    expect(result.rowNamesAtFirst.indexOf('Email address')).toBeLessThan(result.rowNamesAtFirst.indexOf('Sign in with Google'));
    // The mail scope alone, with no identity scope: the address comes from the settings.
    expect(result.scope).toBe('https://mail.google.com/');
    expect(result.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/u);
    expect(result.answerStatus).toBe(200);
    expect(result.answerText).toContain('Denied by the test');
    expect(result.notice).toContain('Denied by the test');
    expect(result.buttonAfter).toBe(true);
  });
});
