/**
 * FieldingPlan.js - 타구 하나의 수비·주루 결과를 계산하는 순수 함수.
 * 확률표로 안타를 뽑지 않는다. 같은 물리로 타구를 미리 굴려 보고
 *   야수가 공에 닿는 시각 + 송구 시간  vs  주자가 베이스에 닿는 시각
 * 을 비교해 아웃과 진루를 정한다. 시간 단위는 모두 타구 시작 후 초.
 */
(function (BB) {
  'use strict';

  const { clamp } = BB.M;
  const B = BB.CONFIG.FIELD.base;
  const BASES = Object.freeze([{ x: 0, z: 0 }, { x: B, z: B }, { x: 0, z: 2 * B }, { x: -B, z: B }, { x: 0, z: 0 }]);
  const LEG = Math.hypot(B, B);
  const RUN = Object.freeze({ batterDelay: 0.45, batter: 7.6, runner: 7.9, lead: 3, safe: 0.15 });
  const THROW = Object.freeze({ speed: 31, transfer: 0.9, relay: 0.55, quick: 0.6 });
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
      // 파울 지역의 뜬공은 잡지 않는다(파울 플라이 아웃 없음). 떨어지면 그대로 파울이 된다.
      if (!b.landing && !BB.BattedBall.isFair(p)) continue;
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
   * 포구 시점이 정해진 뒤의 아웃과 진루 판정.
   * @param {object} c intercept의 결과
   * @param {boolean[]} bases 1~3루 주자, @param {number} outs 현재 아웃 수
   */
  function decide(c, bases, outs, bunt = false) {
    const on = [3, 2, 1].filter((i) => bases[i - 1]); // 앞선 주자부터
    const all = (n) => [...on.map((i) => ({ from: i, to: Math.min(4, i + n) })), { from: 0, to: n }];

    if (c.ball.homeRun) return { type: 'homer', hit: 4, moves: all(4), throws: [], end: c.ball.t };
    if (c.ball.groundRule) return { type: 'groundRule', hit: 2, moves: all(2), throws: [], end: c.ball.t + 0.6 };
    if (c.fielder === undefined || (!c.air && !c.fair)) return { type: 'foul', hit: 0, moves: [], throws: [], end: c.ball.t + 0.25 };

    const { point, t } = c;
    const base = { fielder: c.fielder, point, t, air: c.air, throws: [] };
    const arrive = (to, from = point, at = t + THROW.transfer) => at + dist(from, BASES[to]) / THROW.speed;
    const toss = (to, from = point, at = t + THROW.transfer) => ({ to, from: { x: from.x, z: from.z }, t0: at, t1: arrive(to, from, at) });

    // ── 직접 포구: 타자 아웃 ──
    if (c.air) {
      const moves = [...on.map((i) => ({ from: i, to: i })), { from: 0, to: 1, out: true }];
      const out = { ...base, type: 'fly', hit: 0, moves, end: t + 0.5 };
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

    // ── 만루 땅볼·번트: 홈 송구가 3루 주자보다 빠르면 홈에서 포스아웃시켜 실점을 막는다 ──
    // 2아웃이면 어느 베이스든 아웃 하나로 이닝이 끝나 득점이 무효이므로 아래의 1루 승부로 충분하다.
    const first = arrive(1), batterAt1 = runTime(0, 1);
    // 1루 접전 기록: 타자주자 도착 시각과 1루 송구 도착 시각(비디오 판독이 진실로 쓴다)
    const bang = (th) => ({ base: 1, runner: batterAt1, ball: th.t1, toss: th });
    // 홈 가까이에서 잡은 공(번트 등)은 태그 없이 홈을 밟게 하면 되므로 송구 준비를 짧게 잡는다.
    const quick = t + (dist(point, BASES[4]) < 15 ? THROW.quick : THROW.transfer);
    if (bases[0] && bases[1] && bases[2] && outs < 2 && arrive(4, point, quick) < runTime(3, 4)) {
      const t4 = toss(4, point, quick), relay = toss(1, BASES[4], t4.t1 + THROW.relay);
      const moves = on.map((i) => ({ from: i, to: i + 1, out: i === 3 }));
      const batter = { from: 0, to: 1 };
      moves.push(batter);
      const dp = relay.t1 < batterAt1; // 홈 → 1루 병살
      if (dp) batter.out = true;
      return { ...base, type: dp ? 'doublePlay' : 'homeOut', home: true, hit: 0, moves, throws: dp ? [t4, relay] : [t4], end: (dp ? relay.t1 : t4.t1) + 0.35, bang: bang(relay) };
    }

    // ── 땅볼: 1루에서 잡을 수 있으면 아웃 ──
    const force2 = bases[0] && arrive(2) < runTime(1, 2);
    if (first < batterAt1 || force2) {
      // 포스 상황으로 밀려나는 주자만 한 베이스 진루
      const forced = (i) => bases.slice(0, i).every(Boolean);
      // 번트에는 주자가 먼저 출발하므로, 앞 베이스가 비고 홈 승부가 유리하면 포스가 아니어도 진루한다.
      let held = 5;
      const moves = on.map((i) => {
        const go = forced(i) || (bunt && outs < 2 && i + 1 < held && (i < 3 || runTime(3, 4) + RUN.safe < arrive(4)));
        const to = go ? i + 1 : i;
        held = to === 4 ? 5 : to;
        return { from: i, to };
      });
      const batter = { from: 0, to: 1 };
      moves.push(batter);
      if (force2) {
        const t2 = toss(2), relay = toss(1, BASES[2], t2.t1 + THROW.relay);
        moves.find((m) => m.from === 1).out = true;
        const dp = outs < 2 && relay.t1 < batterAt1;
        if (dp) batter.out = true;
        return { ...base, type: dp ? 'doublePlay' : 'forceOut', hit: 0, moves, throws: dp ? [t2, relay] : [t2], end: (dp ? relay.t1 : t2.t1) + 0.35, bang: outs < 2 ? bang(relay) : null };
      }
      batter.out = true;
      const t1 = toss(1);
      return { ...base, type: 'groundOut', hit: 0, moves, throws: [t1], end: t1.t1 + 0.35, bang: bang(t1) };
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
    // 땅볼 단타는 1루 송구와의 접전일 수 있다(비디오 판독 대상).
    return { ...base, type: 'hit', hit: n, moves, throws: [last], end: Math.max(last.t1, runTime(0, n)) + 0.1, bang: n === 1 ? bang(toss(1)) : null };
  }

  const OUT_TYPES = ['fly', 'groundOut', 'forceOut', 'homeOut', 'doublePlay'];
  const FUMBLE = Object.freeze({ time: 1.1, roll: 1.4 }); // 놓친 공을 다시 잡기까지의 시간(초)과 거리(m)

  /** 멀리 뛰어가 겨우 닿은 공과 강한 땅볼일수록 놓치기 쉽다. */
  function errorChance(c, hit, f, rate) {
    const stretch = clamp(dist(f.home, c.point) / Math.max(0.1, (c.t - f.react) * f.speed + f.reach), 0, 1);
    return rate * (0.35 + 1.3 * stretch * stretch) * (c.air ? 0.6 : hit.speed > 36 ? 1.4 : 1);
  }

  /**
   * @param {object} origin 타격 지점, @param {object} hit 타구 초기값
   * @param {Array<{home:{x,z},react:number,speed:number,reach:number}>} fielders
   * @param {boolean[]} bases 1~3루 주자, @param {number} outs 현재 아웃 수
   * @param {{errorRate?:number, rnd?:() => number, bunt?:boolean}} [opt] 실책 비율(생략하면 없음)과 번트 여부
   */
  function plan(origin, hit, fielders, bases, outs, { errorRate = 0, rnd = Math.random, bunt = false } = {}) {
    const c = intercept(origin, hit, fielders), clean = decide(c, bases, outs, bunt);
    if (!OUT_TYPES.includes(clean.type)) return clean;

    // 인필드 플라이: 무사·1사에 1, 2루(또는 만루)이고 내야에 높이 뜬 공이면 잡기 전에 타자 아웃이다.
    // 일부러 떨어뜨려 병살을 노리지 못하게 하는 규칙이므로 놓쳐도 결과가 바뀌지 않는다.
    if (!bunt && clean.type === 'fly' && outs < 2 && bases[0] && bases[1] && hit.launch >= 30 && dist(c.point, BASES[0]) < 45) {
      return { ...clean, infieldFly: true };
    }
    if (rnd() >= errorChance(c, hit, fielders[c.fielder], errorRate)) return clean;

    // 공이 홈 반대쪽으로 흘러 다시 줍는 만큼 늦어진다. 그래도 송구가 빠르면 아웃이 된다.
    const far = Math.hypot(c.point.x, c.point.z) || 1, k = 1 + FUMBLE.roll / far;
    const again = { ...c, air: false, fair: true, t: c.t + FUMBLE.time, point: { x: c.point.x * k, y: 0.06, z: c.point.z * k } };
    const late = decide(again, bases, outs, bunt);
    const fumble = { t: c.t, point: c.point, air: c.air };
    return late.type === 'hit' ? { ...late, type: 'error', hit: 0, fumble } : { ...late, fumble };
  }

  /**
   * 낫아웃: 원바운드로 미트를 빠져나간 공(origin에서 hit로 굴러감)을 포수(인덱스 ci)가 쫓아가 줍고,
   * 그 뒤는 땅볼과 같은 규칙(decide)으로 송구·진루를 정한다. 공이 멀리 빠져 타자가 1루에 먼저 닿으면 '낫아웃 출루'.
   */
  function notOut(origin, hit, fielders, ci, bases, outs) {
    // 원바운드 공을 몸으로 막은 직후라 포수는 자세를 추스를 시간이 필요하고, 맨손으로 줍느라 닿는 거리도 짧다.
    const b = new BB.BattedBall(origin, hit), f = { ...fielders[ci], react: NOT_OUT_REACT, reach: 0.7 };
    while (b.t < 8) {
      b.update(1 / 60);
      if (b.t >= f.react && dist(f.home, b.p) <= (b.t - f.react) * f.speed + f.reach && b.p.y < 0.5) break;
    }
    const c = { ball: b, fielder: ci, t: b.t + NOT_OUT_PICK, point: { x: b.p.x, y: 0.06, z: b.p.z }, air: false, fair: true };
    const r = decide(c, bases, outs);
    return r.type === 'hit' ? { ...r, type: 'notOutSafe', hit: 0, notOut: true } : { ...r, notOut: true };
  }
  const NOT_OUT_PICK = 0.25, NOT_OUT_REACT = 0.55; // 구르는 공을 맨손으로 줍는 시간, 블로킹 뒤 다시 움직이기까지

  BB.Fielding = { plan, intercept, notOut, runTime, BASES, LEG, RUN };
})(globalThis.BB = globalThis.BB || {});
