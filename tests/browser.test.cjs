// Dependency-free smoke test against the actual page in headless Chrome.
// Run: node tests/browser.test.cjs (set CHROME_BIN if Chrome is elsewhere).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

(async () => {
  const root = path.resolve('docs');
  const server = http.createServer((req, res) => {
    const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (error, data) => {
      if (error) { res.writeHead(404).end(); return; }
      res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8');
      res.end(data);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zombie-browser-test-'));
  const chrome = spawn(process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', '--remote-allow-origins=*', '--user-data-dir=' + profile, 'about:blank',
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let browserLog = '';
  chrome.stderr.on('data', data => { browserLog += data; });
  chrome.on('error', error => { browserLog += error.message; });
  let socket;
  try {
    let port;
    for (let i = 0; i < 100; i++) {
      try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(port, 'Chrome debugging endpoint started: ' + browserLog);
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
    await once(socket, 'open');
    let next = 0;
    const pending = new Map(), errors = [];
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
      if (message.id) {
        const request = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) request.reject(new Error(message.error.message)); else request.resolve(message.result);
      }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
      const timeout = setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('Timed out: ' + method)); } }, 15000);
      timeout.unref();
    });
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    console.log('Browser connected');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
    for (let i = 0; i < 100; i++) {
      if (await evaluate('typeof ContainmentGame !== "undefined" && document.querySelectorAll(".province-region").length > 0')) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    console.log('Running game scenarios');
    console.log(await evaluate(`(() => {
      const check = (condition, name) => { if (!condition) throw Error(name); };
      selectRegion(data.districts[0]);
      get('start-game').click(); get('pause-game').click();
      game.outbreaks = [{code: headquarters, reportTurn: 999, confirmTurn: 1000}];
      check(game.units.length === 3 && game.reserve === 1800, 'fresh military state');
      const homeDistrict = game.districts.get(headquarters);
      const initialHealthy = homeDistrict.healthy;
      const homeMilitary = game.reserve + game.units.reduce((sum, unit) => sum + unit.strength, 0);
      game.infect(headquarters, 100);
      paintInfectionDetails();
      check(get('population-total').textContent === formatPeople(initialHealthy - 100 + homeMilitary), 'infection immediately reduces displayed population');
      check(get('infected-total').textContent === formatPeople(100), 'infected count stays separate');
      const totalBeforeEvacuation = game.totals().healthy;
      game.respondToNews();
      paintInfectionDetails();
      check(homeDistrict.evacuated > 0 && homeDistrict.healthy < initialHealthy - 100, 'civilians evacuate');
      check(get('population-total').textContent === formatPeople(homeDistrict.healthy + homeMilitary), 'evacuation immediately reduces displayed population');
      check(game.totals().healthy === totalBeforeEvacuation, 'evacuation preserves national civilians');
      selectRegion(data.provinces.find(p => p.code === data.districts[0].province));
      const provinceHealthy = districtsByProvince.get(selection.code).reduce((sum, code) => sum + game.districts.get(code).healthy, 0);
      check(get('population-total').textContent === formatPeople(provinceHealthy + homeMilitary), 'province includes civilians and stationed military');
      get('command-district').value = headquarters;
      get('command-district').dispatchEvent(new Event('change'));
      check(selection.code === headquarters && get('population-total').textContent === formatPeople(homeDistrict.healthy + homeMilitary), 'district picker updates population region');
      selectRegion(data.districts[0]);
      homeDistrict.healthy += homeDistrict.infected;
      homeDistrict.infected = 0;
      paintInfections();
      check(get('unit-list').textContent.includes('600명 / 1,000명'), 'strength display');
      check(get('national-survivors').textContent !== get('national-healthy').textContent, 'separate civilians and survivors');
      check(troopMap.querySelectorAll('.troop-marker:not(.headquarters) path').length === 3, 'three individual unit shields');
      check(!troopMap.querySelector('.headquarters text') && troopMap.querySelector('.hq-star'), 'headquarters emblem has no text');
      check(getComputedStyle(troopMap.querySelector('.troop-marker')).transitionDuration === '0s', 'zoom markers never animate their positions');
      check([...troopMap.querySelectorAll('.troop-marker:not(.headquarters) text')].map(n=>n.textContent).join(',') === '1,2,3', 'unit numbers identify units');
      setView([homeView[0], homeView[1], maxSpan, maxSpan]);
      const shield = troopMap.querySelector('.troop-marker');
      check(shield.firstChild.getAttribute('transform') === 'scale(1)', 'original size at maximum zoom-out');
      const fullSize = shield.getBoundingClientRect().width;
      get('zoom-in').click();
      check(shield.getBoundingClientRect().width > fullSize, 'marker scales naturally with map zoom');
      setView(homeView);
      check(shield.firstChild.getAttribute('transform') === 'scale(1)', 'national overview preserves original marker size too');
      setView([homeView[0], homeView[1], 20, 20]);
      check(Math.abs(Number(shield.firstChild.getAttribute('transform').slice(6,-1)) - 1/18) < .000001, 'maximum zoom restores requested small marker');
      setView(homeView);
      check(get('withdraw').disabled && get('recruit').disabled && !get('resupply').disabled, 'home buttons');
      const unit = game.units[0];
      const destination = data.districts.reduce((best,d) => game.travelTurns(unit,d.code) > game.travelTurns(unit,best.code) ? d : best);
      selectRegion(destination);
      get('deploy').click();
      check(unit.order?.code === destination.code, 'deployment click');
      check(troopMap.querySelector('.troop-route.queued'), 'queued route');
      get('cancel-unit-order').click();
      check(!unit.order && !troopMap.querySelector('.troop-route'), 'cancel route');
      get('deploy').click(); get('step-game').click();
      check(unit.target === destination.code && !unit.order, 'movement applied');
      check(get('deploy').disabled && get('withdraw').disabled && get('recruit').disabled && get('resupply').disabled, 'moving buttons');
      check(!troopMap.querySelector('.troop-route.queued'), 'active route style');
      const marker = troopNodes.get('moving-1');
      const oldPosition = marker.style.transform;
      get('step-game').click();
      check(marker === troopNodes.get('moving-1') && marker.style.transform !== oldPosition, 'stable moving marker progresses');
      while (unit.target) get('step-game').click();
      check(unit.location === destination.code && !troopMap.querySelector('.troop-route'), 'arrival settles and removes route');
      check(get('population-total').textContent === formatPeople(game.districts.get(destination.code).healthy + unit.strength), 'arriving troops increase destination population');
      check(!get('recruit').disabled && get('resupply').disabled, 'local recruit controls');
      check(get('recruit').textContent.includes('+200명 / 지역 민간인 −200명'), 'recruit estimate');
      get('recruit').click(); get('step-game').click();
      check(unit.strength === 800, 'recruit executes');
      game.infect(destination.code, 2); get('step-game').click();
      check(get('combat-status').textContent.includes('진압 2명'), 'gross combat display');
      check(get('combat-status').textContent.includes('손실 8명'), 'loss display');
      const ring = troopMap.querySelector('.combat-ring');
      check(ring, 'combat ring exists');
      paintResponseMap(); selectRegion(destination);
      check(ring === troopMap.querySelector('.combat-ring'), 'selection preserves ring identity');
      get('zoom-in').click();
      check(ring === troopMap.querySelector('.combat-ring') && troopMap.parentNode === svg, 'zoom preserves SVG effects');
      get('step-game').click();
      check(!troopMap.querySelector('.combat-ring') && !game.combat.size, 'next turn removes old combat');
      get('withdraw').click(); get('step-game').click();
      check(unit.target === headquarters, 'return click travels');
      check(get('population-total').textContent === formatPeople(game.districts.get(destination.code).healthy), 'departing troops decrease source population');
      while (unit.target) get('step-game').click();
      check(unit.location === headquarters && unit.strength === 792, 'no arrival resupply');
      get('resupply').click(); get('step-game').click();
      check(unit.strength === 1000 && game.reserve === 1592, 'explicit resupply click');
      game.outcome = 'lost'; paintGameStatus(); paintCommands();
      check(get('deploy').disabled && get('withdraw').disabled && get('recruit').disabled && get('resupply').disabled, 'terminal buttons');
      get('restart-game').click();
      check(game === null && !troopMap.children.length && !troopNodes.size && !responseMap.children.length, 'restart clears overlays');
      selectRegion(data.districts[0]); get('start-game').click(); get('pause-game').click();
      check(game.reserve === 1800 && game.combat.size === 0 && game.units.every(u=>!u.order && !u.target && u.strength===600), 'new game resets state');
      const evacuationTarget = [...districtNeighbors.get(headquarters).keys()][0];
      check(evacuationTarget, 'headquarters has an evacuation destination');
      game.outbreaks = [{ code: headquarters, reportTurn: 0, confirmTurn: 999 }];
      selectRegion(regions.get(evacuationTarget));
      const destinationBefore = get('population-total').textContent;
      const destinationHealthyBefore = game.districts.get(evacuationTarget).healthy;
      selectRegion(regions.get(headquarters));
      const sourceHealthyBefore = game.districts.get(headquarters).healthy;
      const military = game.reserve + game.units.reduce((sum, u) => sum + u.strength, 0);
      const nationalBefore = game.totals().healthy;
      get('evacuation-destination').value = evacuationTarget;
      get('evacuation-destination').dispatchEvent(new Event('change'));
      get('set-corridor').click();
      get('step-game').click();
      const moved = game.districts.get(headquarters).evacuated;
      check(moved > 0 && game.districts.get(headquarters).route === evacuationTarget, 'designated corridor actually transfers residents');
      check(get('population-total').textContent === formatPeople(sourceHealthyBefore - moved + military), 'corridor source display decreases by exact evacuee count');
      selectRegion(regions.get(evacuationTarget));
      check(get('population-total').textContent !== destinationBefore && get('population-total').textContent === formatPeople(destinationHealthyBefore + moved), 'corridor destination display increases by exact evacuee count');
      check(game.totals().healthy === nationalBefore, 'corridor conserves national population');
      console.log('Browser UI: designated evacuation corridor source decrease, destination increase and population conservation passed (' + moved + ' residents)');
      game.outbreaks = [{ code: headquarters, reportTurn: 999, confirmTurn: 1000 }];
      return 'Browser UI: deployment, cancel, travel, recruit, combat, return, resupply, end and restart passed';
    })()`));
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await evaluate(`getComputedStyle(troopMap.querySelector('.troop-marker')).transitionDuration`), '0s');
    await evaluate(`game.infect(headquarters, 1); get('step-game').click();`);
    assert.equal(await evaluate(`getComputedStyle(troopMap.querySelector('.combat-ring')).animationName`), 'none');
    console.log('Browser UI: reduced motion disables marker transition and ring animation');
    if (process.env.ZOMBIE_SCREENSHOT) {
      const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.writeFileSync(process.env.ZOMBIE_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    console.log('Browser UI: mobile viewport has no horizontal overflow');
    assert.deepEqual(errors, []);
  } finally {
    socket?.close();
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const exited = once(chrome, 'exit');
      chrome.kill();
      await exited;
    }
    await new Promise(resolve => server.close(resolve));
    // Only delete the unique browser profile created in the OS temp directory.
    if (path.dirname(path.resolve(profile)) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('zombie-browser-test-')) {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
