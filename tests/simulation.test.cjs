const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync('docs/simulation.js', 'utf8') + '\nthis.Game = ContainmentGame;', context);
const population = Object.freeze({ A: 10000, B: 10000, C: 10000 });
function game(homePopulation = 10000) {
  const districts = ['A', 'B', 'C'].map((code, i) => ({ code, province: code, bounds: [i * 190, 0, i * 190, 0] }));
  const g = new context.Game(districts, { ...population, A: homePopulation }, new Map(districts.map(d => [d.code, new Map()])), 'A', () => 0);
  // Keep fixtures running without adding infections, evacuations or victory.
  g.outbreaks = [{ code: 'C', reportTurn: 999, confirmTurn: 1000 }];
  return g;
}
const strengths = g => Array.from(g.units, u => u.strength);

test('designated evacuation corridor transfers residents only to its destination', () => {
  const g = game();
  g.neighbors.set('A', new Map([['B', true], ['C', true]]));
  g.outbreaks = [{ code: 'A', reportTurn: 0, confirmTurn: 999 }];
  g.queueBlockade('A', 'corridor', 'B');
  const before = ['A', 'B', 'C'].map(code => g.districts.get(code).healthy);
  const nationalBefore = g.totals().healthy;
  g.advance();
  const moved = g.districts.get('A').evacuated;
  assert.ok(moved > 0);
  assert.equal(g.districts.get('A').healthy, before[0] - moved);
  assert.equal(g.districts.get('B').healthy, before[1] + moved);
  assert.equal(g.districts.get('C').healthy, before[2]);
  assert.equal(g.totals().healthy, nationalBefore);
});

test('initial accounting preserves source population and handles shortages in ID order', () => {
  const g = game();
  assert.deepEqual(strengths(g), [600, 600, 600]);
  assert.equal(g.reserve, 1800);
  assert.equal(g.districts.get('A').healthy, 6400);
  assert.equal(g.totals().survivors, 30000);
  assert.equal(population.A, 10000);
  for (const [n, expected, reserve] of [[0, [0,0,0], 0], [850, [600,250,0], 0], [2000,[600,600,600],200]]) {
    const shortage = game(n);
    assert.deepEqual(strengths(shortage), expected);
    assert.equal(shortage.reserve, reserve);
    assert.equal(shortage.districts.get('A').healthy, 0);
  }
});

test('reservations cancel separately; travel cannot be changed and arrival ends movement', () => {
  const g = game(), u = g.units[0];
  g.queueDeployment(1, 'B');
  assert.equal(u.target, null);
  g.cancelUnitOrder(1);
  g.advance();
  assert.equal(u.location, 'A');
  g.queueDeployment(1, 'B');
  g.advance();
  assert.equal(u.target, 'B');
  assert.equal(u.departure, 1);
  assert.equal(u.arrival, 7);
  g.queueDeployment(1, 'C'); g.queueWithdrawal(1); g.queueManpower(1, 'resupply', 'A'); g.queueManpower(1, 'recruit', 'A'); g.cancelUnitOrder(1);
  assert.equal(u.order, null);
  while (u.target) g.advance();
  assert.equal(u.location, 'B');
  assert.equal(u.target, null);
  g.advance();
  assert.equal(u.location, 'B');
  g.queueDeployment(1, 'C');
  assert.equal(g.travelTurns(u, 'C'), 6); // Origin is B, not headquarters A.
  g.advance();
  while (u.target) g.advance();
  assert.equal(u.location, 'C');
});

test('return travels to headquarters without automatic resupply; remote resupply is rejected', () => {
  const g = game(), u = g.units[0];
  u.location = 'B';
  g.queueManpower(1, 'resupply', 'B');
  assert.equal(u.order, null);
  g.queueWithdrawal(1);
  g.advance();
  assert.equal(u.location, 'B');
  assert.equal(u.target, 'A');
  while (u.target) g.advance();
  assert.equal(u.location, 'A');
  assert.equal(u.strength, 600);
  assert.equal(g.reserve, 1800);
  g.queueManpower(1, 'resupply', 'B');
  g.advance();
  assert.equal(u.strength, 1000);
  assert.equal(g.reserve, 1400);
  for (let i = 0; i < 5; i++) g.advance();
  assert.equal(g.reserve, 1400);
});

test('shared reserve resolves by ID even with reversed array and reservation order', () => {
  const g = game();
  g.reserve = 500;
  g.units.reverse();
  for (const id of [3,2,1]) g.queueManpower(id, 'resupply', 'A');
  g.advance();
  assert.deepEqual([...g.units].sort((a,b)=>a.id-b.id).map(u=>u.strength), [1000,700,600]);
  assert.equal(g.reserve, 0);
});

test('recruitment checks selected location, rechecks civilians, respects limit and ID priority', () => {
  const g = game();
  g.queueManpower(1, 'recruit', 'A');
  assert.equal(g.units[0].order, null);
  g.units.forEach(u => { u.location = 'B'; });
  g.queueManpower(1, 'recruit', 'C');
  assert.equal(g.units[0].order, null);
  for (const id of [3,2,1]) {
    g.queueManpower(id, 'recruit', 'B');
    g.queueManpower(id, 'recruit', 'B');
  }
  g.districts.get('B').healthy = 250;
  const before = g.totals().survivors;
  g.advance();
  assert.deepEqual(strengths(g), [800,650,600]);
  assert.equal(g.districts.get('B').healthy, 0);
  assert.equal(g.totals().survivors, before);
  g.units[0].strength = 990;
  g.districts.get('B').healthy = 100;
  g.queueManpower(1, 'recruit', 'B');
  g.advance();
  assert.equal(g.units[0].strength, 1000);
  assert.equal(g.districts.get('B').healthy, 90);
});

