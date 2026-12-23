// Near miss: Mailer is imported like a value but only used as a type, so the compiler drops it.
import { createMailer, Mailer } from './mailer';

let cached: Mailer | undefined;

function mailer(): Mailer {
  cached ??= createMailer();
  return cached;
}

export async function checkout(email: string): Promise<void> {
  await mailer().send(email);
}
