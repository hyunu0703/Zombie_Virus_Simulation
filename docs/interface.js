let selectedSkill = 'early';
let activeBranch = 'intel';
let resumeAfterResearch = false;
let resumeAfterHelp = false;
let commandTab = 'region';
function initializeInterface() {
  const dialog = get('research-dialog');
  const collapse = document.createElement('button');
  collapse.className = 'mobile-panel-toggle'; collapse.textContent = '지역 패널 접기'; collapse.setAttribute('aria-expanded','true');
  collapse.onclick = () => { const closed = document.querySelector('.sidebar').classList.toggle('collapsed'); collapse.setAttribute('aria-expanded',String(!closed)); collapse.textContent = closed ? '지역 패널 펼치기' : '지역 패널 접기'; };
  get('selection').after(collapse);
  document.querySelector('.map-panel').insertBefore(get('news'), document.querySelector('.map-foot'));
  const instructions = document.createElement('details');
  instructions.className = 'unit-instructions'; instructions.innerHTML = '<summary>명령 조건 확인</summary>';
  get('unit-order-help').before(instructions); instructions.append(get('unit-order-help'));
  get('open-research').onclick = get('research-card').onclick = () => {
    if (!game) return;
    resumeAfterResearch = timer !== null;
    stopTimer(); paintGameStatus(); renderResearch(); dialog.showModal();
  };
  get('close-research').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    if (resumeAfterResearch && game && !game.outcome) timer = setInterval(advanceGame, turnDuration);
    resumeAfterResearch = false; paintGameStatus(); get('open-research').focus();
  });
  get('open-help').onclick = () => {
    resumeAfterHelp = timer !== null; stopTimer(); paintGameStatus();
    get('help-dialog').showModal();
  };
  get('close-help').onclick = () => get('help-dialog').close();
  get('help-dialog').addEventListener('close', () => {
    if (resumeAfterHelp && game && !game.outcome) timer = setInterval(advanceGame, turnDuration);
    resumeAfterHelp = false; paintGameStatus();
  });
  get('data-help').textContent = '인구: ' + get('population-period').textContent + ' · 지도: 17개 시·도 / 250개 시·군·구. 군인 포함 생존자 수는 전국 통계 상세에서 확인할 수 있습니다.';
  const stats = document.createElement('details'); stats.className = 'stats-details';
  stats.innerHTML = '<summary>상세 통계</summary>';
  stats.append(get('national-survivors').parentElement); get('national-stats').after(stats);
  get('tab-region').onclick = () => { commandTab = 'region'; renderInterface(); };
  get('tab-army').onclick = () => { commandTab = 'army'; renderInterface(); };
  const detail = document.createElement('details'); detail.id = 'civilian-details';
  detail.innerHTML = '<summary>대피 현황</summary><p></p>';
  get('command-status').after(detail);
  const intel = document.createElement('section'); intel.id = 'intel-readout';
  intel.setAttribute('aria-label', '정찰 정보'); get('command-status').after(intel);
  const risk = svgElement('g', {id:'risk-layer', 'pointer-events':'none', 'aria-hidden':'true'});
  get('troop-map').before(risk);
  const hint = document.createElement('p'); hint.className = 'order-hint'; hint.textContent = '명령은 다음 턴 적용 · 새 부대 예약은 기존 예약을 대체합니다.';
  get('command').append(hint);
  get('evacuation-destination').addEventListener('change', paintCommands);
  renderInterface();
}
function renderInterface() {
  if (!get('research-card')) return;
  const outcome = game?.outcome;
  const result = get('game-result');
  result.hidden = outcome !== 'won' && outcome !== 'lost';
  result.textContent = outcome === 'won' ? '게임 승리' : outcome === 'lost' ? '게임 패배' : '';
  result.dataset.outcome = outcome ?? '';
  document.body.classList.toggle('playing', Boolean(game));
  get('open-research').disabled = get('research-card').disabled = !game;
  get('open-research').textContent = '연구 · ' + (game?.researchPoints ?? 4) + ' RP';
  const available = game && !game.research && RESEARCH_SKILLS.some(s => !game.researchOption(s.id).reason);
  get('open-research').classList.toggle('available', Boolean(available));
  get('research-card').textContent = !game ? '본부 지정 후 연구를 시작하세요' : game.research
    ? RESEARCH_SKILLS.find(s => s.id === game.research.id).name + ' · ' + game.research.remaining + '턴 남음 →'
    : game.researchHistory.length ? RESEARCH_SKILLS.find(s => s.id === game.researchHistory.at(-1).id).name + ' 완료 · 다음 연구 선택 →' : '첫 연구 선택 · ' + game.researchPoints + ' RP →';
  if (!game) { get('risk-layer')?.replaceChildren(); selectedSkill = 'early'; activeBranch = 'intel'; commandTab = 'region'; }
  const army = commandTab === 'army';
  get('army-controls').hidden = !army;
  get('tab-region').setAttribute('aria-pressed', String(!army));
  get('tab-army').setAttribute('aria-pressed', String(army));
  get('command').classList.toggle('army-tab', army);
  if (game) renderIntelligence();
  if (game && commandCode) {
    const district = game.districts.get(commandCode);
    get('selection').textContent = namedDistrict(commandCode);
    get('selection-title').textContent = '명령 대상 지역';
    get('region-details').hidden = true;
    get('command-status').textContent = (game.isSuspected(commandCode) ? '감염 의심 · ' : '') + blockadeLabels[district.mode] + '\n감염 ' + formatPeople(district.infected) + ' · 민간인 ' + formatPeople(district.healthy) +
      (game.orders.has(commandCode) ? '\n예약: ' + blockadeLabels[game.orders.get(commandCode).mode] + ' · 다음 턴 적용' : '');
    get('civilian-details')?.querySelector('p').replaceChildren(document.createTextNode('자택·시설 대기 ' + formatPeople(Math.round(district.healthy * district.shelter)) + ' · 누적 대피 ' + formatPeople(district.evacuated)));
  } else if (game) {
    get('region-details').hidden = true;
    get('selection-title').textContent = '지역 선택';
  }
  if (get('research-dialog').open) renderResearch();
}
function renderIntelligence() {
  const layer = get('risk-layer');
  if (!layer || !game) return;
  layer.replaceChildren();
  if (game.hasSkill('risk')) for (const [code, d] of game.districts) {
    if (!d.infected) continue;
    const ratio = d.infected / (d.healthy + d.infected);
    const label = svgElement('text', {x:d.x,y:d.y, fill:ratio > .1 ? '#ff9692':'#ffd88a', class:'risk-label'});
    label.textContent = ratio > .1 ? '위험' : '주의'; layer.append(label);
  }
  const readout = get('intel-readout'); readout.replaceChildren();
  if (!commandCode || !game.hasSkill('forecast')) return;
  const d = game.districts.get(commandCode);
  const title = document.createElement('strong'); title.textContent = '확산 경로 예측'; readout.append(title);
  const eligible = [...game.neighbors.get(commandCode).keys()].filter(code => game.allowsMovement(commandCode, code) && !game.districts.get(code).infected && game.districts.get(code).healthy);
  const note = document.createElement('p');
  note.textContent = !d.infected ? '현재 감염 없음' : !eligible.length ? '전파 가능한 인접 지역 없음' : '전파 후보: ' + eligible.map(namedDistrict).join(', ') + ' · 봉쇄·대기 비율에 따라 달라집니다.';
  readout.append(note);
}
function renderResearch() {
  if (!game) return;
  get('research-wallet').textContent = game.researchPoints + ' RP';
  get('research-count').textContent = game.researched.size + ' / 15';
  get('branch-tabs').replaceChildren(); get('skill-tree').replaceChildren();
  for (const branch of RESEARCH_BRANCHES) {
    const tab = document.createElement('button'); tab.textContent = branch.name;
    tab.setAttribute('aria-pressed', String(activeBranch === branch.id));
    tab.onclick = () => { activeBranch = branch.id; selectedSkill = branch.skills[0][0]; renderResearch(); get('branch-tabs').querySelectorAll('button')[RESEARCH_BRANCHES.indexOf(branch)].focus(); };
    get('branch-tabs').append(tab);
    const column = document.createElement('section'); column.className = 'skill-branch';
    column.style.setProperty('--branch-color', branch.color); column.dataset.branch = branch.id;
    column.classList.toggle('mobile-active', branch.id === activeBranch);
    const heading = document.createElement('h3'); heading.textContent = branch.icon + ' ' + branch.name; column.append(heading);
    for (const skill of RESEARCH_SKILLS.filter(s => s.branch === branch.id)) {
      const button = document.createElement('button'); const option = game.researchOption(skill.id);
      const done = game.hasSkill(skill.id), current = game.research?.id === skill.id;
      const locked = skill.prerequisite && !game.hasSkill(skill.prerequisite);
      button.className = 'skill-node' + (done ? ' completed' : current ? ' researching' : locked ? ' locked' : !option.reason ? ' ready' : '');
      button.dataset.skill = skill.id;
      button.setAttribute('aria-pressed', String(skill.id === selectedSkill));
      button.innerHTML = '<span class="node-tier">0' + skill.tier + '</span><strong>' + skill.name + '</strong><small>' + (done ? '✓ 연구 완료' : current ? '◷ ' + game.research.remaining + '턴 남음' : locked ? '⊘ 선행 연구 필요' : '◇ ' + skill.cost + ' RP') + '</small>';
      button.onclick = () => { selectedSkill = skill.id; activeBranch = branch.id; renderResearch(); get('skill-tree').querySelector('[data-skill="' + skill.id + '"]').focus(); };
      column.append(button);
    }
    get('skill-tree').append(column);
  }
  const skill = RESEARCH_SKILLS.find(s => s.id === selectedSkill);
  const option = game.researchOption(skill.id);
  const branch = RESEARCH_BRANCHES.find(b => b.id === skill.branch);
  const detail = get('skill-detail'); detail.style.setProperty('--branch-color', branch.color);
  detail.innerHTML = '<span class="eyebrow">' + branch.name + ' / 0' + skill.tier + '</span><h3>' + skill.name + '</h3><p class="skill-effect">' + skill.description + '</p><dl><dt>선행 연구</dt><dd>' + (skill.prerequisite ? RESEARCH_SKILLS.find(s => s.id === skill.prerequisite).name + (game.hasSkill(skill.prerequisite) ? ' ✓' : ' 필요') : '없음') + '</dd><dt>연구 비용</dt><dd>' + skill.cost + ' RP</dd><dt>소요 시간</dt><dd>' + option.duration + '턴</dd></dl><p id="research-reason"></p><button id="start-research">연구 시작</button>';
  get('research-reason').textContent = option.reason || '연구 완료 시 이번 게임에 계속 적용됩니다.';
  get('start-research').disabled = Boolean(option.reason);
  get('start-research').onclick = () => { if (game.startResearch(skill.id)) { renderResearch(); renderInterface(); get('close-research').focus(); } };
  get('research-progress').textContent = game.research ? RESEARCH_SKILLS.find(s => s.id === game.research.id).name + ' · 완료까지 ' + game.research.remaining + '턴 · 연구 화면을 닫고 턴을 진행하세요' : game.outcome ? '작전 종료' : '연구 대기 · 원하는 스킬을 선택하세요';
  get('research-meter').max = game.research?.duration ?? 1;
  get('research-meter').value = game.research ? game.research.duration - game.research.remaining : 0;
}
