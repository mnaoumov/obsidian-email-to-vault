import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { PluginSettingsTabBaseConstructorParams } from '@mnaoumov/obsidian-lib/plugin/plugin-settings-tab';
import type {
  SettingDefinitionGroup,
  SettingDefinitionItem,
  SettingGroupItem
} from 'obsidian';

import { appendCodeBlock } from '@mnaoumov/obsidian-lib/html-element';
import { confirm } from '@mnaoumov/obsidian-lib/modals/confirm';
import { PluginSettingsTabBase } from '@mnaoumov/obsidian-lib/plugin/plugin-settings-tab';
import { convertAsyncToSync } from '@mnaoumov/typescript-lib/async';

import type { EmailCheckerComponent } from './email-checker.ts';
import type { PluginSettings } from './plugin-settings.ts';
import type { EmailProviderManagerComponent } from './providers/email-provider-manager.ts';
import type { ImapOAuthComponent } from './providers/imap/oauth/imap-oauth-component.ts';
import type { OAuthProviderConfig } from './providers/imap/oauth/oauth-provider-config.ts';

import { EmailProviderType } from './providers/email-provider-type.ts';
import { ImapSignInMethod } from './providers/imap/imap-sign-in-method.ts';
import {
  isReplaceableImapHost,
  OAUTH_IMAP_PORT
} from './providers/imap/oauth/oauth-provider-config.ts';
import { TOKENIZED_STRING_LANGUAGE } from './tokenized-string-language.ts';

// How much of a client ID the folded client row shows: enough to tell two clients apart.
const CLIENT_ID_PREFIX_LENGTH = 12;

interface MailTmCredentialLock {
  readonly isEmailLocked: boolean;
  readonly isPasswordLocked: boolean;
}

interface PasswordDescriptionParams {
  readonly isPasswordMissingOnThisDevice: boolean;
  readonly isPasswordRejected: boolean;
}

interface PluginSettingsTabConstructorParams extends PluginSettingsTabBaseConstructorParams<PluginSettings> {
  readonly emailChecker: EmailCheckerComponent;
  readonly emailProviderManager: EmailProviderManagerComponent;
  readonly imapOAuthComponent: ImapOAuthComponent;
  readonly pluginId: string;
  readonly pluginNoticeComponent: PluginNoticeComponent;
}

export class PluginSettingsTab extends PluginSettingsTabBase<PluginSettings> {
  private readonly emailChecker: EmailCheckerComponent;
  private readonly emailProviderManager: EmailProviderManagerComponent;
  private readonly imapOAuthComponent: ImapOAuthComponent;
  private isClientShown: boolean | null = null;
  private mailTmCredentialLock: MailTmCredentialLock | null = null;
  private readonly pluginId: string;
  private readonly pluginNoticeComponent: PluginNoticeComponent;

  public constructor(params: PluginSettingsTabConstructorParams) {
    super(params);
    this.emailChecker = params.emailChecker;
    this.emailProviderManager = params.emailProviderManager;
    this.imapOAuthComponent = params.imapOAuthComponent;
    this.pluginId = params.pluginId;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
  }

  public override hide(): void {
    super.hide();
    this.isClientShown = null;
    this.mailTmCredentialLock = null;
  }

  protected override getSettingDefinitionItems(): SettingDefinitionItem[] {
    const items: SettingDefinitionItem[] = [this.buildProviderSelectionGroup()];

    switch (this.pluginSettingsComponent.settings.emailProviderType) {
      case EmailProviderType.Imap: {
        items.push(this.buildImapGroup());
        break;
      }
      case EmailProviderType.MailTm: {
        const mailTmGroup = this.buildMailTmGroup();
        if (mailTmGroup) {
          items.push(mailTmGroup);
        }

        break;
      }
      /* v8 ignore start -- exhaustive switch guard for future enum values. */
      default: {
        break;
      }
        /* v8 ignore stop */
    }

    items.push(this.buildMainGroup());
    return items;
  }

  // Fills in what the chosen service makes known, then rebuilds the tab, because each method has rows of its own.
  private async applySignInMethod(): Promise<void> {
    const config = this.imapOAuthComponent.getConfig();
    const signedInEmail = this.imapOAuthComponent.getSignedInEmail();
    this.imapOAuthComponent.cancelSignIn();
    this.isClientShown = null;
    await this.pluginSettingsComponent.editAndSave((settings) => {
      if (config && isReplaceableImapHost(settings.imapHost)) {
        settings.imapHost = config.imapHost;
        settings.imapPort = OAUTH_IMAP_PORT;
        settings.imapTls = true;
      }
      if (signedInEmail !== null) {
        settings.emailAddress = signedInEmail;
      }
    });
    this.refresh();
  }

