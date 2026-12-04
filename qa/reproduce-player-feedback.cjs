'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright-core');
const game = require('../game.js');
const developer = require('../developer-tools.js');

const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:48791';
const evidence = process.argv[2];
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.ico': 'image/x-icon' };

async function openPage(browser, emulation, delayAsset) {
  const page = await browser.newPage({ ...emulation, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*', async route => {
    const request = new URL(route.request().url());
    if (request.origin !== origin) return route.abort();
    const relative = request.pathname === '/' ? '/index.html' : decodeURIComponent(request.pathname);
    const file = path.resolve(root, '.' + relative);
    if (!file.startsWith(root + path.sep) || !mime[path.extname(file)] || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      return route.fulfill({ status: 404, body: '' });
    }
    if (request.pathname === delayAsset) await new Promise(resolve => setTimeout(resolve, 1250));
    return route.fulfill({ path: file, contentType: mime[path.extname(file)] });
  });
  await page.goto(origin + '/?debug=1');
  return { page, errors };
}

function mobile(width, height) {
  return { ...devices['iPhone 13'], viewport: { width, height } };
}

// Seed an isolated game using the same fixture builder as the developer panel.
async function seed(page, term, known = []) {
  await page.evaluate(({ term, known }) => {
    coachProgress = { 'start-new': 1, 'map-place': 1, 'action-confirm': 1, 'semester-end': 1 };
    hideCoach();
    state = CampusDeveloperTools.semester(null, term).state;
    for (const id of known) state = CampusDeveloperTools.person(state, id, 10).state;
    hideStartMenu();
    resetAnimalSystem();
    renderState();
    resumePhase();
  }, { term, known });
}

async function capture(page, name) {
  if (evidence) await page.screenshot({ path: path.join(evidence, name + '.png'), scale: 'css' });
}

async function coachCase(browser) {
  for (const [width, height] of [[390, 844], [844, 390]]) {
    const { page, errors } = await openPage(browser, mobile(width, height));
    await seed(page, 2);
    if (width < height) await page.locator('#mapPortraitContinue').tap();
    await page.locator('#coachBubble.is-above').waitFor();
    const result = await page.evaluate(() => {
      const bubble = document.querySelector('#coachBubble');
      const target = document.querySelector('.coach-target');
      const tip = bubble.getBoundingClientRect();
      const button = target.getBoundingClientRect();
      const arrow = getComputedStyle(bubble, '::after');
      const arrowX = tip.left + bubble.clientLeft + parseFloat(arrow.left)
        + parseFloat(arrow.width) / 2 + new DOMMatrixReadOnly(arrow.transform).m41;
      return { place: target.dataset.place, arrowX: Math.round(arrowX),
        targetX: Math.round(button.left + button.width / 2), targetLeft: Math.round(button.left),
        targetRight: Math.round(button.right) };
    });
    assert.equal(result.place, 'yifu');
    assert.ok(result.arrowX >= result.targetLeft && result.arrowX <= result.targetRight,
      'the arrow should point at the highlighted button');
    await capture(page, 'bug-01-coach-' + width);
    await page.locator('#coachNext').tap();
    await page.locator('#coachLayer').waitFor({ state: 'hidden' });
    console.log('BUG-01', JSON.stringify({ width, height, ...result }));
    assert.deepEqual(errors, []);
    await page.close();
  }
}

async function hospitalCase(browser) {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 850 } });
  await page.keyboard.press('Backquote');
  await page.locator('[data-dev-action=create]').click();
  await page.locator('#developerTab1').click();
  await page.locator('#devSemester').selectOption('2');
  await page.locator('[data-dev-action=semester]').click();
  await page.locator('#developerTab0').click();
  const fields = page.locator('[data-dev-form=resources]');
  await fields.locator('[name=fitness]').fill('25');
  await fields.locator('[name=time]').fill('1');
  await fields.locator('button[type=submit]').click();
  await page.locator('[data-dev-action=close]').click();

  await page.locator('[data-place=hospital]').click();
  await page.locator('[data-action-id=sickVisit] summary').click();
  const cost = await page.locator('#investment-cost-action-sickVisit').innerText();
  await page.locator('[data-action=sickVisit]').click();
  assert.match(await page.locator('#dialogTitle').innerText(), /看病开药/);
  const resultText = await page.locator('#dialogBody .investment-actual').innerText();
  assert.match(resultText, /体能 \+5/);
  await page.locator('[data-dialog-action=eventContinue]').click();
  const after = await page.evaluate(() => ({ fitness: state.fitness, time: state.time, sick: game.isSick(state) }));
  assert.deepEqual(after, { fitness: 30, time: 0, sick: false });
  assert.doesNotMatch(cost, /体能.*消耗/);
  await capture(page, 'bug-02-hospital');
  await page.locator('#backButton').click();
  await page.locator('#endTermQuick').click();
  await page.locator('[data-dialog-action=beginExam]').waitFor();
  const exam = await page.locator('#dialogTitle').innerText();
  await page.locator('[data-dialog-action=beginExam]').click();
  assert.equal(await page.evaluate(() => state.phase), 'examPending');
  assert.equal(await page.locator('#dialogBody .exam-question').count(), 5);
  console.log('BUG-02', JSON.stringify({ cost, resultText, after, exam }));
  assert.deepEqual(errors, []);
  await page.close();

  const base = developer.semester(null, 2).state;
  for (const time of [1, 2]) {
    const treated = game.executeAction({ ...base, fitness: 24, time }, 'treatment');
    assert.equal(treated.ok, true, treated.reason);
    const { state } = treated;
    const rest = game.availability(state, 'rest');
    assert.equal(state.fitness, 25);
    assert.equal(game.isSick(state), false);
    assert.equal(rest.ok, time === 2);
    console.log('校医院就诊对照', JSON.stringify({ timeBefore: time, timeAfter: state.time,
      fitnessAfter: state.fitness, rest }));
  }
}

