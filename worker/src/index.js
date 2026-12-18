// Trøt Strava-backend (Cloudflare Worker).
// Wisselt de Strava OAuth-code in, bewaart tokens alleen in KV en geeft de app
// een willekeurige sessie-ID. Antwoorden volgen de vorm van de oude Strava-connector,
// zodat index.html ze zonder aanpassing verwerkt.

const SESSION_TTL = 60 * 60 * 24 * 180; // 180 dagen
const STATE_TTL = 600;
const BE_MAP = { '5K': 'Fastest5k', '10K': 'Fastest10k', 'Half-Marathon': 'FastestHalfMarathon' };
const MAX_DETAIL_CALLS = 15; // Strava-limieten sparen: per verzoek hoogstens zoveel detail-opvragingen

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin');
    const cors = corsHeaders(origin, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      switch (url.pathname) {
        case '/auth/start': return await authStart(url, env);
        case '/auth/callback': return await authCallback(url, env);
        case '/auth/logout': return json(await logout(req, env), 200, cors);
        case '/api/activities': return json(await activities(req, url, env), 200, cors);
        case '/api/best-efforts': return json(await bestEfforts(req, url, env), 200, cors);
        case '/': return new Response('Trøt Strava-backend', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
        default: return json({ error: 'not_found' }, 404, cors);
      }
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.code }, e.status, cors);
      console.error(e);
      return json({ error: 'server_error' }, 500, cors);
    }
  },
};

class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

function allowed(env) {
  return String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
}
function corsHeaders(origin, env) {
  const h = { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
  if (origin && allowed(env).includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}
function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
function strava(env) { return String(env.STRAVA_BASE || 'https://www.strava.com').replace(/\/$/, ''); }
function randomId(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- OAuth ----------
function safeReturn(raw, env) {
  try {
    const u = new URL(raw);
    if (!allowed(env).includes(u.origin)) return null;
    u.hash = '';
    return u.toString();
  } catch { return null; }
}

async function authStart(url, env) {
  const ret = safeReturn(url.searchParams.get('return') || '', env);
  if (!ret) throw new HttpError(400, 'bad_return');
  const state = randomId(24);
  await env.TROT_KV.put('st:' + state, ret, { expirationTtl: STATE_TTL });
  const auth = new URL(strava(env) + '/oauth/authorize');
  auth.search = new URLSearchParams({
    client_id: env.STRAVA_CLIENT_ID,
    redirect_uri: url.origin + '/auth/callback',
    response_type: 'code',
    approval_prompt: 'auto',
    scope: 'read,activity:read_all',
    state,
  }).toString();
  return Response.redirect(auth.toString(), 302);
}

async function authCallback(url, env) {
  const state = url.searchParams.get('state') || '';
  const ret = state ? await env.TROT_KV.get('st:' + state) : null;
  if (!ret) return new Response('Deze koppellink is verlopen. Ga terug naar Trøt en probeer opnieuw.', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  await env.TROT_KV.delete('st:' + state);
  const back = (frag) => Response.redirect(ret + '#' + frag, 302);
  const code = url.searchParams.get('code');
  const scope = url.searchParams.get('scope') || '';
  if (url.searchParams.get('error') || !code) return back('strava_error=denied');
  if (!scope.split(',').some((s) => s === 'activity:read' || s === 'activity:read_all')) return back('strava_error=scope');
  const tok = await tokenRequest(env, { grant_type: 'authorization_code', code });
  if (!tok || !tok.access_token || !tok.athlete) return back('strava_error=token');
  const athleteId = String(tok.athlete.id);
  await env.TROT_KV.put('t:' + athleteId, JSON.stringify({ access_token: tok.access_token, refresh_token: tok.refresh_token, expires_at: tok.expires_at }));
  const sid = randomId(32);
  await env.TROT_KV.put('s:' + (await sha256(sid)), athleteId, { expirationTtl: SESSION_TTL });
  return back('strava=' + sid);
}

async function tokenRequest(env, params) {
  const r = await fetch(strava(env) + '/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...params }).toString(),
  });
  if (!r.ok) return null;
  return r.json();
}

async function session(req, env) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(req.headers.get('Authorization') || '');
  if (!m) throw new HttpError(401, 'no_session');
  const key = 's:' + (await sha256(m[1]));
  const athleteId = await env.TROT_KV.get(key);
  if (!athleteId) throw new HttpError(401, 'no_session');
  return { athleteId, key };
}

async function accessToken(env, athleteId) {
  const raw = await env.TROT_KV.get('t:' + athleteId);
  if (!raw) throw new HttpError(401, 'no_session');
  const t = JSON.parse(raw);
  if (t.expires_at - 120 > Date.now() / 1000) return t.access_token;
  const n = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: t.refresh_token });
  if (!n || !n.access_token) throw new HttpError(401, 'refresh_failed');
  await env.TROT_KV.put('t:' + athleteId, JSON.stringify({ access_token: n.access_token, refresh_token: n.refresh_token || t.refresh_token, expires_at: n.expires_at }));
  return n.access_token;
}

