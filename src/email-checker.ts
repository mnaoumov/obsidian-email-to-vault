import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';

import { registerAsyncEvent } from '@mnaoumov/obsidian-lib/components/async-events-component';
import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { convertAsyncToSync } from '@mnaoumov/typescript-lib/async';

import type { EmailCheckStatus } from './email-check-status.ts';
import type { EmailNoteCreator } from './email-note-creator.ts';
import type { PluginSettingsComponent } from './plugin-settings-component.ts';
import type { EmailMessageSummary } from './providers/email-provider-types.ts';
import type { EmailProvider } from './providers/email-provider.ts';

import { INITIAL_EMAIL_CHECK_STATUS } from './email-check-status.ts';
import { EmailProviderAuthenticationError } from './providers/email-provider-authentication-error.ts';
import { EmailProviderNoAddressError } from './providers/email-provider-no-address-error.ts';
import { EmailProviderRateLimitError } from './providers/email-provider-rate-limit-error.ts';
import { EmailProviderServerError } from './providers/email-provider-server-error.ts';
import { EmailProviderType } from './providers/email-provider-type.ts';
import { getTransientNetworkErrorCode } from './transient-network-error.ts';

// Each further transient failure in a row multiplies the gap between scheduled checks by this factor, up to the maximum.
const SCHEDULED_BACKOFF_GROWTH_FACTOR = 2;
// Repeated transient failures stretch the scheduled check to at most this many intervals apart.
const MAX_SCHEDULED_BACKOFF_FACTOR = 8;

interface EmailCheckerComponentConstructorParams {
  readonly emailNoteCreator: EmailNoteCreator;
  readonly emailProvider: EmailProvider;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}
interface ErrorWithResponseText extends Error {
  readonly responseText?: unknown;
}

interface TransientFailure {
  // The notice for a command the user ran.
  readonly notice: string;
  // What happened, completing "the scheduled email check ...".
  readonly reason: string;
  readonly retryAfterInMilliseconds: null | number;
  // What happened, for the one line the status bar has room for.
  readonly statusText: string;
}
export class EmailCheckerComponent extends ComponentEx {
  private consecutiveScheduledTransientFailures = 0;
  private readonly emailNoteCreator: EmailNoteCreator;
  private readonly emailProvider: EmailProvider;
  private intervalId: null | number = null;
  private isNewMessagesCheckPending = false;
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private scheduledTicksToSkip = 0;
  private status = INITIAL_EMAIL_CHECK_STATUS;
  private readonly statusChangedHandlers = new Set<() => void>();

  public constructor(params: EmailCheckerComponentConstructorParams) {
    super();
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.emailProvider = params.emailProvider;
    this.emailNoteCreator = params.emailNoteCreator;
  }

  /**
   * Checks for new emails on the user's request: every failure the user can act on is shown as a notice.
   */
  public async checkEmails(): Promise<void> {
    await this.showExpectedErrors(() => this.checkEmailsUnguarded());
  }

  /**
   * Gets the state of the last email check and when the next one is due.
   *
   * @returns The status.
   */
  public getStatus(): EmailCheckStatus {
    return this.status;
  }

  public override onload(): void {
    super.onload();
    this.scheduleCheckEmails();
    this.register(this.emailProvider.watchNewMessages(convertAsyncToSync(this.checkEmailsOnNewMessages.bind(this))));
    registerAsyncEvent(
      this,
      this.pluginSettingsComponent.on('saveSettings', (newState, oldState) => {
        if (newState.effectiveValues.emailCheckIntervalInMinutes !== oldState.effectiveValues.emailCheckIntervalInMinutes) {
          this.scheduleCheckEmails();
        }
      })
    );
  }

  /**
   * Calls the handler each time the status changes.
   *
   * @param handler - The handler.
   * @returns A function that stops the calls.
   */
  public onStatusChanged(handler: () => void): () => void {
    this.statusChangedHandlers.add(handler);
    return () => {
      this.statusChangedHandlers.delete(handler);
    };
  }

  public async redownloadEmails(count?: number): Promise<void> {
    await this.showExpectedErrors(async () => {
      const messages = await this.emailProvider.getMessages();
      const toProcess = count ? messages.slice(0, count) : messages;
      for (const message of toProcess) {
        await this.emailNoteCreator.saveEmailAsNote(message);
      }
      this.pluginNoticeComponent.showNotice(`Redownloaded ${String(toProcess.length)} email(s)`);
    });
  }

