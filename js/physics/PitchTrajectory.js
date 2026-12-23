/**
 * PitchTrajectory.js - 투구 궤적.
 * 릴리스 지점 P0와 통과 지점 T를 먼저 정하고, 그 사이를 구종별 변화량 B로 휜다.
 *   p(u) = P0 + (T - P0)u + B(u^k - u),  u = t / duration
 * u=0, u=1에서 B항이 0이므로 변화량과 무관하게 반드시 목표 지점을 통과한다.
 * 속도를 조절해도 궤적 모양은 그대로라서 난이도와 변화구 각도를 따로 조정할 수 있다.
 */
(function (BB) {
  'use strict';

  /**
   * bx: 좌우 변화(+x는 우타자 바깥쪽), by: 중력 포함 낙차(m), k: 클수록 홈 앞에서 늦게 꺾인다.
   * 우완 투수 기준이므로 투심·체인지업은 몸쪽(-x), 슬라이더·커브는 바깥쪽(+x)으로 휜다.
   */
  BB.PITCH_TYPES = Object.freeze({
    fourseam: Object.freeze({ name: '포심 패스트볼', kmh: [143, 154], bx: -0.05, by: -0.42, k: 2, spin: 26 }),
    twoseam: Object.freeze({ name: '투심 패스트볼', kmh: [139, 149], bx: -0.36, by: -0.62, k: 2.3, spin: 22 }),
    slider: Object.freeze({ name: '슬라이더', kmh: [128, 138], bx: 0.52, by: -0.78, k: 2.7, spin: 24 }),
    curve: Object.freeze({ name: '커브', kmh: [112, 123], bx: 0.28, by: -1.75, k: 2.1, spin: -18 }),
    changeup: Object.freeze({ name: '체인지업', kmh: [121, 131], bx: -0.26, by: -1.08, k: 2.6, spin: 12 }),
    // 포심처럼 오다가 홈 바로 앞에서 뚝 떨어진다(k가 커서 낙차가 늦게 몰린다).
    splitter: Object.freeze({ name: '스플리터', kmh: [132, 141], bx: -0.1, by: -1.32, k: 3.4, spin: 8 }),
  });

  class PitchTrajectory {
    /** @param {{type:string, kmh:number, target:{x:number,y:number}}} pitch */
    constructor(pitch, release, timeScale) {
      this.spec = BB.PITCH_TYPES[pitch.type];
      if (!this.spec) throw new Error(`알 수 없는 구종: ${pitch.type}`);
      this.from = { ...release };
      this.to = { x: pitch.target.x, y: pitch.target.y, z: 0 };
      this.duration = release.z / ((pitch.kmh / 3.6) * timeScale);
    }

    at(t) {
      const u = t / this.duration, b = Math.pow(Math.max(0, u), this.spec.k) - u;
      return {
        x: this.from.x + (this.to.x - this.from.x) * u + this.spec.bx * b,
        y: Math.max(BB.CONFIG.BALL.judgeR, this.from.y + (this.to.y - this.from.y) * u + this.spec.by * b),
        z: this.from.z * (1 - u),
      };
    }
  }

  /** 공의 일부라도 걸치면 스트라이크존 통과로 본다. */
  PitchTrajectory.inZone = (p) => {
    const { ZONE: Z, BALL } = BB.CONFIG, r = BALL.judgeR;
    return Math.abs(p.x) <= Z.halfW + r && p.y >= Z.bottom - r && p.y <= Z.top + r;
  };

  BB.PitchTrajectory = PitchTrajectory;
})(globalThis.BB = globalThis.BB || {});
