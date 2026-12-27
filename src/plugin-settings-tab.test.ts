import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { AsyncEventRef } from '@mnaoumov/typescript-lib/async-events';
import type { PrismModule } from '@obsidian-typings/obsidian-public-latest/implementations';
import type {
  SettingDefinition,
  SettingGroup
} from 'obsidian';
import type { MockInstance } from 'vitest';

import { confirm } from '@mnaoumov/obsidian-lib/modals/confirm';
import { PasswordComponent } from '@mnaoumov/obsidian-lib/setting-components/password-component';
import { SettingEx } from '@mnaoumov/obsidian-lib/setting-ex';
import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  ensureGenericObject,
  ensureNonNullable
} from '@mnaoumov/typescript-lib/type-guards';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  ButtonComponent,
  DropdownComponent,
  ExtraButtonComponent
} from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { EmailCheckerComponent } from './email-checker.ts';
import type { PluginSettingsComponent } from './plugin-settings-component.ts';
import type { Plugin } from './plugin.ts';
import type { EmailProviderManagerComponent } from './providers/email-provider-manager.ts';
import type { ImapOAuthComponent } from './providers/imap/oauth/imap-oauth-component.ts';
import type { MailTmProviderComponent } from './providers/mail-tm/mail-tm-provider.ts';

import { PluginSettingsTab } from './plugin-settings-tab.ts';
import { PluginSettings } from './plugin-settings.ts';
import { EmailProviderNoAddressError } from './providers/email-provider-no-address-error.ts';
import { EmailProviderType } from './providers/email-provider-type.ts';
import { ImapSignInMethod } from './providers/imap/imap-sign-in-method.ts';
import { getOAuthProviderConfig } from './providers/imap/oauth/oauth-provider-config.ts';

const mockShowNotice = vi.fn();

// The setting `onClick`/`onChange` handlers are wrapped in `convertAsyncToSync` (fire-and-forget). Stub it
// to identity so the captured handlers are the raw async functions and the test can `await` them — the
// sanctioned exception for making fire-and-forget async awaitable in a unit test.
vi.mock('@mnaoumov/typescript-lib/async', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mnaoumov/typescript-lib/async')>()),
  convertAsyncToSync: vi.fn(($function: (...$arguments: unknown[]) => unknown) => $function)
}));

vi.mock('@mnaoumov/obsidian-lib/modals/confirm', () => ({
  confirm: vi.fn(async () => {
    await noopAsync();
    return true;
  })
}));

// The obsidian-test-mocks package does not model Obsidian's `loadPrism`, so return a stub prism; otherwise the
// real `CodeHighlighterComponent`'s highlight-on-`setValue` rejects when the settings
// tab binds its code-highlighter components.
vi.mock('@obsidian-typings/obsidian-public-latest/implementations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@obsidian-typings/obsidian-public-latest/implementations')>()),
  loadPrism: vi.fn((): Promise<PrismModule> => Promise.resolve(strictProxy<PrismModule>({ highlightElement: vi.fn() })))
}));

interface MockPluginSettingsComponentOverrides {
  readonly editAndSave?: PluginSettingsComponent['editAndSave'];
  readonly emailAddress?: string;
  readonly emailPasswordSecretKey?: string;
  readonly emailProviderType?: EmailProviderType;
}

interface ProviderDropdownBindOptions {
  readonly onChanged?: (newValue: EmailProviderType, oldValue: EmailProviderType) => unknown;
}

// Real components are rendered by the real `SettingEx`; these prototype spies capture the real
// component instances/handlers as they are created so the tests can drive them.
//
// `bind` is the one real base method that cannot run here: it duck-types each component via property
// access (e.g. `component.setPlaceholderValue`), which the test-mocks strict proxy rejects for
// non-text components (dropdown/toggle). It is neutralized to a no-op (returning the component) — the
// real `PluginSettingsTabBase`/`SettingEx`/components are otherwise used unmocked. The tab's own
// binding intent is asserted via the recorded `bind` calls instead.
let bindSpy: MockInstance<PluginSettingsTab['bind']>;
let buttonOnClickSpy: MockInstance<ButtonComponent['onClick']>;
let extraButtonOnClickSpy: MockInstance<ExtraButtonComponent['onClick']>;
let dropdownAddOptionSpy: MockInstance<DropdownComponent['addOption']>;
let dropdownOnChangeSpy: MockInstance<DropdownComponent['onChange']>;
let passwordOnChangeSpy: MockInstance<PasswordComponent['onChange']>;
let passwordSetValueSpy: MockInstance<PasswordComponent['setValue']>;

function createMockEmailChecker(): EmailCheckerComponent {
  return strictProxy<EmailCheckerComponent>({
    showExpectedErrors: vi.fn(async (action: () => Promise<void>) => action()),
    testConnection: vi.fn(async () => noopAsync())
  });
}

function createMockEmailProviderManager(mailTmProvider?: MailTmProviderComponent): EmailProviderManagerComponent {
  const provider = mailTmProvider ?? createMockMailTmProvider();
  return strictProxy<EmailProviderManagerComponent>({
    getMailTmProvider: vi.fn(() => provider)
  });
}

