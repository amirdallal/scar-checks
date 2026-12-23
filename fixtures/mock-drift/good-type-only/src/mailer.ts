export abstract class Mailer {
  abstract send(to: string): Promise<void>;
}

export function createMailer(): Mailer {
  throw new Error('not wired in the sample');
}
