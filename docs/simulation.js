class ContainmentGame {
  constructor(districts, population, neighbors, headquarters, random = Math.random) {
    this.districts = new Map(districts.map(({ code, bounds }) => [code, {
      healthy: population[code], infected: 0, removed: 0, shelter: 0,
      evacuated: 0, mode: "open", route: null, spreadTurn: 0,
      x: (bounds[0] + bounds[2]) / 2, y: (bounds[1] + bounds[3]) / 2,
    }]));
    this.neighbors = neighbors;
    this.turn = 0;
    this.outcome = null;
    this.news = [];
    this.transmissions = [];
    this.orders = new Map();
    this.units = Array.from({ length: 3 }, (_, index) => ({
      id: index + 1, location: headquarters, target: null, arrival: 0, order: null,
    }));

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

  report(type, code, destination = null) {
    this.news.push({ type, code, destination, turn: this.turn });
  }

  isSuspected(code) {
    return this.outbreaks.some((event) =>
      event.code === code && this.turn >= event.reportTurn && this.turn < event.confirmTurn);
  }

  queueBlockade(code, mode, route = null) {
    if (this.outcome || !this.districts.has(code) || !["open", "closed", "corridor"].includes(mode)) return;
    if (mode === "corridor" && !this.neighbors.get(code).has(route)) return;
    this.orders.set(code, { mode, route: mode === "corridor" ? route : null });
  }

  travelTurns(unit, code) {
    const start = this.districts.get(unit.location);
    const end = this.districts.get(code);
    return 1 + Math.floor(Math.hypot(end.x - start.x, end.y - start.y) / 95);
  }

  queueDeployment(id, code) {
    const unit = this.units.find((candidate) => candidate.id === id);
    if (this.outcome || !unit || !this.districts.has(code)) return;
    if (unit.order?.code === code) return;
    unit.order = unit.target === code ? null : { code };
  }

  queueWithdrawal(id) {
    const unit = this.units.find((candidate) => candidate.id === id);
    if (!this.outcome && unit && (unit.target || unit.order)) unit.order = { code: null };
  }

  applyOrders() {
    for (const [code, order] of this.orders) {
      const district = this.districts.get(code);
      if (district.mode === order.mode && district.route === order.route) continue;
      Object.assign(district, order);
      this.report(order.mode, code, order.route);
    }
    this.orders.clear();

    for (const unit of this.units) {
      if (unit.order) {
        const { code } = unit.order;
        unit.target = code;
        unit.arrival = code ? this.turn - 1 + this.travelTurns(unit, code) : 0;
        unit.order = null;
      }
      if (unit.target && unit.arrival === this.turn) this.report("arrival", unit.target);
      if (unit.target && unit.arrival <= this.turn) unit.location = unit.target;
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
      const target = district.infected > 0 ? 0.72 : concerned ? 0.35 : 0;
      district.shelter += Math.max(-0.15, Math.min(0.15, target - district.shelter));
      if (!concerned && !district.infected) continue;

      const destinations = [...this.neighbors.get(code).keys()].filter((neighbor) =>
        this.allowsMovement(code, neighbor) && !this.districts.get(neighbor).infected && !this.isSuspected(neighbor));
      if (!destinations.length) continue;
      const count = Math.floor(district.healthy * (1 - district.shelter) * (district.infected ? 0.018 : 0.008));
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
      if (unit.target && unit.arrival <= this.turn) deployed.set(unit.target, (deployed.get(unit.target) ?? 0) + 1);
    }
    const transmissions = new Map();
    for (const [code, district] of this.districts) {
      if (!district.infected) continue;
      const units = deployed.get(code) ?? 0;
      if (units) {
        const capacity = Math.min(16000, 450 + Math.ceil(district.infected * 0.25));
        const removed = Math.min(district.infected, units * capacity);
        district.infected -= removed;
        district.removed += removed;
        if (!district.infected) {
          this.report("cleared", code);
          continue;
        }
      }

      const { healthy, infected, shelter } = district;
      const growth = infected * 0.77 * (healthy / (healthy + infected)) * (1 - shelter * 0.65) * 0.26 ** units;
      this.infect(code, Math.max(1, Math.floor(growth)));
      if (district.spreadTurn > this.turn) continue;
      const ratio = district.infected / (district.healthy + district.infected);
      for (const [neighbor, border] of this.neighbors.get(code)) {
        const destination = this.districts.get(neighbor);
        if (destination.infected || !destination.healthy || transmissions.has(neighbor)) continue;
        if (!this.allowsMovement(code, neighbor)) continue;
        const threshold = district.mode === "corridor" || destination.mode === "corridor" ? 0.24 : 0.06;
        if (ratio < threshold * (1 + shelter)) continue;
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
    return { healthy, infected, removed };
  }

  advance() {
    if (this.outcome) return;
    this.turn++;
    this.applyOrders();
    for (const { code, reportTurn, confirmTurn } of this.outbreaks) {
      if (reportTurn === this.turn && !this.districts.get(code).infected) this.report("suspected", code);
      if (confirmTurn === this.turn) this.infect(code, 12);
    }
    this.respondToNews();
    this.containAndSpread();

    const { healthy, infected } = this.totals();
    if (healthy === 0 && infected > 0) this.outcome = "lost";
    else if (infected === 0 && this.outbreaks.every(({ confirmTurn }) => confirmTurn <= this.turn)) this.outcome = "won";
  }
}