  /**
   * Runs an action the user started and shows each failure they can act on as a notice: refused credentials, a service
   * with no address to give out, a rate limit, a failing server or a dropped connection. Any other error is rethrown.
   *
   * @param action - The action.
   */
  public async showExpectedErrors(action: () => Promise<void>): Promise<void> {
    try {
      await this.showAuthenticationErrors(action);
    } catch (error) {
      const notice = error instanceof EmailProviderNoAddressError ? error.message : this.getTransientFailure(error)?.notice;
      if (notice === undefined) {
        throw error;
      }
      this.pluginNoticeComponent.showNotice(notice);
    }
  }

  /**
   * Logs in to the configured provider and says whether that worked, importing nothing.
   *
   * Every failure is shown, never thrown: the point of the test is to put the server's answer in front of the user
   * at once, instead of after the next check interval in the console. Modelled on the "Test connection" button of the
   * E-mail Importer (IMAP) plugin (0BSD).
   */
  public async testConnection(): Promise<void> {
    const providerName = this.getProviderName();
    this.pluginNoticeComponent.showNotice(`Testing the connection to the ${providerName} server...`);
    try {
      await this.showExpectedErrors(async () => {
        await this.emailProvider.testConnection();
        this.pluginNoticeComponent.showNotice(
          `Connected to the ${providerName} server as ${this.pluginSettingsComponent.settings.emailAddress}.`
        );
      });
    } catch (error) {
      this.pluginNoticeComponent.showNotice(`The connection test failed: ${describeError(error)}`);
    }
  }

  // Handles a failure the way the timer does, since neither has a user waiting on the answer.
  private async checkEmailsInBackground(): Promise<void> {
    try {
      await this.showAuthenticationErrors(() => this.checkEmailsUnguarded());
    } catch (error) {
      const failure = this.getTransientFailure(error);
      if (failure === null) {
        throw error;
      }
      this.recordScheduledTransientFailure(failure);
      return;
    }

    this.consecutiveScheduledTransientFailures = 0;
  }

  // A push that lands while a check runs is kept for when it ends: that check may have listed the mailbox before the
  // new email arrived, and a second check started beside it could save the same email twice.
  private async checkEmailsOnNewMessages(): Promise<void> {
    if (this.status.isChecking) {
      this.isNewMessagesCheckPending = true;
      return;
    }
    await this.checkEmailsInBackground();
  }

  // A scheduled check that hits a dropped connection, a rate limit or a failing server is not an error: it logs one warning per run of failures, shows
  // no notice, and the next tick tries again. Repeated failures back off, so an offline device is not polled at the
  // full rate. Authentication errors are still shown, and any other error still propagates.
  private async checkEmailsOnSchedule(): Promise<void> {
    const tickAt = Date.now();
    const intervalId = this.intervalId;
    try {
      await this.checkEmailsOnScheduleUnguarded();
    } finally {
      // A settings change during the check rescheduled the timer, and that already set the next check.
      if (this.intervalId === intervalId) {
        this.updateStatus({ nextCheckAt: new Date(tickAt + (this.scheduledTicksToSkip + 1) * this.getCheckIntervalInMilliseconds()) });
      }
    }
  }

  private async checkEmailsOnScheduleUnguarded(): Promise<void> {
    if (this.scheduledTicksToSkip > 0) {
      this.scheduledTicksToSkip--;
      return;
    }
    // The check in flight, started by a push or by the user, already covers this tick.
    if (this.status.isChecking) {
      return;
    }
    await this.checkEmailsInBackground();
  }

  private async checkEmailsUnguarded(): Promise<void> {
    const settings = this.pluginSettingsComponent.settings;
    if (!settings.emailAddress) {
      return;
    }

    this.pluginNoticeComponent.showNotice('Checking emails...');
    this.updateStatus({ isChecking: true });

    let newEmailCount: number;
    try {
      newEmailCount = await this.saveNewEmails();
    } catch (error) {
      this.updateStatus({ isChecking: false, lastCheckAt: new Date(), lastError: this.describeError(error) });
      this.runPendingNewMessagesCheck();
      throw error;
    }

    this.updateStatus({ isChecking: false, lastCheckAt: new Date(), lastError: null, lastNewEmailCount: newEmailCount });
    this.runPendingNewMessagesCheck();

    if (newEmailCount === 0) {
      this.pluginNoticeComponent.showNotice('No new emails');
      return;
    }

    this.pluginNoticeComponent.showNotice(`Saved ${String(newEmailCount)} new email(s)`);
  }

