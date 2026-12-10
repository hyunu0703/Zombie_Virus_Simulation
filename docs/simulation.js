// Game-test balance values, unrelated to real-world military data.
const TROOP_RULES = Object.freeze({
  UNIT_COUNT: 3,
  INITIAL_STRENGTH: 600,
  CAPACITY: 1000,
  INITIAL_RESERVE: 1800,
  LOCAL_RECRUIT_LIMIT: 200,
  TRAVEL_TURN_MULTIPLIER: 2,
});

class ContainmentGame {
  constructor(districts, population, neighbors, headquarters, random = Math.random) {
    this.districts = new Map(districts.map(({ code, bounds }) => [code, {
      healthy: population[code], infected: 0, removed: 0, shelter: 0,
      evacuated: 0, mode: "open", route: null, spreadTurn: 0,
      x: (bounds[0] + bounds[2]) / 2, y: (bounds[1] + bounds[3]) / 2,
    }]));
    this.neighbors = neighbors;
    this.researchPoints = 4;
    this.researched = new Set();
    this.research = null;
    this.researchHistory = [];
    this.turn = 0;
    this.outcome = null;
    this.news = [];
    this.transmissions = [];
    this.orders = new Map();
    this.headquarters = headquarters;
    this.combat = new Map();
    const home = this.districts.get(headquarters);
    this.units = Array.from({ length: TROOP_RULES.UNIT_COUNT }, (_, index) => {
      const strength = Math.min(TROOP_RULES.INITIAL_STRENGTH, home.healthy);
      home.healthy -= strength;
      return {
        id: index + 1, strength, capacity: TROOP_RULES.CAPACITY,
        location: headquarters, target: null, departure: 0, arrival: 0, order: null,
      };
    });
    this.reserve = Math.min(TROOP_RULES.INITIAL_RESERVE, home.healthy);
    home.healthy -= this.reserve;

    const provinces = new Map();
    for (const { code, province } of districts) {
      if (population[code] <= 0) continue;
      if (!provinces.has(province)) provinces.set(province, []);
      provinces.get(province).push(code);
    }
    const candidates = [...provinces.values()];
    this.outbreaks = [2, 9, 16].slice(0, candidates.length).map((reportTurn) => {
      const [districtCodes] = candidates.splice(Math.floor(random() * candidates.length), 1);
      return { code: districtCodes[Math.floor(random() * districtCodes.length)], reportTurn, confirmTurn: reportTurn + 3 };
    });
  }

  hasSkill(id) { return this.researched.has(id); }

  researchOption(id) {
    const skill = RESEARCH_SKILLS.find(s => s.id === id);
    let reason = '';
    if (!skill) reason = '알 수 없는 연구';
    else if (this.outcome) reason = '게임 종료';
    else if (this.hasSkill(id)) reason = '연구 완료';
    else if (this.research) reason = '다른 연구가 진행 중입니다';
    else if (skill.prerequisite && !this.hasSkill(skill.prerequisite)) reason = '선행 연구 필요';
    else if (this.researchPoints < skill.cost) reason = '연구 포인트 ' + (skill.cost - this.researchPoints) + ' 부족';
    return { skill, reason, duration: skill ? Math.max(1, skill.duration - Number(this.hasSkill('command'))) : 0 };
  }

  startResearch(id) {
    const { skill, reason, duration } = this.researchOption(id);
    if (reason) return false;
    this.researchPoints -= skill.cost;
    this.research = { id, remaining: duration, duration };
    return true;
  }

  advanceResearch() {
    this.researchPoints++;
    if (!this.research || --this.research.remaining > 0) return;
    this.researched.add(this.research.id);
    this.researchHistory.push({ id: this.research.id, turn: this.turn });
    this.research = null;
  }

  report(type, code, destination = null) {
    if (type === 'cleared') this.researchPoints += 2;
    this.news.push({ type, code, destination, turn: this.turn });
  }

  isSuspected(code) {
    return this.outbreaks.some((event) =>
      event.code === code && this.turn >= Math.max(0, event.reportTurn - Number(this.hasSkill('early'))) && this.turn < event.confirmTurn);
  }

  queueBlockade(code, mode, route = null) {
    if (this.outcome || !this.districts.has(code) || !["open", "closed", "corridor"].includes(mode)) return;
    if (mode === "corridor" && !this.neighbors.get(code).has(route)) return;
    this.orders.set(code, { mode, route: mode === "corridor" ? route : null });
  }

  travelTurns(unit, code) {
    const start = this.districts.get(unit.location);
    const end = this.districts.get(code);
    return Math.max(1, (1 + Math.floor(Math.hypot(end.x - start.x, end.y - start.y) / 95)) * TROOP_RULES.TRAVEL_TURN_MULTIPLIER - Number(this.hasSkill('vehicles')));
  }