async function api(env, token, path) {
  const r = await fetch(strava(env) + '/api/v3' + path, { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401) throw new HttpError(401, 'strava_unauthorized');
  if (r.status === 429) throw new HttpError(429, 'strava_rate_limit');
  if (!r.ok) throw new HttpError(502, 'strava_' + r.status);
  return r.json();
}

async function logout(req, env) {
  if (req.method !== 'POST') throw new HttpError(405, 'method');
  const { athleteId, key } = await session(req, env);
  try {
    const tok = await accessToken(env, athleteId);
    await fetch(strava(env) + '/oauth/deauthorize', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'access_token=' + encodeURIComponent(tok) });
  } catch { /* tokens worden hoe dan ook gewist */ }
  await env.TROT_KV.delete(key);
  await env.TROT_KV.delete('t:' + athleteId);
  return { ok: true };
}

// ---------- data ----------
function shape(a) {
  return {
    id: a.id,
    name: a.name,
    sport_type: a.sport_type || a.type,
    start_local: a.start_date_local,
    summary: { distance: a.distance, moving_time: a.moving_time, elapsed_time: a.elapsed_time, elevation_gain: a.total_elevation_gain },
  };
}

async function activities(req, url, env) {
  const { athleteId } = await session(req, env);
  const token = await accessToken(env, athleteId);
  const n = Math.min(200, Math.max(1, parseInt(url.searchParams.get('first') || '100', 10) || 100));
  const list = await api(env, token, '/athlete/activities?per_page=' + n + '&page=1');
  return { activities: list.map(shape) };
}

async function bestEfforts(req, url, env) {
  const { athleteId } = await session(req, env);
  const token = await accessToken(env, athleteId);
  const years = (url.searchParams.get('years') || '').split(',').map((y) => parseInt(y, 10)).filter((y) => y > 2000);
  const from = years.length ? Math.min(...years) : new Date().getUTCFullYear() - 1;
  const after = Math.floor(Date.UTC(from, 0, 1) / 1000);
  const runs = [];
  for (let page = 1; page <= 3; page++) {
    const list = await api(env, token, '/athlete/activities?per_page=200&page=' + page + '&after=' + after);
    list.forEach((a) => { if (/run/i.test(a.sport_type || a.type || '') && a.distance >= 5000) runs.push(a); });
    if (list.length < 200) break;
  }
  // Snelste runs eerst: die bevatten het vaakst een beste inspanning.
  runs.sort((a, b) => (b.average_speed || 0) - (a.average_speed || 0));
  const efforts = [];
  let calls = 0, pending = 0;
  for (const a of runs) {
    const ck = 'be:' + athleteId + ':' + a.id;
    let cached = await env.TROT_KV.get(ck);
    if (cached == null) {
      if (calls >= MAX_DETAIL_CALLS) { pending++; continue; }
      calls++;
      const d = await api(env, token, '/activities/' + a.id + '?include_all_efforts=false');
      const be = (d.best_efforts || []).filter((e) => BE_MAP[e.name]).map((e) => ({ best_effort_type: BE_MAP[e.name], value: e.elapsed_time, date: String(e.start_date_local || a.start_date_local).slice(0, 10) }));
      cached = JSON.stringify(be);
      await env.TROT_KV.put(ck, cached, { expirationTtl: 60 * 60 * 24 * 400 });
    }
    JSON.parse(cached).forEach((e) => efforts.push(e));
  }
  return { efforts, pending };
}
