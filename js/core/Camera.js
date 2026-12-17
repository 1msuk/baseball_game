/**
 * Camera.js - 원근 투영 카메라.
 * 피치 회전 대신 소실선(horizon)을 이동하는 축 이탈 투영을 써서 수직선이 기울지 않는다.
 * 화면 크기 = 실제 크기 * focal / 깊이. 공·캐릭터·구장이 모두 이 식 하나를 공유한다.
 */
(function (BB) {
  'use strict';

  const NEAR = 0.3;

  class Camera {
    constructor(cfg, view) {
      this.base = cfg;
      this.cx = view.W / 2;
      this.x = cfg.x; this.y = cfg.y; this.z = cfg.z;
      this.focal = cfg.focal;
      this.horizon = cfg.horizon;
      this.target = this.home();
      this.follow = 5; // 목표를 따라가는 속도
      this.shakeX = 0; this.shakeY = 0;
      this._shake = 0; this._t = 0;
    }

    /** 타석 기본 구도 */
    home() {
      const b = this.base;
      return { x: b.x, y: b.y, z: b.z, focal: b.focal, cx: BB.CONFIG.VIEW.W / 2, horizon: b.horizon };
    }

    /**
     * 타구 추적 구도. 카메라를 회전하는 대신 줌아웃 + 화면 중심 이동으로 공을 안전 영역 안에 둔다.
     * 위치가 고정되므로 미리 구워 둔 원경과 실시간 지면이 어긋나지 않는다.
     */
    track(p) {
      const t = this.home(), { clamp } = BB.M;
      t.focal = 950;
      const s = t.focal / Math.max(2, p.z - t.z);
      const dx = (p.x - t.x) * s, dy = (p.y - t.y) * s;
      t.cx = clamp(clamp(t.cx, 430 - dx, 850 - dx), 640 - 460, 640 + 460);
      t.horizon = clamp(Math.max(300, 190 + dy), 300, 660);
      return t;
    }

    /** 월드 좌표 → 화면 좌표. s는 1m당 픽셀 수, d는 깊이. */
    project(p) {
      const d = Math.max(NEAR, p.z - this.z);
      const s = this.focal / d;
      return {
        x: this.cx + (p.x - this.x) * s + this.shakeX,
        y: this.horizon - (p.y - this.y) * s + this.shakeY,
        s, d,
      };
    }

    /** 화면 좌표 → 지정한 z 평면의 월드 좌표. 마우스 조준에 사용한다. */
    unproject(sx, sy, z = 0) {
      const s = this.focal / Math.max(NEAR, z - this.z);
      return {
        x: (sx - this.cx - this.shakeX) / s + this.x,
        y: this.y - (sy - this.horizon - this.shakeY) / s,
        z,
      };
    }

    /** 근평면(z축)으로 잘라낸 뒤 투영한다. 카메라 뒤로 이어지는 지면 폴리곤에 필요하다. */
    projectPoly(pts) {
      const zMin = this.z + NEAR + 0.5;
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const ain = a.z >= zMin, bin = b.z >= zMin;
        if (ain) out.push(this.project(a));
        if (ain !== bin) {
          const t = (zMin - a.z) / (b.z - a.z);
          out.push(this.project({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: zMin }));
        }
      }
      return out;
    }

    shake(power) { this._shake = Math.max(this._shake, power); }

    update(dt) {
      this._t += dt;
      const k = 1 - Math.exp(-dt * this.follow); // 프레임레이트에 무관한 지수 감쇠
      for (const f of ['x', 'y', 'z', 'focal', 'cx', 'horizon']) this[f] += (this.target[f] - this[f]) * k;
      this._shake *= Math.exp(-dt * 9);
      if (this._shake < 0.05) this._shake = 0;
      this.shakeX = Math.sin(this._t * 91) * this._shake;
      this.shakeY = Math.cos(this._t * 73) * this._shake;
    }
  }

  BB.Camera = Camera;
})(globalThis.BB = globalThis.BB || {});
