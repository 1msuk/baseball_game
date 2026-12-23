/**
 * ReviewManager.js - 비디오 판독.
 *
 *  1) 판정: 심판의 눈에는 작은 오차가 있다. 1루 접전(공과 발의 도착 시간 차)과 파울라인 근처 낙구(라인과의 거리)는
 *     심판이 "본" 값 = 실제 값 + 가우스 오차로 판정하므로, 아주 아슬아슬하면 가끔 틀린다. 진실은 수비 계획의 시각과
 *     타구의 낙하 지점에 이미 들어 있다.
 *  2) 녹화: 인플레이 동안 장면의 모든 사람(위치·클립·클립 시각)과 공 위치를 플레이 시계 기준으로 기록한다.
 *  3) 재생: 기록을 중계 카메라 각도(1루 측면 망원, 파울라인 위 내려다보기)로 슬로모션 재생하고, 결정적 순간에서
 *     멈춰 차이를 보여 준 뒤 원심 유지/판정 번복을 알린다.
 * 게임 상태(볼카운트·주자)는 바꾸지 않는다. 판정 적용은 GameManager가 한다.
 */
(function (BB) {
  'use strict';

  const B = BB.CONFIG.FIELD.base;
  const FIRST = Object.freeze({ x: B, y: 0, z: B });
  // 접전으로 보는 범위와 심판 눈의 오차(표준편차)
  const CLOSE = Object.freeze({ base: 0.14, line: 0.8, lineMinDist: 20 });
  const EYE = Object.freeze({ base: 0.065, line: 0.32 });
  const CHALLENGES = 2; // 경기당 팀별 요청 횟수(번복되면 줄지 않는다)
  // 재생 시간표(초): 소개 → 재생(보통 속도 → 느리게 → 정지 → 느리게) → 판정 발표
  const T = Object.freeze({ intro: 0.9, run: 1.3, slow: 1.4, freeze: 1.1, after: 0.8, verdict: 1.9 });
  const RATE = Object.freeze({ run: 0.8, slow: 0.22, after: 0.3 });
  const REPLAY = T.run + T.slow + T.freeze + T.after;

  class ReviewManager {
    /** @param {() => number} [rnd] 난수(테스트에서 고정) */
    constructor(rnd = Math.random) {
      this.rnd = rnd;
      this.reset();
    }

    /** 새 경기: 요청 횟수를 채운다 */
    reset() { this.left = { player: CHALLENGES, ai: CHALLENGES }; this.clear(); }

    /** 새 플레이: 녹화와 판독 대상을 비운다 */
    clear() { this.frames = []; this.active = null; this._saved = null; }

    _gauss() { let u = 0; while (!u) u = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rnd()); }

    // ───────── 판정 ─────────

    /**
     * 1루 접전 판정. 수비 계획(plan.bang)의 실제 도착 시각 차로 진실을 정하고, 심판이 본 값으로 콜을 정한다.
     * @returns {{plan:object, candidate:object|null}} 심판 콜대로 바뀐 계획과 판독 대상(접전이 아니면 null)
     */
    callBase(plan) {
      const g = plan.bang;
      if (!g) return { plan, candidate: null };
      const margin = g.runner - g.ball; // 양수면 공이 먼저(아웃)
      if (Math.abs(margin) > CLOSE.base) return { plan, candidate: null };
      const truthOut = margin > 0, callOut = margin + this._gauss() * EYE.base > 0;
      const called = callOut === truthOut ? plan : callOut ? ReviewManager.toOut(plan) : ReviewManager.toSafe(plan);
      return {
        plan: called,
        candidate: {
          kind: 'base', truth: truthOut ? 'out' : 'safe', call: callOut ? 'out' : 'safe',
          margin, keyT: g.ball, at: FIRST, truthPlan: plan,
        },
      };
    }

    /**
     * 파울라인 근처 낙구 판정. 라인 안쪽 거리 d(m, 양수가 페어)로 진실을 정한다.
     * 페어 공을 파울로 잘못 부르는 경우만 생긴다(파울을 페어로 부르면 수비 계획이 없어서).
     * @returns {object|null} 판독 대상
     */
    callLine(landing, keyT, truthFair) {
      const dist = Math.hypot(landing.x, landing.z);
      if (dist < CLOSE.lineMinDist) return null;
      const d = (landing.z - Math.abs(landing.x)) / Math.SQRT2;
      if (Math.abs(d) > CLOSE.line) return null;
      const callFair = truthFair && d + this._gauss() * EYE.line >= 0;
      return { kind: 'line', truth: truthFair ? 'fair' : 'foul', call: callFair ? 'fair' : 'foul', margin: d, keyT, at: { ...landing, y: 0 } };
    }

    /** 이 콜로 손해를 본 쪽: 'bat'(공격) 또는 'field'(수비) */
    static hurt(c) { return c.call === 'out' || c.call === 'foul' ? 'bat' : 'field'; }

    /** 1루 콜을 세이프로 바꾼 계획 */
    static toSafe(p) {
      const moves = p.moves.map((m) => (m.from === 0 ? { ...m, out: false } : { ...m }));
      if (p.type === 'groundOut') return { ...p, moves, type: p.notOut ? 'notOutSafe' : 'hit', hit: p.notOut ? 0 : 1 };
      if (p.type === 'doublePlay') return { ...p, moves, type: p.home ? 'homeOut' : 'forceOut', throws: p.throws.slice(0, 1) };
      return p;
    }

    /** 1루 콜을 아웃으로 바꾼 계획(1루 송구를 넣는다) */
    static toOut(p) {
      const moves = p.moves.map((m) => (m.from === 0 ? { ...m, out: true } : { ...m }));
      const end = Math.max(p.end, p.bang.toss.t1 + 0.35);
      if (p.type === 'hit' || p.type === 'notOutSafe') return { ...p, moves, type: 'groundOut', hit: 0, throws: [p.bang.toss], end };
      if (p.type === 'forceOut' || p.type === 'homeOut') return { ...p, moves, type: 'doublePlay', throws: [p.throws[0], p.bang.toss], end };
      return p;
    }

    // ───────── 녹화 ─────────

    /** 플레이 시계 t의 장면을 기록한다(약 60장/초). */
    record(t, actors, ball) {
      const last = this.frames.at(-1);
      if (last && t - last.t < 1 / 60) return;
      this.frames.push({
        t,
        ball: ball ? { x: ball.x, y: ball.y, z: ball.z } : null,
        actors: actors.map((a) => ({ a, root: { ...a.root }, clip: a.clipName, ct: a.clipTime, time: a.time })),
      });
    }

    // ───────── 재생 ─────────

    /** @param {object} c 판독 대상, @param {'player'|'ai'} by 요청한 쪽, @param {string} team 요청 팀 이름 */
    begin(c, by, team) {
      if (by) this.left[by] = Math.max(0, this.left[by] - 1);
      const start = Math.max(this.frames[0]?.t ?? 0, c.keyT - T.run * RATE.run - T.slow * RATE.slow);
      this.active = { c, by, team, clock: 0, start, overturn: c.truth !== c.call };
      const set = new Set(); for (const f of this.frames) for (const s of f.actors) set.add(s.a);
      this._saved = [...set].map((a) => ({ a, root: { ...a.root }, clip: a.clipName, ct: a.clipTime, time: a.time, fade: a._fade, from: a._from }));
      this._apply(start);
    }

    /** 판독이 끝나면 사람들을 원래 상태로 돌린다. 번복이면 요청 횟수를 돌려준다. */
    finish() {
      const r = this.active;
      if (r?.overturn && r.by) this.left[r.by]++;
      for (const s of this._saved || []) {
        Object.assign(s.a.root, s.root);
        s.a.clipName = s.clip; s.a.clipTime = s.ct; s.a.time = s.time; s.a._fade = s.fade; s.a._from = s.from;
        s.a.update(0);
      }
      this._saved = null;
      this.active = null;
      return r;
    }

    /** 판독 단계: intro, replay, freeze, verdict, done */
    get phase() {
      const k = this.active?.clock ?? 0;
      if (k < T.intro) return 'intro';
      const r = k - T.intro;
      if (r < T.run + T.slow) return 'replay';
      if (r < T.run + T.slow + T.freeze) return 'freeze';
      if (r < REPLAY) return 'replay';
      return k < T.intro + REPLAY + T.verdict ? 'verdict' : 'done';
    }

    /** 0~1: 판정 발표 진행률 */
    get verdictU() { const k = (this.active?.clock ?? 0) - T.intro - REPLAY; return Math.max(0, Math.min(1, k / T.verdict)); }

    /** 재생 속도 표시(정지 중이면 0) */
    get rate() {
      const r = (this.active?.clock ?? 0) - T.intro;
      return r < T.run ? RATE.run : r < T.run + T.slow ? RATE.slow : r < T.run + T.slow + T.freeze ? 0 : RATE.after;
    }

    /** 판독 화면 시계 → 플레이 시계 */
    _playTime() {
      const a = this.active, r = Math.max(0, a.clock - T.intro);
      const seg = [[T.run, RATE.run], [T.slow, RATE.slow], [T.freeze, 0], [T.after, RATE.after]];
      let t = a.start, left = r;
      for (const [d, k] of seg) { const s = Math.min(left, d); t += s * k; left -= s; if (left <= 0) break; }
      return t;
    }

    /** @returns {boolean} 판독이 끝났는지 */
    step(dt) {
      const a = this.active;
      if (!a) return true;
      a.clock += dt;
      this._apply(this._playTime());
      return this.phase === 'done';
    }

    /** 건너뛰기: 바로 판정 발표로 */
    skip() { const a = this.active; if (a && a.clock < T.intro + REPLAY) a.clock = T.intro + REPLAY; }

    _apply(t) {
      const f = this.frames;
      if (!f.length) { this.scene = []; this.ball = null; return; }
      let lo = 0, hi = f.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (f[m].t <= t) lo = m; else hi = m - 1; }
      const fr = f[lo];
      for (const s of fr.actors) {
        const a = s.a;
        Object.assign(a.root, s.root);
        a.clipName = s.clip; a.clipTime = s.ct; a.time = s.time; a._fade = 1; a._from = null;
        a.pose = a._sample(); a.sk = a._solve();
      }
      this.scene = fr.actors.map((s) => s.a);
      this.ball = fr.ball;
      this.playT = t;
    }

    /** 중계 카메라. 1루 접전은 1루 쪽 파울 지역에서 베이스를 당겨 찍고, 라인 판정은 낙하 지점을 위에서 내려다본다. */
    camera() {
      const c = this.active.c;
      if (c.kind === 'base') {
        const cam = { x: B + 4.2, y: 1.15, z: -2.2, focal: 2250 };
        const d = c.at.z - cam.z;
        return { ...cam, cx: 640 - ((c.at.x - cam.x) * cam.focal) / d, horizon: 300 };
      }
      const L = c.at, cam = { x: L.x, y: 3.2, z: L.z - 10, focal: 1700 };
      return { ...cam, cx: 640, horizon: 430 - (cam.y * cam.focal) / 10 };
    }
  }

  ReviewManager.CHALLENGES = CHALLENGES;
  ReviewManager.CLOSE = CLOSE;
  BB.ReviewManager = ReviewManager;
})(globalThis.BB = globalThis.BB || {});
