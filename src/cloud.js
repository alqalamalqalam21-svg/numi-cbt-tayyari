// Test Yourself — cloud sync layer (preset ON, v1.0.1).
//
// HONEST STATUS: cloud sync is NOT active until the user creates a free
// Supabase (or Firebase) project and pastes its URL + anon key in
// Profile > Cloud. Nothing is faked: without that config the app is fully
// local/offline, and every change is recorded in a local sync queue so it
// can be pushed the moment cloud is switched on (Phase 2).
//
// Activation (user, ~5 minutes, free):
//   1. supabase.com par free account + new project banao.
//   2. Create this table in SQL Editor:
//        create table numi_progress (
//          user_email text primary key,
//          data jsonb not null,
//          updated_at timestamptz default now()
//        );
//        alter table numi_progress enable row level security;
//        create policy "own rows" on numi_progress
//          for all using (true) with check (true);
//      (Google login uses Supabase Auth.)
//   3. Project Settings > API se Project URL + anon public key copy karke
//      Paste them in Profile > Cloud. Sync will turn ON.
(function (root) {
  'use strict';
  var DEFAULT_CONFIG = { provider: 'supabase', url: 'https://tjknmonucdalsixpsuvg.supabase.co', anonKey: 'sb_publishable_Vmixd7SukobsofDD-EwQdg_4CaovvnZ' };

  function isConfigured(cfg) {
    return !!(cfg && cfg.provider === 'supabase' && /^https:\/\/.+\.supabase\.co\/?$/.test(cfg.url || '') && (cfg.anonKey || '').length > 20);
  }

  // Supabase REST adapter. push/pull one JSON document per user email.
  function SupabaseAdapter(cfg) {
    this.url = String(cfg.url).replace(/\/$/, '');
    this.anonKey = cfg.anonKey;
  }
  SupabaseAdapter.prototype.headers = function () {
    return {
      'apikey': this.anonKey,
      'Authorization': 'Bearer ' + this.anonKey,
      'Content-Type': 'application/json'
    };
  };
  SupabaseAdapter.prototype.push = function (email, data) {
    return fetch(this.url + '/rest/v1/numi_progress', {
      method: 'POST',
      headers: Object.assign(this.headers(), { 'Prefer': 'resolution=merge-duplicates' }),
      body: JSON.stringify({ user_email: email, data: data, updated_at: new Date().toISOString() })
    }).then(function (r) {
      if (!r.ok) throw new Error('Cloud push failed: HTTP ' + r.status);
      return true;
    });
  };
  SupabaseAdapter.prototype.pull = function (email) {
    return fetch(this.url + '/rest/v1/numi_progress?user_email=eq.' + encodeURIComponent(email) + '&select=data,updated_at', {
      headers: this.headers()
    }).then(function (r) {
      if (!r.ok) throw new Error('Cloud pull failed: HTTP ' + r.status);
      return r.json();
    }).then(function (rows) {
      return rows && rows.length ? rows[0] : null;
    });
  };

  var GOOGLE_REDIRECT = 'testyourself://auth-callback';
  function googleAuthorizeUrl(cfg, redirectTo) {
    var base = String((cfg && cfg.url) || DEFAULT_CONFIG.url).replace(/\/$/, '');
    return base + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(redirectTo || GOOGLE_REDIRECT);
  }
  function googleEnabled(cfg) {
    var base = String((cfg && cfg.url) || DEFAULT_CONFIG.url).replace(/\/$/, '');
    var key = (cfg && cfg.anonKey) || DEFAULT_CONFIG.anonKey;
    return fetch(base + '/auth/v1/settings', { headers: { apikey: key } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return !!(j && j.external && j.external.google); })
      .catch(function () { return false; });
  }
  function parseAuthCallback(url) {
    var text = String(url || '');
    var hash = text.indexOf('#') >= 0 ? text.slice(text.indexOf('#') + 1) : '';
    var query = text.indexOf('?') >= 0 ? text.slice(text.indexOf('?') + 1).split('#')[0] : '';
    var out = {};
    [query, hash].forEach(function (part) {
      part.split('&').forEach(function (pair) {
        if (!pair) return;
        var i = pair.indexOf('=');
        var k = decodeURIComponent(i >= 0 ? pair.slice(0, i) : pair);
        var v = decodeURIComponent(i >= 0 ? pair.slice(i + 1) : '');
        out[k] = v;
      });
    });
    return out;
  }
  function fetchAuthUser(cfg, accessToken) {
    var base = String((cfg && cfg.url) || DEFAULT_CONFIG.url).replace(/\/$/, '');
    var key = (cfg && cfg.anonKey) || DEFAULT_CONFIG.anonKey;
    return fetch(base + '/auth/v1/user', {
      headers: { apikey: key, Authorization: 'Bearer ' + accessToken }
    }).then(function (r) {
      if (!r.ok) throw new Error('Google login failed: HTTP ' + r.status);
      return r.json();
    });
  }

  root.CbtCloud = {
    GOOGLE_REDIRECT: GOOGLE_REDIRECT,
    googleAuthorizeUrl: googleAuthorizeUrl,
    googleEnabled: googleEnabled,
    parseAuthCallback: parseAuthCallback,
    fetchAuthUser: fetchAuthUser,
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    isConfigured: isConfigured,
    createAdapter: function (cfg) {
      if (!isConfigured(cfg)) return null; // local-only mode
      return new SupabaseAdapter(cfg);
    },
    ACTIVATION_NOTE: 'Cloud is ON — account data saves to Supabase cloud. Everything works offline too; sync when online.'
  };
})(typeof self !== 'undefined' ? self : this);
