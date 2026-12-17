/**
 * BattedBall.js - 타구 물리. 중력, 공기저항, 바운드, 담장 충돌을 적분한다.
 * 화면 표시용 시뮬레이션과 예상 비거리 계산이 같은 코드를 사용한다.
 */
(function (BB) {
  'use strict';

  const G = 9.8, DRAG = 0.0037, STEP = 1 / 120;
  const RAD = Math.PI / 180;

  class BattedBall {
    /** @param {{speed:number, launch:number, spray:number}} hit 속도 m/s, 발사각·방향각(도). spray: 0 중견수, + 우측 */
    constructor(origin, hit) {
      const l = hit.launch * RAD, s = hit.spray * RAD, h = hit.speed * Math.cos(l);
      this.p = { x: origin.x, y: Math.max(0.05, origin.y), z: origin.z };
      this.v = { x: Math.sin(s) * h, y: hit.speed * Math.sin(l), z: Math.cos(s) * h };
      this.hit = hit;
      this.t = 0;
      this.bounces = 0;
      this.landing = null;    // 첫 낙하 지점
      this.landTime = Infinity;
      this.homeRun = false;
      this.groundRule = false; // 바운드 후 담장을 넘은 인정 2루타
      this.outOfPlay = false;  // 파울 지역 관중석으로 나감
      this.call = null;        // 페어(true)/파울(false) 확정 전에는 null
      this.wallHit = false;
      this.peak = this.p.y;
      this.rolling = false;
      this._acc = 0;
    }

    static isFair(p) { return p.z > 0 && Math.abs(p.x) <= p.z; }

    /** 누적기로 내부 스텝을 고정해 호출 주기와 무관하게 같은 결과를 낸다. */
    update(dt) {
      const events = [];
      this._acc += dt;
      while (this._acc >= STEP - 1e-9) {
        this._acc -= STEP;
        const e = this._step(STEP);
        if (e) events.push(e);
      }
      return events;
    }

    _step(dt) {
      const { p, v } = this, F = BB.CONFIG.FIELD, r = BB.CONFIG.BALL.judgeR;
      this.t += dt;
      const sp = Math.hypot(v.x, v.y, v.z), d = DRAG * sp;
      const prevR = Math.hypot(p.x, p.z);
      v.x -= v.x * d * dt; v.z -= v.z * d * dt;
      v.y -= (this.rolling ? 0 : G + v.y * d) * dt;
      p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
      this.peak = Math.max(this.peak, p.y);

      let event = null;
      const R = Math.hypot(p.x, p.z);
      if (prevR < F.wallR && R >= F.wallR && p.z > 0 && !this.homeRun) {
        if (p.y > F.wallH) {
          // 바운드 없이 페어 지역 담장을 넘은 경우만 홈런
          if (!BattedBall.isFair(p)) { this.outOfPlay = true; this.call = this.call ?? false; }
          else if (!this.bounces) { this.homeRun = true; this.call = true; event = 'homerun'; }
          else this.groundRule = true;
        } else {
          const nx = p.x / R, nz = p.z / R, out = v.x * nx + v.z * nz;
          v.x -= nx * out * 1.35; v.z -= nz * out * 1.35; // 벽 법선 방향만 감쇠 반사
          p.x = nx * (F.wallR - 0.05); p.z = nz * (F.wallR - 0.05);
          this.wallHit = true; event = 'wall';
        }
      }
      if (p.y <= r) {
        p.y = r;
        if (!this.landing) { this.landing = { ...p }; this.landTime = this.t; }
        if (this.rolling) {
          const k = Math.exp(-0.75 * dt); v.x *= k; v.z *= k;
        } else {
          this.bounces++;
          v.y = -v.y * 0.46; v.x *= 0.78; v.z *= 0.78;
          event = event || 'bounce';
          if (v.y < 1.1) { v.y = 0; this.rolling = true; }
        }
      }
      if (this.landing && this.call === null) this._judgeFair();
      return event;
    }

    /**
     * 실제 규칙: 1·3루를 지난 뒤 떨어진 공은 첫 낙하 지점으로,
     * 그 전에 떨어진 공은 베이스를 통과하거나 멈춘 위치로 페어/파울을 정한다.
     */
    _judgeFair() {
      const { p, v } = this, b = BB.CONFIG.FIELD.base;
      const past = (q) => Math.max(Math.abs(q.x), q.z) >= b;
      if (past(this.landing)) this.call = BattedBall.isFair(this.landing);
      else if (p.z < -0.5) this.call = false;
      else if (past(p) || (this.rolling && Math.hypot(v.x, v.z) < 0.4)) this.call = BattedBall.isFair(p);
    }

    get fair() { return this.call ?? BattedBall.isFair(this.landing || this.p); }
    get distance() { const q = this.landing || this.p; return Math.hypot(q.x, q.z); }

    /** 담장이나 관중석이 없다고 가정한 낙하 거리와 결과를 미리 계산한다. */
    static predict(origin, hit) {
      const b = new BattedBall(origin, hit);
      while (!b.landing && b.t < 12) b._step(STEP);
      return { distance: b.distance, homeRun: b.homeRun, fair: b.homeRun || b.fair, hang: b.t, peak: b.peak };
    }
  }

  BB.BattedBall = BattedBall;
})(globalThis.BB = globalThis.BB || {});
