/**
 * FieldingPlan.js - 타구 하나의 수비·주루 결과를 계산하는 순수 함수.
 * 확률표로 안타를 뽑지 않는다. 같은 물리로 타구를 미리 굴려 보고
 *   야수가 공에 닿는 시각 + 송구 시간  vs  주자가 베이스에 닿는 시각
 * 을 비교해 아웃과 진루를 정한다. 시간 단위는 모두 타구 시작 후 초.
 */
(function (BB) {
  'use strict';

  const B = BB.CONFIG.FIELD.base;
  const BASES = Object.freeze([{ x: 0, z: 0 }, { x: B, z: B }, { x: 0, z: 2 * B }, { x: -B, z: B }, { x: 0, z: 0 }]);
  const LEG = Math.hypot(B, B);
  const RUN = Object.freeze({ batterDelay: 0.45, batter: 7.6, runner: 7.9, lead: 3, safe: 0.15 });
  const THROW = Object.freeze({ speed: 31, transfer: 0.9, relay: 0.55 });
  const CATCH_Y = 2.5;
  const FOUL_ROOM = 13; // 파울라인 밖 포구 가능 폭(m)

  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  /** 주자가 base에 도착하는 시각. from 0은 타자주자 */
  function runTime(from, to) {
    return from === 0
      ? RUN.batterDelay + (LEG * to) / RUN.batter
      : 0.1 + (LEG * (to - from) - RUN.lead) / RUN.runner;
  }

  /** 가장 먼저 공에 닿는 야수와 시점을 찾는다. O(시뮬레이션 스텝 수 x 야수 수) */
  function intercept(origin, hit, fielders) {
    const b = new BB.BattedBall(origin, hit);
    while (b.t < 14) {
      b.update(1 / 60);
      if (b.homeRun || b.groundRule || b.outOfPlay) return { ball: b };
      const foulNow = b.call === false;
      if (foulNow) return { ball: b }; // 땅에 닿아 파울이 확정됨
      const { p } = b;
      if (p.y > CATCH_Y || Math.hypot(p.x, p.z) > BB.CONFIG.FIELD.wallR - 0.4) continue;
      if ((Math.abs(p.x) - p.z) / Math.SQRT2 > FOUL_ROOM || p.z < -1) continue;
      for (let i = 0; i < fielders.length; i++) {
        const f = fielders[i];
        const range = Math.max(0, b.t - f.react) * f.speed + f.reach;
        if (dist(f.home, p) <= range) {
          return { ball: b, fielder: i, t: b.t, point: { ...p }, air: !b.landing, fair: b.call ?? BB.BattedBall.isFair(p) };
        }
      }
    }
    return { ball: b };
  }

  /**
   * @param {object} origin 타격 지점, @param {object} hit 타구 초기값
   * @param {Array<{home:{x,z},react:number,speed:number,reach:number}>} fielders
   * @param {boolean[]} bases 1~3루 주자, @param {number} outs 현재 아웃 수
   */
  function plan(origin, hit, fielders, bases, outs) {
    const on = [3, 2, 1].filter((i) => bases[i - 1]); // 앞선 주자부터
    const c = intercept(origin, hit, fielders);
    const all = (n) => [...on.map((i) => ({ from: i, to: Math.min(4, i + n) })), { from: 0, to: n }];

    if (c.ball.homeRun) return { type: 'homer', hit: 4, moves: all(4), throws: [], end: c.ball.t };
    if (c.ball.groundRule) return { type: 'groundRule', hit: 2, moves: all(2), throws: [], end: c.ball.t + 0.6 };
    if (c.fielder === undefined || (!c.air && !c.fair)) return { type: 'foul', hit: 0, moves: [], throws: [], end: c.ball.t + 0.25 };

    const { point, t } = c;
    const base = { fielder: c.fielder, point, t, throws: [] };
    const arrive = (to, from = point, at = t + THROW.transfer) => at + dist(from, BASES[to]) / THROW.speed;
    const toss = (to, from = point, at = t + THROW.transfer) => ({ to, from: { x: from.x, z: from.z }, t0: at, t1: arrive(to, from, at) });

    // ── 직접 포구: 타자 아웃 ──
    if (c.air) {
      const moves = [...on.map((i) => ({ from: i, to: i })), { from: 0, to: 1, out: true }];
      const out = { ...base, type: 'fly', foul: !c.fair, hit: 0, moves, end: t + 0.5 };
      // 희생플라이: 포구 뒤 태그업한 3루 주자가 송구보다 빠르면 득점
      if (bases[2] && outs < 2 && dist(point, BASES[0]) > 45) {
        const run = t + 0.15 + LEG / RUN.runner;
        out.throws = [toss(4)];
        if (run < arrive(4)) {
          moves[0].to = 4; moves[0].start = t + 0.15;
          out.sacrifice = true;
        }
        out.end = out.throws[0].t1 + 0.2;
      }
      return out;
    }

    // ── 땅볼: 1루에서 잡을 수 있으면 아웃 ──
    const first = arrive(1), batterAt1 = runTime(0, 1);
    const force2 = bases[0] && arrive(2) < runTime(1, 2);
    if (first < batterAt1 || force2) {
      // 포스 상황으로 밀려나는 주자만 한 베이스 진루
      const forced = (i) => bases.slice(0, i).every(Boolean);
      const moves = on.map((i) => ({ from: i, to: forced(i) ? i + 1 : i }));
      const batter = { from: 0, to: 1 };
      moves.push(batter);
      if (force2) {
        const t2 = toss(2), relay = toss(1, BASES[2], t2.t1 + THROW.relay);
        moves.find((m) => m.from === 1).out = true;
        const dp = outs < 2 && relay.t1 < batterAt1;
        if (dp) batter.out = true;
        return { ...base, type: dp ? 'doublePlay' : 'forceOut', hit: 0, moves, throws: dp ? [t2, relay] : [t2], end: (dp ? relay.t1 : t2.t1) + 0.35 };
      }
      batter.out = true;
      const t1 = toss(1);
      return { ...base, type: 'groundOut', hit: 0, moves, throws: [t1], end: t1.t1 + 0.35 };
    }

    // ── 안타: 송구보다 먼저 닿을 수 있는 베이스까지 ──
    let n = 1;
    while (n < 3 && runTime(0, n + 1) + RUN.safe < arrive(n + 1)) n++;
    const moves = [];
    let limit = 5; // 앞 주자를 추월할 수 없다
    for (const i of on) {
      let to = Math.min(4, i + n);
      while (to < 4 && to + 1 < limit && runTime(i, to + 1) + RUN.safe < arrive(to + 1)) to++;
      moves.push({ from: i, to });
      limit = to === 4 ? 5 : to;
    }
    moves.push({ from: 0, to: n });
    const lead = Math.min(4, Math.max(...moves.map((m) => (m.to === 4 ? 0 : m.to))) + 1);
    const last = toss(lead === 4 && !moves.some((m) => m.to === 4) ? 2 : lead);
    return { ...base, type: 'hit', hit: n, moves, throws: [last], end: Math.max(last.t1, runTime(0, n)) + 0.1 };
  }

  BB.Fielding = { plan, intercept, runTime, BASES, LEG, RUN };
})(globalThis.BB = globalThis.BB || {});
