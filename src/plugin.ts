import { OpenDemoVaultCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/open-demo-vault-command-handler';
import { OpenSettingsCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/open-settings-command-handler';
import { PluginSettingsTabComponent } from '@mnaoumov/obsidian-lib/components/plugin-settings-tab-component';
import { TemplatesLanguageComponent } from '@mnaoumov/obsidian-lib/components/templates-language-component';
import { PluginDataHandler } from '@mnaoumov/obsidian-lib/data-handler';
import { PluginBase } from '@mnaoumov/obsidian-lib/plugin/plugin';
import { PluginEventSourceImpl } from '@mnaoumov/obsidian-lib/plugin/plugin-event-source';

import { CheckEmailsCommandHandler } from './command-handlers/check-emails-command-handler.ts';
import { ImportEmailFilesCommandHandler } from './command-handlers/import-email-files-command-handler.ts';
import { ImportEmailFilesFromDeviceCommandHandler } from './command-handlers/import-email-files-from-device-command-handler.ts';
import { RedownloadAllEmailsCommandHandler } from './command-handlers/redownload-all-emails-command-handler.ts';
import { RedownloadRecentEmailsCommandHandler } from './command-handlers/redownload-recent-emails-command-handler.ts';
import { RerenderEmailNotesCommandHandler } from './command-handlers/rerender-email-notes-command-handler.ts';
import { TestConnectionCommandHandler } from './command-handlers/test-connection-command-handler.ts';
import { EmailCheckStatusBarComponent } from './email-check-status-bar-component.ts';
import { EmailCheckerComponent } from './email-checker.ts';
import { EmailNoteCreator } from './email-note-creator.ts';
import { EmlImporter } from './eml-importer.ts';
import { EmlRerenderer } from './eml-rerenderer.ts';
import { PluginSettingsComponent } from './plugin-settings-component.ts';
import { PluginSettingsTab } from './plugin-settings-tab.ts';
import { PluginSettings } from './plugin-settings.ts';
import { EmailProviderManagerComponent } from './providers/email-provider-manager.ts';
import { ImapOAuthComponent } from './providers/imap/oauth/imap-oauth-component.ts';
import { MailTmDomainManager } from './providers/mail-tm/mail-tm-domain-manager.ts';
import { TOKENIZED_STRING_LANGUAGE } from './tokenized-string-language.ts';

const GITHUB_REPO = 'mnaoumov/obsidian-email-to-vault';

export class Plugin extends PluginBase {
  protected override getGitHubRepo(): string {
    return GITHUB_REPO;
  }

  protected override async onloadImpl(): Promise<void> {
    const mailTmDomainManager = new MailTmDomainManager();
    const pluginSettingsComponent = this.addChild(
      new PluginSettingsComponent({
        dataHandler: new PluginDataHandler(this),
        pluginEventSource: new PluginEventSourceImpl(this),
        pluginId: this.manifest.id,
        pluginSettingsClass: PluginSettings
      })
    );
    this.pluginSettingsComponent = pluginSettingsComponent;
    // A child is loaded as it is added, so the settings' async load tail runs
    // in parallel with the components added below instead of before them. EmailProviderManagerComponent
    // activates a provider from `emailProviderType` in its synchronous `onload` and only re-activates on
    // A later `saveSettings`, never on the initial load — so without this wait it would activate the
    // default provider and keep it for the whole session until the user saved the settings.
    await pluginSettingsComponent.loadWithPromises();

    const imapOAuthComponent = this.addChild(
      new ImapOAuthComponent({
        app: this.app,
        pluginId: this.manifest.id,
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginSettingsComponent
      })
    );
    const emailProviderManager = this.addChild(
      new EmailProviderManagerComponent({
        app: this.app,
        imapOAuthComponent,
        mailTmDomainManager,
        pluginId: this.manifest.id,
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginSettingsComponent
      })
    );

    const emailNoteCreator = new EmailNoteCreator({
      app: this.app,
      emailProvider: emailProviderManager,
      pluginNoticeComponent: this.pluginNoticeComponent,
      pluginSettingsComponent
    });
    const emailChecker = this.addChild(
      new EmailCheckerComponent({
        emailNoteCreator,
        emailProvider: emailProviderManager,
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginSettingsComponent
      })
    );
    this.addChild(
      new EmailCheckStatusBarComponent({
        app: this.app,
        emailChecker,
        pluginId: this.manifest.id,
        pluginSettingsComponent
      })
    );
    const emlImporter = new EmlImporter({
      app: this.app,
      pluginNoticeComponent: this.pluginNoticeComponent,
      pluginSettingsComponent
    });
    const emlRerenderer = new EmlRerenderer({
      app: this.app,
      pluginNoticeComponent: this.pluginNoticeComponent,
      pluginSettingsComponent
    });
    const pluginSettingsTab = new PluginSettingsTab({
      emailChecker,
      emailProviderManager,
      imapOAuthComponent,
      plugin: this,
      pluginId: this.manifest.id,
      pluginNoticeComponent: this.pluginNoticeComponent,
      pluginSettingsComponent
    });
    this.addChild(
      new PluginSettingsTabComponent({
        commandHandlerComponent: this.commandHandlerComponent,
        // The plugin adds at most two entries to a context menu, so grouping them would only put them a level deeper.
        defaultShouldAddCommandsToSubmenu: false,
        gitHubRepo: GITHUB_REPO,
        plugin: this,
        pluginSettingsTab
      })
    );
    this.addChild(
      new TemplatesLanguageComponent({
        app: this.app,
        language: TOKENIZED_STRING_LANGUAGE
      })
    );
    await this.commandHandlerComponent.registerCommandHandlers(() => [
      new CheckEmailsCommandHandler(emailChecker),
      new ImportEmailFilesCommandHandler(emlImporter),
      new ImportEmailFilesFromDeviceCommandHandler(emlImporter),
      new OpenDemoVaultCommandHandler({
        app: this.app,
        pluginId: this.manifest.id,
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginVersion: this.manifest.version
      }),
      new OpenSettingsCommandHandler({
        app: this.app,
        settingTab: pluginSettingsTab
      }),
      new RedownloadAllEmailsCommandHandler(emailChecker),
      new RedownloadRecentEmailsCommandHandler({
        app: this.app,
        emailChecker
      }),
      new RerenderEmailNotesCommandHandler(emlRerenderer),
      new TestConnectionCommandHandler(emailChecker)
    ]);
  }
}
