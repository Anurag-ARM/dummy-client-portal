(function () {
  'use strict';

  const state = {
    config: null,
    appKey: null,
    policyId: null,
    currentUser: null,
    view: 'auth', // 'auth' | 'portal'
    widgetLoaded: false,
    bannerLoaded: false,
    pendingSignupPayload: null,
    pendingBucketKey: null,
    pendingShowCookieBanner: false,
    consentState: {}, // { [purposeId]: boolean }
    localPosts: [],
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"'`]/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
      '`': '&#96;',
    }[c]));
  }

  function showToast(message, type = 'info') {
    const wrap = $('toast-wrapper');
    const box = $('toast-box');
    const text = $('toast-text');
    if (!wrap || !box || !text) return;
    text.textContent = message;
    box.className = `toast-box toast-${type}`;
    wrap.classList.remove('hidden');
  }

  function hideToast() {
    const wrap = $('toast-wrapper');
    if (wrap) wrap.classList.add('hidden');
  }

  function scopeSuffix() {
    return state.appKey ? `${state.policyId}_${state.appKey}` : state.policyId;
  }

  function tokenStorageKey() {
    return `tsidpdp_consent_token_${scopeSuffix()}`;
  }

  function guardianStorageKey() {
    return `tsidpdp_guardian_${state.policyId}`;
  }

  function cookieStorageKey() {
    return `sgrc_cookie_consent_${state.config.companyId}`;
  }

  function syncCookieIdentity(user) {
    if (!state.config?.companyId) return;
    const cid = state.config.companyId;
    if (user) {
      localStorage.setItem(`sgrc_cookie_principal_${cid}`, user.email);
      localStorage.setItem(`sgrc_cookie_email_${cid}`, user.email);
      if (user.phone) localStorage.setItem(`sgrc_cookie_phone_${cid}`, user.phone);
      else localStorage.removeItem(`sgrc_cookie_phone_${cid}`);
      if (user.name) localStorage.setItem(`sgrc_cookie_name_${cid}`, user.name);
      else localStorage.removeItem(`sgrc_cookie_name_${cid}`);
      if (window.SgrcCookieBanner?.setIdentity) {
        window.SgrcCookieBanner.setIdentity({
          id: user.email,
          email: user.email,
          phone: user.phone || undefined,
          name: user.name || undefined,
          is_verified: true,
        });
      }
    } else {
      const gid = localStorage.getItem('tsidpdp_principal_id');
      if (gid) localStorage.setItem(`sgrc_cookie_principal_${cid}`, gid);
      localStorage.removeItem(`sgrc_cookie_email_${cid}`);
      localStorage.removeItem(`sgrc_cookie_phone_${cid}`);
      localStorage.removeItem(`sgrc_cookie_name_${cid}`);
    }
  }

  function showCookieBannerBar() {
    state.pendingShowCookieBanner = true;
    const el = document.getElementById('sgrc-cookie-banner-wrapper');
    if (!el) return;
    state.pendingShowCookieBanner = false;
    el.style.display = 'block';
    const categoriesPanel = document.getElementById('sgrc-banner-categories-list');
    const btnSave = document.getElementById('sgrc-btn-save-prefs');
    const btnAcceptAll = document.getElementById('sgrc-btn-accept-all');
    const btnManage = document.getElementById('sgrc-btn-manage-prefs');
    if (categoriesPanel) categoriesPanel.style.display = 'none';
    if (btnSave) btnSave.style.display = 'none';
    if (btnAcceptAll) btnAcceptAll.style.display = 'block';
    if (btnManage) btnManage.textContent = 'Preferences';
  }

  function hideCookieBannerBarTemporarily() {
    const el = document.getElementById('sgrc-cookie-banner-wrapper');
    if (el) el.style.display = 'none';
  }

  function showCookieBannerIfMissing() {
    if (!state.config?.companyId) return;
    if (document.getElementById('tsi-dpdp-modal-overlay')) return;
    if (!localStorage.getItem(cookieStorageKey())) {
      showCookieBannerBar();
    }
  }

  function activeBucketKey() {
    if (state.pendingBucketKey) return state.pendingBucketKey;
    return state.currentUser ? `user:${state.currentUser.email}` : '__guest__';
  }

  // ---------------------------------------------------------------------------
  // Per-Principal Storage Isolation (Unverified Guest vs Verified User)
  // ---------------------------------------------------------------------------
  function isSdkKey(key, companyId) {
    return (
      key === 'tsidpdp_principal_id' ||
      key === `tsidpdp_age_ok_${companyId}` ||
      key.startsWith('tsidpdp_consent_token_') ||
      key.startsWith('tsidpdp_guardian_') ||
      key === `sgrc_cookie_consent_${companyId}` ||
      key === `sgrc_cookie_principal_${companyId}` ||
      key === `sgrc_cookie_token_${companyId}` ||
      key === `sgrc_cookie_email_${companyId}` ||
      key === `sgrc_cookie_phone_${companyId}` ||
      key === `sgrc_cookie_name_${companyId}`
    );
  }

  function saveSdkBucket(bucketKey) {
    if (!state.config || !bucketKey) return;
    const cid = state.config.companyId;
    const snapshot = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && isSdkKey(k, cid)) snapshot[k] = localStorage.getItem(k);
    }
    localStorage.setItem(`portal_sdk_bucket::${bucketKey}`, JSON.stringify(snapshot));
  }

  function loadSdkBucket(bucketKey, { createGuestId = false } = {}) {
    if (!state.config || !bucketKey) return;
    const cid = state.config.companyId;
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && isSdkKey(k, cid)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));

    let snapshot = {};
    try {
      snapshot = JSON.parse(localStorage.getItem(`portal_sdk_bucket::${bucketKey}`) || '{}') || {};
    } catch {
      snapshot = {};
    }
    Object.entries(snapshot).forEach(([k, v]) => {
      if (v != null) localStorage.setItem(k, v);
    });

    if (createGuestId && !localStorage.getItem('tsidpdp_principal_id')) {
      const gid = `principal_${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
      localStorage.setItem('tsidpdp_principal_id', gid);
      localStorage.setItem(`sgrc_cookie_principal_${cid}`, gid);
      saveSdkBucket(bucketKey);
    }
  }

  function readBucketSnapshot(bucketKey) {
    try {
      return JSON.parse(localStorage.getItem(`portal_sdk_bucket::${bucketKey}`) || '{}') || {};
    } catch {
      return {};
    }
  }

  function getActivePrincipalId() {
    if (state.currentUser) return state.currentUser.email;
    return localStorage.getItem('tsidpdp_principal_id') || null;
  }

  // ---------------------------------------------------------------------------
  // SimplyConsent SDK Loaders
  // ---------------------------------------------------------------------------
  function injectCookieBanner() {
    if (state.bannerLoaded || !state.config?.companyId) return;
    const { simplyConsentApiUrl, companyId } = state.config;
    const s = document.createElement('script');
    s.src = `${simplyConsentApiUrl}/sdk/v1/sgrc-cookie-banner.js?company_id=${encodeURIComponent(companyId)}&v=2`;
    s.setAttribute('data-company', companyId);
    if (state.appKey) s.setAttribute('data-app', state.appKey);
    s.async = true;
    document.body.appendChild(s);
    state.bannerLoaded = true;
  }

  function openPrivacyNotice({ principal, email, phone } = {}) {
    if (!state.config?.companyId) return;
    const { simplyConsentApiUrl, companyId } = state.config;

    if (principal) window._tsi_override_principal = principal;
    if (email) window._tsi_override_email = email;
    if (phone) window._tsi_override_phone = phone;

    if (state.widgetLoaded && window.TsiDpdpConsent) {
      window.TsiDpdpConsent.openNotice({ principal, email, phone });
      return;
    }

    const s = document.createElement('script');
    s.src = `${simplyConsentApiUrl}/sdk/v1/consent-widget.js?company_id=${encodeURIComponent(companyId)}&v=2`;
    s.setAttribute('data-company', companyId);
    s.setAttribute('data-policy', state.policyId);
    if (state.appKey) s.setAttribute('data-app', state.appKey);
    s.setAttribute('data-language', 'en');
    if (principal) s.setAttribute('data-principal', principal);
    if (email) s.setAttribute('data-email', email);
    if (phone) s.setAttribute('data-phone', phone);
    document.body.appendChild(s);
    state.widgetLoaded = true;
  }

  function setupSdkObservers() {
    let modalWasOpen = false;
    const observer = new MutationObserver(() => {
      const overlay = document.getElementById('tsi-dpdp-modal-overlay');
      const bannerEl = document.getElementById('sgrc-cookie-banner-wrapper');
      const isOpen = Boolean(overlay);

      if (isOpen) {
        if (!overlay.classList.contains('tsi-is-expanded')) {
          const customizeBtn = Array.from(overlay.querySelectorAll('button')).find((b) =>
            /customize|manage/i.test(b.textContent || '')
          );
          if (customizeBtn) {
            customizeBtn.click();
            return;
          }
        }
        if (bannerEl) hideCookieBannerBarTemporarily();
        if (!modalWasOpen) modalWasOpen = true;
      } else {
        if (bannerEl && state.pendingShowCookieBanner && !localStorage.getItem(cookieStorageKey())) {
          showCookieBannerBar();
        }
        if (modalWasOpen) {
          modalWasOpen = false;
          handleWidgetClosed();
        }
      }
    });
    observer.observe(document.body, { childList: true });

    document.addEventListener('tsidpdp:consent-withdrawn', () => {
      saveSdkBucket(activeBucketKey());
      showToast('Your privacy consent has been withdrawn.', 'info');
      refreshConsentAndRender();
    });

    document.addEventListener('tsidpdp:consent-conflict', () => {
      showToast(
        'A consent record already exists for this email on another device. Log in or sign up with a different email to change it here.',
        'error'
      );
      restoreAfterSignupPrompt();
    });

    document.addEventListener('tsidpdp:guardian-consent-requested', () => {
      saveSdkBucket(activeBucketKey());
      showToast('Parent or guardian verification link sent. Consent will activate once verified.', 'info');
      restoreAfterSignupPrompt();
    });

    document.addEventListener('tsidpdp:guardian-consent-verified', () => {
      saveSdkBucket(activeBucketKey());
      showToast('Guardian consent verified!', 'success');
      refreshConsentAndRender();
    });

    document.addEventListener('click', (e) => {
      const id = e.target && e.target.id;
      if (id === 'sgrc-btn-accept-all' || id === 'sgrc-btn-save-prefs') {
        setTimeout(() => {
          saveSdkBucket(activeBucketKey());
          showToast('Your cookie preferences have been saved.', 'success');
        }, 500);
      }
    });
  }

  async function handleWidgetClosed() {
    const newToken = localStorage.getItem(tokenStorageKey());
    saveSdkBucket(activeBucketKey());

    if (state.pendingSignupPayload) {
      const payload = state.pendingSignupPayload;
      if (newToken) {
        await completeSignup(payload);
      } else {
        restoreAfterSignupPrompt();
      }
      return;
    }

    await refreshConsentAndRender();
  }

  function restoreAfterSignupPrompt() {
    if (!state.pendingSignupPayload && !state.pendingBucketKey) return;
    state.pendingSignupPayload = null;
    if (state.pendingBucketKey && !state.currentUser) {
      saveSdkBucket(state.pendingBucketKey);
      state.pendingBucketKey = null;
      loadSdkBucket('__guest__', { createGuestId: true });
      window._tsi_override_principal = null;
      window._tsi_override_email = null;
      window._tsi_override_phone = null;
    }
    render();
  }

  // ---------------------------------------------------------------------------
  // Account & Consent Logic
  // ---------------------------------------------------------------------------
  async function completeSignup(payload) {
    try {
      const cid = state.config.companyId;
      const cookiePrincipal = localStorage.getItem(`sgrc_cookie_principal_${cid}`) || '';
      const policyPrincipal = localStorage.getItem('tsidpdp_principal_id') || '';
      const guestPrincipalId =
        (cookiePrincipal.startsWith('principal_') ? cookiePrincipal : '') ||
        (policyPrincipal.startsWith('principal_') ? policyPrincipal : '');
      const res = await fetch('/api/portal/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          companyId: cid,
          guestPrincipalId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.message || 'Could not create your account.', 'error');
        restoreAfterSignupPrompt();
        return;
      }

      const user = data.data.user;
      state.pendingSignupPayload = null;
      state.pendingBucketKey = null;
      state.currentUser = user;
      state.view = 'portal';
      localStorage.setItem('portal_current_user', JSON.stringify(user));
      localStorage.setItem('portal_view', 'portal');
      localStorage.setItem('tsidpdp_principal_id', user.email);
      window._tsi_override_principal = user.email;
      window._tsi_override_email = user.email;
      if (user.phone) window._tsi_override_phone = user.phone;
      syncCookieIdentity(user);
      saveSdkBucket(`user:${user.email}`);
      setTimeout(() => saveSdkBucket(`user:${user.email}`), 800);

      showToast(`Welcome to Meta India, ${user.name}! Please confirm your cookie preferences below to finish setup.`, 'success');
      await refreshConsentAndRender();
      showCookieBannerIfMissing();
    } catch (err) {
      showToast(`Sign up failed: ${err.message}`, 'error');
      restoreAfterSignupPrompt();
    }
  }

  async function refreshConsentAndRender() {
    const purposes = state.config?.policyPurposes?.[state.policyId] || [];
    const principal = getActivePrincipalId();
    const token = localStorage.getItem(tokenStorageKey());
    const nextState = {};

    if (purposes.length && principal) {
      if (window.TsiDpdpConsent && token) {
        await Promise.all(
          purposes.map(async (p) => {
            try {
              const r = await window.TsiDpdpConsent.verifyConsent(p.id);
              nextState[p.id] = Boolean(r && r.allowed);
            } catch {
              nextState[p.id] = false;
            }
          })
        );
      } else if (state.config?.serverApiKeyConfigured) {
        try {
          const res = await fetch('/api/portal/verify-server', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              companyId: state.config.companyId,
              principalId: principal,
              policyId: state.policyId,
              appKey: state.appKey,
              purposes: purposes.map((p) => p.id),
            }),
          });
          const json = await res.json();
          (json.data?.results || []).forEach((r) => {
            nextState[r.purposeId] = Boolean(r.allowed);
          });
        } catch {
          purposes.forEach((p) => { nextState[p.id] = false; });
        }
      }
    }

    state.consentState = nextState;
    render();
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function activeApp() {
    return state.config.apps.find((a) => a.key === state.appKey) || state.config.apps[0];
  }

  function initialsOf(name) {
    return String(name || 'G')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('') || 'G';
  }

  function render() {
    const app = activeApp();
    const isVerified = Boolean(state.currentUser);
    const displayName = isVerified ? state.currentUser.name : 'Guest Visitor';
    const init = initialsOf(displayName);

    // Navbar app highlight (hide app switcher once logged in)
    document.querySelector('.nav-apps')?.classList.toggle('hidden', isVerified);
    document.querySelectorAll('.nav-app-btn').forEach((btn) => {
      const slot = Number(btn.getAttribute('data-app-slot'));
      const slotApp = state.config.apps[slot];
      btn.classList.toggle('active', Boolean(slotApp && slotApp.key === state.appKey));
    });

    // Navbar user state
    if (isVerified) {
      $('nav-guest-actions').classList.add('hidden');
      $('nav-user-actions').classList.remove('hidden');
      $('nav-user-avatar').textContent = init;
      $('nav-user-name').textContent = displayName;
    } else {
      $('nav-guest-actions').classList.remove('hidden');
      $('nav-user-actions').classList.add('hidden');
    }

    // View toggle
    const showPortal = isVerified || state.view === 'portal';
    $('auth-view').classList.toggle('hidden', showPortal);
    $('portal-view').classList.toggle('hidden', !showPortal);
    if (!showPortal) return;

    // Left sidebar profile
    const sideAvatar = $('side-avatar');
    sideAvatar.textContent = init;
    sideAvatar.className = `profile-avatar-lg ${isVerified ? '' : 'guest'}`;
    $('side-name').textContent = displayName;
    $('side-email').textContent = isVerified ? state.currentUser.email : 'Browsing without an account';

    const badge = $('side-verification-badge');
    badge.className = `badge ${isVerified ? 'badge-verified' : 'badge-unverified'}`;
    badge.textContent = isVerified ? 'Verified User' : 'Unverified Guest';
    $('side-guest-cta').classList.toggle('hidden', isVerified);

    const rightsUrl = `${state.config.simplyConsentFrontendUrl}/portal/${encodeURIComponent(state.config.companyId)}`;
    $('side-rights-link').href = rightsUrl;
    $('footer-rights-link').href = rightsUrl;

    // Composer
    const compAvatar = $('composer-avatar');
    compAvatar.textContent = init;
    compAvatar.className = `avatar ${isVerified ? '' : 'guest'}`;
    $('composer-input').placeholder = isVerified
      ? `What's on your mind, ${displayName.split(' ')[0]}?`
      : 'Sign up to share posts, or browse feed below…';

    // Policy switcher tabs on right panel
    $('privacy-panel-sub').textContent = `Privacy settings for ${app.name}`;
    $('policy-tabs').innerHTML = app.policies
      .map(
        (p) => `
        <button type="button" class="policy-chip ${p === state.policyId ? 'active' : ''}" data-policy="${escapeHtml(p)}">
          ${escapeHtml(formatPolicyTitle(p))}
        </button>`
      )
      .join('');

    document.querySelectorAll('.policy-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigateWithContext(state.appKey, btn.getAttribute('data-policy'));
      });
    });

    // Right sidebar plain-English preference summary
    const purposes = state.config.policyPurposes[state.policyId] || [];
    const hasAnyActive = purposes.some((p) => state.consentState[p.id]);
    $('preferences-list').innerHTML = purposes
      .map((p) => {
        const allowed = Boolean(state.consentState[p.id]);
        return `
          <div class="pref-row">
            <div>
              <div class="pref-name">${escapeHtml(p.name)}</div>
              <div class="pref-desc">${p.mandatory ? 'Essential for service' : 'Optional preference'}</div>
            </div>
            <span class="badge ${allowed ? 'badge-verified' : 'badge-blocked'}">${allowed ? 'Allowed' : 'Off'}</span>
          </div>`;
      })
      .join('');

    const hasBrowserToken = Boolean(localStorage.getItem(tokenStorageKey()));
    $('right-withdraw-btn').classList.toggle('hidden', !hasBrowserToken && !hasAnyActive);

    renderFeed(app, isVerified);
  }

  function formatPolicyTitle(id) {
    if (id === 'meta-core-privacy') return 'Core Privacy';
    if (id === 'instagram-creator-tools') return 'Creator Tools';
    if (id === 'whatsapp-cloud-backup') return 'Cloud Backup';
    return id;
  }

  function renderFeed(app, isVerified) {
    const cards = [];

    // User's own demo posts
    state.localPosts.forEach((post) => {
      cards.push(`
        <article class="post-card">
          <div class="post-header">
            <div class="post-author">
              <span class="avatar">${escapeHtml(initialsOf(post.author))}</span>
              <div>
                <div class="post-meta-title">${escapeHtml(post.author)}</div>
                <div class="post-meta-time">Just now · ${escapeHtml(app.name)}</div>
              </div>
            </div>
            <span class="badge ${isVerified ? 'badge-verified' : 'badge-unverified'}">${isVerified ? 'Verified' : 'Guest'}</span>
          </div>
          <p class="post-body">${escapeHtml(post.text)}</p>
        </article>
      `);
    });

    // App-specific experience cards driven by real consent state
    if (state.policyId === 'instagram-creator-tools') {
      const monetAllowed = Boolean(state.consentState.p_creator_monetization);
      const arAllowed = Boolean(state.consentState.p_ar_effects);
      cards.push(`
        <article class="post-card">
          <div class="post-header">
            <div class="post-author">
              <span class="avatar" style="background:linear-gradient(135deg,#e1306c,#f77737)">IG</span>
              <div>
                <div class="post-meta-title">Instagram Creator Studio</div>
                <div class="post-meta-time">Creator Payouts &amp; AR Camera Effects</div>
              </div>
            </div>
            <span class="badge ${monetAllowed ? 'badge-verified' : 'badge-blocked'}">${monetAllowed ? 'Monetization Enabled' : 'Opted Out'}</span>
          </div>
          ${
            monetAllowed
              ? `<div class="post-media instagram">
                  <strong style="display:block;font-size:16px;margin-bottom:4px;">Creator Bonus Payouts Active</strong>
                  <span style="font-size:13.5px;color:#334155;">Your PAN &amp; payout verification consent is active for Instagram Mobile. AR camera filters are ${arAllowed ? 'enabled' : 'disabled'}.</span>
                </div>`
              : `<div class="consent-gated-placeholder">
                  <h4>Creator Monetization is Paused</h4>
                  <p>Enable <strong>Creator Payouts &amp; Tax Verification</strong> in your privacy notice to unlock bonus payouts on Instagram.</p>
                  <button type="button" class="btn btn-primary btn-sm feed-open-consent">Update Privacy Preferences</button>
                </div>`
          }
        </article>
      `);
    } else if (state.policyId === 'whatsapp-cloud-backup') {
      const backupAllowed = Boolean(state.consentState.p_encrypted_backup);
      cards.push(`
        <article class="post-card">
          <div class="post-header">
            <div class="post-author">
              <span class="avatar" style="background:#16a34a">WA</span>
              <div>
                <div class="post-meta-title">WhatsApp Cloud Backup</div>
                <div class="post-meta-time">End-to-End Encrypted Archive</div>
              </div>
            </div>
            <span class="badge ${backupAllowed ? 'badge-verified' : 'badge-blocked'}">${backupAllowed ? 'Backup Enabled' : 'Local Only'}</span>
          </div>
          ${
            backupAllowed
              ? `<div class="post-media whatsapp">
                  <strong style="display:block;font-size:16px;margin-bottom:4px;">Encrypted Backup Active</strong>
                  <span style="font-size:13.5px;color:#334155;">Your WhatsApp chats are backed up with end-to-end encryption based on your active consent.</span>
                </div>`
              : `<div class="consent-gated-placeholder">
                  <h4>Encrypted Cloud Backup is Off</h4>
                  <p>Grant consent for <strong>Encrypted Cloud Backup</strong> if you want WhatsApp to store encrypted chat backups in the cloud.</p>
                  <button type="button" class="btn btn-primary btn-sm feed-open-consent">Enable Cloud Backup</button>
                </div>`
          }
        </article>
      `);
    } else {
      // Meta Core Privacy Feed
      const adsAllowed = Boolean(state.consentState.p_cross_app_personalization);
      const analyticsAllowed = Boolean(state.consentState.p_product_analytics);

      cards.push(`
        <article class="post-card">
          <div class="post-header">
            <div class="post-author">
              <span class="avatar">M</span>
              <div>
                <div class="post-meta-title">Meta India Newsroom</div>
                <div class="post-meta-time">2 hrs ago · Official Update</div>
              </div>
            </div>
            <span class="badge badge-verified">Public</span>
          </div>
          <p class="post-body">
            Introducing unified DPDP privacy controls across ${escapeHtml(app.name)} and the Meta ecosystem. Whether you browse as a guest or verify your account, your choices take effect immediately.
          </p>
          <div class="post-media ${app.platform === 'ANDROID' ? 'instagram' : app.platform === 'IOS' ? 'whatsapp' : ''}">
            <strong style="display:block;font-size:16px;margin-bottom:4px;">Built for Digital India</strong>
            <span style="font-size:13.5px;color:#334155;">Explore creator reels, community groups, and privacy-first messaging tailored to your preferences.</span>
          </div>
          <div class="post-footer">
            <span>Crash Diagnostics &amp; Analytics: <strong>${analyticsAllowed ? 'Enabled' : 'Disabled'}</strong></span>
            <span>${escapeHtml(app.name)}</span>
          </div>
        </article>
      `);

      cards.push(`
        <article class="post-card">
          <div class="post-header">
            <div class="post-author">
              <span class="avatar" style="background:#4f46e5">★</span>
              <div>
                <div class="post-meta-title">Suggested For You</div>
                <div class="post-meta-time">Cross-App Personalization &amp; Ads</div>
              </div>
            </div>
            <span class="badge ${adsAllowed ? 'badge-verified' : 'badge-blocked'}">${adsAllowed ? 'Personalized' : 'Off'}</span>
          </div>
          ${
            adsAllowed
              ? `<p class="post-body">Because you allowed <strong>Cross-App Personalization &amp; Ads</strong>, you're seeing curated Indian creator spotlights and relevant recommendations.</p>
                 <div class="post-media">
                   <strong style="display:block;font-size:15px;margin-bottom:4px;">Creator Spotlight · Bengaluru &amp; Mumbai</strong>
                   <span style="font-size:13px;color:#334155;">Personalized recommendations based on your active consent on ${escapeHtml(app.name)}.</span>
                 </div>`
              : `<div class="consent-gated-placeholder">
                  <h4>Personalized Recommendations Are Off</h4>
                  <p>You declined or withdrew consent for <strong>Cross-App Personalization &amp; Ads</strong>. No personalized ad profiling is running for your session.</p>
                  <button type="button" class="btn btn-secondary btn-sm feed-open-consent">Change Privacy Choice</button>
                </div>`
          }
        </article>
      `);
    }

    $('feed-container').innerHTML = cards.join('');
    document.querySelectorAll('.feed-open-consent').forEach((btn) => {
      btn.addEventListener('click', openActiveConsentNotice);
    });
  }

  function openActiveConsentNotice() {
    if (state.currentUser) {
      openPrivacyNotice({
        principal: state.currentUser.email,
        email: state.currentUser.email,
        phone: state.currentUser.phone,
      });
    } else {
      openPrivacyNotice();
    }
  }

  function navigateWithContext(appKey, policyId) {
    const params = new URLSearchParams(window.location.search);
    params.set('app', appKey);
    params.set('policy', policyId);
    window.location.search = params.toString();
  }

  // ---------------------------------------------------------------------------
  // Event Listeners
  // ---------------------------------------------------------------------------
  function wireEvents() {
    $('toast-close-btn').addEventListener('click', hideToast);

    $('brand-home-btn').addEventListener('click', () => {
      if (!state.currentUser) {
        state.view = 'auth';
        localStorage.setItem('portal_view', 'auth');
        render();
      }
    });

    document.querySelectorAll('.nav-app-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = Number(btn.getAttribute('data-app-slot'));
        const app = state.config.apps[slot];
        if (app) navigateWithContext(app.key, app.defaultPolicyId);
      });
    });

    $('nav-cookies-btn').addEventListener('click', () => {
      if (window.SgrcCookieBanner) window.SgrcCookieBanner.showSettings();
    });
    $('side-cookies-btn').addEventListener('click', () => {
      if (window.SgrcCookieBanner) window.SgrcCookieBanner.showSettings();
    });
    $('right-manage-cookies-btn').addEventListener('click', () => {
      if (window.SgrcCookieBanner) window.SgrcCookieBanner.showSettings();
    });

    $('nav-privacy-btn').addEventListener('click', openActiveConsentNotice);
    $('side-privacy-btn').addEventListener('click', openActiveConsentNotice);
    $('right-manage-privacy-btn').addEventListener('click', openActiveConsentNotice);

    // Auth view switchers
    function switchAuthTab(mode) {
      const isSignup = mode === 'signup';
      $('tab-signup').classList.toggle('active', isSignup);
      $('tab-login').classList.toggle('active', !isSignup);
      $('signup-form').classList.toggle('hidden', !isSignup);
      $('login-form').classList.toggle('hidden', isSignup);
    }

    $('tab-signup').addEventListener('click', () => switchAuthTab('signup'));
    $('tab-login').addEventListener('click', () => switchAuthTab('login'));

    function openPolicyFromAuthForm(mode) {
      if (mode === 'signup') {
        const email = $('signup-email').value.trim().toLowerCase();
        const phone = $('signup-phone').value.trim();
        const hasGuestToken = Boolean(localStorage.getItem(tokenStorageKey()));
        const currentPid = localStorage.getItem('tsidpdp_principal_id') || '';
        if (hasGuestToken && currentPid.startsWith('principal_')) {
          openPrivacyNotice({ principal: currentPid, email: email || undefined, phone: phone || undefined });
        } else {
          openPrivacyNotice(email ? { principal: email, email, phone } : {});
        }
      } else {
        const email = $('login-email').value.trim().toLowerCase();
        openPrivacyNotice(email ? { principal: email, email } : {});
      }
    }

    $('signup-consent-checkbox').addEventListener('change', (e) => {
      if (e.target.checked && !localStorage.getItem(tokenStorageKey())) {
        openPolicyFromAuthForm('signup');
      }
    });
    $('signup-open-policy-btn').addEventListener('click', (e) => {
      e.preventDefault();
      openPolicyFromAuthForm('signup');
    });

    $('nav-signup-btn').addEventListener('click', () => {
      state.view = 'auth';
      localStorage.setItem('portal_view', 'auth');
      switchAuthTab('signup');
      render();
    });
    $('nav-login-btn').addEventListener('click', () => {
      state.view = 'auth';
      localStorage.setItem('portal_view', 'auth');
      switchAuthTab('login');
      render();
    });
    $('side-signup-btn').addEventListener('click', () => {
      state.view = 'auth';
      localStorage.setItem('portal_view', 'auth');
      switchAuthTab('signup');
      render();
    });

    // Continue as Unverified Guest
    $('continue-guest-btn').addEventListener('click', () => {
      state.view = 'portal';
      localStorage.setItem('portal_view', 'portal');
      syncCookieIdentity(null);
      refreshConsentAndRender();
      if (!localStorage.getItem(tokenStorageKey())) {
        openPrivacyNotice();
      } else {
        showCookieBannerIfMissing();
      }
    });

    // Quick-fill existing Meta India demo accounts
    document.querySelectorAll('.quick-user-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('login-email').value = btn.getAttribute('data-email');
        $('login-password').value = 'MetaDemo@123';
      });
    });

    $('signup-app').addEventListener('change', (e) => {
      const key = e.target.value;
      if (key !== state.appKey) {
        const target = state.config.apps.find((a) => a.key === key);
        navigateWithContext(key, target?.defaultPolicyId || 'meta-core-privacy');
      }
    });

    // Sign Up Submit -> trigger SDK Privacy Notice if needed, then create verified account
    $('signup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      hideToast();
      const name = $('signup-name').value.trim();
      const email = $('signup-email').value.trim().toLowerCase();
      const phone = $('signup-phone').value.trim();
      const password = $('signup-password').value;
      const preferredAppKey = $('signup-app').value;

      const payload = { name, email, phone, password, preferredAppKey };
      const existingBucket = readBucketSnapshot(`user:${email}`);
      if (localStorage.getItem(tokenStorageKey()) || existingBucket[tokenStorageKey()]) {
        if (!existingBucket[tokenStorageKey()]) {
          saveSdkBucket(`user:${email}`);
        } else {
          saveSdkBucket('__guest__');
          loadSdkBucket(`user:${email}`);
        }
        await completeSignup(payload);
        return;
      }

      saveSdkBucket('__guest__');
      const guestCookieSnapshot = {};
      if (state.config?.companyId) {
        const cid = state.config.companyId;
        [
          `sgrc_cookie_consent_${cid}`,
          `sgrc_cookie_principal_${cid}`,
          `sgrc_cookie_token_${cid}`,
          `sgrc_cookie_email_${cid}`,
          `sgrc_cookie_phone_${cid}`,
          `sgrc_cookie_name_${cid}`,
        ].forEach((k) => {
          const v = localStorage.getItem(k);
          if (v != null) guestCookieSnapshot[k] = v;
        });
      }
      state.pendingBucketKey = `user:${email}`;
      state.pendingSignupPayload = payload;
      loadSdkBucket(state.pendingBucketKey);
      if (state.config?.companyId && !localStorage.getItem(cookieStorageKey())) {
        Object.entries(guestCookieSnapshot).forEach(([k, v]) => localStorage.setItem(k, v));
      }
      openPrivacyNotice({ principal: email, email, phone });
    });

    // Log In Submit
    $('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      hideToast();
      const email = $('login-email').value.trim().toLowerCase();
      const password = $('login-password').value;
      try {
        const res = await fetch('/api/portal/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.message || 'Invalid email or password.', 'error');
          return;
        }
        saveSdkBucket('__guest__');
        const user = data.data.user;
        localStorage.setItem('portal_current_user', JSON.stringify(user));
        localStorage.setItem('portal_view', 'portal');
        loadSdkBucket(`user:${user.email}`);
        syncCookieIdentity(user);
        saveSdkBucket(`user:${user.email}`);
        if (localStorage.getItem(cookieStorageKey()) && window.SgrcCookieBanner?.setIdentity) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          saveSdkBucket(`user:${user.email}`);
        }
        sessionStorage.setItem('portal_just_logged_in', '1');
        window.location.reload();
      } catch (err) {
        showToast(`Could not sign in: ${err.message}`, 'error');
      }
    });

    // Log Out -> return cleanly to guest/auth view
    $('nav-logout-btn').addEventListener('click', () => {
      if (state.currentUser) saveSdkBucket(`user:${state.currentUser.email}`);
      localStorage.removeItem('portal_current_user');
      localStorage.setItem('portal_view', 'auth');
      loadSdkBucket('__guest__', { createGuestId: true });
      window.location.reload();
    });

    // Withdraw consent
    $('right-withdraw-btn').addEventListener('click', async () => {
      if (!window.TsiDpdpConsent || !localStorage.getItem(tokenStorageKey())) {
        showToast('No consent token is stored on this browser for this notice. Manage your consent from the original device or the Data Principal Portal.', 'info');
        return;
      }
      const res = await window.TsiDpdpConsent.revokeConsent();
      saveSdkBucket(activeBucketKey());
      if (res && res.status === 'success') {
        showToast('Consent withdrawn successfully.', 'success');
      } else {
        showToast((res && res.message) || 'Could not withdraw consent.', 'error');
      }
      await refreshConsentAndRender();
    });

    // Demo post composer
    $('composer-post-btn').addEventListener('click', () => {
      const input = $('composer-input');
      const text = input.value.trim();
      if (!text) return;
      if (!state.currentUser) {
        showToast('Sign up to publish posts on your verified profile, or explore the feed as a guest.', 'info');
        return;
      }
      state.localPosts.unshift({ author: state.currentUser.name, text });
      input.value = '';
      renderFeed(activeApp(), true);
    });
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  async function init() {
    try {
      const cfgRes = await fetch('/api/portal/config');
      const cfgJson = await cfgRes.json();
      state.config = cfgJson.data;

      const params = new URLSearchParams(window.location.search);
      state.appKey = params.get('app') || state.config.apps[0]?.key;
      state.policyId = params.get('policy') || state.config.defaultPolicyId;

      $('signup-app').innerHTML = state.config.apps
        .map((a) => `<option value="${escapeHtml(a.key)}">${escapeHtml(a.name)}</option>`)
        .join('');
      $('signup-app').value = state.appKey;

      try {
        state.currentUser = JSON.parse(localStorage.getItem('portal_current_user') || 'null');
      } catch {
        state.currentUser = null;
      }
      state.view = state.currentUser ? 'portal' : (localStorage.getItem('portal_view') || 'auth');

      if (state.currentUser) {
        loadSdkBucket(`user:${state.currentUser.email}`);
        syncCookieIdentity(state.currentUser);
      } else {
        loadSdkBucket('__guest__', { createGuestId: true });
        syncCookieIdentity(null);
      }

      setupSdkObservers();
      wireEvents();
      injectCookieBanner();

      await refreshConsentAndRender();

      const justLoggedIn = sessionStorage.getItem('portal_just_logged_in') === '1';
      sessionStorage.removeItem('portal_just_logged_in');
      const hasAnyPolicyConsent =
        Boolean(localStorage.getItem(tokenStorageKey())) ||
        Object.values(state.consentState).some(Boolean);

      if (justLoggedIn && state.currentUser) {
        if (!hasAnyPolicyConsent) {
          openPrivacyNotice({
            principal: state.currentUser.email,
            email: state.currentUser.email,
            phone: state.currentUser.phone,
          });
        } else {
          showCookieBannerIfMissing();
        }
      } else {
        showCookieBannerIfMissing();
      }
    } catch (err) {
      showToast(`Unable to initialize Meta India Portal: ${err.message}`, 'error');
    }
  }

  init();
})();