function createMockImapOAuthComponent(overrides?: Partial<ImapOAuthComponent>): ImapOAuthComponent {
  return strictProxy<ImapOAuthComponent>({
    cancelSignIn: vi.fn(),
    getClientSecret: vi.fn(() => 'client-secret'),
    getConfig: vi.fn(() => null),
    getSignedInEmail: vi.fn(() => null),
    isClientMissing: vi.fn(() => false),
    isEmailMissing: vi.fn(() => false),
    isSigningIn: false,
    setClientSecret: vi.fn(),
    signIn: vi.fn(async () => {
      await noopAsync();
      return true;
    }),
    signOut: vi.fn(async () => noopAsync()),
    ...overrides
  });
}

function createMockMailTmProvider(isPasswordRejected = false): MailTmProviderComponent {
  return strictProxy<MailTmProviderComponent>({
    isPasswordRejected,
    registerRandomEmailAddress: vi.fn(),
    unregisterEmailAddress: vi.fn(async () => {
      await noopAsync();
      return true;
    })
  });
}

function createMockPlugin(): Plugin {
  return strictProxy<Plugin>({
    app: {
      secretStorage: {
        getSecret: vi.fn(() => 'test-password'),
        setSecret: vi.fn()
      }
    },
    manifest: { id: 'email-to-vault' }
  });
}

function createMockPluginSettingsComponent(overrides?: MockPluginSettingsComponentOverrides): PluginSettingsComponent {
  const settings = new PluginSettings();
  settings.emailProviderType = overrides?.emailProviderType ?? EmailProviderType.MailTm;
  settings.emailAddress = overrides?.emailAddress ?? '';
  settings.emailPasswordSecretKey = overrides?.emailPasswordSecretKey ?? 'test-key';

  return strictProxy<PluginSettingsComponent>({
    defaultSettings: new PluginSettings(),
    editAndSave: overrides?.editAndSave ?? vi.fn(),
    on: vi.fn(() =>
      strictProxy<AsyncEventRef>({
        asyncEventSource: { offref: vi.fn() }
      })
    ),
    saveToFile: vi.fn(async () => noopAsync()),
    setProperty: vi.fn(async () => {
      await noopAsync();
      return '';
    }),
    settings,
    settingsState: {
      effectiveValues: settings,
      inputValues: settings,
      validationMessages: {}
    }
  });
}

function createTab(
  overrides?: MockPluginSettingsComponentOverrides,
  mailTmProvider?: MailTmProviderComponent,
  emailChecker = createMockEmailChecker()
): PluginSettingsTab {
  return new PluginSettingsTab({
    emailChecker,
    emailProviderManager: createMockEmailProviderManager(mailTmProvider),
    imapOAuthComponent: createMockImapOAuthComponent(),
    plugin: createMockPlugin(),
    pluginId: 'email-to-vault',
    pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
    pluginSettingsComponent: createMockPluginSettingsComponent(overrides)
  });
}

/**
 * Reads the headings of the declared groups.
 *
 * @param tab - The settings tab.
 * @returns The headings.
 */
function getHeadings(tab: PluginSettingsTab): string[] {
  return tab.getSettingDefinitions().map((item) => 'heading' in item ? item.heading : '');
}

/**
 * Renders the declared rows the way Obsidian does when the tab is opened: it applies the name and the
 * description, then runs the row's `render` callback.
 *
 * @param tab - The settings tab.
 */
function renderRows(tab: PluginSettingsTab): void {
  for (const item of tab.getSettingDefinitions()) {
    const rows = 'items' in item ? castTo<SettingDefinition[]>(item.items ?? []) : [castTo<SettingDefinition>(item)];
    for (const row of rows) {
      if (!('render' in row)) {
        continue;
      }

      const setting = new SettingEx(tab.containerEl);
      setting.setName(row.name);
      if (row.desc) {
        setting.setDesc(row.desc);
      }

      row.render(setting, castTo<SettingGroup>(null));
    }
  }
}

