/**
 * PitchManager.js - 투구 한 개의 생애주기: 와인드업 → 릴리스 → 비행 → 포구.
 */
(function (BB) {
  'use strict';

  class PitchManager {
    constructor(pitcher, ai) {
      this.pitcher = pitcher;
      this.ai = ai;
      this.reset();
    }

    reset() {
      this.ballInHand = true;
      this.current = null;
      this.path = null;
      this.t = 0;
      this.ball = null;
      this.caught = false; // 포수 미트에 들어갔는지
      this.prev = null; // 직전 스텝 위치(연속 충돌 검사용)
      this.pitcher.angry = false;
      this.revealed = false; // 구종은 결과가 나온 뒤에만 공개한다
      this.framed = null;    // 포수가 미트를 끌어당긴 위치(프레이밍한 공만)
      this.framedAt = 0;
    }

    /**
     * @param {Function} onRelease 공이 손을 떠나는 순간 한 번 호출
     * @param {object} chosen 플레이어가 투수일 때 직접 고른 투구. 없으면 AI가 고른다
     */
    start(diff, count, onRelease, chosen = null) {
      this.reset();
      this.current = chosen || this.ai.choosePitch(diff, count);
      this.pitcher.angry = !chosen && this.current.intent === 'bean';
      this.pitcher.play('pitch', {
        release: () => {
          // 실제 손 위치에서 출발하므로 모션과 궤적이 이어진다.
          this.path = new BB.PitchTrajectory(this.current, this.pitcher.sk.armR.hand, diff.timeScale);
          this.current.shownKmh = Math.round((this.current.kmh * diff.timeScale) / BB.CONFIG.SPEED_REF); // 실제로 날아오는 빠르기
          this.ballInHand = false;
          this.ball = this.path.at(0);
          onRelease();
        },
      });
    }

    /** @returns {boolean} 공이 포수 위치까지 도달했으면 true */
    update(dt) {
      if (!this.path) return false;
      this.t += dt;
      this.prev = this.ball;
      this.ball = this.path.at(this.t);
      return this.ball.z <= BB.CONFIG.BALL.endZ;
    }

    /** 홈플레이트 도착 기준 시간차(초). 음수면 아직 도착 전 */
    get offset() { return this.path ? this.t - this.path.duration : -Infinity; }
    /** 공이 포수 미트에 들어가 보이지 않게 됐는지(판정 시각과는 별개인 화면 표시용) */
    get inMitt() { return Boolean(this.ball) && this.ball.z <= BB.CONFIG.BALL.mittZ; }
    get progress() { return this.path ? this.t / this.path.duration : 0; }
    get inZone() { return this.path ? BB.PitchTrajectory.inZone(this.path.to) : false; }
    /** 느린 변화구는 피할 시간이 충분했다고 본다. */
    get avoidable() { return Boolean(this.current) && this.current.kmh <= 133; }
    finish() { this.revealed = true; }
  }

  BB.PitchManager = PitchManager;
})(globalThis.BB = globalThis.BB || {});