  queueDeployment(id, code) {
    const unit = this.units.find((candidate) => candidate.id === id);
    if (this.outcome || !unit || unit.target || !this.districts.has(code) || unit.location === code) return;
    unit.order = { type: "move", code };
  }

  queueWithdrawal(id) {
    this.queueDeployment(id, this.headquarters);
  }

  cancelUnitOrder(id) {
    const unit = this.units.find((candidate) => candidate.id === id);
    if (!this.outcome && unit && !unit.target) unit.order = null;
  }

  manpowerOption(id, type, code) {
    const unit = this.units.find((candidate) => candidate.id === id);
    let reason = "";
    if (this.outcome) reason = "게임 종료";
    else if (!unit) reason = "부대 없음";
    else if (unit.target) reason = "이동 중 명령 불가";
    else if (type === "resupply" && unit.location !== this.headquarters && !this.hasSkill('supply')) reason = "본부에 정지한 부대만 가능";
    else if (type === "recruit" && (code === this.headquarters || unit.location !== code || !this.districts.has(code))) reason = "선택한 본부 외 지역에 주둔해야 함";
    else if (!["resupply", "recruit"].includes(type)) reason = "알 수 없는 명령";
    const amount = reason ? 0 : Math.min(unit.capacity - unit.strength,
      type === "resupply" ? this.reserve : Math.min((this.hasSkill('recruitment') ? 300 : TROOP_RULES.LOCAL_RECRUIT_LIMIT), this.districts.get(code).healthy));
    if (!reason && !amount) reason = unit.strength >= unit.capacity ? "정원 도달" : type === "resupply" ? "본부 예비 없음" : "지역 비감염 민간인 없음";
    return { amount, reason };
  }

  queueManpower(id, type, code) {
    if (this.manpowerOption(id, type, code).reason) return;
    const unit = this.units.find((candidate) => candidate.id === id);
    // A single slot makes duplicate orders and simultaneous movement impossible.
    unit.order = { type, code };
  }

  applyOrders() {
    for (const [code, order] of this.orders) {
      const district = this.districts.get(code);
      if (district.mode === order.mode && district.route === order.route) continue;
      Object.assign(district, order);
      this.report(order.mode, code, order.route);
    }
    this.orders.clear();

    const sortedUnits = [...this.units].sort((a, b) => a.id - b.id);
    for (const unit of sortedUnits) {
      if (unit.order?.type === "move") {
        const { code } = unit.order;
        unit.order = null;
        if (!unit.target && code !== unit.location) {
          unit.target = code;
          unit.departure = this.turn - 1;
          unit.arrival = unit.departure + this.travelTurns(unit, code);
        }
      }
      if (unit.target && unit.arrival <= this.turn) {
        unit.location = unit.target;
        unit.target = null;
        this.report("arrival", unit.location);
      }
    }
    // Resolve shared resources in ID order after all movement and arrivals.
    for (const unit of sortedUnits) {
      if (!unit.order) continue;
      const { type, code } = unit.order;
      const { amount } = this.manpowerOption(unit.id, type, code);
      unit.order = null;
      if (!amount) continue;
      if (type === "resupply") this.reserve -= amount;
      else this.districts.get(code).healthy -= amount;
      unit.strength += amount;
    }
  }

  infect(code, amount) {
    const district = this.districts.get(code);
    const cases = Math.min(district.healthy, amount);
    if (cases && district.infected === 0) {
      district.spreadTurn = this.turn + 3;
      this.report("confirmed", code);
    }
    district.healthy -= cases;
    district.infected += cases;
  }

  allowsMovement(from, to) {
    const source = this.districts.get(from);
    const destination = this.districts.get(to);
    return destination.mode !== "closed" && (source.mode === "open" || source.route === to);
  }

  respondToNews() {
    const arrivals = new Map();
    for (const [code, district] of this.districts) {
      const concerned = this.isSuspected(code);
      const target = district.infected > 0 ? (this.hasSkill('shelter') ? 0.85 : 0.72) : concerned ? 0.35 : 0;
      const adjustment = this.hasSkill('broadcast') ? 0.25 : 0.15;
      district.shelter += Math.max(-adjustment, Math.min(adjustment, target - district.shelter));
      if (!concerned && !district.infected) continue;

      const destinations = [...this.neighbors.get(code).keys()].filter((neighbor) =>
        this.allowsMovement(code, neighbor) && !this.districts.get(neighbor).infected && !this.isSuspected(neighbor));
      if (!destinations.length) continue;
      const count = Math.floor(district.healthy * (1 - district.shelter) * (district.infected ? 0.018 : 0.008) * (this.hasSkill('buses') && district.mode === 'corridor' ? 1.5 : 1));
      if (!count) continue;

      // Apply arrivals after departures so a citizen can only move once per turn.
      district.healthy -= count;
      if (district.evacuated === 0) this.report("evacuation", code, destinations.length === 1 ? destinations[0] : null);
      district.evacuated += count;
      destinations.forEach((destination, index) => {
        const share = Math.floor(count / destinations.length) + Number(index < count % destinations.length);
        arrivals.set(destination, (arrivals.get(destination) ?? 0) + share);
      });
    }
    for (const [code, count] of arrivals) this.districts.get(code).healthy += count;
  }

