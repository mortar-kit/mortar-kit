// What brick actions get from the server (ActionContext): a mailer and the
// default inbox. Server only: src/server/mortar.ts imports it.
//
// Environment:
// - CONTACT_TO: where contact forms send messages when the brick doesn't
//   name an address. Development falls back to admin@example.com.
// - RESEND_API_KEY / MORTAR_EMAIL_FROM: send through Resend (the same
//   settings as sign-in emails). Without them, development prints each
//   message to the server console.
import { consoleMailer, resendMailer, type Mailer } from '@mortar-kit/auth';
import type { ActionContext } from '@mortar-kit/core';

declare module '@mortar-kit/core' {
  interface ActionContext {
    /** Sends email; undefined when none is configured. */
    mailer?: Mailer;
    /** The site's inbox (CONTACT_TO). */
    inbox?: string;
  }
}

const dev = import.meta.env.DEV;
const env = process.env;

const mailer: Mailer | undefined =
  env.RESEND_API_KEY && env.MORTAR_EMAIL_FROM ? resendMailer({ apiKey: env.RESEND_API_KEY, from: env.MORTAR_EMAIL_FROM }) : dev ? consoleMailer() : undefined;

const inbox = env.CONTACT_TO || (dev ? 'admin@example.com' : undefined);

if (!mailer) console.warn('Forms: no mailer. Set RESEND_API_KEY and MORTAR_EMAIL_FROM to send messages.');

/** What every brick action gets. */
export const actionContext: ActionContext = { mailer, inbox };
