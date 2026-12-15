// node --test scripts/
const test = require('node:test');
const assert = require('node:assert');
const {
  makePlayerMatcher, rankTeams, playoffBrackets, resultFor, pointsFor, isSubAppearance, playerStats,
  loadArchive, archiveFile,
} = require('./data');

test('decisions distinguish regulation losses, overtime losses, wins and ties', () => {
  const game = { winner: 'A', ot: true };
  assert.equal(resultFor(game, 'A'), 'W');
  assert.equal(resultFor(game, 'B'), 'OTL');
  assert.equal(resultFor({ ...game, ot: false }, 'B'), 'L');
  assert.equal(resultFor({ tie: true, ot: true }, 'B'), 'T');
});

test('points use the supplied rules and ignore regulation losses', () => {
  assert.equal(pointsFor({ w: 3, l: 4, otl: 2, t: 1 }, { win: 3, otLoss: 2, tie: 1 }), 14);
});

test('sub appearances include explicit subs and games outside any roster team', () => {
  const player = { teams: ['A', 'B'] };
  assert.strictEqual(isSubAppearance(player, { team: 'B' }), false);
  assert.strictEqual(isSubAppearance(player, { team: 'A', sub: true }), true);
  assert.strictEqual(isSubAppearance(player, { team: 'C' }), true);
});

test('roster rows separate teams, omit subs and restrict goal shares to regular-season sheet goals', () => {
  const teams = new Map([
    ['A', { gf: 7, rinkGf: 3 }], ['B', { gf: 5, rinkGf: 0 }], ['C', { gf: 2, rinkGf: 2 }],
  ]);
  const games = new Map([[1, {}], [2, {}], [3, { playoff: true }], [4, { played: true }]]);
  const player = {
    team: 'A',
    teams: ['A', 'B', 'C'],
    log: new Map([
      [1, { team: 'A', goals: 2, soGoals: 1, pim: 0 }],
      [2, { team: 'B', goals: 1, soGoals: 0, pim: 2 }],
      [3, { team: 'A', goals: 1, soGoals: 0, pim: 4 }],
      [4, { team: 'B', goals: 3, soGoals: 1, pim: 2, sub: true }],
    ]),
  };
  const { statsByTeam: rows, stats, teamGoalPct } = playerStats(player, teams, games);
  assert.strictEqual(teamGoalPct, 0.5);
  assert.deepStrictEqual(stats.total, { goals: 7, soGoals: 2, pim: 8, subGames: 1 });
  assert.deepStrictEqual(stats.sub, { goals: 3, soGoals: 1, pim: 2, subGames: 1 });
  assert.deepStrictEqual(rows.get('A'), { goals: 3, soGoals: 1, pim: 4, regGoals: 2, share: 0.5 });
  assert.deepStrictEqual(rows.get('B'), { goals: 1, soGoals: 0, pim: 2, regGoals: 1, share: 0.2 });
  assert.strictEqual(rows.get('C').share, null);
});

function mockArchive(t, fixture) {
  const fs = require('node:fs');
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...args) =>
    file === archiveFile(999) ? JSON.stringify({ season: 999, roster: [], scheduleNotes: [], subs: [], events: [], ...fixture }) : read(file, ...args));
}

test('players listed only as starting goalies have zero scoring totals', (t) => {
  mockArchive(t, {
    games: [{ num: 1, played: true, tie: true, home: 'A', away: 'B', homeScore: 0, awayScore: 0,
      homeGoalie: 'First', awayGoalie: 'Second' }],
  });
  const { players } = loadArchive(999);
  assert.strictEqual(players.length, 2);
  for (const p of players) assert.deepStrictEqual(p.stats.total, { goals: 0, soGoals: 0, pim: 0, subGames: 0 });
});

test('archive loads isolate warnings and preserve duplicate game lookup behavior', (t) => {
  const game = { num: 1, home: 'A', away: 'B' };
  mockArchive(t, {
    roster: [{ team: 'A', name: 'Test' }],
    games: [game, { ...game, playoff: true }],
    events: [{ game: 1, player: 'Test', team: 'A', type: 'Goal', qty: 1 }],
  });
  const first = loadArchive(999);
  const notes = [...first.warnings];
  const second = loadArchive(999);
  assert.ok(notes.includes('Duplicate game #1'));
  assert.notStrictEqual(first.warnings, second.warnings);
  assert.deepStrictEqual(first.warnings, notes);
  assert.strictEqual(first.gameByNum.get(1), first.games[0]);
  assert.strictEqual(first.players[0].statsByTeam.get('A').regGoals, 1);
  assert.strictEqual(first.players[0].teamGoals, 0);
});

