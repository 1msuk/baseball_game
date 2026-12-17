/**
 * BattingManager.js - 조준, 스윙, 타격 판정.
 * 자동 보정은 없다. 배트가 홈플레이트를 지나는 순간(클릭 0.13초 뒤)의
 * 시간 오차와 조준 오차 두 값만으로 결과가 정해진다.
 */
(function (BB) {
  'use strict';

  const { clamp, lerp } = BB.M;

  class BattingManager {
    constructor(batter, camera, rnd = Math.random) {
      this.batter = batter;
      this.camera = camera;
      this.rnd = rnd;
      this.aim = { x: 0, y: 0.8, z: 0 };
      this.swung = false;
      this.dodged = false;
      this.last = null; // 마지막 스윙 판정(HUD 피드백용)
    }

    reset() { this.swung = false; this.dodged = false; this.last = null; }

    update(pointer) { this.aim = this.camera.unproject(pointer.x, pointer.y, 0); }

    /** @returns {boolean} 이미 스윙 중이거나 이번 투구에 스윙했다면 false */
    swing(onContact) {
      if (this.swung || this.dodged || this.batter.clipName === 'swing') return false;
      this.swung = true;
      this.batter.aim = { ...this.aim };
      this.batter.play('swing', { contact: () => onContact?.({ ...this.batter.aim }) });
      return true;
    }

    /** 몸을 뒤로 빼 공을 피한다. 피하면 이번 투구에는 스윙할 수 없다. */
    dodge() {
      if (this.swung || this.dodged) return false;
      this.dodged = true;
      this.batter.play('dodge');
      return true;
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
      const q = clamp(1 - 0.6 * tn * tn - 0.6 * an * an, 0, 1);
      const grade = tn < 0.32 && an < 0.4 ? 'perfect' : q > 0.72 ? 'good' : q > 0.42 ? 'normal' : 'weak';
      const rand = (n) => (this.rnd() * 2 - 1) * n;

      // 빗맞은 타구는 일부가 배트를 스쳐 뒤로 튄다.
      if (an > 0.72 && this.rnd() < (an - 0.6) * 1.6) {
        const side = this.rnd() < 0.5 ? -1 : 1;
        return { ...base, contact: true, grade: 'weak', tip: true, hit: { speed: 18 + this.rnd() * 10, launch: 35 + this.rnd() * 30, spray: side * (115 + this.rnd() * 50) } };
      }
      const speed = grade === 'perfect' ? 45 + this.rnd() * 6 : lerp(17, 43, q) + rand(1.5);
      return {
        ...base, contact: true, grade, tip: false,
        hit: {
          speed,
          // 공의 아래를 치면 뜨고 위를 치면 땅으로 간다.
          launch: clamp(17 - (dy / diff.aimR) * 46 + rand(6), -35, 72),
          // 빠르면 당겨 치고(좌측) 늦으면 밀어 친다(우측). 몸쪽 공은 더 당겨진다.
          spray: clamp((dt / diff.window) * 54 + ball.x * 26 + rand(13), -80, 80),
        },
      };
    }
  }

  BB.BattingManager = BattingManager;
})(globalThis.BB = globalThis.BB || {});
