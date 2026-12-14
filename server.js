require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const SIMPLYCONSENT_API_URL = (process.env.SIMPLYCONSENT_API_URL || 'http://localhost:5000').replace(/\/+$/, '');
const SIMPLYCONSENT_FRONTEND_URL = (process.env.SIMPLYCONSENT_FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
const META_COMPANY_ID = (process.env.META_COMPANY_ID || '').trim();
const META_COMPANY_NAME = (process.env.META_COMPANY_NAME || 'Meta Platforms India').trim();
const META_API_KEY = (process.env.META_API_KEY || '').trim();

const APPS = [
  {
    key: (process.env.META_FB_APP_KEY || 'app_a1b2c3d4e5f607182930').trim(),
    name: 'Facebook Web',
    platform: 'WEBSITE',
    defaultPolicyId: 'meta-core-privacy',
    policies: ['meta-core-privacy'],
  },
  {
    key: (process.env.META_IG_APP_KEY || 'app_b2c3d4e5f607182930a1').trim(),
    name: 'Instagram Mobile',
    platform: 'ANDROID',
    defaultPolicyId: 'meta-core-privacy',
    policies: ['meta-core-privacy', 'instagram-creator-tools'],
  },
  {
    key: (process.env.META_WA_APP_KEY || 'app_c3d4e5f607182930a1b2').trim(),
    name: 'WhatsApp Messenger',
    platform: 'IOS',
    defaultPolicyId: 'meta-core-privacy',
    policies: ['meta-core-privacy', 'whatsapp-cloud-backup'],
  },
];

const POLICY_PURPOSES = {
  'meta-core-privacy': [
    { id: 'p_account_auth', name: 'Account & Security', mandatory: true },
    { id: 'p_cross_app_personalization', name: 'Cross-App Personalization & Ads', mandatory: false },
    { id: 'p_product_analytics', name: 'Product Reliability & Analytics', mandatory: false },
  ],
  'instagram-creator-tools': [
    { id: 'p_creator_monetization', name: 'Creator Payouts & Tax Verification', mandatory: false },
    { id: 'p_ar_effects', name: 'Camera & AR Effects Processing', mandatory: false },
  ],
  'whatsapp-cloud-backup': [
    { id: 'p_encrypted_backup', name: 'Encrypted Cloud Backup', mandatory: false },
  ],
};

const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, key] = String(stored || '').split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(key, 'hex');
  return derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
}

function normalizePhone(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10 && !trimmed.startsWith('+')) return `+91${digits}`;
  if (digits.length >= 7) return `+${digits}`;
  return null;
}

function ensureUsersFile() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) {
    const seeded = [
      {
        id: 'usr_seed_aarav',
        name: 'Aarav Sharma',
        email: 'aarav.sharma@example.in',
        phone: '+919876543210',
        passwordHash: hashPassword('MetaDemo@123'),
        preferredAppKey: APPS[0].key,
        attested: true,
        seededDemo: true,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'usr_seed_priya',
        name: 'Priya Nair',
        email: 'priya.nair@example.com',
        phone: '+919811223344',
        passwordHash: hashPassword('MetaDemo@123'),
        preferredAppKey: APPS[1].key,
        attested: true,
        seededDemo: true,
        createdAt: new Date().toISOString(),
      },
    ];
    fs.writeFileSync(USERS_FILE, JSON.stringify(seeded, null, 2), 'utf8');
  }
}

function readUsers() {
  ensureUsersFile();
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writeUsers(users) {
  ensureUsersFile();
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

function sanitizeUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    preferredAppKey: u.preferredAppKey,
    attested: Boolean(u.attested),
    seededDemo: Boolean(u.seededDemo),
    createdAt: u.createdAt,
  };
}

