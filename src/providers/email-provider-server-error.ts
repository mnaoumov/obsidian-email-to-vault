interface EmailProviderServerErrorConstructorParams {
  readonly cause?: Error;
  readonly message: string;
  readonly retryAfterInMilliseconds: null | number;
  readonly status: number;
}

/**
 * The mail service answered that it failed itself (HTTP 5xx), such as a `504 Gateway Timeout`.
 *
 * It says nothing about the plugin or the mailbox: a scheduled check that hits it is skipped and backed off, and a
 * command the user ran says to try again later, instead of either one reporting an unhandled error.
 */
export class EmailProviderServerError extends Error {
  public override name = 'EmailProviderServerError';

  /**
   * How long the service asked to wait before the next request, or `null` when it did not say.
   */
  public readonly retryAfterInMilliseconds: null | number;

  /**
   * The HTTP status.
   */
  public readonly status: number;

  public constructor(params: EmailProviderServerErrorConstructorParams) {
    super(params.message, { cause: params.cause });
    this.retryAfterInMilliseconds = params.retryAfterInMilliseconds;
    this.status = params.status;
  }
}