  // The status bar has room for one line, so this names what failed rather than what to do about it.
  private describeError(error: unknown): string {
    if (error instanceof EmailProviderAuthenticationError) {
      return error.message;
    }
    const failure = this.getTransientFailure(error);
    if (failure !== null) {
      return failure.statusText;
    }
    return error instanceof Error ? error.message : 'an unexpected error, see the developer console';
  }

  private getCheckIntervalInMilliseconds(): number {
    const SECONDS_PER_MINUTE = 60;
    const MILLISECONDS_PER_SECOND = 1000;
    const intervalInMinutes = this.pluginSettingsComponent.settings.emailCheckIntervalInMinutes;
    return intervalInMinutes * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND;
  }

  private getProviderName(): string {
    return this.pluginSettingsComponent.settings.emailProviderType === EmailProviderType.Imap ? 'IMAP' : 'Mail.tm';
  }

  // Recognizes a failure that says nothing about the plugin or the mailbox, so trying again later is the whole answer.
  private getTransientFailure(error: unknown): null | TransientFailure {
    const server = `the ${this.getProviderName()} server`;
    if (error instanceof EmailProviderRateLimitError) {
      const { retryAfterInMilliseconds } = error;
      return {
        notice: `The ${this.getProviderName()} server refused the request because it was asked too often (HTTP 429). Try again ${formatRetryAfter(retryAfterInMilliseconds)}.`,
        reason: `was refused by ${server} for asking too often (HTTP 429)`,
        retryAfterInMilliseconds,
        statusText: `${server} refused the request because it was asked too often (HTTP 429)`
      };
    }
    if (error instanceof EmailProviderServerError) {
      const { retryAfterInMilliseconds, status } = error;
      const problem = `${server} failed (HTTP ${String(status)})`;
      return {
        notice: `The ${this.getProviderName()} server failed (HTTP ${String(status)}). Try again ${formatRetryAfter(retryAfterInMilliseconds)}.`,
        reason: `was skipped: ${problem}`,
        retryAfterInMilliseconds,
        statusText: problem
      };
    }
    const code = getTransientNetworkErrorCode(error);
    if (code === null) {
      return null;
    }
    const problem = `could not reach ${server} (${code})`;
    return {
      notice: `Could not reach ${server} (${code}). Check your internet connection and try again.`,
      reason: problem,
      retryAfterInMilliseconds: null,
      statusText: problem
    };
  }

  // Deleting still wins over archiving, and Mail.tm has no folders to archive to.
  private isArchiveMode(): boolean {
    const settings = this.pluginSettingsComponent.settings;
    return settings.emailProviderType === EmailProviderType.Imap && !settings.shouldDeleteSeenEmails && !!settings.imapArchiveMailbox;
  }

  // The skip is the backoff, stretched when the server asked for a longer wait than that (`Retry-After`).
  private recordScheduledTransientFailure(failure: TransientFailure): void {
    this.consecutiveScheduledTransientFailures++;
    const backoffFactor = Math.min(SCHEDULED_BACKOFF_GROWTH_FACTOR ** (this.consecutiveScheduledTransientFailures - 1), MAX_SCHEDULED_BACKOFF_FACTOR);
    const retryAfterFactor = failure.retryAfterInMilliseconds === null
      ? 0
      : Math.ceil(failure.retryAfterInMilliseconds / this.getCheckIntervalInMilliseconds());
    this.scheduledTicksToSkip = Math.max(backoffFactor, retryAfterFactor) - 1;
    if (this.consecutiveScheduledTransientFailures === 1) {
      console.warn(`Email to Vault: the scheduled email check ${failure.reason}. It will keep trying, less often while the failures last.`);
    }
  }

  // Deferred to a task of its own, so the check that just ended finishes reporting before the next one starts.
  private runPendingNewMessagesCheck(): void {
    if (!this.isNewMessagesCheckPending) {
      return;
    }
    this.isNewMessagesCheckPending = false;
    window.setTimeout(convertAsyncToSync(this.checkEmailsOnNewMessages.bind(this)), 0);
  }