async function attestContactsWithSimplyConsent({ companyId, principalId, email, phone, name }) {
  if (!META_API_KEY || !companyId) {
    return { attested: false, reason: 'META_API_KEY or META_COMPANY_ID not configured.' };
  }
  try {
    const res = await fetch(`${SIMPLYCONSENT_API_URL}/api/consent/principal-contacts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': META_API_KEY,
      },
      body: JSON.stringify({
        company_id: companyId,
        principal_id: principalId,
        email,
        phone,
        name,
        is_verified: true,
        isVerified: true,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { attested: false, reason: data.message || `HTTP ${res.status}` };
    }
    return { attested: true, data: data.data || null };
  } catch (err) {
    return { attested: false, reason: err.message };
  }
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/portal/config', (req, res) => {
  res.json({
    status: 'success',
    data: {
      simplyConsentApiUrl: SIMPLYCONSENT_API_URL,
      simplyConsentFrontendUrl: SIMPLYCONSENT_FRONTEND_URL,
      companyId: META_COMPANY_ID,
      companyName: META_COMPANY_NAME,
      defaultPolicyId: process.env.DEFAULT_POLICY_ID || 'meta-core-privacy',
      serverApiKeyConfigured: Boolean(META_API_KEY),
      apps: APPS,
      policyPurposes: POLICY_PURPOSES,
    },
  });
});

app.get('/api/portal/health', async (req, res) => {
  try {
    const response = await fetch(`${SIMPLYCONSENT_API_URL}/health`);
    const body = await response.json().catch(() => ({}));
    return res.json({
      portal: 'up',
      simplyConsentBackend: response.ok ? 'up' : 'degraded',
      simplyConsentDetails: body,
    });
  } catch (err) {
    return res.json({
      portal: 'up',
      simplyConsentBackend: 'down',
      error: err.message,
    });
  }
});

app.get('/api/portal/users', (req, res) => {
  const users = readUsers().map(sanitizeUser);
  res.json({ status: 'success', data: users });
});

app.post('/api/portal/signup', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = normalizePhone(req.body?.phone);
  const password = String(req.body?.password || '');
  const preferredAppKey = String(req.body?.preferredAppKey || APPS[0].key).trim();
  const companyId = String(req.body?.companyId || META_COMPANY_ID).trim();
  const guestPrincipalId = String(req.body?.guestPrincipalId || '').trim();

  if (!name || !email || !email.includes('@')) {
    return res.status(400).json({ status: 'error', message: 'Valid full name and email address are required.' });
  }
  if (!password || password.length < 6) {
    return res.status(400).json({ status: 'error', message: 'Password must be at least 6 characters.' });
  }

  const users = readUsers();
  if (users.some((u) => u.email === email)) {
    return res.status(409).json({ status: 'error', message: 'An account with this email already exists. Use Sign In instead.' });
  }

  const attestation = await attestContactsWithSimplyConsent({
    companyId,
    principalId: guestPrincipalId || email,
    email,
    phone,
    name,
  });

  const user = {
    id: `usr_${crypto.randomBytes(8).toString('hex')}`,
    name,
    email,
    phone,
    passwordHash: hashPassword(password),
    preferredAppKey,
    attested: attestation.attested,
    seededDemo: false,
    createdAt: new Date().toISOString(),
  };

  users.unshift(user);
  writeUsers(users);

  return res.status(201).json({
    status: 'success',
    message: 'Account created for Meta Platforms India.',
    data: {
      user: sanitizeUser(user),
      attestation,
    },
  });
});

app.post('/api/portal/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const companyId = String(req.body?.companyId || META_COMPANY_ID).trim();
  const guestPrincipalId = String(req.body?.guestPrincipalId || '').trim();
  if (!email || !password) {
    return res.status(400).json({ status: 'error', message: 'Email and password are required.' });
  }
  const users = readUsers();
  const user = users.find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ status: 'error', message: 'Invalid email or password.' });
  }

  let attestation = null;
  if (guestPrincipalId && guestPrincipalId !== user.email) {
    attestation = await attestContactsWithSimplyConsent({
      companyId,
      principalId: guestPrincipalId,
      email: user.email,
      phone: user.phone,
      name: user.name,
    });
  } else if (!user.attested) {
    attestation = await attestContactsWithSimplyConsent({
      companyId,
      principalId: user.email,
      email: user.email,
      phone: user.phone,
      name: user.name,
    });
  }

  if (attestation?.attested && !user.attested) {
    user.attested = true;
    writeUsers(users);
  }

  return res.json({
    status: 'success',
    data: { user: sanitizeUser(user), attestation },
  });
});

/**
 * Server-side real-time consent verification using the company's X-API-Key.
 * Works for both registered clients (email principal_id) and unregistered clients (principal_<uuid>).
 */
app.post('/api/portal/verify-server', async (req, res) => {
  const principalId = String(req.body?.principalId || '').trim();
  const policyId = String(req.body?.policyId || 'meta-core-privacy').trim();
  const appKey = req.body?.appKey ? String(req.body.appKey).trim() : undefined;
  const companyId = String(req.body?.companyId || META_COMPANY_ID).trim();
  const purposes = Array.isArray(req.body?.purposes) ? req.body.purposes : (POLICY_PURPOSES[policyId] || []).map((p) => p.id);

  if (!principalId) {
    return res.status(400).json({ status: 'error', message: 'principalId is required.' });
  }
  if (!META_API_KEY) {
    return res.status(400).json({ status: 'error', message: 'META_API_KEY is not configured in dummy-client-portal/.env.' });
  }

  try {
    const results = await Promise.all(
      purposes.map(async (purposeId) => {
        const resp = await fetch(`${SIMPLYCONSENT_API_URL}/api/consent/verify`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': META_API_KEY,
          },
          body: JSON.stringify({
            company_id: companyId,
            principal_id: principalId,
            purpose_id: purposeId,
            policy_id: policyId,
            ...(appKey ? { app_key: appKey } : {}),
          }),
        });
        const body = await resp.json().catch(() => ({}));
        return {
          purposeId,
          ok: resp.ok,
          allowed: Boolean(body.allowed),
          reason: body.reason || body.message || (body.allowed ? 'Active consent verified' : 'No active consent'),
          consent_token_last4: undefined,
        };
      })
    );
    return res.json({ status: 'success', data: { principalId, policyId, appKey: appKey || null, results } });
  } catch (err) {
    return res.status(502).json({ status: 'error', message: `Failed to reach SimplyConsent backend: ${err.message}` });
  }
});

app.listen(PORT, () => {
  ensureUsersFile();
  console.log(`[dummy-client-portal] Meta India Demo Portal running at http://localhost:${PORT}`);
  console.log(`[dummy-client-portal] Connected to SimplyConsent API: ${SIMPLYCONSENT_API_URL}`);
  console.log(`[dummy-client-portal] Company ID: ${META_COMPANY_ID || '(missing)'}`);
});
