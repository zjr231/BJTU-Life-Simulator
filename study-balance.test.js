'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('./game.js');
const rng = require('./rng.js');
const saves = require('./save.js');

function next(result) {
  assert.ok(result.ok, result.reason);
  return result.state;
}
function roundtrip(state) {
  const values = new Map();
  const slots = saves.createSlotService({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  });
  const saved = slots.save(state, 1);
  assert.ok(saved.ok, saved.reason);
  assert.deepEqual(next(slots.load(1)), state);
}
function studied(seed, visits) {
  const start = game.createGame({ seed });
  let s = next(game.chooseBudget(start, game.currentGrant(start).budget));
  const ids = game.coursesForTerm(1, s.background.id, s.background.major).slice(0, 3).map(x => x.id);
  s = next(game.selectCourses(s, ids));
  for (let i = 0; i < visits; i++) {
    if (!i) s = next(game.meetZhouNingAtLibrary(s));
    s = next(game.submitLibraryStudy(s, { answers: [1, 2, 3] }));
    s = next(game.finishLibraryStudy(s, 'leave'));
    while (s.pendingEvent) s = next(game.submitEventChoice(s, 'later'));
  }
  return s;
}

test('高档课堂按 26 点精力校验，沿用 30 点收益曲线再加成，未达成本不抽随机数', () => {
  const s = { ...game.createGame(), energy: 26 };
  const preview = game.previewActionInvestment(s, 'study', 26);
  assert.deepEqual([preview.effect.time, preview.effect.energy, preview.effect.preparation], [3, 26, 31]);
  const after = next(game.executeAction(s, 'study', { investment: 26 }));
  assert.equal(after.energy, 0);
  assert.equal(after.history.at(-1).investment.spent, 26);
  assert.equal(game.executeAction(s, 'study', { investment: 30 }).ok, false);
  const poor = { ...s, energy: 25 };
  const rejected = game.executeAction(poor, 'study', { investment: 26 });
  assert.equal(rejected.ok, false);
  assert.strictEqual(rejected.state, poor);
});

test('旧高档记录与新档位可在同一存档内精确重放', () => {
  const seed = 'legacy-high';
  const old = next(game.replay({ seed, economy: { grants: [{ term: 1, allowance: 6000 }] }, commands: [
    { operation: 'executeAction', id: 'study', npcCastVersion: 2, npcSupportVersion: 1, relationshipVersion: 1, investment: 30, extra: 'materials' }
  ] }));
  assert.deepEqual([old.energy, old.preparation], [50, 21.83]);
  roundtrip(old);
  const mixed = next(game.executeAction(old, 'study', { investment: 26, npcSupportVersion: 1, npcCastVersion: 2 }));
  assert.equal(mixed.energy, 24);
  roundtrip(mixed);
});

test('自习关联仅补不同题干的同课程变式，新旧试卷与答题草稿各自重放', () => {
  const seed = 'p0-1-0001';
  const s = studied(seed, 1);
  const original = game.generateExam(s.selectedCourses, seed + ':exam:1:' + s.selectedCourses.join(','), rng);
  const newer = next(game.beginExam(s));
  const old = next(game.replay({ seed, commands: [...s.history.map(e => e.command), { operation: 'beginExam' }] }));
  assert.deepEqual(old.exam, original);
  assert.deepEqual(newer.rng, s.rng);
  assert.deepEqual(newer.exam.questions.map(q => q.courseId), original.questions.map(q => q.courseId));
  const item = newer.exam.questions[2];
  const practiced = s.history.find(e => e.libraryStudy).libraryStudy.questions.find(q => q.courseId === item.courseId);
  assert.equal(item.templateId, 'calculus:1');
  assert.equal(practiced.methodId, 'math-2');
  assert.notEqual(item.prompt, practiced.prompt);
  for (const state of [newer, old]) roundtrip(next(game.updateExamAnswers(state, [0, null, 3, null, null])));
  const bad = structuredClone(newer);
  bad.history.at(-1).command.practiceVersion = 2;
  assert.equal(game.validateState(bad).ok, false);
});

test('无自习保留原卷，两次自习最多补两道，不新增原题或重复模板', () => {
  let edits = 0, unchanged = 0;
  for (let i = 0; i < 40; i++) {
    const seed = 'balance-' + i;
    const s = studied(seed, 2);
    const practice = s.history.filter(e => e.libraryStudy).flatMap(e => e.libraryStudy.questions);
    const before = next(game.beginExam(studied(seed, 0))).exam.questions;
    const after = next(game.beginExam(s)).exam.questions;
    const changed = after.filter((q, j) => q.id !== before[j].id);
    assert.equal(after.length, 5);
    assert.deepEqual(after.map(q => q.courseId), before.map(q => q.courseId));
    assert.ok(changed.length <= 2);
    assert.equal(new Set(after.map(q => q.templateId || q.id)).size, 5);
    for (const q of changed) assert.ok(!practice.some(p => p.prompt === q.prompt));
    edits += changed.length;
    if (!changed.length) unchanged++;
  }
  assert.ok(edits > 0 && unchanged > 0);
});
