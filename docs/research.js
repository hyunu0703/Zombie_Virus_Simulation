// Game balance only. Each branch has three sequential, permanent upgrades per run.
const RESEARCH_BRANCHES = [
  { id: 'intel', name: '정보·정찰', color: '#83cafa', icon: '◎', skills: [
    ['early', '조기 경보', '감염 의심 신고를 1턴 먼저 받습니다.'],
    ['risk', '위험도 지도', '감염률에 따라 지도에 위험 등급을 표시합니다.'],
    ['forecast', '확산 경로 예측', '선택 지역에서 전파 가능한 인접 지역을 표시합니다.'],
  ]},
  { id: 'health', name: '방역·연구', color: '#78dec7', icon: '✚', skills: [
    ['check', '검문소', '지역 간 전파에 필요한 감염 비율이 25% 증가합니다.'],
    ['quarantine', '정밀 검역', '지역 내 감염 증가량이 20% 감소합니다.'],
    ['cure', '치료제 연구', '매 턴 각 지역 감염자의 1%를 비감염 민간인으로 회복합니다.'],
  ]},
  { id: 'army', name: '군사·전술', color: '#f6b077', icon: '◇', skills: [
    ['training', '부대 훈련', '주둔 부대의 감염자 진압력이 20% 증가합니다.'],
    ['vehicles', '기동 차량', '새 이동 명령의 이동 시간이 1턴 감소합니다. 최소 1턴.'],
    ['elite', '전문 진압 부대', '교전 시 부대 병력 손실이 50% 감소합니다.'],
  ]},
  { id: 'relief', name: '민간·구호', color: '#e7d77e', icon: '⌂', skills: [
    ['shelter', '대피소', '감염 지역의 자택·시설 대기 목표 비율이 72%에서 85%로 증가합니다.'],
    ['broadcast', '재난 방송', '대기 비율의 턴당 조정 한도가 15%p에서 25%p로 증가합니다.'],
    ['buses', '호위 대피', '지정 대피로를 통한 민간인 대피량이 50% 증가합니다.'],
  ]},
  { id: 'supply', name: '보급·지휘', color: '#c1a5f6', icon: '▧', skills: [
    ['recruitment', '지역 동원망', '부대별 현지 소집 한도가 200명에서 300명으로 증가합니다.'],
    ['supply', '지역 보급망', '본부 밖에 정지한 부대도 공용 예비 병력으로 보충할 수 있습니다.'],
    ['command', '통합 작전 지휘', '이후 시작하는 연구의 소요 시간이 1턴 감소합니다. 최소 1턴.'],
  ]},
];
const RESEARCH_SKILLS = RESEARCH_BRANCHES.flatMap(branch => branch.skills.map(([id, name, description], index) => ({
  id, name, description, branch: branch.id, tier: index + 1,
  prerequisite: index ? branch.skills[index - 1][0] : null,
  cost: [2, 4, 6][index], duration: [2, 3, 4][index],
})));