  private buildImapGroup(): SettingDefinitionGroup {
    const oAuthConfig = this.imapOAuthComponent.getConfig();
    return this.settingGroupEx({
      heading: 'IMAP',
      items: [
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Connect to any IMAP-compatible email server (Gmail, Outlook, etc.).');
            f.createEl('br');
            f.appendText('⚠️ IMAP emails cannot be checked on mobile devices.');
          }),
          name: '',
          render: () => {
            // The row is a blurb; there is nothing to add to it.
          },
          searchable: false
        }),
        this.settingEx({
          desc: 'How to log in to the mail server. Microsoft accounts (Outlook.com, Hotmail, Microsoft 365) no longer accept a password.',
          name: 'Sign-in method',
          render: (setting) => {
            setting.addDropdown((dropdown) => {
              dropdown
                .addOption(ImapSignInMethod.Password, 'Password')
                .addOption(ImapSignInMethod.Google, 'Sign in with Google')
                .addOption(ImapSignInMethod.Microsoft, 'Sign in with Microsoft');
              this.bind({
                onChanged: async () => {
                  await this.applySignInMethod();
                },
                propertyName: 'imapSignInMethod',
                valueComponent: dropdown
              });
            });
          }
        }),
        this.settingEx({
          desc: 'Hostname of the mail server.',
          name: 'Server host',
          render: (setting) => {
            setting.addText((text) => {
              this.bind({ propertyName: 'imapHost', valueComponent: text });
            });
          }
        }),
        this.settingEx({
          desc: 'Port number for the mail server.',
          name: 'Server port',
          render: (setting) => {
            setting.addNumber((numberComponent) => {
              numberComponent.setMin(1);
              this.bind({ propertyName: 'imapPort', valueComponent: numberComponent });
            });
          }
        }),
        this.settingEx({
          desc: 'Use TLS/SSL for the connection.',
          name: 'Use TLS',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'imapTls', valueComponent: toggle });
            });
          }
        }),
        this.settingEx({
          desc: 'Mailbox folder to check for emails.',
          name: 'Mailbox',
          render: (setting) => {
            setting.addText((text) => {
              this.bind({ propertyName: 'imapMailbox', valueComponent: text });
            });
          }
        }),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Mailbox folder each email is moved to after it is saved as a note. Leave empty to keep emails where they are.');
            f.createEl('br');
            f.appendText('When set, every email in the mailbox above is imported and then moved, with its read state kept, instead of being marked as seen. The folder must already exist and must differ from the mailbox above. "Delete seen emails" still wins over it.');
          }),
          name: 'Archive mailbox',
          render: (setting) => {
            setting.addText((text) => {
              this.bind({ propertyName: 'imapArchiveMailbox', valueComponent: text });
            });
          }
        }),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Keep a connection open on the mailbox above, so new mail is saved as soon as the server announces it, instead of at the next check.');
            f.createEl('br');
            f.appendText('The scheduled check still runs, and catches anything missed while the connection was down.');
          }),
          name: 'Watch for new mail',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'shouldWatchImapMailbox', valueComponent: toggle });
            });
          }
        }),
        ...(oAuthConfig ? this.buildImapOAuthSettings(oAuthConfig) : this.buildImapPasswordSettings()),
        this.buildTestConnectionSetting(),
        this.settingEx({
          desc: 'Whether to delete emails from the mailbox after being saved as notes.',
          name: 'Delete seen emails',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'shouldDeleteSeenEmails', valueComponent: toggle });
            });
          }
        })
      ]
    });
  }

  private buildImapOAuthClientSettings(config: OAuthProviderConfig): SettingGroupItem[] {
    const isExpanded = (): boolean => this.isClientExpanded();
    const items = [
      this.settingEx({
        desc: 'The OAuth client the sign-in uses.',
        name: 'OAuth client',
        render: (setting) => {
          // Read here, because Obsidian keeps the definitions built earlier.
          setting.setDesc(this.describeClient(config));
          setting.addButton((button) => {
            button
              .setButtonText('Change')
              .onClick(() => {
                this.isClientShown = true;
                this.refreshDomState();
              });
          });
        },
        visible: () => !isExpanded()
      }),
      this.settingEx({
        desc: createFragment((f) => {
          appendClientSteps(f, config);
        }),
        name: 'Client ID',
        render: (setting) => {
          setting.addText((text) => {
            this.bind({
              onChanged: () => {
                this.refreshDomState();
              },
              propertyName: config.clientIdSettingName,
              valueComponent: text
            });
          });
        },
        visible: isExpanded
      })
    ];

    if (config.isClientSecretRequired) {
      items.push(this.settingEx({
        desc: 'The client secret that came with the client ID. It is kept in this device\'s secret storage. Changing it signs you out.',
        name: 'Client secret',
        render: (setting) => {
          setting.addPassword((passwordComponent) => {
            passwordComponent.setValue(this.imapOAuthComponent.getClientSecret());
            passwordComponent.onChange((value) => {
              this.imapOAuthComponent.setClientSecret(value);
              this.refreshDomState();
            });
          });
        },
        visible: isExpanded
      }));
    }
    return items;
  }

  private buildImapOAuthSettings(config: OAuthProviderConfig): SettingGroupItem[] {
    const isSignedIn = (): boolean => this.imapOAuthComponent.getSignedInEmail() !== null;
    const isSignInBlocked = (): boolean => this.imapOAuthComponent.isClientMissing() || this.imapOAuthComponent.isEmailMissing();
    const signInName = `Sign in with ${config.name}`;
    const missingFields = [
      'the client ID',
      ...(config.isClientSecretRequired ? ['the client secret'] : []),
      ...(config.isEmailEntered ? ['the email address'] : [])
    ];
    const items = [...this.buildImapOAuthClientSettings(config)];
    if (config.isEmailEntered) {
      // The sign-in asks the service for no identity, so the user names the account, and signs out to change it.
      items.push(this.settingEx({
        desc: `The email address of the ${config.name} account you sign in with.`,
        name: 'Email address',
        render: (setting) => {
          setting
            .setClass('email-address')
            .addEmail((emailComponent) => {
              this.bind({
                onChanged: () => {
                  this.refreshDomState();
                },
                propertyName: 'emailAddress',
                valueComponent: emailComponent
              });
            });
        },
        visible: () => !isSignedIn()
      }));
    }
    return [
      ...items,
      this.settingEx({
        desc: 'Opens your browser. The plugin never sees your password, and you can take its access back at any time.',
        name: signInName,
        render: (setting) => {
          setting.addButton((button) => {
            if (this.imapOAuthComponent.isSigningIn) {
              button
                .setButtonText('Cancel sign-in')
                .onClick(() => {
                  this.imapOAuthComponent.cancelSignIn();
                });
              return;
            }
            button
              .setButtonText('Sign in')
              .setCta()
              .onClick(convertAsyncToSync(async () => {
                await this.signIn();
              }));
          });
        },
        visible: () => !isSignedIn() && !isSignInBlocked()
      }),
      // A twin of the row above rather than a disabled state of it, so its description can say what is missing.
      this.settingEx({
        desc: `Enter ${new Intl.ListFormat('en').format(missingFields)} above first.`,
        name: signInName,
        render: (setting) => {
          setting.addButton((button) => {
            button
              .setButtonText('Sign in')
              .setDisabled(true);
          });
        },
        searchable: false,
        visible: () => !isSignedIn() && isSignInBlocked()
      }),
      this.settingEx({
        desc: 'The sign-in is kept on this device only. Each device signs in separately.',
        name: 'Signed in',
        render: (setting) => {
          // Read here, because Obsidian keeps the definitions built earlier.
          setting.setName(`Signed in as ${this.imapOAuthComponent.getSignedInEmail() ?? ''}`);
          setting.addButton((button) => {
            button
              .setButtonText('Sign out')
              .setDestructive()
              .onClick(convertAsyncToSync(async () => {
                const signOutPromise = this.imapOAuthComponent.signOut();
                this.refresh();
                await signOutPromise;
              }));
          });
        },
        searchable: false,
        visible: isSignedIn
      })
    ];
  }

  private buildImapPasswordSettings(): SettingGroupItem[] {
    return [
      this.settingEx({
        desc: 'Email address used as the login username.',
        name: 'Email address',
        render: (setting) => {
          setting
            .setClass('email-address')
            .addEmail((emailComponent) => {
              this.bind({ propertyName: 'emailAddress', valueComponent: emailComponent });
            });
        }
      }),
      this.settingEx({
        desc: createFragment((f) => {
          f.appendText('Password for the mail server.');
          f.createEl('br');
          f.appendText('For Gmail with 2FA, use an ');
          f.createEl('a', { href: 'https://myaccount.google.com/apppasswords', text: 'App password' });
          f.appendText('.');
        }),
        name: 'Email password',
        render: (setting) => {
          setting.addPassword((passwordComponent) => {
            const password = this.app.secretStorage.getSecret(this.pluginSettingsComponent.settings.emailPasswordSecretKey) ?? '';
            passwordComponent.setValue(password);
            passwordComponent.onChange(convertAsyncToSync(async (value: string) => {
              const secretKey = await this.ensurePasswordSecretKey();
              this.app.secretStorage.setSecret(secretKey, value);
            }));
          });
        }
      })
    ];
  }

  private buildMailTmGroup(): null | SettingDefinitionGroup {
    const mailTmProvider = this.emailProviderManager.getMailTmProvider();
    if (!mailTmProvider) {
      return null;
    }

    const isRegistered = !!this.pluginSettingsComponent.settings.emailAddress;
    // The address is synced with the vault's settings, but the password lives in the device's own secret storage, so
    // a second device sees the address without the password. The field stays editable until this device has one.
    const savedPassword = this.app.secretStorage.getSecret(this.pluginSettingsComponent.settings.emailPasswordSecretKey) ?? '';
    const isPasswordMissingOnThisDevice = isRegistered && !savedPassword;
    // Decided once per opening of the tab, not on every rebuild: the first keystroke can save the settings, the save
    // rebuilds the tab, and a lock re-decided then disabled both fields one character into the password (#10).
    // A password Mail.tm rejected stays editable too: locked, a wrong one could only be escaped by unregistering (#10).
    this.mailTmCredentialLock ??= {
      isEmailLocked: isRegistered,
      isPasswordLocked: isRegistered && !!savedPassword && !mailTmProvider.isPasswordRejected
    };
    const { isEmailLocked, isPasswordLocked } = this.mailTmCredentialLock;

    return this.settingGroupEx({
      heading: 'Mail.tm',
      items: [
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('The plugin is powered by ');
            f.createEl('a', { href: 'https://mail.tm/', text: 'Mail.tm' });
            f.appendText(' — a temporary email service. Emails are stored for up to 7 days. See ');
            f.createEl('a', { href: 'https://github.com/mnaoumov/obsidian-email-to-vault#privacy--data-handling', text: 'Privacy & data handling' });
            f.appendText(' for details.');
          }),
          name: '',
          render: () => {
            // The row is a blurb; there is nothing to add to it.
          },
          searchable: false
        }),
        this.settingEx({
          name: '',
          render: (setting) => {
            setting.addButton((button) => {
              if (isRegistered) {
                button
                  .setButtonText('Unregister email address')
                  .setDestructive()
                  .onClick(convertAsyncToSync(async () => {
                    const isResult = await confirm({
                      app: this.app,
                      cancelButtonText: 'No',
                      message: 'Are you sure you want to unregister your email address? You will not have access to it anymore.',
                      okButtonText: 'Yes',
                      title: 'Unregister email address?'
                    });
                    if (!isResult) {
                      return;
                    }

                    const isDeletedOnServer = await mailTmProvider.unregisterEmailAddress();
                    if (!isDeletedOnServer) {
                      this.pluginNoticeComponent.showNotice(
                        'The email address was removed from this vault, but the mailbox was not deleted on mail.tm: it did not accept the saved password.'
                      );
                    }

                    // Registering and unregistering change which rows the group contains, so the tab has to
                    // be rebuilt rather than merely re-evaluated.
                    this.mailTmCredentialLock = null;
                    this.refresh();
                  }));
              } else {
                button
                  .setButtonText('Register new random email address')
                  .onClick(convertAsyncToSync(async () => {
                    await this.emailChecker.showExpectedErrors(async () => {
                      await mailTmProvider.registerRandomEmailAddress();

                      this.mailTmCredentialLock = null;
                      this.refresh();
                    });
                  }));
              }
            });
          },
          searchable: false
        }),
        this.settingEx({
          desc: 'Email address for the mail.tm mailbox.',
          name: 'Email address',
          render: (setting) => {
            setting
              .setClass('email-address')
              .addEmail((emailComponent) => {
                emailComponent.setDisabled(isEmailLocked);
                this.bind({ propertyName: 'emailAddress', valueComponent: emailComponent });
              })
              .addExtraButton((button) => {
                button
                  .setTooltip('Copy to clipboard')
                  .setIcon('clipboard')
                  .onClick(convertAsyncToSync(async () => {
                    // eslint-disable-next-line n/no-unsupported-features/node-builtins -- navigator.clipboard is the Web Clipboard API, available in Obsidian's Electron renderer; the rule incorrectly flags it as a Node experimental builtin.
                    await navigator.clipboard.writeText(this.pluginSettingsComponent.settings.emailAddress);
                    this.pluginNoticeComponent.showNotice('Email address copied to clipboard');
                  }));
              });
          }
        }),
        this.settingEx({
          desc: getPasswordDescription({
            isPasswordMissingOnThisDevice,
            isPasswordRejected: isRegistered && !!savedPassword && mailTmProvider.isPasswordRejected
          }),
          name: 'Email password',
          render: (setting) => {
            setting
              .addPassword((passwordComponent) => {
                passwordComponent.setDisabled(isPasswordLocked);
                passwordComponent.setValue(savedPassword);
                if (!isPasswordLocked) {
                  passwordComponent.onChange(convertAsyncToSync(async (value: string) => {
                    const secretKey = await this.ensurePasswordSecretKey();
                    this.app.secretStorage.setSecret(secretKey, value);
                  }));
                }
              })
              .addExtraButton((button) => {
                button
                  .setTooltip('Copy to clipboard')
                  .setIcon('clipboard')
                  .onClick(convertAsyncToSync(async () => {
                    const password = this.app.secretStorage.getSecret(this.pluginSettingsComponent.settings.emailPasswordSecretKey);
                    if (!password) {
                      this.pluginNoticeComponent.showNotice('No email password found');
                      return;
                    }
                    // eslint-disable-next-line n/no-unsupported-features/node-builtins -- navigator.clipboard is the Web Clipboard API, available in Obsidian's Electron renderer; the rule incorrectly flags it as a Node experimental builtin.
                    await navigator.clipboard.writeText(password);
                    this.pluginNoticeComponent.showNotice('Email password copied to clipboard');
                  }));
              });
          }
        }),
        // Before registering there is no mailbox to log in to.
        ...(isRegistered ? [this.buildTestConnectionSetting()] : []),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Whether to delete emails from the mailbox after being saved as notes.');
            f.createEl('br');
            f.appendText('⚠️ WARNING: deleted emails cannot be recovered.');
            f.createEl('br');
            f.appendText('⚠️ WARNING: even if the setting is disabled, the emails will be deleted after 7 days. See ');
            f.createEl('a', { href: 'https://github.com/mnaoumov/obsidian-email-to-vault#privacy--data-handling', text: 'Privacy & data handling' });
            f.appendText(' for details.');
          }),
          name: 'Delete seen emails',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'shouldDeleteSeenEmails', valueComponent: toggle });
            });
          }
        })
      ]
    });
  }

  private buildMainGroup(): SettingDefinitionGroup {
    return this.settingGroupEx({
      heading: 'Main',
      items: [
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('The interval at which emails will be checked in minutes.');
            f.createEl('br');
            f.appendText('Set to 0 to disable automatic email checking.');
          }),
          name: 'Email check interval',
          render: (setting) => {
            setting.addNumber((numberComponent) => {
              numberComponent.setMin(0);
              this.bind({ propertyName: 'emailCheckIntervalInMinutes', valueComponent: numberComponent });
            });
          }
        }),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Path template for saved email notes.');
            f.createEl('br');
            appendVariables(f);
          }),
          name: 'Email note path template',
          render: (setting) => {
            setting.addCodeHighlighter((codeHighlighter) => {
              codeHighlighter.setLanguage(TOKENIZED_STRING_LANGUAGE);
              this.bind({ propertyName: 'emailNotePathTemplate', valueComponent: codeHighlighter });
            });
          }
        }),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('The template to use for email note content.');
            f.createEl('br');
            appendVariables(f);
          }),
          name: 'Email note template',
          render: (setting) => {
            setting
              .setClass('email-note-template')
              .addCodeHighlighter((codeHighlighter) => {
                codeHighlighter.setLanguage(TOKENIZED_STRING_LANGUAGE);
                this.bind({ propertyName: 'emailNoteTemplate', valueComponent: codeHighlighter });
              });
          }
        }),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Whether to extract the original sender, recipients, and subject from forwarded emails.');
            f.createEl('br');
            f.appendText('When enabled, treats forwarded emails as direct messages.');
          }),
          name: 'Extract forwarded email',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'shouldExtractForwardedEmail', valueComponent: toggle });
            });
          }
        }),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Whether to save each email exactly as the server holds it, as an .eml file beside the note, so the note can be rebuilt from it later.');
            f.createEl('br');
            f.appendText('The file is placed like the email\'s attachments and linked from the note: where ');
            appendCodeBlock(f, '{{originalEmail}}');
            f.appendText(' stands in the note template, otherwise at the top of ');
            appendCodeBlock(f, '{{attachments}}');
            f.appendText('.');
            f.createEl('br');
            f.appendText('Applies to emails saved from now on. The file keeps a second copy of the email\'s personal data in the vault.');
          }),
          name: 'Save original email',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'shouldSaveOriginalEmail', valueComponent: toggle });
            });
          }
        }),
        this.settingEx({
          desc: 'Whether to remove hidden HTML elements (display:none, visibility:hidden, opacity:0, aria-hidden) before converting to markdown.',
          name: 'Strip hidden elements',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'shouldStripHiddenElements', valueComponent: toggle });
            });
          }
        }),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Whether to flag emails as seen on the server after they are saved as notes.');
            f.createEl('br');
            f.appendText('Disable to leave emails untouched on the server, so they stay unread in your other email clients.');
            f.createEl('br');
            f.appendText('When disabled, already-imported emails are tracked by date instead of the seen flag.');
            f.createEl('br');
            f.appendText('Ignored when "Delete seen emails" is enabled.');
          }),
          name: 'Mark emails as seen',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'shouldMarkEmailsAsSeen', valueComponent: toggle });
            });
          }
        }),
        this.settingEx({
          desc: createFragment((f) => {
            f.appendText('Whether to show when emails were last checked, how many were saved, any error, and when the next check is due, in the status bar.');
            f.createEl('br');
            f.appendText('Click the status bar item to check emails now. Desktop only: the mobile app has no status bar.');
          }),
          name: 'Show status bar item',
          render: (setting) => {
            setting.addToggle((toggle) => {
              this.bind({ propertyName: 'shouldShowStatusBarItem', valueComponent: toggle });
            });
          }
        })
      ]
    });
  }

  private buildProviderSelectionGroup(): SettingDefinitionGroup {
    return this.settingGroupEx({
      heading: 'Provider',
      items: [
        this.settingEx({
          desc: 'Select which email provider to use.',
          name: 'Email provider',
          render: (setting) => {
            setting.addDropdown((dropdown) => {
              dropdown
                .addOption(EmailProviderType.MailTm, 'Mail.tm')
                .addOption(EmailProviderType.Imap, 'IMAP');
              this.bind({
                onChanged: () => {
                  // Switching the provider swaps a whole group in and out, so the definitions themselves
                  // change — that needs a rebuild, not a predicate re-evaluation.
                  this.refresh();
                },
                propertyName: 'emailProviderType',
                valueComponent: dropdown
              });
            });
          }
        })
      ]
    });
  }

  private buildTestConnectionSetting(): SettingGroupItem {
    return this.settingEx({
      desc: 'Log in to the mail server with the settings above and say whether it worked. No email is imported.',
      name: 'Test connection',
      render: (setting) => {
        setting.addButton((button) => {
          button
            .setButtonText('Test connection')
            .onClick(convertAsyncToSync(async () => {
              button.setDisabled(true);
              try {
                await this.emailChecker.testConnection();
              } finally {
                button.setDisabled(false);
              }
            }));
        });
      }
    });
  }

  private describeClient(config: OAuthProviderConfig): string {
    const clientId = this.pluginSettingsComponent.settings[config.clientIdSettingName].trim();
    if (!clientId) {
      return 'The plugin\'s own client.';
    }
    const shownClientId = clientId.length > CLIENT_ID_PREFIX_LENGTH ? `${clientId.slice(0, CLIENT_ID_PREFIX_LENGTH)}…` : clientId;
    return `Client ID ${shownClientId}${config.isClientSecretRequired ? ', client secret set' : ''}.`;
  }

  // Returns the key rather than leaving the caller to read it back from the settings: the save awaits, and a settings
  // reload or re-validation landing in that window can leave the key unset, which `setSecret` rejects (#10).
  private async ensurePasswordSecretKey(): Promise<string> {
    const existingSecretKey = this.pluginSettingsComponent.settings.emailPasswordSecretKey;
    if (existingSecretKey) {
      return existingSecretKey;
    }

    // Set like a bound field, not through `editAndSave`: that save rebuilds the tab in the middle of the keystroke,
    // which took the focus and re-read the password before it was stored, so the next key landed in an empty field
    // (#10). The tab writes the settings to disk when it closes, as it does for every bound field.
    const secretKey = `${this.pluginId}-password`;
    await this.pluginSettingsComponent.setProperty('emailPasswordSecretKey', secretKey);
    return secretKey;
  }

  // The client fields are the first step while the sign-in needs them, so they stay open until a field is filled in AND,
  // for a service with no client of the plugin's own, the sign-in worked. Then they fold behind a summary. Decided once
  // per opening of the tab, so that typing the last missing character does not fold the field away.
  private isClientExpanded(): boolean {
    this.isClientShown ??= this.imapOAuthComponent.isClientMissing()
      || (!this.imapOAuthComponent.getConfig()?.builtInClientId && this.imapOAuthComponent.getSignedInEmail() === null);
    return this.isClientShown;
  }

  private async signIn(): Promise<void> {
    const signInPromise = this.imapOAuthComponent.signIn();
    // Shows the cancel button while the browser is open, and the outcome after.
    this.refresh();
    const isSignedIn = await signInPromise;
    this.refresh();
    if (isSignedIn) {
      await this.emailChecker.testConnection();
    }
  }
}