async function mapNpcCase(browser) {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 850 } });
  const teacherMarker = page.locator('#mapLayer [data-npc-id=chenTeacher]');
  await seed(page, 1);
  assert.equal(await page.evaluate(() => game.npcCast.get(state, 'chenTeacher')), null);
  assert.equal(await teacherMarker.count(), 0);
  const known = ['zhouNing', 'chenTeacher', 'linXia'];
  await seed(page, 1, known);
  assert.deepEqual(await page.evaluate(() => game.npcCast.known(state)), known);
  assert.equal(await teacherMarker.count(), 0);
  await capture(page, 'bug-03-map-npc');
  for (const [place, id] of [['library', 'zhouNing'], ['track', 'linXia']]) {
    await page.locator('[data-place=' + place + ']').click();
    await page.locator('[data-character-open=' + id + ']').waitFor();
    await page.locator('#backButton').click();
  }
  await page.locator('[data-place=yifu]').click();
  await page.locator('[data-character-open=chenTeacher]').click();
  assert.match(await page.locator('#dialogTitle').innerText(), /陈老师/);
  console.log('BUG-03', JSON.stringify({ known, teacherMarker: false, locationContacts: known }));
  assert.deepEqual(errors, []);
  await page.close();
}

async function portraitCase(browser) {
  const { page, errors } = await openPage(browser, mobile(320, 568), '/assets/animals/cat-wumei-curl-sleep-v1.webp');
  await seed(page, 1);
  const gate = page.locator('[data-place=gate]');
  await page.locator('#mapPortraitContinue').waitFor();
  assert.equal(await gate.isVisible(), false);
  await page.locator('#mapPortraitContinue').tap();
  const hitTest = await page.evaluate(() => {
    const hotspots = Array.from(document.querySelectorAll('#mapLayer .map-hotspot'), el => {
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      return { place: el.dataset.place, x, y,
        hit: document.elementFromPoint(x, y)?.closest('.map-hotspot')?.dataset.place };
    });
    return { hotspots, viewportWidth: innerWidth, contentWidth: document.documentElement.scrollWidth,
      mapBottom: document.querySelector('#mapLayer').getBoundingClientRect().bottom,
      dockTop: document.querySelector('#semesterDock').getBoundingClientRect().top };
  });
  assert.ok(hitTest.mapBottom < hitTest.dockTop);
  assert.equal(hitTest.contentWidth, hitTest.viewportWidth);
  for (const { place, hit } of hitTest.hotspots) assert.equal(hit, place);
  await capture(page, 'bug-04-portrait-gate');
  const gateCenter = hitTest.hotspots.find(({ place }) => place === 'gate');
  await page.touchscreen.tap(gateCenter.x, gateCenter.y);
  await page.locator('#placeScreen.is-open').waitFor();
  assert.equal(await page.locator('#placeTitle').innerText(), '南门');
  await page.locator('#backButton').click();
  await page.locator('[data-place=library]').click();
  await page.locator('#placeScreen.is-open').waitFor();
  assert.equal(await page.locator('#placeTitle').innerText(), '图书馆');
  await page.locator('[data-action-id=selfStudy] summary').click();
  await page.locator('[data-action=selfStudy]').click();
  await page.locator('[data-library-scene=seat]').click();
  await page.locator('[data-library-scene=names]').click();
  assert.equal(await page.locator('#libraryStudyForm .study-question').count(), 3);
  await page.locator('[data-dialog-action=libraryStudyCancel]').click();
  await page.locator('#backButton').tap();
  await page.setViewportSize({ width: 568, height: 320 });
  await gate.tap();
  await page.locator('[data-gate-section=internship]').tap();
  assert.match(await page.locator('.gate-section-panel').innerText(), /申请岗位[\s\S]*实习投入[\s\S]*办理证明/);
  console.log('BUG-04', JSON.stringify({ openPortraitGate: true, reachableHotspots: hitTest.hotspots.length,
    viewportWidth: hitTest.viewportWidth, mapBottom: Math.round(hitTest.mapBottom), dockTop: Math.round(hitTest.dockTop),
    libraryQuestions: 3, landscapeInternship: true }));

  await page.locator('#backButton').tap();
  await page.locator('#backButton').tap();
  await page.locator('[data-animal-id=resident-wumei]').tap();
  const loading = await page.evaluate(() => ({ ready: document.querySelector('#animalWorld').dataset.catPortraitReady,
    preview: getComputedStyle(document.querySelector('.animal-cat-preview')).display,
    controlsInert: document.querySelector('#animalControls').inert }));
  assert.deepEqual(loading, { ready: 'false', preview: 'block', controlsInert: false });
  await page.locator('#animalWorld[data-cat-portrait-ready=true]').waitFor();
  const originalPose = await page.locator('#animalWorld').getAttribute('data-pose');
  await page.locator('[data-animal-action=cyclePose]').tap();
  assert.notEqual(await page.locator('#animalWorld').getAttribute('data-pose'), originalPose);
  console.log('猫咪加载对照', JSON.stringify({ delayMs: 1250, ...loading, loaded: true, poseButtonResponded: true }));
  await page.locator('#animalExit').click();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator('#endTermQuick').click();
  await page.locator('[data-dialog-action=beginExam]').waitFor();
  assert.deepEqual(errors, []);
  await page.close();
}

async function main() {
  const executablePath = process.env.BROWSER_EXECUTABLE;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    console.log('Chromium', browser.version(), '| Node', process.version);
    await coachCase(browser);
    await hospitalCase(browser);
    await mapNpcCase(browser);
    await portraitCase(browser);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