describe('PluginSettingsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bindSpy = vi.spyOn(PluginSettingsTab.prototype, 'bind').mockImplementation((params) => params.valueComponent);
    buttonOnClickSpy = vi.spyOn(ButtonComponent.prototype, 'onClick');
    extraButtonOnClickSpy = vi.spyOn(ExtraButtonComponent.prototype, 'onClick');
    dropdownAddOptionSpy = vi.spyOn(DropdownComponent.prototype, 'addOption');
    dropdownOnChangeSpy = vi.spyOn(DropdownComponent.prototype, 'onChange');
    passwordOnChangeSpy = vi.spyOn(PasswordComponent.prototype, 'onChange');
    passwordSetValueSpy = vi.spyOn(PasswordComponent.prototype, 'setValue');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('display', () => {
    it('should create three setting groups with correct headings when Mail.tm is selected', () => {
      const tab = createTab();

      renderRows(tab);

      expect(getHeadings(tab)).toEqual(['Provider', 'Mail.tm', 'Main']);
    });

    it('should create three setting groups with IMAP heading when IMAP is selected', () => {
      const manager = createMockEmailProviderManager();
      vi.mocked(manager.getMailTmProvider).mockReturnValue(null);
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: manager,
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailProviderType: EmailProviderType.Imap })
      });

      renderRows(tab);

      expect(getHeadings(tab)).toEqual(['Provider', 'IMAP', 'Main']);
    });

    it('should skip Mail.tm section when provider is MailTm but getMailTmProvider returns null', () => {
      const manager = createMockEmailProviderManager();
      vi.mocked(manager.getMailTmProvider).mockReturnValue(null);
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: manager,
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailProviderType: EmailProviderType.MailTm })
      });

      renderRows(tab);

      expect(getHeadings(tab)).toEqual(['Provider', 'Main']);
    });

    it('should bind provider dropdown with onChanged that re-renders display', () => {
      const tab = createTab();
      renderRows(tab);

      const bindCall = ensureNonNullable(bindSpy.mock.calls.find((call) => call[0].propertyName === 'emailProviderType'));
      const options = ensureGenericObject<ProviderDropdownBindOptions>(bindCall[0]);
      const onChanged = ensureNonNullable(options.onChanged);
      expect(onChanged).toBeTypeOf('function');

      const refreshSpy = vi.fn();
      tab.refresh = refreshSpy;
      onChanged(EmailProviderType.Imap, EmailProviderType.MailTm);

      expect(refreshSpy).toHaveBeenCalledOnce();
    });

    it('should not set a separate onChange on provider dropdown that overwrites bind', () => {
      const tab = createTab();

      renderRows(tab);

      // The source must delegate dropdown change handling to `bind` (via its `onChanged` option),
      // not register its own `onChange` that would overwrite the binding.
      expect(dropdownOnChangeSpy).not.toHaveBeenCalled();
    });

    it('should declare the provider and main groups', () => {
      const tab = createTab();

      expect(getHeadings(tab)).toContain('Provider');
      expect(getHeadings(tab)).toContain('Main');
    });

    it('should render provider dropdown with all options', () => {
      const tab = createTab();

      renderRows(tab);

      expect(dropdownAddOptionSpy).toHaveBeenCalledWith('mail-tm', 'Mail.tm');
      expect(dropdownAddOptionSpy).toHaveBeenCalledWith('imap', 'IMAP');
    });

    it('should call registerRandomEmailAddress on button click when no address exists', async () => {
      const mailTmProvider = createMockMailTmProvider();
      const tab = createTab(undefined, mailTmProvider);
      renderRows(tab);
      tab.refresh = vi.fn();

      const onClick = ensureNonNullable(buttonOnClickSpy.mock.calls[0])[0];
      await onClick(new MouseEvent('click'));

      expect(mailTmProvider.registerRandomEmailAddress).toHaveBeenCalledOnce();
    });

    it('should register through the checker that shows expected errors, and not refresh when registering fails', async () => {
      const mailTmProvider = createMockMailTmProvider();
      const error = new EmailProviderNoAddressError('No addresses right now');
      vi.mocked(mailTmProvider.registerRandomEmailAddress).mockRejectedValue(error);
      const shownErrors: unknown[] = [];
      const emailChecker = createMockEmailChecker();
      vi.mocked(emailChecker.showExpectedErrors).mockImplementation(async (action) => {
        await action().catch((shownError: unknown) => {
          shownErrors.push(shownError);
        });
      });
      const tab = createTab(undefined, mailTmProvider, emailChecker);
      renderRows(tab);
      const refreshSpy = vi.fn();
      tab.refresh = refreshSpy;

      const onClick = ensureNonNullable(buttonOnClickSpy.mock.calls[0])[0];
      await onClick(new MouseEvent('click'));

      expect(shownErrors).toEqual([error]);
      expect(refreshSpy).not.toHaveBeenCalled();
    });

    it('should refresh display after registering new email address', async () => {
      const tab = createTab();
      renderRows(tab);
      const refreshSpy = vi.fn();
      tab.refresh = refreshSpy;

      const onClick = ensureNonNullable(buttonOnClickSpy.mock.calls[0])[0];
      await onClick(new MouseEvent('click'));

      expect(refreshSpy).toHaveBeenCalledOnce();
    });

    it('should unregister email when user confirms', async () => {
      vi.mocked(confirm).mockResolvedValue(true);
      const mailTmProvider = createMockMailTmProvider();
      const tab = createTab({ emailAddress: 'old@mail.tm' }, mailTmProvider);
      renderRows(tab);
      tab.refresh = vi.fn();

      const onClick = ensureNonNullable(buttonOnClickSpy.mock.calls[0])[0];
      await onClick(new MouseEvent('click'));

      expect(mailTmProvider.unregisterEmailAddress).toHaveBeenCalledOnce();
      expect(mockShowNotice).not.toHaveBeenCalled();
    });

    it('should say so when the mailbox could only be forgotten on this device', async () => {
      vi.mocked(confirm).mockResolvedValue(true);
      const mailTmProvider = createMockMailTmProvider();
      vi.mocked(mailTmProvider.unregisterEmailAddress).mockResolvedValue(false);
      const tab = createTab({ emailAddress: 'old@mail.tm' }, mailTmProvider);
      renderRows(tab);
      tab.refresh = vi.fn();

      const onClick = ensureNonNullable(buttonOnClickSpy.mock.calls[0])[0];
      await onClick(new MouseEvent('click'));

      expect(mockShowNotice).toHaveBeenCalledWith(expect.stringContaining('the mailbox was not deleted on mail.tm'));
      expect(tab.refresh).toHaveBeenCalledOnce();
    });

    it('should not lock the credentials while they are being typed, when a save rebuilds the tab', () => {
      // The first password keystroke can save the settings, and the save rebuilds the tab with an address and a
      // one-character password already stored (#10).
      const setDisabledSpy = vi.spyOn(PasswordComponent.prototype, 'setDisabled');
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      renderRows(tab);

      castTo<PluginSettings>(pluginSettingsComponent.settings).emailAddress = 'typed@mail.tm';
      setDisabledSpy.mockClear();
      renderRows(tab);

      expect(setDisabledSpy).not.toHaveBeenCalledWith(true);
      expect(passwordOnChangeSpy).toHaveBeenCalledTimes(2);
    });

    it('should lock the credentials when the tab is opened again', () => {
      const setDisabledSpy = vi.spyOn(PasswordComponent.prototype, 'setDisabled');
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      renderRows(tab);

      castTo<PluginSettings>(pluginSettingsComponent.settings).emailAddress = 'typed@mail.tm';
      tab.hide();
      setDisabledSpy.mockClear();
      renderRows(tab);

      expect(setDisabledSpy).toHaveBeenCalledWith(true);
    });

    it('should lock the credentials after registering', async () => {
      const setDisabledSpy = vi.spyOn(PasswordComponent.prototype, 'setDisabled');
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      renderRows(tab);
      tab.refresh = vi.fn();

      const onClick = ensureNonNullable(buttonOnClickSpy.mock.calls[0])[0];
      await onClick(new MouseEvent('click'));
      castTo<PluginSettings>(pluginSettingsComponent.settings).emailAddress = 'registered@mail.tm';
      setDisabledSpy.mockClear();
      renderRows(tab);

      expect(setDisabledSpy).toHaveBeenCalledWith(true);
    });

    it('should not unregister when user cancels', async () => {
      vi.mocked(confirm).mockResolvedValue(false);
      const mailTmProvider = createMockMailTmProvider();
      const tab = createTab({ emailAddress: 'old@mail.tm' }, mailTmProvider);
      renderRows(tab);
      tab.refresh = vi.fn();

      const onClick = ensureNonNullable(buttonOnClickSpy.mock.calls[0])[0];
      await onClick(new MouseEvent('click'));

      expect(mailTmProvider.unregisterEmailAddress).not.toHaveBeenCalled();
    });

    it('should copy email address to clipboard', async () => {
      const writeTextFunction = vi.fn(async () => noopAsync());
      vi.stubGlobal('navigator', { clipboard: { writeText: writeTextFunction } });
      const tab = createTab({ emailAddress: 'test@mail.tm' });
      renderRows(tab);

      const onClick = ensureNonNullable(extraButtonOnClickSpy.mock.calls[0])[0];
      await onClick();

      expect(writeTextFunction).toHaveBeenCalledWith('test@mail.tm');
    });

    it('should copy password to clipboard', async () => {
      const writeTextFunction = vi.fn(async () => noopAsync());
      vi.stubGlobal('navigator', { clipboard: { writeText: writeTextFunction } });
      const tab = createTab({ emailAddress: 'test@mail.tm' });
      renderRows(tab);

      const onClick = ensureNonNullable(extraButtonOnClickSpy.mock.calls[1])[0];
      await onClick();

      expect(writeTextFunction).toHaveBeenCalledWith('test-password');
    });

    it('should save password to secret storage on manual entry when unregistered', async () => {
      const plugin = createMockPlugin();
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin,
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      renderRows(tab);

      const onChange = castTo<(value: string) => Promise<void>>(ensureNonNullable(passwordOnChangeSpy.mock.calls[0])[0]);
      await onChange('new-password');

      expect(plugin.app.secretStorage.setSecret).toHaveBeenCalledWith('test-key', 'new-password');
    });

    it('should create password secret key if missing on manual entry, without a save that rebuilds the tab', async () => {
      const editAndSaveFunction = vi.fn();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        editAndSave: editAndSaveFunction,
        emailPasswordSecretKey: ''
      });
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      renderRows(tab);

      const onChange = castTo<(value: string) => Promise<void>>(ensureNonNullable(passwordOnChangeSpy.mock.calls[0])[0]);
      await onChange('manual-password');

      expect(pluginSettingsComponent.setProperty).toHaveBeenCalledWith('emailPasswordSecretKey', 'email-to-vault-password');
      expect(editAndSaveFunction).not.toHaveBeenCalled();
    });

    it('should save the password under the derived key even when the settings lose it during the save', async () => {
      // A settings reload landing while the save awaits leaves the key empty in the settings; `setSecret('')` threw (#10).
      // The mocked `setProperty` never writes the key, which is that reload.
      const plugin = createMockPlugin();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        emailPasswordSecretKey: ''
      });
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin,
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      renderRows(tab);

      const onChange = castTo<(value: string) => Promise<void>>(ensureNonNullable(passwordOnChangeSpy.mock.calls[0])[0]);
      await onChange('manual-password');

      expect(plugin.app.secretStorage.setSecret).toHaveBeenCalledWith('email-to-vault-password', 'manual-password');
    });

    it('should not recreate password secret key if already set', async () => {
      const pluginSettingsComponent = createMockPluginSettingsComponent();
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      renderRows(tab);

      const onChange = castTo<(value: string) => Promise<void>>(ensureNonNullable(passwordOnChangeSpy.mock.calls[0])[0]);
      await onChange('another-password');

      expect(pluginSettingsComponent.setProperty).not.toHaveBeenCalled();
    });

    it('should lock the password field when registered and the password is stored on this device', () => {
      const setDisabledSpy = vi.spyOn(PasswordComponent.prototype, 'setDisabled');
      const tab = createTab({ emailAddress: 'test@mail.tm' });

      renderRows(tab);

      expect(setDisabledSpy).toHaveBeenCalledWith(true);
      expect(passwordOnChangeSpy).not.toHaveBeenCalled();
    });

    it('should let a saved password that Mail.tm rejected be replaced', async () => {
      const setDisabledSpy = vi.spyOn(PasswordComponent.prototype, 'setDisabled');
      const plugin = createMockPlugin();
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(createMockMailTmProvider(true)),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin,
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailAddress: 'test@mail.tm' })
      });
      renderRows(tab);

      expect(setDisabledSpy).toHaveBeenCalledWith(false);
      expect(tab.containerEl.textContent).toContain('mail.tm did not accept the password saved on this device');

      const onChange = castTo<(value: string) => Promise<void>>(ensureNonNullable(passwordOnChangeSpy.mock.calls[0])[0]);
      await onChange('right-password');

      expect(plugin.app.secretStorage.setSecret).toHaveBeenCalledWith('test-key', 'right-password');
    });

    it('should let the password be entered when registered on another device', async () => {
      const setDisabledSpy = vi.spyOn(PasswordComponent.prototype, 'setDisabled');
      const plugin = createMockPlugin();
      vi.mocked(plugin.app.secretStorage.getSecret).mockReturnValue(null);
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin,
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailAddress: 'test@mail.tm' })
      });
      renderRows(tab);

      expect(setDisabledSpy).toHaveBeenCalledWith(false);
      expect(tab.containerEl.textContent).toContain('the password is stored on each device separately');

      const onChange = castTo<(value: string) => Promise<void>>(ensureNonNullable(passwordOnChangeSpy.mock.calls[0])[0]);
      await onChange('synced-password');

      expect(plugin.app.secretStorage.setSecret).toHaveBeenCalledWith('test-key', 'synced-password');
    });

    it('should show notice when no password found for copy', async () => {
      const writeTextFunction = vi.fn(async () => noopAsync());
      vi.stubGlobal('navigator', { clipboard: { writeText: writeTextFunction } });
      const plugin = createMockPlugin();
      vi.mocked(plugin.app.secretStorage.getSecret).mockReturnValue(null);
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin,
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailAddress: 'test@mail.tm' })
      });
      renderRows(tab);

      const onClick = ensureNonNullable(extraButtonOnClickSpy.mock.calls[1])[0];
      await onClick();

      expect(mockShowNotice).toHaveBeenCalledWith('No email password found');
      expect(writeTextFunction).not.toHaveBeenCalled();
    });

    it('should show empty password when secret storage returns null for IMAP', () => {
      const plugin = createMockPlugin();
      vi.mocked(plugin.app.secretStorage.getSecret).mockReturnValue(null);
      const manager = createMockEmailProviderManager();
      vi.mocked(manager.getMailTmProvider).mockReturnValue(null);
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: manager,
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin,
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailProviderType: EmailProviderType.Imap })
      });

      renderRows(tab);

      expect(passwordSetValueSpy).toHaveBeenCalledWith('');
    });

    it('should save IMAP password to secret storage on entry', async () => {
      const plugin = createMockPlugin();
      const manager = createMockEmailProviderManager();
      vi.mocked(manager.getMailTmProvider).mockReturnValue(null);
      const tab = new PluginSettingsTab({
        emailChecker: createMockEmailChecker(),
        emailProviderManager: manager,
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin,
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailProviderType: EmailProviderType.Imap })
      });
      renderRows(tab);

      const onChange = castTo<(value: string) => Promise<void>>(ensureNonNullable(passwordOnChangeSpy.mock.calls[0])[0]);
      await onChange('imap-password');

      expect(plugin.app.secretStorage.setSecret).toHaveBeenCalledWith('test-key', 'imap-password');
    });
  });

  describe('test connection', () => {
    function getTestConnectionClick(): ($event: MouseEvent) => unknown {
      const setButtonTextSpy = vi.mocked(ButtonComponent.prototype.setButtonText);
      const index = setButtonTextSpy.mock.calls.findIndex((call) => call[0] === 'Test connection');
      expect(index).toBeGreaterThanOrEqual(0);
      const button = setButtonTextSpy.mock.contexts[index];
      const clickIndex = buttonOnClickSpy.mock.contexts.indexOf(ensureNonNullable(button));
      return ensureNonNullable(buttonOnClickSpy.mock.calls[clickIndex])[0];
    }

    beforeEach(() => {
      vi.spyOn(ButtonComponent.prototype, 'setButtonText');
    });

    it('should test the connection from the IMAP group, disabling the button while it runs', async () => {
      const emailChecker = createMockEmailChecker();
      const setDisabledSpy = vi.spyOn(ButtonComponent.prototype, 'setDisabled');
      const manager = createMockEmailProviderManager();
      vi.mocked(manager.getMailTmProvider).mockReturnValue(null);
      const tab = new PluginSettingsTab({
        emailChecker,
        emailProviderManager: manager,
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailProviderType: EmailProviderType.Imap })
      });
      renderRows(tab);

      await getTestConnectionClick()(new MouseEvent('click'));

      expect(emailChecker.testConnection).toHaveBeenCalledOnce();
      expect(setDisabledSpy.mock.calls.map((call) => call[0])).toEqual([true, false]);
    });

    it('should enable the button again when the test throws', async () => {
      const emailChecker = createMockEmailChecker();
      vi.mocked(emailChecker.testConnection).mockRejectedValue(new Error('boom'));
      const setDisabledSpy = vi.spyOn(ButtonComponent.prototype, 'setDisabled');
      const tab = new PluginSettingsTab({
        emailChecker,
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent: createMockImapOAuthComponent(),
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent: createMockPluginSettingsComponent({ emailAddress: 'user@mail.tm' })
      });
      renderRows(tab);

      await expect(getTestConnectionClick()(new MouseEvent('click'))).rejects.toThrow('boom');

      expect(setDisabledSpy).toHaveBeenLastCalledWith(false);
    });

    it('should offer the test in the Mail.tm group once an address is registered', () => {
      const tab = createTab({ emailAddress: 'user@mail.tm' });

      renderRows(tab);

      expect(ButtonComponent.prototype.setButtonText).toHaveBeenCalledWith('Test connection');
    });

    it('should not offer the test in the Mail.tm group before an address is registered', () => {
      const tab = createTab();

      renderRows(tab);

      expect(ButtonComponent.prototype.setButtonText).not.toHaveBeenCalledWith('Test connection');
    });
  });

  describe('OAuth sign-in', () => {
    interface OAuthTab {
      readonly emailChecker: EmailCheckerComponent;
      readonly imapOAuthComponent: ImapOAuthComponent;
      // The settings the tab reads, as opposed to `settings`, which `editAndSave` writes.
      readonly readSettings: PluginSettings;
      readonly settings: PluginSettings;
      readonly tab: PluginSettingsTab;
    }

    function createOAuthTab(method: ImapSignInMethod, overrides?: Partial<ImapOAuthComponent>): OAuthTab {
      const emailChecker = createMockEmailChecker();
      const imapOAuthComponent = createMockImapOAuthComponent({ getConfig: vi.fn(() => getOAuthProviderConfig(method)), ...overrides });
      const settings = new PluginSettings();
      const pluginSettingsComponent = createMockPluginSettingsComponent({
        editAndSave: vi.fn(async (edit: (s: PluginSettings) => unknown) => {
          await edit(settings);
        }),
        emailProviderType: EmailProviderType.Imap
      });
      const tab = new PluginSettingsTab({
        emailChecker,
        emailProviderManager: createMockEmailProviderManager(),
        imapOAuthComponent,
        plugin: createMockPlugin(),
        pluginId: 'email-to-vault',
        pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: mockShowNotice }),
        pluginSettingsComponent
      });
      tab.refresh = vi.fn();
      tab.refreshDomState = vi.fn();
      return { emailChecker, imapOAuthComponent, readSettings: castTo<PluginSettings>(pluginSettingsComponent.settings), settings, tab };
    }

    async function triggerChanged(propertyName: keyof PluginSettings): Promise<void> {
      const bindCall = ensureNonNullable(bindSpy.mock.calls.find((call) => call[0].propertyName === propertyName));
      await ensureNonNullable(bindCall[0].onChanged)('', '');
    }

    function getVisibleRows(tab: PluginSettingsTab): SettingDefinition[] {
      const group = ensureNonNullable(tab.getSettingDefinitions().find((item) => 'heading' in item && item.heading === 'IMAP'));
      const rows = castTo<SettingDefinition[]>('items' in group ? group.items : []);
      return rows.filter((row) => typeof row.visible === 'function' ? row.visible() : row.visible !== false);
    }

    function getVisibleRowNames(tab: PluginSettingsTab): string[] {
      return getVisibleRows(tab).map((row) => row.name);
    }

    async function clickButton(text: string): Promise<void> {
      const setButtonTextSpy = vi.mocked(ButtonComponent.prototype.setButtonText);
      const index = setButtonTextSpy.mock.calls.findIndex((call) => call[0] === text);
      const clickIndex = buttonOnClickSpy.mock.contexts.indexOf(ensureNonNullable(setButtonTextSpy.mock.contexts[index]));
      await ensureNonNullable(buttonOnClickSpy.mock.calls[clickIndex])[0](new MouseEvent('click'));
    }

    beforeEach(() => {
      vi.spyOn(ButtonComponent.prototype, 'setButtonText');
    });

    it('should show the password rows, and no sign-in row, for the password method', () => {
      const { tab } = createOAuthTab(ImapSignInMethod.Password);

      const names = getVisibleRowNames(tab);

      expect(names).toContain('Email password');
      expect(names).not.toContain('Advanced');
    });

    it('should ask for the client fields before the disabled Sign in button while one is missing', () => {
      const setDisabledSpy = vi.spyOn(ButtonComponent.prototype, 'setDisabled');
      const { tab } = createOAuthTab(ImapSignInMethod.Google, { isClientMissing: vi.fn(() => true) });
      renderRows(tab);

      const rows = getVisibleRows(tab);
      const names = rows.map((row) => row.name);

      expect(names).not.toContain('Advanced');
      expect(names).not.toContain('OAuth client');
      expect(names.indexOf('Client ID')).toBeLessThan(names.indexOf('Client secret'));
      expect(names.indexOf('Client secret')).toBeLessThan(names.indexOf('Sign in with Google'));
      expect(names.indexOf('Client secret')).toBeLessThan(names.indexOf('Email address'));
      expect(names.indexOf('Email address')).toBeLessThan(names.indexOf('Sign in with Google'));
      expect(rows.filter((row) => row.name === 'Sign in with Google').map((row) => row.desc)).toEqual([
        'Enter the client ID, the client secret, and the email address above first.'
      ]);
      expect(setDisabledSpy).toHaveBeenCalledWith(true);
      expect(names).not.toContain('Email password');
    });

    it('should disable Sign in with Google until the address is typed, and show the change at once', async () => {
      const { imapOAuthComponent, tab } = createOAuthTab(ImapSignInMethod.Google, { isEmailMissing: vi.fn(() => true) });
      renderRows(tab);

      const rows = getVisibleRows(tab);
      expect(rows.filter((row) => row.name === 'Sign in with Google').map((row) => row.desc)).toEqual([
        'Enter the client ID, the client secret, and the email address above first.'
      ]);
      expect(rows.find((row) => row.name === 'Email address')?.desc).toBe('The email address of the Google account you sign in with.');

      vi.mocked(imapOAuthComponent.isEmailMissing).mockReturnValue(false);
      await triggerChanged('emailAddress');

      expect(tab.refreshDomState).toHaveBeenCalledOnce();
      expect(getVisibleRows(tab).find((row) => row.name === 'Sign in with Google')?.desc).toBe('Opens your browser. The plugin never sees your password, and you can take its access back at any time.');
    });

    it('should hide the Google address while signed in, and never ask Microsoft users for it', () => {
      const google = createOAuthTab(ImapSignInMethod.Google, { getSignedInEmail: vi.fn(() => 'user@gmail.com') });
      expect(getVisibleRowNames(google.tab)).not.toContain('Email address');

      const microsoft = createOAuthTab(ImapSignInMethod.Microsoft);
      expect(getVisibleRowNames(microsoft.tab)).not.toContain('Email address');
    });

    it('should name only the client ID as missing for a service with no client secret', () => {
      const config = ensureNonNullable(getOAuthProviderConfig(ImapSignInMethod.Microsoft));
      const { tab } = createOAuthTab(ImapSignInMethod.Microsoft, {
        getConfig: vi.fn(() => ({ ...config, builtInClientId: '' })),
        isClientMissing: vi.fn(() => true)
      });

      const rows = getVisibleRows(tab);

      expect(rows.map((row) => row.name)).not.toContain('Client secret');
      expect(rows.find((row) => row.name === 'Sign in with Microsoft')?.desc).toBe('Enter the client ID above first.');
    });

    it('should keep the Google client fields open, above an enabled Sign in button, until the sign-in works', () => {
      const { tab } = createOAuthTab(ImapSignInMethod.Google);

      const rows = getVisibleRows(tab);
      const names = rows.map((row) => row.name);

      expect(names).toEqual(expect.arrayContaining(['Client ID', 'Client secret']));
      expect(names).not.toContain('OAuth client');
      expect(names.indexOf('Client secret')).toBeLessThan(names.indexOf('Sign in with Google'));
      expect(rows.find((row) => row.name === 'Sign in with Google')?.desc).toContain('Opens your browser');
    });

    it('should fold a working Google client behind a summary, and open it again on Change', async () => {
      const { readSettings, tab } = createOAuthTab(ImapSignInMethod.Google, { getSignedInEmail: vi.fn(() => 'user@gmail.com') });
      readSettings.imapGoogleClientId = '1234567890123-abc.example.com';
      renderRows(tab);

      expect(getVisibleRowNames(tab)).toContain('OAuth client');
      expect(getVisibleRowNames(tab)).not.toContain('Client ID');
      expect(tab.containerEl.textContent).toContain('Client ID 123456789012…, client secret set.');

      await clickButton('Change');

      expect(getVisibleRowNames(tab)).toEqual(expect.arrayContaining(['Client ID', 'Client secret']));
      expect(getVisibleRowNames(tab)).not.toContain('OAuth client');
      expect(tab.refreshDomState).toHaveBeenCalledOnce();
    });

    it('should fold the Microsoft client behind a summary of the plugin\'s own client', () => {
      const { tab } = createOAuthTab(ImapSignInMethod.Microsoft);
      renderRows(tab);

      const names = getVisibleRowNames(tab);

      expect(names.indexOf('OAuth client')).toBeLessThan(names.indexOf('Sign in with Microsoft'));
      expect(names).not.toContain('Client ID');
      expect(tab.containerEl.textContent).toContain('The plugin\'s own client.');
    });

    it('should show a short client ID whole in the summary', () => {
      const { readSettings, tab } = createOAuthTab(ImapSignInMethod.Microsoft);
      readSettings.imapMicrosoftClientId = 'my-client';
      renderRows(tab);

      expect(tab.containerEl.textContent).toContain('Client ID my-client.');
    });

    it('should say the client ID may stay empty when the plugin ships one', () => {
      const config = ensureNonNullable(getOAuthProviderConfig(ImapSignInMethod.Microsoft));
      const { tab } = createOAuthTab(ImapSignInMethod.Microsoft, { getConfig: vi.fn(() => ({ ...config, builtInClientId: 'built-in' })) });

      renderRows(tab);

      expect(tab.containerEl.textContent).toContain('Leave empty to use the plugin\'s own client');
    });

    it('should sign in and then test the connection', async () => {
      const { emailChecker, imapOAuthComponent, tab } = createOAuthTab(ImapSignInMethod.Google);
      renderRows(tab);

      await clickButton('Sign in');

      expect(imapOAuthComponent.signIn).toHaveBeenCalledOnce();
      expect(tab.refresh).toHaveBeenCalledTimes(2);
      expect(emailChecker.testConnection).toHaveBeenCalledOnce();
    });

    it('should not test the connection when the sign-in failed', async () => {
      const { emailChecker, tab } = createOAuthTab(ImapSignInMethod.Google, { signIn: vi.fn().mockResolvedValue(false) });
      renderRows(tab);

      await clickButton('Sign in');

      expect(emailChecker.testConnection).not.toHaveBeenCalled();
    });

    it('should offer to cancel a sign-in that is waiting', async () => {
      const { imapOAuthComponent, tab } = createOAuthTab(ImapSignInMethod.Google, { isSigningIn: true });
      renderRows(tab);

      await clickButton('Cancel sign-in');

      expect(imapOAuthComponent.cancelSignIn).toHaveBeenCalledOnce();
    });

    it('should show who is signed in, and sign out', async () => {
      const { imapOAuthComponent, tab } = createOAuthTab(ImapSignInMethod.Microsoft, { getSignedInEmail: vi.fn(() => 'user@outlook.com') });
      renderRows(tab);

      expect(getVisibleRowNames(tab)).toContain('Signed in');
      expect(tab.containerEl.textContent).toContain('Signed in as user@outlook.com');
      expect(getVisibleRowNames(tab)).not.toContain('Sign in with Microsoft');
      await clickButton('Sign out');

      expect(imapOAuthComponent.signOut).toHaveBeenCalledOnce();
      expect(tab.refresh).toHaveBeenCalledOnce();
    });

    it('should fill in the server and the address of the chosen method', async () => {
      const { settings, tab } = createOAuthTab(ImapSignInMethod.Microsoft, { getSignedInEmail: vi.fn(() => 'user@outlook.com') });
      settings.imapHost = 'imap.gmail.com';
      settings.imapPort = 143;
      settings.imapTls = false;
      renderRows(tab);

      await triggerChanged('imapSignInMethod');

      expect(settings).toMatchObject({ emailAddress: 'user@outlook.com', imapHost: 'outlook.office365.com', imapPort: 993, imapTls: true });
      expect(tab.refresh).toHaveBeenCalledOnce();
    });

    it('should keep a server the user typed, and change nothing for the password method', async () => {
      const google = createOAuthTab(ImapSignInMethod.Google);
      google.settings.imapHost = 'imap.example.com';
      renderRows(google.tab);
      await triggerChanged('imapSignInMethod');
      bindSpy.mockClear();
      const password = createOAuthTab(ImapSignInMethod.Password);
      renderRows(password.tab);
      await triggerChanged('imapSignInMethod');

      expect(google.settings.imapHost).toBe('imap.example.com');
      expect(password.settings.imapHost).toBe('');
    });

    it('should show the sign-in state again when the client changes', async () => {
      const { imapOAuthComponent, tab } = createOAuthTab(ImapSignInMethod.Google);
      renderRows(tab);

      await triggerChanged('imapGoogleClientId');
      const onChange = ensureNonNullable(passwordOnChangeSpy.mock.calls[0])[0];
      onChange('new-secret');

      expect(imapOAuthComponent.setClientSecret).toHaveBeenCalledWith('new-secret');
      expect(tab.refreshDomState).toHaveBeenCalledTimes(2);
    });
  });
});
