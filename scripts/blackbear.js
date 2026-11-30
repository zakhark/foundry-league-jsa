// Links our games to their streams on Black Bear TV (blackbearsports.tv/watch/<id>).
//
//   npm run blackbear       (CI runs this before every build)
//
// Asks Black Bear TV's events API for the adult-league games at our rinks that
// can be watched now (finished or live), matches them to our games by date and
// teams, and saves the watch IDs in data/blackbear.json (not committed) for the
// build. Black Bear TV keeps games for about 30 days, so this list is the
// source of truth: a game that's gone from it gets no link.
//
// It gets an API key the way blackbearsports.tv's own pages do: it sends the
// site's channel key to /api/get_api_key, which hands out a fresh key each time
// (a fixed key stopped working on 2026-11-28). The channel key is kept out of
// the code, like the sheet ID: BLACKBEAR_CHANNEL_KEY in .env locally, and the
// BLACKBEAR_CHANNEL_KEY repository secret in GitHub Actions.
//
// Best effort: with no key, or if the API fails, it saves an empty list and
// exits normally, so the site builds without Black Bear TV links.
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { load } = require('./data');
const { norm } = require('./game-center');

const BB = config.blackbear;
// Each request gives up after this, so a slow API can't hold up the build.
const TIMEOUT_MS = 10000;

// A fresh API key for this run, from the site's channel key.
async function getApiKey(channelKey, timeoutMs = TIMEOUT_MS) {
  const res = await fetch(`${BB.api}/api/get_api_key`, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ channel_key: channelKey }),
  });
  if (!res.ok) throw new Error(`API key request: HTTP ${res.status}`);
  const key = (await res.json()).data?.api_key;
  if (!key) throw new Error('API key request: no key in the reply');
  return key;
}

// Every event at one rink, page by page: [{ id, name: "Away @ Home", event_utc_ts }, ...]
async function fetchEvents(key, location) {
  const events = [];
  for (let offset = 0; ; offset += 100) {
    const q = new URLSearchParams({ limit: 100, offset, sort_direction: 'desc', location, recursively_categories: 1, api_key: key });
    q.append('categories[]', BB.category);
    for (const s of ['finished', 'live']) q.append('stream_status[]', s);
    const res = await fetch(`${BB.api}/api/events?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`events request: HTTP ${res.status}`);
    const { data, meta } = await res.json();
    events.push(...data);
    if (!data.length || events.length >= meta.total) return events;
  }
}

async function main() {
  const D = load(config.dataFile, { rink: false });
  const result = { _comment: 'Black Bear TV watch IDs by game number. Written by "npm run blackbear"; not committed.', season: D.season, games: {} };
  const save = () => {
    fs.mkdirSync(path.dirname(BB.file), { recursive: true });
    fs.writeFileSync(BB.file, `${JSON.stringify(result, null, 2)}\n`);
  };
  const channelKey = process.env.BLACKBEAR_CHANNEL_KEY;
  if (!channelKey) {
    console.log('No BLACKBEAR_CHANNEL_KEY set; skipping Black Bear TV links.');
    return save();
  }
  const key = await getApiKey(channelKey);

  const events = [];
  for (const location of BB.locations) events.push(...(await fetchEvents(key, location)));
  const team = (name) => { const n = norm(name); return norm(BB.teamNames[name] || '') || n; };
  const pair = (a, b) => [team(a), team(b)].sort().join('|');
  const ymd = (ts) => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: config.timeZone });
  for (const e of events) {
    const [away, home] = String(e.name).split(' @ ');
    if (!home || !Number.isInteger(e.id)) continue;
    const g = D.games.find((x) => x.date && !x.tbd && x.date.toISOString().slice(0, 10) === ymd(e.event_utc_ts) && pair(x.away, x.home) === pair(away, home));
    if (g) result.games[g.num] = e.id;
  }
  save();
  console.log(`${events.length} event(s) on Black Bear TV; ${Object.keys(result.games).length} of them are our games. Saved to ${BB.file}.`);
}

if (require.main === module) {
  main().catch((e) => {
    // Never stop the build over this, but don't leave an old list behind either.
    fs.rmSync(BB.file, { force: true });
    console.warn(`Black Bear TV links skipped: ${e.message}`);
  });
}

module.exports = { getApiKey };