function appendClientSteps(f: DocumentFragment, config: OAuthProviderConfig): void {
  f.appendText(
    config.builtInClientId
      ? 'Leave empty to use the plugin\'s own client. To use yours:'
      : `Sign in with ${config.name} needs a client ID of your own. To get one:`
  );
  const steps = f.createEl('ol');
  if (config.method === ImapSignInMethod.Google) {
    const projectStep = steps.createEl('li');
    projectStep.appendText('Create a project in the ');
    projectStep.createEl('a', { href: 'https://console.cloud.google.com/auth/overview', text: 'Google Cloud console' });
    projectStep.appendText(' and set up its consent screen for external users.');
    steps.createEl('li', { text: 'Publish the app under "Audience". Left in testing, Google ends the sign-in after 7 days.' });
    steps.createEl('li', { text: 'Under "Clients", create a client of the type "Desktop app".' });
    steps.createEl('li', { text: 'Copy its client ID and client secret here. Google warns that the app is not verified when you sign in: it is your own.' });
    return;
  }

  const registrationStep = steps.createEl('li');
  registrationStep.appendText('Register an app in ');
  registrationStep.createEl('a', { href: 'https://entra.microsoft.com/', text: 'Microsoft Entra' });
  registrationStep.appendText(' for accounts in any organization and personal Microsoft accounts.');
  const redirectStep = steps.createEl('li');
  redirectStep.appendText('Add the platform "Mobile and desktop applications" with the redirect URI ');
  appendCodeBlock(redirectStep, 'http://localhost');
  redirectStep.appendText('.');
  steps.createEl('li', { text: 'Copy its application (client) ID here.' });
}

function appendVariables(f: DocumentFragment): void {
  const variables = ['{{cc}}', '{{date:FORMAT}}', '{{from}}', '{{subject}}', '{{to}}'];

  f.appendText('Variables:');
  const ol = f.createEl('ul');
  for (const variable of variables) {
    const li = ol.createEl('li');
    appendCodeBlock(li, variable);
  }

  f.appendText('Date format uses ');
  f.createEl('a', { href: 'https://momentjs.com/docs/#/displaying/format/', text: 'Moment.js format' });
  f.appendText('.');
}

function getPasswordDescription(params: PasswordDescriptionParams): string {
  if (params.isPasswordMissingOnThisDevice) {
    return 'Password for the mail.tm mailbox. The address came from another device, and the password is stored on each device separately: copy it there and paste it here.';
  }

  return params.isPasswordRejected
    ? 'Password for the mail.tm mailbox. mail.tm did not accept the password saved on this device: paste the right one here.'
    : 'Password for the mail.tm mailbox.';
}
