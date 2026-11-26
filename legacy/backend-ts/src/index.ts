// The functions Firebase deploys. Every one names the region, an instance limit and its memory
// (constitution article 24): a loop or an attack hits the limit, not the bill.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { defineSecret, defineString } from 'firebase-functions/params';
import type { Express } from 'express';
import { createApp } from './api';
import { cloudBilling, guardBilling, type BudgetMessage } from './billing_guard';
import { C } from './core/model';
import type { Deps, EmailSender, IdentityVerifier } from './core/ports';
import { FirestoreStore } from './db/firestore_store';
import { DevOutbox } from './gateways/email/dev_outbox';
import { NoRelay, SmtpEmailSender } from './gateways/email/smtp';
import { DevIdentity } from './gateways/identity/dev';
import { FirebaseIdentity, microsoftTenantOf } from './gateways/identity/firebase';
import { processMergeRequest } from './intake/process';
import { BALTO_VERSION } from './version';
import { runWorker } from './worker';

export const REGION = 'europe-west1';
export const LIMITS = {
  api: { region: REGION, maxInstances: 2, memory: '256MiB' },
  onObservation: { region: REGION, maxInstances: 2, memory: '256MiB' },
  worker: { region: REGION, maxInstances: 1, memory: '256MiB' },
  billingGuard: { region: REGION, maxInstances: 1, memory: '256MiB' },
} as const;

const HASH_PEPPER = defineSecret('HASH_PEPPER');
const MAIL_PASSWORD = defineSecret('MAIL_PASSWORD');
const MAIL_HOST = defineString('MAIL_HOST', { default: '' });
const MAIL_PORT = defineString('MAIL_PORT', { default: '587' });
const MAIL_USER = defineString('MAIL_USER', { default: '' });
const MAIL_SENDER = defineString('MAIL_SENDER', { default: '' });
// The web app's key for Firebase Authentication. It is public by design: it names the project and grants nothing.
const BALTO_WEB_API_KEY = defineString('BALTO_WEB_API_KEY', { default: '' });
// The company's Microsoft Entra tenant (its ID or domain). Empty: no "Continue with Microsoft" (UC-02 A7).
const BALTO_MICROSOFT_TENANT = defineString('BALTO_MICROSOFT_TENANT', { default: '' });
const BASE_URL = defineString('BALTO_BASE_URL', { default: 'https://balto-review.web.app' });

const inEmulator = process.env.FUNCTIONS_EMULATOR === 'true';
let deps: Deps | undefined;

function email(): EmailSender {
  if (inEmulator) return new DevOutbox(join(tmpdir(), 'balto-emulator-outbox.json'));
  if (MAIL_HOST.value() === '') return new NoRelay(); // open decision 12: no relay yet
  return new SmtpEmailSender({ host: MAIL_HOST.value(), port: Number(MAIL_PORT.value()), user: MAIL_USER.value(), password: MAIL_PASSWORD.value(), sender: MAIL_SENDER.value() });
}

function identity(): IdentityVerifier {
  if (inEmulator) return new DevIdentity(() => new Date());
  const projectId = process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT ?? '';
  return new FirebaseIdentity({ apiKey: BALTO_WEB_API_KEY.value(), authDomain: `${projectId}.firebaseapp.com`, projectId }, microsoftTenantOf(BALTO_MICROSOFT_TENANT.value()));
}

function getDeps(): Deps {
  if (!deps) {
    initializeApp();
    deps = {
      store: new FirestoreStore(getFirestore()),
      email: email(),
      identity: identity(),
      now: () => new Date(),
      config: {
        baseUrl: inEmulator ? (process.env.BALTO_BASE_URL ?? 'http://127.0.0.1:5005') : BASE_URL.value(),
        pepper: inEmulator ? 'emulator-pepper-not-a-secret' : HASH_PEPPER.value(),
        version: BALTO_VERSION,
        devMode: inEmulator,
        processInline: false, // onObservation does it
        networkLimits: !inEmulator,
      },
    };
  }
  return deps;
}

let app: Express | undefined;

export const api = onRequest({ ...LIMITS.api, secrets: [HASH_PEPPER, MAIL_PASSWORD] }, (req, res) => {
  if (inEmulator && req.method === 'POST' && req.path === '/api/dev/worker') {
    // One run of the worker for end-to-end tests: the emulator has no scheduler to start it.
    // Outside the emulator this path falls through to the API, which answers 404.
    runWorker(getDeps()).then(
      (done) => res.json(done),
      (error: unknown) => {
        console.error('worker', error instanceof Error ? error.stack : String(error));
        res.status(500).json({ error: 'internal', message: 'The worker failed.' });
      },
    );
    return;
  }
  app ??= createApp(getDeps());
  app(req, res);
});

/** Each stored observation is processed once it is written (C2, "An observation becomes a notification"). */
export const onObservation = onDocumentCreated({ ...LIMITS.onObservation, document: `${C.rawEvents}/{eventId}`, secrets: [HASH_PEPPER] }, async (event) => {
  const mergeRequestId = event.data?.get('mergeRequestId') as string | undefined;
  if (mergeRequestId) await processMergeRequest(getDeps(), mergeRequestId);
});

/** The one scheduled job (C2): every minute, what is due. With nothing due it costs one read. */
export const worker = onSchedule({ ...LIMITS.worker, schedule: 'every 1 minutes', timeZone: 'Europe/Zurich', secrets: [HASH_PEPPER] }, async () => {
  await runWorker(getDeps());
});

/** Switches the project's billing off when the budget alert says a cost has passed the budget. */
export const billingGuard = onMessagePublished({ ...LIMITS.billingGuard, topic: 'billing-alerts' }, async (event) => {
  const projectId = process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT ?? '';
  const outcome = await guardBilling(event.data.message.json as BudgetMessage, projectId, cloudBilling());
  console.log(`billingGuard: ${outcome}`);
});
