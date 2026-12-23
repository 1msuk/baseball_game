/**
 * EnemyAI.js - 투수의 구종·코스 선택과 격투 AI.
 * 격투에서는 플레이어의 공격 부위와 회피 타이밍을 기억해 대응한다.
 * 의도는 던지기 전에 여기서 정해지며, 사구 판정은 충돌 여부가 아니라 이 값으로 고의성을 구분한다.
 */
(function (BB) {
  'use strict';

  const { lerp, clamp } = BB.M;
  const DIRT_TYPES = Object.freeze(['curve', 'changeup', 'splitter', 'slider']), DIRT_RATE = 0.28;
  const COURSE = Object.freeze({ zone: '스트라이크존', high: '높은 공', low: '낮은 공', dirt: '원바운드', inside: '몸쪽 공', outside: '바깥쪽 공', body: '몸을 향한 공' });

  /** 고의 투구가 겨냥하는 부위(홈플레이트 평면 좌표). 머리는 겨냥하지 않는다. */
  const BEAN_SPOTS = Object.freeze([{ x: -1.1, y: 0.98 }, { x: -1.08, y: 0.62 }, { x: -1.08, y: 1.14 }]);

  class EnemyAI {
    /** @param {() => number} rnd 테스트에서 시드 난수를 넣을 수 있도록 주입받는다 */
    constructor(rnd = Math.random) {
      this.rnd = rnd;
      this.lastType = null;
      this.tension = 0; // 0~1. 홈런과 득점을 허용할수록 쌓이고, 높을수록 고의 투구가 잦아진다
    }

    provoke(amount) { this.tension = clamp(this.tension + amount, 0, 1); }
    calm() { this.tension = 0; }

    /** 고의로 타자를 맞힐 확률. 만루에서는 밀어내기 실점이 되므로 크게 줄인다. */
    beanRate(diff, count) {
      const loaded = count.bases?.every(Boolean);
      return diff.bean * (1 + 3 * this.tension) * (loaded ? 0.2 : 1);
    }

    /** 일반 투구와 완전히 분리된 고의 사구 패턴: 빠른 공으로 몸을 직접 겨냥한다. */
    _beanBall(diff) {
      const spec = BB.PITCH_TYPES.fourseam, spot = BEAN_SPOTS[Math.floor(this.rnd() * BEAN_SPOTS.length)];
      const jitter = () => (this.rnd() - 0.5) * 0.06;
      return {
        type: 'fourseam', name: spec.name, kmh: Math.round(lerp(spec.kmh[0] + 4, spec.kmh[1], this.rnd()) + diff.kmh),
        course: 'body', courseName: COURSE.body, target: { x: spot.x + jitter(), y: spot.y + jitter() }, intent: 'bean',
      };
    }

    _pick(weights) {
      let r = this.rnd() * Object.values(weights).reduce((a, b) => a + b, 0);
      for (const [k, w] of Object.entries(weights)) { r -= w; if (r < 0) return k; }
      return Object.keys(weights)[0];
    }

    /** @param {{balls:number, strikes:number}} count 볼카운트에 따라 승부 방식이 달라진다 */
    choosePitch(diff, count = { balls: 0, strikes: 0 }) {
      this.tension = Math.max(0, this.tension - 0.015); // 시간이 지나면 조금씩 가라앉는다
      if (this.rnd() < this.beanRate(diff, count)) return this._beanBall(diff);

      const { ZONE: Z } = BB.CONFIG, b = diff.breaking;
      const w = { fourseam: (1 - b) * 0.6, twoseam: (1 - b) * 0.4, slider: b * 0.36, curve: b * 0.25, changeup: b * 0.27, splitter: b * 0.22 };
      if (this.lastType) w[this.lastType] *= 0.45; // 같은 구종 연투를 줄인다
      const type = this._pick(w);
      this.lastType = type;

      const spec = BB.PITCH_TYPES[type];
      const kmh = Math.round(lerp(spec.kmh[0], spec.kmh[1], this.rnd()) + diff.kmh);

      const mid = (Z.top + Z.bottom) / 2, halfH = (Z.top - Z.bottom) / 2;
      const within = (s) => (this.rnd() * 2 - 1) * s;
      const target = { x: within(Z.halfW * 0.92), y: mid + within(halfH * 0.92) };
      let course = 'zone';
            // 3볼이면 스트라이크를 잡으러 들어오고, 2스트라이크에 여유가 있으면 유인구를 늘린다.
      const zoneRate = diff.zoneRate + (count.balls === 3 ? 0.2 : count.strikes === 2 && count.balls < 2 ? -0.15 : 0);
      if (this.rnd() > zoneRate) {
        // 존 경계에서 벗어나는 거리. 난이도가 높을수록 폭이 넓지만 유인구로 쓸 얕은 볼도 섞인다.
        const miss = 0.07 + this.rnd() * 0.2 * diff.spread;
        course = this._pick({ high: 1, low: type === 'curve' || type === 'changeup' || type === 'splitter' ? 2.2 : 1.1, inside: diff.inside, outside: type === 'slider' ? 2.2 : 1.2 });
        if (course === 'high') target.y = Z.top + miss;
        if (course === 'low') target.y = Z.bottom - miss;
        if (course === 'inside') target.x = -Z.halfW - miss;
        if (course === 'outside') target.x = Z.halfW + miss;
      }
      // 정상 투구는 타자 몸에 닿지 않는 범위로 제한하고, 제구 실수만 따로 몸쪽으로 보낸다.
      target.x = clamp(target.x, -0.56, 0.62);
      target.y = clamp(target.y, 0.16, 1.5);
      // 원바운드 유인구: 2스트라이크에서 떨어지는 변화구를 홈 앞 땅에 꽂아 헛스윙을 노린다(낫아웃이 나올 수 있다).
      if (count.strikes === 2 && DIRT_TYPES.includes(type) && this.rnd() < DIRT_RATE) {
        course = 'dirt';
        target.x = within(Z.halfW * 0.7);
        target.y = -0.25 - this.rnd() * 0.25; // 땅속 목표 = 홈 앞에서 튄다(PitchTrajectory)
      }
      if (this.rnd() < diff.wild) {
        course = 'body';
        target.x = -0.72 - this.rnd() * 0.36;
        target.y = 0.4 + this.rnd() * 0.75;
      }
      return { type, name: spec.name, kmh, course, courseName: COURSE[course], target, intent: 'normal' };
    }

    // ───────── 플레이어가 투수일 때의 상대 타자 ─────────

    /** 평균 0, 표준편차 1인 정규분포 난수 */
    _gauss() { return Math.sqrt(-2 * Math.log(this.rnd() + 1e-9)) * Math.cos(2 * Math.PI * this.rnd()); }

    /**
     * 공이 손을 떠나는 순간 상대 타자가 어떻게 할지 정한다. 실제 판정은 BattingManager.judge가 한다.
     * 존 안 공에 더 자주 휘두르고, 변화구는 꺾이는 만큼을 덜 읽어 조준이 빗나간다.
     * @param {{type:string, course:string}} pitch 투구, @param {{x,y}} to 홈플레이트 통과 지점
     * @returns {{swing:boolean, dodge:boolean, dt?:number, aim?:{x,y,z}}}
     */
    planSwing(pitch, to, diff, count = { balls: 0, strikes: 0 }) {
      const b = diff.bat, spec = BB.PITCH_TYPES[pitch.type];
      if (pitch.course === 'body' || to.x < -0.62) return { swing: false, dodge: this.rnd() < b.dodge };
      const inZone = BB.PitchTrajectory.inZone(to);
      let p = inZone ? b.zone : b.chase;
      if (count.strikes === 2) p += inZone ? 0.18 : 0.12; // 2스트라이크면 커트하려 든다
      if (count.balls === 3 && !inZone) p *= 0.5;          // 3볼이면 기다린다
      if (count.balls === 3 && count.strikes < 2 && inZone) p *= 0.85;
      if (this.rnd() >= clamp(p, 0, 0.97)) return { swing: false, dodge: false };
      // 꺾이는 양(bx, by)의 일부를 못 읽어, 직선으로 왔을 때의 위치 쪽으로 조준이 끌려간다.
      const miss = b.misread * (inZone ? 1 : 1.4);
      return {
        swing: true, dodge: false,
        dt: this._gauss() * b.sdT,
        aim: { x: to.x - spec.bx * 0.35 * miss + this._gauss() * b.sdA * 0.6, y: to.y - spec.by * 0.22 * miss + this._gauss() * b.sdA, z: 0 },
      };
    }

    /** 원정팀 공격 한 이닝의 득점. 플레이어가 수비하지 않으므로 자동으로 정한다. */
    simulateTop(diff) {
      let runs = 0;
      while (runs < 5 && this.rnd() < diff.awayRun) runs++;
      return runs;
    }

    // ───────── 격투 ─────────

    startFight() {
      this.habit = { head: 0, chest: 0, belly: 0 }; // 최근 공격 부위의 감쇠 누적
      this.earlyDodge = 0;                           // 성급하게 피하는 습관(0~1)
    }

    notePlayerAttack(region) {
      for (const k of Object.keys(this.habit)) this.habit[k] *= 0.72;
      this.habit[region] += 1;
    }

    /** @param {number} early 주먹이 닿기까지 남아 있던 시간(초) */
    notePlayerDodge(early) {
      this.earlyDodge = lerp(this.earlyDodge, early > 0.3 ? 1 : 0, 0.4);
    }

    /** 이번 공격이 최근 습관과 얼마나 겹치는지에 따라 회피 확률이 오른다. */
    evadeChance(region, diff) {
      const total = this.habit.head + this.habit.chest + this.habit.belly;
      if (total < 0.9) return diff.fight.evade;
      const share = this.habit[region] / total;
      const sure = clamp(total / 2.6, 0, 1); // 표본이 적을 때는 확신하지 않는다
      const reveal = region === 'head' ? 0.06 : 0; // 큰 동작은 읽히기 쉽다
      return clamp(diff.fight.evade + reveal + diff.fight.learn * sure * share * share, 0, 0.92);
    }

    willEvade(region, diff) { return this.rnd() < this.evadeChance(region, diff); }

    /** @returns {{region:string, windup:number, rest:number, feint:boolean}} */
    decideFight(diff, { enemyHp, playerHp }) {
      const f = diff.fight;
      // 유리하면 큰 공격으로 끝내려 하고, 불리하면 빠른 공격을 섞는다.
      const region = this._pick({ head: playerHp < 35 ? 1.6 : 0.9, chest: enemyHp < 40 ? 1.5 : 1, belly: 0.9 });
      // 예고를 보자마자 피하는 플레이어에게는 한 박자 늦게 친다.
      const feint = this.rnd() < f.feint * this.earlyDodge;
      const rush = enemyHp < 30 ? 0.75 : 1;
      return { region, feint, windup: f.windup + (feint ? 0.38 : 0), rest: lerp(f.rest[0], f.rest[1], this.rnd()) * rush };
    }
  }

  EnemyAI.COURSE = COURSE;
  BB.EnemyAI = EnemyAI;
})(globalThis.BB = globalThis.BB || {});