test('maps short and nickname forms to roster names', () => {
  const notes = [];
  const canon = makePlayerMatcher(
    [{ name: 'Matthew Angarone', team: 'Reapers' }, { name: 'Jeffrey Truszkowski', team: 'Sk8Balls' }],
    (m) => notes.push(m),
  );
  assert.equal(canon('Matt Angarone', 'Reapers'), 'Matthew Angarone');
  assert.equal(canon('Jefffrey Truszkowski', 'Sk8Balls'), 'Jeffrey Truszkowski');
  assert.equal(canon('Nobody Here', 'Reapers'), 'Nobody Here');
  assert.equal(notes.length, 2);
});

test('initials as a first name match the full first name', () => {
  const notes = [];
  const canon = makePlayerMatcher([{ name: 'JP Stabner', team: 'Sk8Balls' }, { name: 'Robert Kim', team: 'Reapers' }], (m) => notes.push(m));
  assert.equal(canon('John Stabner', 'Sk8Balls'), 'JP Stabner');
  assert.equal(canon('Robert Stabner', 'Sk8Balls'), 'Robert Stabner'); // first letter differs
  assert.equal(canon('Rk Kim', 'Reapers'), 'Robert Kim');
  assert.equal(notes.length, 2);
});

test('breaks ties head to head before overall wins and goal difference', () => {
  const P = { win: 2, otLoss: 1, tie: 1 };
  const t = (name, pts, w, diff, h2h) => ({ name, pts, pct: pts / 30, w, diff, gf: 0, h2h: new Map(Object.entries(h2h)) });
  const rec = (w, l, gf, ga) => ({ w, l, otl: 0, t: 0, gf, ga });
  const names = (list) => rankTeams(list, P).map((x) => x.name);
  // Fewer wins and a worse goal difference, but won the game between them.
  assert.deepEqual(names([
    t('Whalers', 6, 3, -25, { Kodiaks: rec(0, 1, 3, 4) }),
    t('Kodiaks', 6, 2, -56, { Whalers: rec(1, 0, 4, 3) }),
    t('Top', 20, 10, 0, {}),
  ]), ['Top', 'Kodiaks', 'Whalers']);
  // Split head to head: head-to-head goal difference decides.
  assert.deepEqual(names([
    t('A', 10, 5, 50, { B: rec(1, 1, 3, 5) }),
    t('B', 10, 5, -50, { A: rec(1, 1, 5, 3) }),
  ]), ['B', 'A']);
});

test('puts playoff games into brackets of four seeds: semis, then the final', () => {
  const standings = 'ABCDEFGH'.split('').map((name) => ({ name }));
  const g = (num, home, away, extra) => ({ num, home, away, playoff: true, ...extra });
  const games = [
    g(1, 'B', 'D'), g(2, 'A', 'C'), g(3, 'E', 'G'), g(4, 'F', 'H'),
    g(5, 'A', 'B'), g(6, '', '', { tbd: true }), g(7, 'A', 'E'),
    { num: 0, home: 'A', away: 'B' }, // regular season
  ];
  const notes = [];
  const [top, second] = playoffBrackets(standings, games, ['Top', 'Second'], (m) => notes.push(m));
  assert.deepEqual(top.semis.map((x) => x.num), [2, 1]); // 1 v 3 first
  assert.equal(top.final.num, 5);
  assert.equal(games[4].round, 'Final');
  assert.equal(games[0].bracket, 'Top');
  assert.deepEqual(second.semis.map((x) => x.num), [3, 4]);
  assert.equal(second.final, null);
  assert.equal(notes.length, 1); // game 7 crosses brackets
  assert.deepEqual(playoffBrackets(standings, [games[7]], ['Top']), []);
});

test('spots "[Highlights]" videos', () => {
  const { isHighlights } = require('./data');
  assert.ok(isHighlights('[Highlights] 2026.12.14 Sk8balls vs Clockwork Orange'));
  assert.ok(!isHighlights('2026-12-14 - Sk8Balls vs Clockwork Orange'));
});
