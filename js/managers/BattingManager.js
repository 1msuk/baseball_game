/**
 * BattingManager.js - 조준, 스윙, 타격 판정.
 * 자동 보정은 없다. 배트가 홈플레이트를 지나는 순간(클릭 CONFIG.SWING_LEAD초 뒤)의
 * 시간 오차와 조준 오차 두 값만으로 결과가 정해진다.
 */
(function (BB) {
  'use strict';

  const { clamp, lerp } = BB.M;

  /**
   * 타구 질(속도·발사각·방향)을 잴 때 쓰는 최소 기준 범위. 맞힐 수 있는지는 난이도의 window·aimR로 정하지만,
   * 맞힌 뒤의 타구 질까지 좁은 범위로 나누면 어려움에서는 같은 오차도 빗맞은 뜬공이 되어 플라이아웃만 늘어난다.
   * 그래서 판정 범위가 이보다 좁으면 이 값으로 나눈다(보통 단계와 같은 값).
   */
  const QUALITY_REF = Object.freeze({ window: 0.082, aimR: 0.28 });

  class BattingManager {
    constructor(batter, camera, rnd = Math.random) {
      this.batter = batter;
      this.camera = camera;
      this.rnd = rnd;
      this.aim = { x: 0, y: 0.8, z: 0 };
      this.swung = false;
      this.dodged = false;
      this.bunting = false;
      this.closed = false; // 공이 이미 지나갔으면 더 이상 스윙·회피를 받지 않는다
      this.last = null; // 마지막 스윙 판정(HUD 피드백용)
    }

    reset() { this.swung = false; this.dodged = false; this.bunting = false; this.closed = false; this.last = null; }

    update(pointer) {
      this.aim = this.camera.unproject(pointer.x, pointer.y, 0);
      if (this.bunting) this.batter.aim = { ...this.aim };
    }

    /** 번트 자세를 잡거나 푼다. 이미 스윙했거나 피한 공에는 잡을 수 없다. */
    setBunt(on) {
      const want = on && !this.closed && !this.swung && !this.dodged && this.batter.clipName !== 'swing';
      if (want === this.bunting) return;
      this.bunting = want;
      if (want) { this.batter.aim = { ...this.aim }; this.batter.play('bunt'); }
      // 공이 지나가 번트를 대지 못했어도 판정이 나올 때까지 배트를 내린 자세 그대로 둔다.
      else if (this.batter.clipName === 'bunt' && !this.last?.bunt) this.batter.play('batIdle');
    }

    /** @returns {boolean} 이미 스윙 중이거나 이번 투구에 스윙했다면 false */
    swing(onContact) {
      if (this.closed || this.swung || this.dodged || this.batter.clipName === 'swing') return false;
      this.swung = true;
      this.bunting = false;
      this.batter.aim = { ...this.aim };
      this.batter.play('swing', { contact: () => onContact?.({ ...this.batter.aim }) });
      return true;
    }

    /** 몸을 뒤로 빼 공을 피한다. 피하면 이번 투구에는 스윙할 수 없다. */
    dodge() {
      if (this.closed || this.swung || this.dodged) return false;
      this.dodged = true;
      this.bunting = false;
      this.batter.play('dodge');
      return true;
    }

    /**
     * 번트 판정. 타이밍은 보지 않고 배트를 댄 위치만 본다.
     * 공의 아래쪽에 대면 떠서 잡히기 쉽고, 중심에서 멀수록 파울이 되기 쉽다.
     */
    judgeBunt(aim, ball, diff) {
      const dx = aim.x - ball.x, dy = aim.y - ball.y, an = Math.hypot(dx, dy) / (diff.aimR * 0.9);
      if (an > 1) return { bunt: true, contact: false, why: '번트를 대지 못했다' };
      const rand = (n) => (this.rnd() * 2 - 1) * n;
      const stray = an > 0.55 && this.rnd() < (an - 0.4) * 1.1;
      return {
        bunt: true, contact: true, grade: 'weak', an,
        hit: {
          speed: 7.5 + an * 5 + this.rnd() * 3,
          launch: clamp(-14 - (dy / diff.aimR) * 62 + rand(7), -45, 65),
          spray: stray ? (this.rnd() < 0.5 ? -1 : 1) * (56 + this.rnd() * 30) : clamp(-(dx / diff.aimR) * 34 + rand(20), -43, 43),
        },
      };
    }

    /**
     * 순수 판정 함수.
     * @param {number} dt 시간 오차(초). 음수 = 빠름, 양수 = 늦음
     * @param {{x,y}} aim 조준 좌표, @param {{x,y}} ball 공이 홈플레이트를 지나는 좌표
     */
    judge(dt, aim, ball, diff) {
      const dx = aim.x - ball.x, dy = aim.y - ball.y;
      const tn = Math.abs(dt) / diff.window, an = Math.hypot(dx, dy) / diff.aimR;
      const timing = tn < 0.3 ? '정확한 타이밍' : dt < 0 ? '빨랐다' : '늦었다';
      const base = { dt, dx, dy, tn, an, timing };
      if (tn > 1 || an > 1) {
        const why = tn > 1 ? `스윙이 ${timing}`
          : Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? '공 아래로 휘둘렀다' : '공 위로 휘둘렀다')
            : (dx < 0 ? '공이 더 바깥쪽이었다' : '공이 더 몸쪽이었다');
        return { ...base, contact: false, why };
      }
      // 타구 질은 난이도와 상관없이 같은 기준으로 잰다(QUALITY_REF 설명 참고).
      const W = Math.max(diff.window, QUALITY_REF.window), R = Math.max(diff.aimR, QUALITY_REF.aimR);
      const tq = Math.abs(dt) / W, aq = Math.hypot(dx, dy) / R;
      const q = clamp(1 - 0.6 * tq * tq - 0.6 * aq * aq, 0, 1);
      const grade = tq < 0.32 && aq < 0.4 ? 'perfect' : q > 0.72 ? 'good' : q > 0.42 ? 'normal' : 'weak';
      const rand = (n) => (this.rnd() * 2 - 1) * n;

      // 빗맞은 타구는 일부가 배트를 스쳐 뒤로 튄다.
      if (aq > 0.72 && this.rnd() < (aq - 0.6) * 1.6) {
        const side = this.rnd() < 0.5 ? -1 : 1;
        return { ...base, contact: true, grade: 'weak', tip: true, hit: { speed: 18 + this.rnd() * 10, launch: 35 + this.rnd() * 30, spray: side * (115 + this.rnd() * 50) } };
      }
      const speed = grade === 'perfect' ? 45 + this.rnd() * 6 : lerp(17, 43, q) + rand(1.5);
      return {
        ...base, contact: true, grade, tip: false,
        hit: {
          speed,
          // 공의 아래를 치면 뜨고 위를 치면 땅으로 간다.
          launch: clamp(17 - (dy / R) * 46 + rand(6), -35, 72),
          // 빠르면 당겨 치고(좌측) 늦으면 밀어 친다(우측). 몸쪽 공은 더 당겨진다.
          spray: clamp((dt / W) * 54 + ball.x * 26 + rand(13), -80, 80),
        },
      };
    }
  }

  BB.BattingManager = BattingManager;
})(globalThis.BB = globalThis.BB || {});
