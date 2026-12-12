// node --test scripts/
const test = require('node:test');
const assert = require('node:assert');
const { makePlayerMatcher, rankTeams, playoffBrackets } = require('./data');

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
