# Meta Platforms India · Dummy Client Portal (SimplyConsent SDK Demo)

A lightweight external client web portal built for **Meta Platforms India** to demonstrate **SimplyConsent** working end-to-end with a real Sign Up page, unregistered visitor consent capture, per-app consent scoping, and server-side attestation & verification.

## Features Demonstrated
1. **Sign Up Page with Integrated SimplyConsent SDK (`consent-widget.js`)**:
   - Captures DPDP Act 2023 consent (including Sec 9 Age Gate / Guardian Consent if under 18) directly tied to the registering user's email (`principal_id`).
   - Attests the user's verified email, phone, and name server-side via `POST /api/consent/principal-contacts` (`X-API-Key`).
   - Updates cookie consent identity via `window.SgrcCookieBanner.setIdentity(...)`.
2. **Unregistered (Anonymous) Client Consent (`principal_<uuid>`)**:
   - First-time / non-logged-in visitors immediately see the SimplyConsent Cookie Banner (`sgrc-cookie-banner.js`) and can record DPDP privacy notice consent (`consent-widget.js`) without signing up.
   - Separate storage buckets isolate guest visitor tokens from registered user tokens so you can demo both back-to-back in one browser.
3. **Multi-App & Multi-Policy Switching**:
   - Switch live between **Facebook Web** (`meta-core-privacy`), **Instagram Mobile** (`meta-core-privacy`, `instagram-creator-tools`), and **WhatsApp Messenger** (`meta-core-privacy`, `whatsapp-cloud-backup`).
4. **Live Verification (`verifyConsent`)**:
   - Verify active purpose permissions from both the **Browser SDK** (`TsiDpdpConsent.verifyConsent`) and **Server API** (`POST /api/consent/verify` with `X-API-Key`).

## Setup & Running
1. Start **SimplyConsent Backend** (`http://localhost:5000`) and **SimplyConsent Frontend** (`http://localhost:3000`).
2. Ensure Meta Platforms India demo data is seeded:
   ```bash
   cd ../SimplyConsent/Backend
   node scripts/seed_meta_demo.js
   ```
   Copy `META_COMPANY_ID` and `META_API_KEY` printed at the end into `.env` (copy `.env.example` to `.env` if needed).
3. Install dependencies and start the Dummy Client Portal (`http://localhost:4000`):
   ```bash
   npm install
   npm start
   ```