  containAndSpread() {
    const deployed = new Map();
    for (const unit of this.units) {
      if (unit.target || unit.strength <= 0) continue;
      if (!deployed.has(unit.location)) deployed.set(unit.location, []);
      deployed.get(unit.location).push(unit);
    }
    const transmissions = new Map();
    for (const [code, district] of this.districts) {
      if (!district.infected) continue;
      const participants = deployed.get(code) ?? [];
      const troopEquivalent = participants.reduce((sum, unit) => sum + unit.strength, 0) / TROOP_RULES.CAPACITY;
      if (troopEquivalent) {
        const capacity = Math.min(16000, 450 + Math.ceil(district.infected * 0.25));
        const removed = Math.min(district.infected, Math.floor(troopEquivalent * capacity * (this.hasSkill('training') ? 1.2 : 1)));
        district.infected -= removed;
        district.removed += removed;
        if (removed > 0) {
          const losses = participants.map((unit) => {
            const amount = Math.min(unit.strength, Math.max(1, Math.floor(unit.strength * (this.hasSkill('elite') ? 0.005 : 0.01))));
            unit.strength -= amount;
            return { id: unit.id, amount };
          });
          this.combat.set(code, { turn: this.turn, suppressed: removed, losses });
        }
        if (!district.infected) {
          this.report("cleared", code);
          continue;
        }
      }

      const { healthy, infected, shelter } = district;
      const growth = infected * 0.77 * (healthy / (healthy + infected)) * (1 - shelter * 0.65) * 0.26 ** troopEquivalent;
      this.infect(code, Math.max(1, Math.floor(growth * (this.hasSkill('quarantine') ? 0.8 : 1))));
      if (district.spreadTurn > this.turn) continue;
      const ratio = district.infected / (district.healthy + district.infected);
      for (const [neighbor, border] of this.neighbors.get(code)) {
        const destination = this.districts.get(neighbor);
        if (destination.infected || !destination.healthy || transmissions.has(neighbor)) continue;
        if (!this.allowsMovement(code, neighbor)) continue;
        const threshold = district.mode === "corridor" || destination.mode === "corridor" ? 0.24 : 0.06;
        if (ratio < threshold * (1 + shelter) * (this.hasSkill('check') ? 1.25 : 1)) continue;
        transmissions.set(neighbor, { code: neighbor, from: code, border });
        district.spreadTurn = this.turn + 3;
        break;
      }
    }
    for (const { code } of transmissions.values()) this.infect(code, 8);
    this.transmissions = [...transmissions.values()];
  }

  totals() {
    let healthy = 0;
    let infected = 0;
    let removed = 0;
    for (const district of this.districts.values()) {
      healthy += district.healthy;
      infected += district.infected;
      removed += district.removed;
    }
    const active = this.units.reduce((sum, unit) => sum + unit.strength, 0);
    return { healthy, infected, removed, active, reserve: this.reserve, survivors: healthy + active + this.reserve };
  }

  advance() {
    if (this.outcome) return;
    this.turn++;
    this.advanceResearch();
    this.combat.clear();
    this.applyOrders();
    for (const { code, reportTurn, confirmTurn } of this.outbreaks) {
      if (Math.max(1, reportTurn - Number(this.hasSkill('early'))) === this.turn && !this.districts.get(code).infected) this.report("suspected", code);
      if (confirmTurn === this.turn) this.infect(code, 12);
    }
    if (this.hasSkill('cure')) {
      for (const district of this.districts.values()) {
        const recovered = Math.floor(district.infected * 0.01);
        district.infected -= recovered;
        district.healthy += recovered;
      }
    }
    this.respondToNews();
    this.containAndSpread();

    const { healthy, infected } = this.totals();
    if (healthy === 0) this.outcome = "lost";
    else if (infected === 0 && this.outbreaks.every(({ confirmTurn }) => confirmTurn <= this.turn)) this.outcome = "won";
  }
}
