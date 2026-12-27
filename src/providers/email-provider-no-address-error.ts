/**
 * The mail service works, but it has no address to give out right now, so no mailbox can be created on it.
 *
 * Its message is written for the user and says what to do, so it is shown as a notice rather than left in the console.
 */
export class EmailProviderNoAddressError extends Error {
  public override name = 'EmailProviderNoAddressError';
}
