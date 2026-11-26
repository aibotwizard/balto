# Deployment: Balto on Firebase, at no cost

**Status:** draft for team review · 22 November 2026

Balto runs in its own Firebase project: Hosting for the web app, Cloud Functions for the backend, Firestore for the data. It must cost nothing ([constitution article 24](../constitution.md)). This brief is the procedure. What the hosting means for the design is in [C2 deployment](../architecture/c2-containers.md#deployment).

State on 25 November 2026: the web app, the Firestore rules and indexes, and the backend are published. All four functions run: `api`, `onObservation`, `worker` and `billingGuard` (last deployed with `deploy/deploy.sh` on 25 November 2026). `https://balto-review.web.app` shows the sign-in screen.

**Sign-in changed on 25 November 2026:** people sign in through Firebase Authentication, with Google or a sign-in link that Firebase emails. Balto sends no sign-in codes and needs no mail relay to sign in. The new sign-in is deployed (version `20261125-183740`), and Firebase accepts Google sign-in for the project. **Not yet tried by a person on the live site:** Google's window and the emailed link.

## Project and address

| Thing | Value |
|---|---|
| Firebase project | `balto-64c06` (display name "balto"), selected by `.firebaserc` |
| Plan | Blaze, held to zero cost |
| Region | `europe-west1` (Belgium), for Firestore and every function. Firestore's location cannot be changed. |
| **Balto's address** | **`https://balto-review.web.app`** |
| Hosting site | `balto-review`, named in `firebase.json` under `hosting.site` |
| API | `https://balto-review.web.app/api/`, rewritten by Hosting to the `api` function |
| Console | <https://console.firebase.google.com/project/balto-64c06/overview> |

The address is used in invite links and in the extension's permissions, so changing it later affects every installed extension.

Two other Hosting sites exist in the project and serve nothing: `balto-64c06` (the project's default site, which cannot be deleted) and `mrreview` (created while choosing the name). Never deploy to them. Site names on `web.app` are shared by all Firebase users; a custom domain can be connected to the `balto-review` site later at no charge.

## How to publish

Run every command from the repository root, logged in with `firebase login` as an account that has access to `balto-64c06`. `firebase login:list` shows who is logged in.

| To publish | Command | Works today |
|---|---|---|
| Firestore rules and indexes | `firebase deploy --only firestore` | Yes |
| Everything, with checks | `deploy/deploy.sh`, see [Every deploy](#every-deploy-deploydeploysh) | Yes, once the budget and the secrets are set |
| One part, with checks | `deploy/deploy.sh --only hosting`, `--only functions` or `--only firestore` | Yes |
| The web app, to a temporary address | `deploy/deploy.sh --preview <name>` | Yes |
| Without the verification loop | `npm run deploy:fast`, with the same options after `--`: `npm run deploy:fast -- --only hosting`. It builds, publishes and runs the smoke test on the live address, in a minute or two. Only for a version whose checks have already passed | Yes |

- **Before the first functions deploy,** have the budget in place (step 2). **Straight after it,** set the image clean-up policy (step 4); the command fails earlier because that deploy creates the repository it applies to.
- **Check the result:** open `https://balto-review.web.app`, and once the backend exists, `https://balto-review.web.app/api/health`.
- **Roll back the web app:** in the console under **Hosting → Release history → Roll back**. Roll back the backend by deploying the previous commit.
- **A preview that does not touch the live site:** `firebase hosting:channel:deploy <name>` publishes the built web app to a temporary address.

## Setup state

| Step | State |
|---|---|
| 1. Project and plan | Done. Blaze since 22 November 2026. |
| 2. Budget and cut-off | Budget created by the owner (24 November 2026). `billingGuard` is deployed. **Open:** the role of step 2.4 for its service account, and the test of step 2.5 in a scratch project. |
| 3. Firestore | Done: `(default)`, Standard edition, delete protection on, point-in-time recovery off. |
| 4. Repository configuration | `firebase.json`, `.firebaserc`, `firestore.rules` and `firestore.indexes.json` are written; the rules, the indexes and the web app are deployed (23 November 2026). The index on `auditEntries` (team, time), added for the count of urgent marks, was deployed on 24 November 2026. The index on `reminders` (status, send time), for the reminder queue, was deployed on 25 November 2026. The image clean-up policy keeps images for one day (set at the first functions deploy, 24 November 2026). |
| 5. Secrets | `HASH_PEPPER` and `MAIL_PASSWORD` set (24 November 2026). `HASH_PEPPER` must never change: every stored hash depends on it. `MAIL_PASSWORD` holds a placeholder until the relay is chosen (step 6). |
| 6. Mail | **Open**, decision 12. Needed for invitations by email, for the result of a request to join, and for the sign-in code (step 7b); sign-in by Google, Microsoft or the link does not use it. `backend/.env` names `smtp.ionos.com` and `no-reply@pok.app`, but that mailbox and its password are not confirmed, so these two mails are not delivered yet. |
| 7. Sign-in (Firebase Authentication) | The web app "Balto web" is registered and its public key is in `backend/.env` (25 November 2026). Authentication is switched on and Google is enabled (checked 25 November 2026). **To confirm by a first sign-in:** the email link and the authorised domain `balto-review.web.app` (step 7 below). |

## Why Blaze and not Spark

The Spark plan cannot deploy server code: Cloud Functions, scheduled functions and Secret Manager need the Blaze plan. Blaze includes the same free quotas as Spark and more, and bills only what goes beyond them. It has no hard cap of its own, so Balto builds one: a budget alert and a function that switches billing off.

## Hard constraints

1. **Zero cost.** Use only the products in the table below, within their free quotas. Never set a minimum instance, never open a long-lived stream, never turn on point-in-time recovery or managed backups.
2. **Every function sets `maxInstances`** and 256 MB of memory unless an MR justifies more.
3. **One scheduled job** (`worker`, every minute). The free quota is three per billing account.
4. **Only the backend touches Firestore.** `firestore.rules` denies every client read and write.
5. **Secrets only in Secret Manager**, at most six active versions in all.
6. **Firestore Standard edition, the `(default)` database.** The free quota applies to it.
7. **One region for everything.** Functions, Firestore and the Hosting rewrite name the same region. Firestore's location cannot be changed later.

| Product | Free quota | Balto's use |
|---|---|---|
| Hosting | 10 GB stored, 360 MB a day transferred | The web app's files, and the archive of the extension under `/downloads/` (UC-23 A6): well under 100 KB, served with `Cache-Control: no-cache` so that a member never gets an old one |
| Cloud Functions | 2 million calls, 400,000 GB-seconds, 200,000 CPU-seconds a month | `api`, `onObservation`, `worker`, `billingGuard` |
| Cloud Scheduler | 3 jobs per billing account | 1 |
| Firestore | 1 GiB stored; 50,000 reads, 20,000 writes, 20,000 deletes a day | All data |
| Secret Manager | 6 active versions, 10,000 accesses a month | Push key pair, mail, chat, pepper |
| Artifact Registry | 0.5 GB | Function images, cleaned after 1 day |
| Cloud Build | 2,500 build-minutes a month | One build per deploy |
| Pub/Sub | 10 GB a month | The budget alert topic |

The quotas are Google's and change; check [Firebase pricing](https://firebase.google.com/pricing) when an MR adds use.

## Tools

- Node.js 22 and npm.
- The Firebase CLI: `npm install -g firebase-tools@latest` (15.37.0 is installed on Teo's Mac).
- Java 21 or later for the Firebase emulators, used by the tests. `firebase-tools` 15 refuses older versions.
- **After the first functions deploy the site may show "Something went wrong" for up to ten minutes.** Hosting's CDN keeps Google's 404 page for `/api/**` from before the functions existed (`max-age=600`, `x-cache: HIT`). A new Hosting release clears it: `firebase deploy --only hosting`. The same first deploy may also fail for `onObservation` and `billingGuard` while Eventarc's permissions spread; deploying them again a few minutes later works.
- A deploy runs the whole verification loop, about ten minutes. Keep the machine awake (`caffeinate -i deploy/deploy.sh`): a laptop that sleeps makes the tests time out. While `npm run dev` holds port 5005, run `BALTO_E2E_PORT=5016 deploy/deploy.sh`.
- `backend/.secret.local` holds placeholder values of the secrets for the Functions emulator, so that it does not ask Secret Manager at every start. They are not secrets and are never deployed.

## One-time setup

This is the record of how the project was set up, for rebuilding it or setting up a second one. The values are those of [Project and address](#project-and-address).

### 1. Project and plan

```sh
firebase login
firebase projects:create balto-64c06 --display-name "balto"
firebase hosting:sites:create balto-review
```

In the Firebase console, upgrade the project to Blaze and link the billing account named in decision 27.

### 2. The budget and the cut-off

1. In the Google Cloud console, under **Billing → Budgets & alerts**, create a budget for the project of **1 US dollar**, with alerts at 50 % and 100 %, email to the billing owner.
2. In the same budget, connect a Pub/Sub topic named `billing-alerts`.
3. `billingGuard` (`backend/src/billing_guard.ts`) listens to that topic. When the cost passes the budget, it removes the project's billing account through the Cloud Billing API (`PUT projects/balto-64c06/billingInfo` with an empty `billingAccountName`), which stops the functions. It follows Google's guide [Disable billing usage with notifications](https://cloud.google.com/billing/docs/how-to/disable-billing-with-notifications).
4. **The role.** `billingGuard` sets no service account of its own, so it runs as the project's default compute service account, `413213307436-compute@developer.gserviceaccount.com`. After the first functions deploy, give that account the role **Project Billing Manager** (`roles/billing.projectManager`) on the project: Google Cloud console, **IAM & Admin → IAM → Grant access**, or

   ```sh
   gcloud projects add-iam-policy-binding balto-64c06 \
     --member serviceAccount:413213307436-compute@developer.gserviceaccount.com \
     --role roles/billing.projectManager
   ```

   Without the role the function logs a 403 and billing stays on: the budget's email is then the only alarm.
5. **The test, once, in a scratch project.** Never in `balto-64c06`: a successful test switches its billing off, and the functions stop until billing is linked again.
   1. Create a scratch Firebase project on Blaze, linked to the same billing account, and deploy only `billingGuard` there (`firebase deploy --only functions:billingGuard --project <scratch>`).
   2. Give its default compute service account the role of step 4.
   3. Publish a message above the budget: `gcloud pubsub topics publish billing-alerts --project <scratch> --message '{"costAmount": 2.0, "budgetAmount": 1.0}'`, or the same JSON from the console under **Pub/Sub → Topics → billing-alerts → Messages → Publish message**.
   4. Within a minute the function's log shows `billingGuard: cut_off`, and **Billing** shows the scratch project as unlinked. Publish `{"costAmount": 0.5, "budgetAmount": 1.0}` once as well: the log shows `within_budget` and nothing changes.
   5. Delete the scratch project.
   6. Record the date of the test in [Setup state](#setup-state).

### 3. Firestore

```sh
firebase firestore:databases:create "(default)" --location europe-west1 --edition standard --point-in-time-recovery DISABLED --delete-protection ENABLED
```

### 4. Repository configuration

```sh
firebase init hosting functions firestore emulators
firebase functions:artifacts:setpolicy --location europe-west1 --days 1 --force
```

`firebase.json` must hold, besides what `init` writes:

```json
{
  "hosting": {
    "site": "balto-review",
    "public": "app/dist",
    "rewrites": [
      { "source": "/api/**", "function": { "functionId": "api", "region": "europe-west1" } },
      { "source": "**", "destination": "/index.html" }
    ]
  },
  "functions": [{ "source": "backend", "runtime": "nodejs22" }],
  "firestore": { "rules": "firestore.rules", "indexes": "firestore.indexes.json" }
}
```

`firestore.rules`:

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

Each function sets its options in code, for example `{ region: "europe-west1", maxInstances: 2, memory: "256MiB" }`. `worker` uses `onSchedule("every 1 minutes", ...)` with `maxInstances: 1`. A run with nothing due reads one query result: about 1,440 reads a day out of 50,000.

### 5. Secrets

```sh
firebase functions:secrets:set WEB_PUSH_PRIVATE_KEY
firebase functions:secrets:set MAIL_PASSWORD
firebase functions:secrets:set CHAT_TOKEN
firebase functions:secrets:set HASH_PEPPER
```

The public half of the Web Push key pair, the web app's key for Firebase Authentication, the mail relay's host, port and user, and the region are plain configuration in `backend/.env`. Never put a secret there.

### 6. Mail

Mail carries invitations, the result of a request to join, and the sign-in code a person asks for (step 7b); sign-in by Google, Microsoft or the link does not use it (step 7). Google Cloud blocks outgoing port 25. The company's relay must accept authenticated submission on port 587 or 465, from changing addresses (open decision 12).

### 7. Sign-in: Firebase Authentication

**Added on 26 November 2026, both still to set up on the live site:** "Continue with Microsoft" (step 7a) and the sign-in code (step 7b). Until then the live site offers what it offered before: Google and the link.

People sign in with Google or with a sign-in link that Firebase emails from its own address. Both are free on this plan (25,000 sign-in links a day). Never switch on phone sign-in: SMS costs money. Do not upgrade to "Identity Platform": it is not needed.

Once, in the [Firebase console](https://console.firebase.google.com/project/balto-64c06/authentication), under Authentication:

1. Choose "Get started".
2. Sign-in method, Google: enable, pick a support email, save.
3. Sign-in method, Email/Password: enable, and also enable "Email link (passwordless sign-in)", save. Balto never offers a password: it accepts only an address that Firebase has verified, which a password account is not.
4. Settings, Authorised domains: add `balto-review.web.app`. Without it the sign-in link and Google's window are refused.
5. Optional, Templates: set the sender name of the sign-in email to "Balto".

#### 7a. Continue with Microsoft (UC-02 A7)

Free on this plan, and it needs no Identity Platform upgrade. It is for a company whose addresses are Microsoft 365 accounts.

1. In the company's [Microsoft Entra admin centre](https://entra.microsoft.com), under App registrations, choose "New registration". Name it "Balto". **Supported account types: "Accounts in this organizational directory only" (single tenant).** Redirect URI, type Web: `https://balto-64c06.firebaseapp.com/__/auth/handler`.
2. Note the "Application (client) ID" and the "Directory (tenant) ID". Under Certificates & secrets, create a client secret and note its value and its expiry: sign-in with Microsoft stops when it expires.
3. If the company requires it, an admin grants consent for the sign-in permissions (`openid`, `email`, `profile`, `User.Read`).
4. In the Firebase console, Authentication, Sign-in method: add Microsoft, with the client ID and the client secret. The secret is kept by Firebase, not by Balto.
5. In `backend/.env`, set `BALTO_MICROSOFT_TENANT` to the tenant ID, then deploy the functions. Left empty, the button is not shown and a Microsoft proof is refused.

**Never change the registration to multi-tenant, and never set the tenant to `common`, `organizations` or `consumers`** (the backend refuses to start with those). Firebase does not mark a Microsoft work address as verified, and the backend cannot see the tenant in Firebase's proof: Balto trusts the address only because Microsoft signs in nobody from outside this one directory. With a multi-tenant registration, an admin of any other directory could sign in as any address.

One company's directory per installation: only its addresses can use the button. Others use Google, the link or the code.

#### 7b. The sign-in code (UC-02 A8)

Balto mails the code itself, through the mail relay of step 6, so it is offered only when `MAIL_HOST` is set, and it arrives only when the mailbox and its password are right (open decision 12, still not confirmed). The company's mail filter must let the relay's sender through: ask for `MAIL_SENDER` to be allowed if the code does not arrive. The codes live in the Firestore collection `signInCodes`, as hashes; a code costs two document writes and one read, well inside the free quota.

The web app's settings for Firebase come from the backend (`GET /api/app/auth/options`), which reads `BALTO_WEB_API_KEY` from `backend/.env`. That key is public by design: it names the project and grants nothing. To read it again: `firebase apps:sdkconfig WEB`.

Check after a deploy: open `https://balto-review.web.app/create-team`, choose "Continue with Google", and name a team.

## Every deploy: `deploy/deploy.sh`

The script stops at the first failure. `deploy/deploy.sh --help` lists its options.

Before a functions deploy it asks whether the budget exists (step 2) and checks that the secrets `HASH_PEPPER` and `MAIL_PASSWORD` are set (step 5). With no mail relay yet, `MAIL_PASSWORD` can hold any value: Balto then deploys and people sign in, but invitations by email and the result of a request to join are not delivered (open decision 12).

1. Typecheck, lint and tests, including the use-case tests against the Firestore emulator (`firebase emulators:exec`).
2. Build the web app into `app/dist`, then the extension, whose build writes `app/dist/downloads/balto-extension.zip` and `extension.json` (its version and size). The script stops when the archive is missing. The smoke test after a deploy downloads it from the live address.
3. `firebase deploy --only hosting,functions,firestore`. Cloud Build builds the functions from source.
4. Poll `https://balto-review.web.app/api/health` until it answers with the new version, for at most two minutes.
5. Print the address and the deployed version.

A deploy causes no downtime. A failed deploy leaves the previous version serving. To roll back, deploy the previous commit, or use **Hosting → Release history → Roll back** for the web app.

## After the first deploy

- Watch **Usage and billing** in the Firebase console for the first two weeks: Firestore reads and writes a day, and function calls. Record the figures in the plan.
- Confirm the bill for the month is 0.
- **Check the client address the limits of UC-02 E9 count.** `backend/src/auth/throttle.ts` takes it from `Fastly-Client-IP`, which Hosting's CDN is expected to set, else from the last entry of `X-Forwarded-For`. Neither header is documented by Firebase for Hosting rewrites, so confirm once on the deployed site: from two different networks (for example home Wi-Fi and a phone's mobile data), ask for 11 sign-in codes for 11 different addresses within an hour. The 11th from the first network must be refused with "Too many tries", and the first from the second network must go through. If every network is refused together, the header is missing or carries the CDN's own address: fix `networkOf` before relying on the limits. The function's own address (`*.run.app`, `cloudfunctions.net`) does not pass through Hosting, so a caller there can set `Fastly-Client-IP` itself; the limits per address and per day (UC-02 E3, E8) are stored in Firestore and hold regardless.
