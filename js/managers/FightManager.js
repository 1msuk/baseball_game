/**
 * FightManager.js - 벤치클리어링 1대1 격투의 규칙.
 * 체력, 공격 단계(준비 → 타격 → 회수), 회피 무적 시간, 쿨타임, 넉백, KO를 관리한다.
 * 화면과 소리는 다루지 않고, 무슨 일이 일어났는지를 이벤트로만 알린다.
 * 잔혹한 묘사 없이 만화적인 타격만 다룬다.
 */
(function (BB) {
  'use strict';

  const { clamp } = BB.M;

  /** 부위별 특성: 머리는 강하지만 느리고, 상체는 빠르며, 복부는 상대의 회피를 늦춘다. */
  const REGIONS = Object.freeze({
    head: Object.freeze({ name: '머리', damage: 9, cooldown: 0.85, push: 2.6, clip: 'punchHead', wind: 'windHead', hurt: 'hitHead' }),
    chest: Object.freeze({ name: '상체', damage: 6.5, cooldown: 0.52, push: 1.9, clip: 'punchChest', wind: 'windChest', hurt: 'hitChest' }),
    belly: Object.freeze({ name: '복부', damage: 7.5, cooldown: 0.66, push: 1.4, clip: 'punchBelly', wind: 'windBelly', hurt: 'hitBelly' }),
  });

  const T = Object.freeze({
    impact: 0.14,      // 공격 시작 후 주먹이 닿는 시각
    attack: 0.4,       // 공격 동작 전체 길이
    evade: 0.42,       // 회피 무적 시간
    evadeCd: 1.0,
    stun: 0.3,
    opening: 0.75,     // 투수의 공격을 피했을 때 생기는 빈틈
    intro: 2.0,
    koHold: 2.2,
    talkGap: 1.75,     // 말싸움할 때의 거리
    typing: 20,        // 대사가 찍히는 속도(글자/초)
    gap: 1.22,         // 두 사람이 유지하려는 거리(m)
    arena: 2.1,
  });
  const COUNTER = 1.5;

  class FightManager {
    /** @param {BB.EnemyAI} ai, @param {{player:BB.Actor, enemy:BB.Actor}} actors */
    constructor(ai, actors) {
      this.ai = ai;
      this.actors = actors;
      /** 타격 순간 상대가 아직 클릭 지점에 있는지 확인하는 함수. 화면 쪽에서 주입한다. */
      this.probe = () => true;
      this.phase = 'idle';
      this.player = null;
      this.enemy = null;
    }

    /** 말싸움 유형을 무작위로 고른다. 직전에 나온 유형은 빼서 같은 대화가 연달아 나오지 않는다. */
    static pickTalk(talks, last = null, rnd = Math.random) {
      const pool = talks.length > 1 ? talks.filter((t) => t !== last) : talks;
      return pool[Math.floor(rnd() * pool.length)] || [];
    }

    /**
     * @param {Array<{who:'player'|'enemy', text:string}>} talk 격투 전 대사
     * @param {{talkOnly?:boolean}} opt talkOnly면 대사가 끝나도 격투를 시작하지 않고 'said' 단계에서 멈춘다(퇴장 장면)
     */
    start(diff, talk = [], { talkOnly = false } = {}) {
      this.talkOnly = talkOnly;
      const make = (side, actor) => ({
        side, actor, hp: 100, x: side * T.gap / 2 * 1.5, vx: 0, act: null, evadeT: 0, stun: 0, atkCd: 0, evadeCd: 0, opening: 0,
      });
      this.diff = diff;
      this.player = make(-1, this.actors.player);
      this.enemy = make(1, this.actors.enemy);
      this.talk = talk;
      this.line = 0;
      this.lineT = 0;
      this.said = -1; // 시작을 알린 마지막 대사 번호
      this.phase = talk.length ? 'talk' : 'intro';
      this.t = 0;
      this.think = 0.9;
      this.riposte = false;
      this.winner = null;
      this.stats = { landed: 0, thrown: 0, evaded: 0, time: 0 };
      this._events = [];
      this._emitLater = false;
      this.ai.startFight();
      for (const f of [this.player, this.enemy]) { f.actor.play(talk.length ? 'standoff' : 'guard'); this._sync(f); }
    }

    stop() { this.phase = 'idle'; }

    get active() { return this.phase === 'fight'; }

    // ───────── 말싸움 ─────────

    get current() { return this.phase === 'talk' ? this.talk[this.line] : null; }
    /** 지금까지 찍힌 글자 수 */
    get typed() { return this.current ? Math.min(this.current.text.length, Math.floor(this.lineT * T.typing)) : 0; }

    /** 찍히는 중이면 끝까지 보여 주고, 다 나왔으면 다음 대사로 넘긴다. */
    advanceTalk() {
      if (!this.current) return;
      if (this.typed < this.current.text.length) this.lineT = this.current.text.length / T.typing + 1e-6;
      else if (this.line + 1 < this.talk.length) { this.line++; this.lineT = 0; }
      else this.skipTalk();
    }

    skipTalk() {
      if (this.phase !== 'talk') return;
      if (this.talkOnly) { this.phase = 'said'; this.t = 0; this._emitLater = false; this._saidNow = true; return; }
      this.phase = 'intro';
      this.t = 0;
      for (const f of [this.player, this.enemy]) f.actor.play('guard');
      this._emitLater = true;
    }

    _tickTalk(dt) {
      const before = this.typed;
      this.lineT += dt;
      const { who } = this.current, speaker = who === 'player' ? this.player : this.enemy, other = speaker === this.player ? this.enemy : this.player;
      if (this.said !== this.line) {
        this.said = this.line;
        speaker.actor.play('shout');
        if (other.actor.clipName !== 'standoff') other.actor.play('standoff');
        this._emit('say', speaker, { last: this.line === this.talk.length - 1 });
      }
      if (this.typed > before && this.typed % 2 === 0) this._emit('blip', speaker);
      if (this.typed === this.current.text.length && before < this.typed) speaker.actor.play('standoff');
    }

    // ───────── 플레이어 명령 ─────────

    /**
     * @param {'head'|'chest'|'belly'|null} region 커서가 가리키는 부위. null이면 허공을 친다.
     * @param {object} point 클릭한 지점(월드 좌표)
     */
    attack(region, point = null) {
      const p = this.player;
      if (!this.active || p.act || p.evadeT > 0 || p.stun > 0 || p.atkCd > 0) return false;
      const spec = REGIONS[region] || REGIONS.chest;
      p.act = { region, point, t: 0, wind: 0, done: false };
      p.atkCd = spec.cooldown;
      p.actor.play(spec.clip);
      this.stats.thrown++;
      if (region) {
        // 상대는 공격을 보고 반응한다. 같은 부위만 노리면 점점 더 잘 피한다.
        const e = this.enemy;
        const free = !e.act && e.stun <= 0 && e.opening <= 0 && e.evadeCd <= 0 && e.evadeT <= 0;
        const read = this.ai.willEvade(region, this.diff);
        this.ai.notePlayerAttack(region);
        if (free && read) {
          this._evade(e);
          e.evadeCd = 0.7;
          p.atkCd += 0.4; // 읽힌 공격은 자세가 무너지고, 곧바로 빠른 반격이 돌아온다
          this.think = Math.min(this.think, 0.4);
          this.riposte = true;
        }
      }
      return true;
    }

    dodge() {
      const p = this.player;
      if (!this.active || p.act || p.evadeT > 0 || p.stun > 0 || p.evadeCd > 0) return false;
      const a = this.enemy.act;
      // 상대 주먹이 닿기 한참 전에 피했는지 기억해 두고 엇박자 공격에 쓴다.
      if (a && !a.done) this.ai.notePlayerDodge(a.wind + T.impact - a.t);
      this._evade(p);
      return true;
    }

    _evade(f) {
      f.evadeT = T.evade;
      f.evadeCd = T.evadeCd;
      f.actor.play('evade');
      this._emit('evade', f);
    }

    // ───────── 진행 ─────────

    /** @returns {Array<object>} 이번 스텝에 발생한 이벤트 */
    update(dt) {
      this._events = [];
      if (this._saidNow) { this._saidNow = false; this._emit('said'); }
      if (this.phase === 'idle' || this.phase === 'done' || this.phase === 'said') return this._events;
      this.t += dt;
      if (this._emitLater) { this._emitLater = false; this._emit('ready'); }
      if (this.phase === 'talk') this._tickTalk(dt);
      else if (this.phase === 'intro') {
        if (this.t >= T.intro) { this.phase = 'fight'; this._emit('begin'); }
      } else if (this.phase === 'fight') {
        this.stats.time += dt;
        this._tick(this.player, this.enemy, dt);
        if (this.active) this._tick(this.enemy, this.player, dt);
        if (this.active) this._thinkEnemy(dt);
      } else if (this.phase === 'ko' && this.t >= T.koHold) {
        this.phase = 'done';
        this._emit('done');
      }
      this._move(dt);
      return this._events;
    }

    _emit(type, f = null, extra = {}) { this._events.push({ type, who: f, ...extra }); }

    _tick(f, foe, dt) {
      for (const k of ['evadeT', 'stun', 'atkCd', 'evadeCd', 'opening']) f[k] = Math.max(0, f[k] - dt);
      const a = f.act;
      if (!a) return;
      a.t += dt;
      if (a.wind && !a.started && a.t >= a.wind) { a.started = true; f.actor.play(REGIONS[a.region].clip); this._emit('swing', f); }
      if (!a.done && a.t >= a.wind + T.impact) { a.done = true; this._impact(f, foe, a); }
      if (f.act && a.t >= a.wind + T.attack) f.act = null;
    }

    _impact(f, foe, a) {
      if (!a.region) { this._emit('whiff', f); return; }
      if (foe.evadeT > 0) {
        this._emit('dodged', foe, { region: a.region });
        if (f === this.enemy) { f.opening = T.opening; this.stats.evaded++; }
        return;
      }
      // 플레이어의 공격은 주먹이 닿는 순간 상대의 실제 위치로 한 번 더 확인한다.
      if (f === this.player && !this.probe(a.region, a.point)) { this._emit('whiff', f); return; }

      const spec = REGIONS[a.region];
      const counter = f === this.player && (foe.opening > 0 || Boolean(foe.act && !foe.act.done));
      const scale = f === this.enemy ? this.diff.fight.damage : counter ? COUNTER : 1;
      const damage = Math.round(spec.damage * scale);
      foe.hp = Math.max(0, foe.hp - damage);
      foe.vx = f.side * -spec.push * (counter ? 1.5 : 1);
      // 준비 초반에 맞으면 공격이 끊기지만, 절반을 넘긴 투수의 공격은 맞으면서도 나온다.
      const committed = foe === this.enemy && foe.act && !foe.act.done && foe.act.t > foe.act.wind * 0.5;
      if (!committed) foe.act = null;
      foe.opening = 0;
      foe.stun = committed ? 0 : T.stun;
      if (a.region === 'belly') foe.evadeCd = Math.max(foe.evadeCd, 0.7);
      if (f === this.player) this.stats.landed++;
      this._emit('hit', foe, { region: a.region, damage, counter, ko: foe.hp === 0 });

      if (foe.hp === 0) {
        this.phase = 'ko';
        this.t = 0;
        this.winner = f;
        f.act = null;
        foe.vx *= 1.5;
        foe.actor.play('knockout');
      } else if (!committed) foe.actor.play(spec.hurt);
    }

    _thinkEnemy(dt) {
      const e = this.enemy;
      this.think -= dt; // 맞고 있는 동안에도 다음 공격을 벼른다
      if (e.act || e.stun > 0 || e.evadeT > 0 || e.opening > 0) return;
      if (this.think > 0 || Math.abs(e.x - this.player.x) > T.gap + 0.35) return;
      const plan = this.ai.decideFight(this.diff, { enemyHp: e.hp, playerHp: this.player.hp });
      e.act = { region: plan.region, t: 0, wind: plan.windup * (this.riposte ? 0.75 : 1), done: false, started: false };
      e.actor.play(REGIONS[plan.region].wind);
      this.riposte = false;
      this.think = plan.rest;
      this._emit('windup', e, { region: plan.region });
    }

    /** 넉백은 관성으로 밀리고, 이후 서로 사거리까지 다시 다가간다. */
    _move(dt) {
      const fs = [this.player, this.enemy], gap = this.enemy.x - this.player.x;
      for (const f of fs) {
        f.x += f.vx * dt;
        f.vx *= Math.exp(-5 * dt);
        if (this.phase !== 'ko' && f.stun <= 0 && Math.abs(f.vx) < 0.5) {
          const err = gap - (this.phase === 'talk' ? T.talkGap : T.gap);
          f.x += -f.side * clamp(err, -1, 1) * 2.4 * dt;
          f.x -= f.x * 0.25 * dt; // 무대 중앙으로 천천히 복귀
        }
        f.x = clamp(f.x, -T.arena, T.arena);
        this._sync(f);
      }
    }

    _sync(f) { f.actor.root.x = f.x; }

    /** 상대 주먹이 닿기까지 남은 비율(1 → 0). 경고 표시용 */
    get threat() {
      const a = this.enemy?.act;
      if (!this.active || !a || a.done) return null;
      return { region: a.region, left: clamp(1 - a.t / (a.wind + T.impact), 0, 1) };
    }
  }

  /**
   * 커서가 상대의 어느 부위 위에 있는지 화면 좌표로 판정한다.
   * 보이는 골격을 투영해서 비교하므로 상대가 움직이면 판정 영역도 함께 움직인다.
   */
  function regionAt(camera, sk, pt, grow = 1) {
    const { V } = BB.M, up = V.sub(sk.chest, sk.hip);
    /** 선분 a-b에서 반지름 r 안이면 선분 위의 위치(0~1), 아니면 -1 */
    const along = (a, b, r) => {
      const p = camera.project(a), q = camera.project(b), dx = q.x - p.x, dy = q.y - p.y;
      const t = clamp(((pt.x - p.x) * dx + (pt.y - p.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      return Math.hypot(pt.x - p.x - dx * t, pt.y - p.y - dy * t) <= r * sk.k * p.s * grow ? t : -1;
    };
    if (along(sk.head, sk.head, 0.27) >= 0) return 'head';
    // 몸통은 하나의 축으로 보고 절반을 기준으로 상체와 복부를 나눈다(영역이 겹치지 않는다).
    const t = along(V.add(sk.hip, V.mul(up, -0.2)), V.add(sk.hip, V.mul(up, 1.1)), 0.24);
    return t < 0 ? null : t >= 0.54 ? 'chest' : 'belly';
  }

  /** 부위 중심 좌표(이펙트와 경고 표시용) */
  function regionCenter(sk, region) {
    const { V } = BB.M;
    if (region === 'head') return sk.head;
    return V.mix(sk.hip, sk.chest, region === 'chest' ? 0.85 : 0.2);
  }

  BB.FightManager = FightManager;
  BB.Fight = { REGIONS, TIMING: T, regionAt, regionCenter };
})(globalThis.BB = globalThis.BB || {});
