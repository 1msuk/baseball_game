/**
 * FieldingManager.js - FieldingPlan이 계산한 결과를 야수·주자·송구의 움직임으로 재생한다.
 * 판정은 시작 시점에 끝나 있으므로 여기서는 점수나 아웃을 바꾸지 않는다.
 */
(function (BB) {
  'use strict';

  const { clamp, V } = BB.M;
  const { BASES, LEG, RUN, plan } = BB.Fielding;
  const CATCH_H = 1.35;

  class FieldingManager {
    /** @param {BB.Actor} catcher 타구 처리(plan)에는 끼지 않고 홈 송구만 받는다 */
    constructor(fielders, pitcher, catcher = null) {
      this.crew = [
        ...fielders.map((actor) => ({ actor, field: actor.field })),
        { actor: pitcher, field: BB.PITCHER_FIELD },
      ];
      this.pitcherHome = { ...pitcher.root };
      this.catcher = catcher && { actor: catcher, field: BB.CATCHER_FIELD };
      this.pool = [0, 1, 2, 3].map((n) => BB.Actors.createRunner(n));
      this.reset([false, false, false]);
    }

    /**
     * 루상 주자를 규칙 상태에 맞춰 다시 세우고 야수를 제자리로 보낸다.
     * @param {boolean} jog true면 순간이동하지 않고 뛰어서 돌아간다
     */
    reset(bases, jog = false) {
      this.plan = null;
      this.t = 0;
      this.held = null;
      this.throwBall = null;
      this.batterGone = false;
      this.recovered = false;
      for (const c of this.everyone) {
        const { root } = c.actor;
        c.job = null;
        c.away = jog && !['투수', '포수'].includes(c.field.pos) && Math.hypot(root.x - c.field.home.x, root.z - c.field.home.z) > 0.5;
        if (c.away) continue;
        if (c.field.pos === '투수') Object.assign(root, this.pitcherHome);
        else if (c.field.pos === '포수') Object.assign(root, BB.CONFIG.ACTORS.catcher);
        else { root.x = c.field.home.x; root.z = c.field.home.z; root.yaw = Math.PI + Math.atan2(root.x, root.z); }
        const idle = { 투수: 'pitchIdle', 포수: 'catcherSet' }[c.field.pos] || 'fieldIdle';
        if (c.actor.clipName !== idle) c.actor.play(idle);
      }
      this.runners = [];
      bases.forEach((on, i) => { if (on) this._addRunner({ from: i + 1, to: i + 1 }); });
    }

    /** 플레이가 끝난 뒤 수비 위치로 복귀 */
    /** 야수 전원과 포수 */
    get everyone() { return this.catcher ? [...this.crew, this.catcher] : this.crew; }

    jogHome(dt) {
      for (const c of this.everyone) {
        if (!c.away) continue;
        const { root } = c.actor, dx = c.field.home.x - root.x, dz = c.field.home.z - root.z, d = Math.hypot(dx, dz), step = 11 * dt;
        if (d <= step) {
          Object.assign(root, { x: c.field.home.x, z: c.field.home.z, yaw: Math.PI + Math.atan2(c.field.home.x, c.field.home.z) });
          c.away = false;
          c.actor.play('fieldIdle');
        } else {
          root.x += (dx / d) * step; root.z += (dz / d) * step; root.yaw = Math.atan2(dx, dz);
          if (c.actor.clipName !== 'run') c.actor.play('run');
        }
      }
    }

    _addRunner(move) {
      const actor = this.pool.find((a) => !this.runners.some((r) => r.actor === a));
      const r = { actor, move, d: 0, gone: false };
      this.runners.push(r);
      this._place(r);
      actor.play('runnerIdle');
      return r;
    }

    /** @param {(p:object) => object} [adjust] 계획을 시작 전에 바꾼다(심판 콜 반영) */
    start(origin, hit, bases, outs, errorRate = 0, bunt = false, adjust = null) {
      // 포수도 타구를 처리한다(홈플레이트 앞 번트·땅볼). 인덱스는 everyone 기준이다.
      const p = plan(origin, hit, this.everyone.map((c) => c.field), bases, outs, { errorRate, bunt });
      return this._begin(adjust ? adjust(p) : p, origin, hit);
    }

    /** 낫아웃: 포수가 홈 뒤로 빠진 공을 주워 송구한다. */
    startNotOut(origin, hit, bases, outs, adjust = null) {
      const ci = this.everyone.indexOf(this.catcher);
      if (ci < 0) throw new Error('낫아웃에는 포수가 필요합니다.');
      const p = BB.Fielding.notOut(origin, hit, this.everyone.map((c) => c.field), ci, bases, outs);
      return this._begin(adjust ? adjust(p) : p, origin, hit);
    }

    _begin(p, origin, hit) {
      this.plan = p;
      for (const c of this.everyone) c.away = false;
      this.t = 0;
      if (this.catcher) { // 공이 맞으면 포수는 마스크를 벗고 일어나 홈플레이트 옆에 선다
        Object.assign(this.catcher.actor.root, { x: BB.CATCHER_FIELD.home.x, y: 0, z: BB.CATCHER_FIELD.home.z, yaw: 0 });
        this.catcher.actor.play('catcherStand');
      }

      for (const m of p.moves) {
        const r = m.from === 0 ? this._addRunner(m) : this.runners.find((q) => q.move.from === m.from);
        r.move = m;
        if (m.out) r.outAt = p.type === 'fly' ? p.t : m.from === 0 ? p.throws.at(-1).t1 : p.throws[0].t1;
      }

      if (p.fielder !== undefined) {
        const c = this.everyone[p.fielder];
        const at = p.fumble || p; // 놓친 경우 처음 닿은 지점까지 먼저 달려간다
        c.job = { to: at.point, t0: c.field.react, t1: at.t, done: at.air ? 'catchHigh' : 'scoop' };
        for (const th of p.throws) {
          if (th.to === 4 && this.catcher && c === this.catcher) { // 포수가 공을 잡았으면 투수가 홈을 커버한다
            const pc = this.crew.at(-1);
            if (!pc.job) pc.job = { to: { x: 0.3, z: 0.6 }, t0: 0.4, t1: Math.max(1.2, th.t1 - 0.25) };
            th.receiver = pc;
          } else if (th.to === 4 && this.catcher) { // 포수가 홈플레이트 앞으로 나와 받는다
            const k = this.catcher;
            if (!k.job) k.job = { to: { x: 0.3, z: 0.5 }, t0: 0.3, t1: Math.max(1.1, Math.min(2, th.t1 - 0.3)), done: 'catcherStand' };
            th.receiver = k;
          } else if (th.to === 4) { // 포수가 없으면 투수가 홈을 커버한다
            const pc = this.crew.at(-1);
            if (!pc.job) { pc.job = { to: { x: 0.9, z: 1.6 }, t0: 0.8, t1: Math.max(3, th.t1 - 0.2) }; }
            th.receiver = pc.job && pc !== c ? pc : null;
          } else th.receiver = this._cover(th.to, th.t1);
        }
      } else if (p.type === 'homer' || p.type === 'groundRule') {
        // 담장까지 쫓아가는 외야수
        const b = new BB.BattedBall(origin, hit);
        while (b.t < p.end) b.update(1 / 60);
        const k = (BB.CONFIG.FIELD.wallR - 4) / Math.hypot(b.p.x, b.p.z), to = { x: b.p.x * k, z: b.p.z * k };
        const c = this._nearest(to);
        c.job = { to, t0: c.field.react, t1: c.field.react + Math.hypot(to.x - c.field.home.x, to.z - c.field.home.z) / c.field.speed };
      }
      return p;
    }

    _nearest(to) {
      const d = (c) => Math.hypot(c.field.home.x - to.x, c.field.home.z - to.z);
      return this.crew.filter((c) => !c.job).sort((a, b) => d(a) - d(b))[0];
    }

    _cover(base, by) {
      const b = BASES[base];
      const ready = this.crew.find((c) => c.job && c.job.base === base);
      if (ready) return ready;
      const c = this._nearest(b);
      c.job = { to: { x: b.x * 0.97, z: b.z + (base === 2 ? -0.5 : 0) }, t0: c.field.react, t1: Math.max(c.field.react + 0.5, by - 0.15), base };
      return c;
    }

    /** @param {number} dt 타구와 같은 배속이 적용된 시간 */
    update(dt) {
      if (!this.plan) return;
      const p = this.plan;
      this.t += dt;
      for (const c of this.everyone) if (c.job) this._runFielder(c);
      for (const r of this.runners) this._runRunner(r);
      if (this.t > 0.5) this.batterGone = p.type !== 'foul';

      if (this.loose) { // 놓친 공을 쫓아간다
        const { root } = this.everyone[p.fielder].actor, k = clamp((this.t - p.fumble.t) / (p.t - p.fumble.t), 0, 1);
        root.x = p.fumble.point.x + (p.point.x - p.fumble.point.x) * k;
        root.z = p.fumble.point.z + (p.point.z - p.fumble.point.z) * k;
      }
      if (p.t !== undefined && this.t >= p.t) {
        if (p.fumble && !this.recovered) { this.recovered = true; this.everyone[p.fielder].actor.play('scoop'); }
        if (!this.held && !this.throwBall) this.held = this.everyone[p.fielder];
        p.throws.forEach((th, i) => {
          const from = i === 0 ? this.everyone[p.fielder] : p.throws[i - 1].receiver;
          if (!th.wound && this.t >= th.t0 - 0.3 && from) {
            th.wound = true;
            from.actor.root.yaw = Math.atan2(BASES[th.to].x - from.actor.root.x, BASES[th.to].z - from.actor.root.z);
            from.actor.play('throwBall');
          }
          if (!th.started && this.t >= th.t0) {
            th.started = true;
            th.start = from ? { ...from.actor.sk.armR.hand } : { ...th.from, y: CATCH_H };
            this.throwBall = th;
            this.held = null;
          }
          if (!th.done && this.t >= th.t1) {
            th.done = true;
            this.throwBall = null;
            this.held = th.receiver || { spot: { ...BASES[th.to], y: CATCH_H } };
          }
        });
      }
    }

    _runFielder(c) {
      const { job, actor, field } = c, { root } = actor;
      if (job.arrived) return;
      const k = clamp((this.t - job.t0) / Math.max(0.01, job.t1 - job.t0), 0, 1);
      if (k <= 0) return;
      const { home } = field, dx = job.to.x - home.x, dz = job.to.z - home.z;
      root.x = home.x + dx * k; root.z = home.z + dz * k;
      if (field.pos === '투수') root.y = this.pitcherHome.y * clamp(1 - Math.hypot(root.x, root.z - home.z) / 2.6, 0, 1);
      if (k < 1) {
        if (Math.hypot(dx, dz) > 0.8) root.yaw = Math.atan2(dx, dz);
        if (actor.clipName !== 'run' && Math.hypot(dx, dz) > 0.8) actor.play('run');
      } else {
        job.arrived = true;
        root.yaw = field.pos === '포수' ? 0 : Math.PI + Math.atan2(root.x, root.z); // 홈 쪽을 본다(포수는 내야 쪽)
        actor.play(job.done || 'catchHigh');
      }
    }

    _runRunner(r) {
      const { move: m, actor } = r, total = (m.to - m.from) * LEG;
      if (r.outAt !== undefined && this.t > r.outAt + 0.6) r.gone = true;
      if (!total || r.gone) return;
      if (m.from === 0) r.d = (this.t - RUN.batterDelay) * RUN.batter;
      else if (m.start) r.d = (this.t - m.start) * RUN.runner;
      else r.d = (this.t - 0.1) * RUN.runner + RUN.lead * clamp(this.t, 0, 1);
      r.d = clamp(r.d, 0, total);
      this._place(r);
      const moving = r.d > 0 && r.d < total;
      const want = moving ? 'run' : 'runnerIdle';
      if (actor.clipName !== want) actor.play(want);
      if (m.to === 4 && r.d >= total) r.gone = true;
    }

    /** 누적 주루 거리 → 베이스 사이 위치 */
    _place(r) {
      const s = r.move.from + r.d / LEG, i = Math.min(3, Math.floor(s)), k = s - i;
      const a = BASES[i], b = BASES[i + 1], { root } = r.actor;
      const q = V.mix({ ...a, y: 0 }, { ...b, y: 0 }, k);
      const bow = Math.sin(k * Math.PI) * 0.9; // 베이스라인 바깥으로 살짝 부풀려 달린다
      const nx = (b.z - a.z) / LEG, nz = -(b.x - a.x) / LEG;
      root.x = q.x + nx * bow; root.z = q.z + nz * bow;
      if (r.move.from === 0 && r.d < 5) root.x += -0.9 * (1 - r.d / 5); // 타석에서 출발
      root.yaw = r.d > 0 && r.d < (r.move.to - r.move.from) * LEG
        ? Math.atan2(b.x - a.x, b.z - a.z) : Math.atan2(BASES[(i + 1) % 4].x - root.x, BASES[(i + 1) % 4].z - root.z);
    }

    /** 포구 이후의 공 위치. 아직 타구가 살아 있으면 null */
    /** 야수가 공을 놓치고 다시 줍기 전인지 */
    get loose() { return Boolean(this.plan?.fumble) && this.t >= this.plan.fumble.t && this.t < this.plan.t; }

    get ballPos() {
      if (this.loose) {
        const { fumble, point, t } = this.plan, u = (this.t - fumble.t) / (t - fumble.t);
        const p = V.mix(fumble.point, point, Math.min(1, u * 1.4));
        p.y = 0.06 + Math.max(0, fumble.point.y * (1 - u * 3)) + Math.abs(Math.sin(u * Math.PI * 2.5)) * 0.7 * (1 - u);
        return p;
      }
      if (this.throwBall) {
        const th = this.throwBall, u = clamp((this.t - th.t0) / (th.t1 - th.t0), 0, 1);
        const end = { ...BASES[th.to], y: CATCH_H };
        const p = V.mix(th.start, end, u);
        p.y += Math.hypot(end.x - th.start.x, end.z - th.start.z) * 0.14 * u * (1 - u);
        return p;
      }
      if (this.held) return this.held.spot || this.held.actor.sk.armL.hand;
      return null;
    }

    get visibleRunners() { return this.runners.filter((r) => !r.gone && (r.move.from !== 0 || this.batterGone)).map((r) => r.actor); }
    get finished() { return Boolean(this.plan) && this.t >= this.plan.end; }
  }

  BB.FieldingManager = FieldingManager;
})(globalThis.BB = globalThis.BB || {});