test('new movement and manpower reservations replace each other, never stack', () => {
  const g = game(), u = g.units[0];
  g.queueManpower(1, 'resupply', 'A');
  g.queueDeployment(1, 'B');
  assert.equal(u.order.type, 'move');
  g.queueManpower(1, 'resupply', 'A');
  assert.equal(u.order.type, 'resupply');
  g.advance();
  assert.equal(u.target, null);
  assert.equal(u.strength, 1000);
  u.location = 'B';
  u.strength = 600;
  g.queueManpower(1, 'recruit', 'B');
  g.queueWithdrawal(1);
  g.advance();
  assert.equal(u.target, 'A');
  assert.equal(u.strength, 600);
});

test('combat uses arrived active strength, including headquarters defense, and logs gross suppression', () => {
  const g = game();
  g.units[0].target = 'B'; g.units[0].departure = 0; g.units[0].arrival = 5;
  g.units[1].strength = 0;
  g.infect('A', 10000);
  const initial = g.districts.get('A').infected;
  g.advance();
  const record = g.combat.get('A');
  const removed = Math.floor((450 + Math.ceil(initial * .25)) * .6);
  assert.equal(record.suppressed, removed);
  assert.deepEqual(Array.from(record.losses, l=>[l.id,l.amount]), [[3,6]]);
  assert.equal(g.units[0].strength, 600);
  assert.equal(g.units[1].strength, 0);
  assert.equal(g.units[2].strength, 594);
  const remaining = initial - removed, healthy = 0;
  const growth = Math.max(1, Math.floor(remaining * .77 * healthy / (healthy + remaining) * (1-.15*.65) * .26**.6));
  assert.equal(g.districts.get('A').infected, remaining + Math.min(healthy,growth));
  assert.equal(g.reserve, 1800);
});

test('arrival and local recruitment participate in same-turn combat; records clear next turn', () => {
  const g = game(), u = g.units[0];
  u.target = 'B'; u.arrival = 1; u.departure = 0;
  g.infect('B', 2);
  g.advance();
  assert.equal(u.location, 'B');
  assert.equal(u.target, null);
  assert.equal(g.combat.get('B').suppressed, 2);
  assert.equal(u.strength, 594);
  g.advance();
  assert.equal(g.combat.size, 0);
  assert.equal(u.strength, 594);
  g.queueManpower(1, 'recruit', 'B');
  g.infect('B', 1);
  g.advance();
  assert.equal(u.strength, 787); // 594 + 200 - floor(794*.01).
  assert.equal(g.combat.get('B').losses[0].amount, 7);
});

test('fractional strength changes suppression and growth with original infection formula', () => {
  const g = game();
  g.units[0].location = 'B'; g.units[0].strength = 333;
  const b = g.districts.get('B');
  g.infect('B', 4000);
  g.advance();
  const removed = Math.floor(1450 * .333);
  const remaining = 4000 - removed;
  const growth = Math.max(1, Math.floor(remaining * .77 * (6000 / (6000 + remaining)) * (1 - .15 * .65) * .26**.333));
  assert.equal(g.combat.get('B').suppressed, removed);
  assert.equal(b.infected, remaining + growth);
  assert.notEqual(4000 - b.infected, removed);
});

test('zero suppression causes no loss; one soldier can be lost without deleting slot', () => {
  const g = game(), u = g.units[0];
  u.location = 'B'; u.strength = 1;
  g.infect('B', 1);
  g.advance();
  assert.equal(g.combat.has('B'), false);
  assert.equal(u.strength, 1);
  g.infect('B', 3000);
  g.advance();
  assert.equal(u.strength, 0);
  assert.equal(g.units.length, 3);
  assert.equal(g.combat.get('B').losses[0].amount, 1);
  g.queueManpower(1, 'recruit', 'B');
  assert.equal(u.order.type, 'recruit');
});

test('resupply is applied before home combat and never draws civilians', () => {
  const g = game();
  g.queueManpower(1, 'resupply', 'A');
  g.infect('A', 1);
  const healthy = g.districts.get('A').healthy;
  g.advance();
  assert.equal(g.units[0].strength, 990);
  assert.equal(g.reserve, 1400);
  assert.equal(g.districts.get('A').healthy, healthy);
  assert.deepEqual(Array.from(g.combat.get('A').losses,l=>l.amount), [10,6,6]);
});

test('civilian defeat remains independent of military survivors; terminal game blocks orders', () => {
  const g = game(3600);
  g.districts.get('B').healthy = 0;
  g.districts.get('C').healthy = 0;
  g.districts.get('B').infected = 100;
  g.advance();
  assert.equal(g.outcome, 'lost');
  assert.equal(g.totals().survivors, 3600);
  g.queueDeployment(1, 'B'); g.queueWithdrawal(1); g.queueManpower(1, 'resupply', 'A'); g.queueBlockade('B', 'closed');
  assert.equal(g.units[0].order, null);
  assert.equal(g.orders.size, 0);
  g.advance();
  assert.equal(g.turn, 1);
  const fresh = game();
  assert.equal(fresh.combat.size, 0);
  assert.equal(fresh.reserve, 1800);
  assert.equal(fresh.turn, 0);
  assert.ok(fresh.units.every(u=>!u.target && !u.order));
});

test('zero civilians loses even if headquarters troops clear the last infection', () => {
  const g = game(3600);
  g.districts.get('B').healthy = 0;
  g.districts.get('C').healthy = 0;
  g.districts.get('A').infected = 1;
  g.advance();
  assert.equal(g.totals().infected, 0);
  assert.ok(g.totals().survivors > 0);
  assert.equal(g.outcome, 'lost');
});