  private async saveNewEmails(): Promise<number> {
    const settings = this.pluginSettingsComponent.settings;
    const isArchiveMode = this.isArchiveMode();
    if (isArchiveMode && settings.imapArchiveMailbox === settings.imapMailbox) {
      // Moving a message into the folder it is read from would import it again on every check.
      throw new Error(
        `The "Archive mailbox" setting names the same folder as the "Mailbox" setting ("${settings.imapMailbox}"). Choose another folder, or leave "Archive mailbox" empty.`
      );
    }
    const messages = await this.emailProvider.getMessages();
    const isTimestampMode = !isArchiveMode && !settings.shouldMarkEmailsAsSeen && !settings.shouldDeleteSeenEmails;
    // Every imported message leaves the mailbox in archive mode, so whatever is still there is new, read or not.
    const newMessages = isArchiveMode ? messages : this.selectNewMessages(messages, isTimestampMode);

    for (const message of newMessages) {
      await this.emailNoteCreator.saveEmailAsNote(message);
      if (settings.shouldDeleteSeenEmails) {
        await this.emailProvider.deleteMessage(message.id);
      } else if (isArchiveMode) {
        await this.emailProvider.archiveMessage(message.id);
      } else if (settings.shouldMarkEmailsAsSeen) {
        await this.emailProvider.markMessageAsSeen(message.id);
      }
    }

    if (isTimestampMode) {
      await this.updateLastProcessedTimestamp(messages);
    }

    return newMessages.length;
  }

  private scheduleCheckEmails(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }

    this.consecutiveScheduledTransientFailures = 0;
    this.scheduledTicksToSkip = 0;

    const intervalInMilliseconds = this.getCheckIntervalInMilliseconds();
    if (intervalInMilliseconds === 0) {
      this.updateStatus({ nextCheckAt: null });
      return;
    }
    this.updateStatus({ nextCheckAt: new Date(Date.now() + intervalInMilliseconds) });
    this.intervalId = this.pluginSettingsComponent.registerInterval(
      window.setInterval(convertAsyncToSync(this.checkEmailsOnSchedule.bind(this)), intervalInMilliseconds)
    );
  }

  private selectNewMessages(messages: EmailMessageSummary[], isTimestampMode: boolean): EmailMessageSummary[] {
    const { lastProcessedEmailTimestamp } = this.pluginSettingsComponent.settings;
    return messages.filter(isTimestampMode && lastProcessedEmailTimestamp ? (m): boolean => m.createdAt > lastProcessedEmailTimestamp : (m): boolean => !m.seen);
  }

  // A command's thrown error reaches the console only, so a password the service rejects showed the user nothing after
  // "Checking emails..." (#10). Its message says what to do, so it is shown instead; any other error still propagates.
  private async showAuthenticationErrors(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      if (!(error instanceof EmailProviderAuthenticationError)) {
        throw error;
      }
      this.pluginNoticeComponent.showNotice(error.message);
    }
  }

  private async updateLastProcessedTimestamp(messages: EmailMessageSummary[]): Promise<void> {
    const currentTimestamp = this.pluginSettingsComponent.settings.lastProcessedEmailTimestamp;
    let newTimestamp = currentTimestamp;
    for (const message of messages) {
      if (message.createdAt > newTimestamp) {
        newTimestamp = message.createdAt;
      }
    }

    if (newTimestamp === currentTimestamp) {
      return;
    }

    await this.pluginSettingsComponent.editAndSave((settings) => {
      settings.lastProcessedEmailTimestamp = newTimestamp;
    });
  }

  private updateStatus(changes: Partial<EmailCheckStatus>): void {
    this.status = { ...this.status, ...changes };
    for (const handler of this.statusChangedHandlers) {
      handler();
    }
  }
}

// The error's own message, followed by the server's text when the library kept it apart (imapflow's `Command failed`
// carries the server's words in `responseText`).
function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const { responseText } = error as ErrorWithResponseText;
  const serverText = typeof responseText === 'string' ? responseText.trim() : '';
  return serverText && !error.message.includes(serverText) ? `${error.message} (${serverText})` : error.message;
}

function formatRetryAfter(retryAfterInMilliseconds: null | number): string {
  const MILLISECONDS_PER_SECOND = 1000;
  if (retryAfterInMilliseconds === null || retryAfterInMilliseconds <= 0) {
    return 'in a moment';
  }
  const seconds = Math.ceil(retryAfterInMilliseconds / MILLISECONDS_PER_SECOND);
  return `in ${String(seconds)} second${seconds === 1 ? '' : 's'}`;
}
