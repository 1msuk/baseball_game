/**
 * CharacterRenderer.js - 3D 골격을 카툰 셰이딩으로 그린다.
 * 원리: 모든 부위를 "구(sphere) 묶음의 볼록 껍질"로 정의 → 원근 투영 → 깊이순 정렬
 *      → 외곽선 일괄 stroke → 광원 방향 셀 셰이딩 fill.
 * 스프라이트가 아니라 실제 3D 좌표이므로 카메라가 움직이면 시차와 가림이 자연히 맞는다.
 */
(function (BB) {
  'use strict';

  const { V, hull } = BB.M;
  const TAU = Math.PI * 2;
  const RING = 14; // 표면 장식·그림자용 원 분할 수
  const circle = (n) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU), Math.sin((i / n) * TAU)]);
  const COS = circle(RING).map((c) => c[0]);
  const SIN = circle(RING).map((c) => c[1]);
  // LOD: 화면에서 큰 구는 매끈하게, 먼 야수의 작은 구는 적은 점으로 근사한다.
  const LOD = [[2.5, circle(8)], [12, circle(20)], [Infinity, circle(32)]];
  const INK = '#1d1330';
  const LIGHT = { x: 0.56, y: 0.83 }; // 화면 좌상단 → 우하단
  const WOOD = ['#ffd591', '#e0a052', '#9c6230'];
  const BALL = ['#ffffff', '#f4f0ea', '#b9b2c4'];
  // 포수·주심 마스크: 검은 가죽 패드와 검은 쇠창살(팀 색이 아니다)
  const MASK_PAD = ['#4a4452', '#2b2731', '#16131b'], MASK_BAR = '#4b4f5c', STRAP = '#1c1a22';

  class CharacterRenderer {
    constructor(ctx, camera) { this.ctx = ctx; this.cam = camera; }

    /** @param {object} opt { ball: 손에 공을 쥐고 있는지 } */
    draw(actor, opt = {}) {
      const sk = actor.sk;
      this.k = sk.k;
      this.angry = actor.angry;
      this.line = BB.M.clamp(this.cam.project(sk.hip).s * sk.k * 0.02, 0.8, 5);
      const parts = this._parts(actor, opt).sort((a, b) => b.depth - a.depth);
      if (actor.trail.length > 1) this._trail(actor.trail);
      for (const p of parts) p.draw();
    }

    // ───────── 그림자 ─────────

    /** 각 부위를 태양 방향으로 지면(y=groundY)에 투영한다. 자세가 바뀌면 그림자도 바뀐다. */
    drawShadow(actor, groundY = 0) {
      const { ctx } = this, sk = actor.sk, k = sk.k, B = BB.BODY;
      const sun = BB.CONFIG.SUN;
      const drop = (p, r) => {
        const h = Math.max(0, p.y - groundY);
        return { x: p.x + h * sun.shadowX, z: p.z + h * sun.shadowZ, r: r * k };
      };
      const shapes = [
        [drop(sk.shL, 0.09), drop(sk.shR, 0.09), drop(sk.hipL, 0.12), drop(sk.hipR, 0.12)],
        [drop(sk.head, B.head * 1.05)],
      ];
      for (const l of [sk.legL, sk.legR]) {
        shapes.push([drop(l.hip, 0.1), drop(l.knee, 0.085)], [drop(l.knee, 0.085), drop(l.ankle, 0.07), drop(l.toe, 0.06)]);
      }
      for (const a of [sk.armL, sk.armR]) {
        shapes.push([drop(a.shoulder, 0.08), drop(a.elbow, 0.065)], [drop(a.elbow, 0.065), drop(a.hand, 0.08)]);
      }
      if (sk.bat) {
        const tip = V.add(sk.bat.grip, V.mul(sk.bat.dir, 0.9 * k));
        shapes.push([drop(sk.bat.grip, 0.02), drop(tip, 0.05)]);
      }
      ctx.beginPath();
      for (const s of shapes) {
        const pts = [];
        for (const c of s) {
          for (let i = 0; i < RING; i++) {
            pts.push(this.cam.project({ x: c.x + COS[i] * c.r, y: groundY, z: c.z + SIN[i] * c.r }));
          }
        }
        this._trace(hull(pts));
      }
      ctx.fillStyle = 'rgba(38,14,62,.42)';
      ctx.fill();
    }

    // ───────── 도형 프리미티브 ─────────

    _trace(pts) {
      const { ctx } = this;
      if (!pts.length) return;
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
    }

    /** 구 묶음의 화면 윤곽. spheres: [[점, 반지름], ...] */
    _blob(spheres) {
      const pts = [];
      for (const [p, r] of spheres) {
        const q = this.cam.project(p), R = r * this.k * q.s;
        for (const [c, n] of LOD.find((l) => R < l[0])[1]) pts.push({ x: q.x + c * R, y: q.y + n * R });
      }
      return hull(pts);
    }

    /** 밝음·기본·그림자 3단 셀 셰이딩 그라디언트 */
    _shade(pts, pal) {
      let lo = Infinity, hi = -Infinity, x0 = 0, y0 = 0;
      for (const p of pts) {
        const d = p.x * LIGHT.x + p.y * LIGHT.y;
        if (d < lo) { lo = d; x0 = p.x; y0 = p.y; }
        if (d > hi) hi = d;
      }
      const w = hi - lo;
      const g = this.ctx.createLinearGradient(x0, y0, x0 + LIGHT.x * w, y0 + LIGHT.y * w);
      g.addColorStop(0, pal[0]); g.addColorStop(0.3, pal[0]);
      g.addColorStop(0.4, pal[1]); g.addColorStop(0.66, pal[1]);
      g.addColorStop(0.76, pal[2]); g.addColorStop(1, pal[2]);
      return g;
    }

    /** 한 덩어리로 보여야 할 도형들: 외곽선을 먼저 모두 긋고 그 위에 칠해 이음새 선을 없앤다. */
    _group(items) {
      const { ctx } = this;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = INK;
      ctx.lineWidth = this.line * 2;
      ctx.beginPath();
      for (const it of items) this._trace(it.pts);
      ctx.stroke();
      for (const it of items) {
        ctx.beginPath();
        this._trace(it.pts);
        ctx.fillStyle = this._shade(it.pts, it.pal);
        ctx.fill();
      }
    }

    _fill(pts, color, outline = false) {
      const { ctx } = this;
      ctx.beginPath();
      this._trace(pts);
      if (outline) { ctx.strokeStyle = INK; ctx.lineWidth = this.line * 1.6; ctx.lineJoin = 'round'; ctx.stroke(); }
      ctx.fillStyle = color;
      ctx.fill();
    }

    _facing(p, n) {
      const c = { x: this.cam.x - p.x, y: this.cam.y - p.y, z: this.cam.z - p.z };
      return V.dot(n, c) / (V.len(c) || 1);
    }

    _depth(...pts) {
      let s = 0;
      for (const p of pts) s += Math.hypot(p.x - this.cam.x, p.y - this.cam.y, p.z - this.cam.z);
      return s / pts.length;
    }

    // ───────── 신체 조립 ─────────

    _parts(actor, opt) {
      const { sk, look, role } = actor, k = this.k;
      const parts = [];
      const add = (depth, draw) => parts.push({ depth, draw });

      for (const l of [sk.legL, sk.legR]) add(this._depth(l.hip, l.knee, l.ankle) + 0.05 * k, () => this._leg(l, look));
      add(this._depth(sk.hip, sk.chest), () => this._torso(sk, look, role));
      add(this._depth(sk.head) - 0.05 * k, () => this._head(sk, look));

      // 손은 팔과 같은 묶음에서 팔뚝 바로 다음에 그린다.
      // 따로 깊이 정렬하면 팔꿈치가 카메라에 가까운 자세에서 맨 팔뚝이 장갑 위로 튀어나온다.
      const palm = sk.bat ? look.hand : look.skin, size = sk.bat ? 0.07 : look.fist || 0.066;
      const armDepth = (a) => this._depth(a.elbow, a.hand) - 0.04 * k;
      for (const a of [sk.armL, sk.armR]) add(armDepth(a), () => this._arm(a, look, palm, size));

      if (sk.bat) {
        const { grip, dir } = sk.bat;
        const mid = V.add(grip, V.mul(dir, 0.45 * k));
        const dBat = this._depth(grip, mid);
        add(dBat, () => this._bat(grip, dir));
        const hands = Math.min(dBat, this._depth(grip)) - 0.08 * k;
        add(hands, () => this._group([
          { pts: this._blob([[sk.armL.hand, 0.068]]), pal: look.hand },
          { pts: this._blob([[sk.armR.hand, 0.068]]), pal: look.hand },
        ]));
      } else {
        const gl = sk.armL.hand;
        if (look.glove) add(Math.min(this._depth(gl) - 0.1 * k, armDepth(sk.armL) - 0.01), () => this._glove(gl, sk, look));
        const hr = sk.armR.hand;
        if (opt.ball) {
          add(armDepth(sk.armR) - 0.01, () => {
            this._group([{ pts: this._blob([[V.add(hr, { x: 0, y: 0.06 * k, z: 0 }), 0.05]]), pal: BALL }]);
            this._group([{ pts: this._blob([[hr, 0.066]]), pal: look.skin }]);
          });
        }
      }
      return parts;
    }

    _leg(l, look) {
      const cuff = V.mix(l.knee, l.ankle, 0.52);
      this._group([
        { pts: this._blob([[cuff, 0.066], [l.ankle, 0.056]]), pal: look.sock },
        { pts: this._blob([[l.ankle, 0.066], [V.mix(l.ankle, l.toe, 0.35), 0.072], [l.toe, 0.06]]), pal: look.shoe },
        { pts: this._blob([[l.knee, 0.094], [cuff, 0.08]]), pal: look.pants },
        { pts: this._blob([[l.hip, 0.125], [l.knee, 0.096]]), pal: look.pants },
      ]);
      if (look.shin) this._shinGuard(l, look);
    }

    /**
     * 포수 정강이 보호대: 둥근 무릎 덮개 + 정강이 판(가운데 능선과 마디) + 발등 덮개, 종아리 뒤 검은 끈.
     * 다리 앞쪽은 발끝 방향으로 잡는다.
     */
    _shinGuard(l, look) {
      const k = this.k, { ctx } = this;
      const fwd = V.norm(V.sub(l.toe, l.ankle)), at = (p, d) => V.add(p, V.mul(fwd, d * k));
      const top = V.mix(l.knee, l.ankle, 0.12), low = V.mix(l.knee, l.ankle, 0.92);
      // 끈(종아리 뒤)은 판보다 먼저 그려 앞에서는 판에 가려진다
      for (const u of [0.3, 0.62]) this._group([{ pts: this._blob([[V.mix(l.knee, l.ankle, u), 0.084]]), pal: [STRAP, STRAP, STRAP] }]);
      this._group([
        { pts: this._blob([[at(top, 0.035), 0.098], [at(V.mix(l.knee, l.ankle, 0.5), 0.04), 0.09], [at(low, 0.03), 0.08]]), pal: look.gear },
        { pts: this._blob([[at(l.ankle, 0.06), 0.07], [at(V.mix(l.ankle, l.toe, 0.45), 0.03), 0.062]]), pal: look.gear }, // 발등 덮개
      ]);
      this._group([{ pts: this._blob([[at(l.knee, 0.055), 0.1]]), pal: look.gear }]); // 무릎 덮개(따로 그려 테두리가 보인다)
      // 정강이 판의 가운데 능선과 마디: 앞면이 카메라를 볼 때만
      const face = V.dot(fwd, V.norm(V.sub({ x: this.cam.x, y: this.cam.y, z: this.cam.z }, top)));
      if (face < 0.15) return;
      const line = (a, b, w) => { const p = this.cam.project(a), q = this.cam.project(b); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineWidth = w * k * p.s; ctx.stroke(); };
      ctx.save(); ctx.strokeStyle = 'rgba(29,19,48,.55)'; ctx.lineCap = 'round';
      line(at(V.mix(l.knee, l.ankle, 0.25), 0.13), at(V.mix(l.knee, l.ankle, 0.86), 0.11), 0.012);
      const side = V.norm({ x: fwd.z, y: 0, z: -fwd.x }); // 다리 옆 방향(수평)
      for (const u of [0.45, 0.68]) {
        const c = at(V.mix(l.knee, l.ankle, u), 0.12);
        line(V.add(c, V.mul(side, 0.06 * k)), V.add(c, V.mul(side, -0.06 * k)), 0.01);
      }
      ctx.restore();
    }

    _arm(a, look, palm, size) {
      const cuff = V.mix(a.shoulder, a.elbow, 0.86);
      this._group([
        { pts: this._blob([[a.elbow, 0.064], [a.hand, 0.05]]), pal: look.skin },
        { pts: this._blob([[cuff, 0.07], [a.elbow, 0.064]]), pal: look.sleeve },
        { pts: this._blob([[a.shoulder, 0.094], [cuff, 0.084]]), pal: look.jersey },
      ]);
      this._group([{ pts: this._blob([[a.hand, size]]), pal: palm }]);
    }

    /** 몸통 표면 좌표. ang=0 정면, 90도 오른쪽. t=0 허리, 1 어깨 */
    _surf(sk, t, ang, inflate = 1) {
      const k = this.k;
      const c = V.mix(sk.hip, sk.chest, t);
      const ax = V.norm(V.mix(sk.hipAxis, sk.axis, t)), fr = V.norm(V.mix(sk.hipFront, sk.front, t));
      const a = (0.19 + 0.06 * t) * inflate * k, b = (0.145 + 0.02 * t) * inflate * k;
      const s = Math.sin(ang), co = Math.cos(ang);
      const p = V.add(c, V.add(V.mul(ax, s * a), V.mul(fr, co * b)));
      const n = V.norm(V.add(V.mul(ax, s / a), V.mul(fr, co / b)));
      return { p, n };
    }

    /** 몸통 표면을 따라가는 선. 카메라를 향한 구간만 그린다. */
    _surfLine(sk, samples, color, width) {
      const { ctx } = this;
      ctx.beginPath();
      let pen = false;
      for (const [t, ang] of samples) {
        const { p, n } = this._surf(sk, t, ang);
        if (this._facing(p, n) < 0.04) { pen = false; continue; }
        const q = this.cam.project(p);
        if (pen) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
        pen = true;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width * this.k * this.cam.project(sk.chest).s;
      ctx.lineCap = 'butt';
      ctx.stroke();
    }

    _torso(sk, look, role) {
      const k = this.k, { ctx } = this;
      const at = (c, v, d) => V.add(c, V.mul(v, d * k));
      const belly = V.mix(sk.hip, sk.chest, 0.45);
      const collar = at(sk.chest, sk.up, 0.1);
      const jersey = this._blob([
        [sk.shL, 0.092], [sk.shR, 0.092],
        [at(at(sk.chest, sk.up, -0.07), sk.front, 0.05), 0.14], [at(at(sk.chest, sk.up, -0.06), sk.front, -0.04), 0.14],
        [belly, 0.172], [at(at(sk.hip, sk.up, 0.085), sk.hipAxis, 0.07), 0.112], [at(at(sk.hip, sk.up, 0.085), sk.hipAxis, -0.07), 0.112],
      ]);
      this._group([
        { pts: this._blob([[sk.hipL, 0.122], [sk.hipR, 0.122]]), pal: look.pants },
        { pts: this._blob([[collar, 0.075], [at(sk.chest, sk.up, 0.17), 0.07]]), pal: look.skin },
        { pts: jersey, pal: look.jersey },
      ]);

      // 표면 장식은 몸통 윤곽 안으로 제한한다.
      ctx.save();
      ctx.beginPath(); this._trace(jersey); ctx.clip();
      const ring = (t) => Array.from({ length: 25 }, (_, i) => [t, (i / 24) * TAU]);
      this._surfLine(sk, ring(0), look.belt, 0.06);
      const column = (a) => Array.from({ length: 6 }, (_, i) => [0.1 + i * 0.2, a]);
      this._surfLine(sk, column(0), look.trim, 0.018);
      this._surfLine(sk, column(1.45), look.trim, 0.03);
      this._surfLine(sk, column(-1.45), look.trim, 0.03);
      this._surfText(sk, 0.66, Math.PI, look.number, 0.27, look.num);
      if (role !== 'batter') this._surfText(sk, 0.72, -0.5, look.number, 0.13, look.num);
      else this._surfText(sk, 0.72, 0.5, 'L', 0.16, look.num);
      ctx.restore();
      if (look.chestPad) this._chestPad(sk, look);
    }

    /**
     * 포수 가슴 보호대: 목 아래부터 허리 아래까지 몸통 앞을 덮는 두툼한 패드. 가로 마디(갈비 패드),
     * 가운데 이음선, 어깨 덮개가 있고, 등에는 X자 고정끈이 지나간다(등번호는 끈 사이로 보인다).
     */
    _chestPad(sk, look) {
      const { ctx } = this, k = this.k, mid = this._surf(sk, 0.6, 0);
      if (this._facing(mid.p, mid.n) < -0.25) { // 등 쪽: X자 끈과 허리끈
        const strap = (t0, a0, t1, a1) => this._surfLine(sk, Array.from({ length: 9 }, (_, i) => [t0 + ((t1 - t0) * i) / 8, a0 + ((a1 - a0) * i) / 8]), STRAP, 0.022);
        // 어깨에서 내려와 등번호 아래에서 교차해 반대쪽 옆구리로 간다
        strap(1.02, Math.PI - 0.95, 0.16, Math.PI + 1.25); strap(1.02, Math.PI + 0.95, 0.16, Math.PI - 1.25);
        this._surfLine(sk, Array.from({ length: 13 }, (_, i) => [0.2, Math.PI - 1.4 + i * (2.8 / 12)]), STRAP, 0.03);
        return;
      }
      const pts = [];
      for (let i = 0; i <= 10; i++) for (const t of [0.02, 0.4, 0.8, 1.08]) pts.push(this.cam.project(this._surf(sk, t, -1.2 + (i / 10) * 2.4, 1.18).p));
      const shape = hull(pts);
      // 어깨 덮개: 보호대 위쪽 양옆에 붙은 둥근 패드
      const caps = [sk.shL, sk.shR].map((p) => ({ pts: this._blob([[V.add(p, V.add(V.mul(sk.front, 0.04 * k), V.mul(sk.up, 0.02 * k))), 0.085]]), pal: look.gear }));
      this._group([{ pts: shape, pal: look.gear }]);
      this._group(caps);
      ctx.save(); ctx.beginPath(); this._trace(shape); ctx.clip();
      const seam = 'rgba(29,19,48,.5)', hi = 'rgba(255,255,255,.22)';
      for (const t of [0.28, 0.48, 0.68, 0.88]) {
        this._surfLine(sk, Array.from({ length: 11 }, (_, i) => [t, -1.15 + i * 0.23]), seam, 0.014);
        this._surfLine(sk, Array.from({ length: 11 }, (_, i) => [t + 0.035, -1.05 + i * 0.21]), hi, 0.008);
      }
      this._surfLine(sk, Array.from({ length: 7 }, (_, i) => [0.05 + i * 0.17, 0]), seam, 0.014);
      ctx.restore();
    }

    /** 표면의 접선 방향으로 아핀 변환을 걸어 등번호가 몸에 붙어 보이게 한다. */
    _surfText(sk, t, ang, text, size, color) {
      const c = this._surf(sk, t, ang);
      if (this._facing(c.p, c.n) < 0.15) return;
      const { ctx } = this, d = 0.06;
      const o = this.cam.project(c.p);
      // 각도가 커지는 방향은 캐릭터 기준 오른쪽이므로, 보는 사람에게는 왼쪽이 된다.
      const l = this.cam.project(this._surf(sk, t, ang - d).p), r = this.cam.project(this._surf(sk, t, ang + d).p);
      const arc = V.len(V.sub(this._surf(sk, t, ang + d).p, this._surf(sk, t, ang - d).p)) || 1;
      const b = this.cam.project(this._surf(sk, t - 0.1, ang).p), u = this.cam.project(this._surf(sk, t + 0.1, ang).p);
      const h = V.len(V.sub(sk.chest, sk.hip)) * 0.2 || 1;
      const m = (size * this.k) / 100;
      ctx.save();
      ctx.transform(((l.x - r.x) / arc) * m, ((l.y - r.y) / arc) * m, ((b.x - u.x) / h) * m, ((b.y - u.y) / h) * m, o.x, o.y);
      ctx.font = '900 100px "Arial Black", Impact, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.fillStyle = color;
      ctx.fillText(text, 0, 4);
      ctx.restore();
    }

    // ───────── 머리 ─────────

    /** 머리 표면의 단위 방향. az=0 정면, +오른쪽 / el 위쪽 (라디안) */
    _dir(sk, az, el) {
      const c = Math.cos(el);
      return V.add(V.add(V.mul(sk.headF, Math.cos(az) * c), V.mul(sk.headR, Math.sin(az) * c)), V.mul(sk.headU, Math.sin(el)));
    }

    _onHead(sk, az, el, r = 1) { return V.add(sk.head, V.mul(this._dir(sk, az, el), BB.BODY.head * r * this.k)); }

    /** 머리 곡면에 붙는 타원 스티커(눈, 홍조 등). 옆을 보면 저절로 납작해진다. */
    _decal(sk, az, el, rx, ry, color, r = 1) {
      const n = this._dir(sk, az, el);
      if (this._facing(this._onHead(sk, az, el), n) < 0.12) return;
      const pts = [];
      for (let i = 0; i < RING; i++) pts.push(this.cam.project(this._onHead(sk, az + COS[i] * rx, el + SIN[i] * ry, r)));
      this._fill(hull(pts), color);
    }

    _stroke3(sk, pts, color, width) {
      const { ctx } = this;
      const mid = pts[pts.length >> 1];
      if (this._facing(this._onHead(sk, mid[0], mid[1]), this._dir(sk, mid[0], mid[1])) < 0.12) return;
      ctx.beginPath();
      pts.forEach(([a, e], i) => {
        const q = this.cam.project(this._onHead(sk, a, e, 1.02));
        if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
      });
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.lineWidth = width * this.k * this.cam.project(sk.head).s;
      ctx.stroke();
    }

    _head(sk, look) {
      const R = BB.BODY.head, k = this.k;
      const toCam = this._facing(sk.head, sk.headF); // +면 얼굴이 카메라를 향함
      const jaw = V.add(sk.head, V.add(V.mul(sk.headU, -0.07 * k), V.mul(sk.headF, 0.035 * k)));
      // 포수는 모자를 거꾸로 써서 챙이 뒤통수 쪽에 있다. 그래서 챙을 머리보다 먼저/나중에 그리는 조건도 반대다.
      const back = Boolean(look.capBack);
      const brim = () => { if (!look.mask || back) this._brim(sk, look, back ? -toCam : toCam, back); };

      if ((toCam < 0) !== back) brim();
      const ears = [-1.5, 1.5].filter((a) => this._facing(this._onHead(sk, a, 0), this._dir(sk, a, 0)) > -0.35);
      this._group([
        ...ears.map((a) => ({ pts: this._blob([[this._onHead(sk, a, -0.1, 1.0), 0.05]]), pal: look.skin })),
        { pts: this._blob([[sk.head, R], [jaw, R * 0.83]]), pal: look.skin },
      ]);

      // 뒷머리와 구레나룻
      // 마스크를 쓰는 포수·주심은 짧게 깎은 뒷머리만 보인다(모자와 마스크 끈이 머리를 덮는다)
      const nape = look.mask ? [Math.PI, -0.3, 0.62, 0.2] : [Math.PI, -0.12, 0.95, 0.42];
      for (const [a, e, rx, ry] of [nape, [1.28, 0.12, 0.09, 0.26], [-1.28, 0.12, 0.09, 0.26]]) {
        this._decal(sk, a, e, rx, ry, look.hair, 1.01);
      }
      if (toCam > -0.5) this._face(sk, look);
      this._cap(sk, look);
      if ((toCam >= 0) !== back) brim();
      if (look.mask) this._harness(sk);
      if (look.mask && toCam > -0.35) this._cage(sk, look);
    }

    /** 마스크를 머리에 고정하는 검은 끈 두 줄(위·아래). 뒤통수로 돌아가며 보이는 구간만 그린다. */
    _harness(sk) {
      const { ctx } = this, w = 0.05 * this.k * this.cam.project(sk.head).s;
      const strap = (e0, e1) => {
        const pts = Array.from({ length: 21 }, (_, i) => { const a = 0.95 + (i / 20) * (TAU - 1.9); return [a, e0 + (e1 - e0) * Math.sin((i / 20) * Math.PI)]; });
        ctx.beginPath(); let pen = false;
        for (const [a, e] of pts) {
          const p = this._onHead(sk, a, e, 1.1);
          if (this._facing(p, this._dir(sk, a, e)) < 0.05) { pen = false; continue; }
          const q = this.cam.project(p);
          if (pen) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
          pen = true;
        }
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = INK; ctx.lineWidth = w * 1.45; ctx.stroke();
        ctx.strokeStyle = STRAP; ctx.lineWidth = w; ctx.stroke();
      };
      strap(0.36, 0.5); strap(-0.42, -0.22);
    }

    /**
     * 포수·주심 마스크: 얼굴을 감싸는 검은 가죽 패드 테두리, 그 앞의 검은 쇠창살(가로 3줄·세로 2줄),
     * 턱 아래로 늘어진 목 보호대. 머리 곡면보다 바깥(r)에 그려 얼굴이 창살 사이로 보인다.
     */
    _cage(sk, look) {
      const { ctx } = this, s = this.cam.project(sk.head).s * this.k, r = 1.24;
      const line = (pts, color, w, rr = r) => {
        ctx.beginPath();
        pts.forEach(([a, e], i) => { const q = this.cam.project(this._onHead(sk, a, e, rr)); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
        ctx.strokeStyle = color; ctx.lineWidth = w * s; ctx.stroke();
      };
      const arc = (e, a0, a1) => Array.from({ length: 9 }, (_, i) => [a0 + ((a1 - a0) * i) / 8, e]);
      const col = (a, e0, e1) => Array.from({ length: 7 }, (_, i) => [a, e0 + ((e1 - e0) * i) / 6]);
      // 이마·볼·턱 패드(얼굴 쪽, 창살 안)
      for (const [a, e, rx, ry] of [[0, 0.44, 0.78, 0.12], [0.9, -0.15, 0.13, 0.42], [-0.9, -0.15, 0.13, 0.42], [0, -0.74, 0.5, 0.11]]) this._decal(sk, a, e, rx, ry, MASK_PAD[1], 1.12);
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const rim = [...arc(0.44, -0.97, 0.97), ...col(0.97, 0.44, -0.74), ...arc(-0.74, 0.97, -0.97), ...col(-0.97, -0.74, 0.44)];
      line(rim, INK, 0.1); line(rim, MASK_PAD[1], 0.072); line(arc(0.44, -0.8, 0.8), MASK_PAD[0], 0.022);
      for (const e of [0.14, -0.2, -0.52]) { line(arc(e, -0.92, 0.92), INK, 0.04); line(arc(e, -0.92, 0.92), MASK_BAR, 0.022); }
      for (const a of [-0.28, 0.28]) { line(col(a, 0.42, -0.72), INK, 0.04); line(col(a, 0.42, -0.72), MASK_BAR, 0.022); }
      ctx.restore();
      // 목 보호대: 턱 아래 앞으로 늘어진 판
      const k = this.k, t0 = V.add(sk.head, V.add(V.mul(sk.headU, -0.2 * k), V.mul(sk.headF, 0.17 * k)));
      const t1 = V.add(t0, V.add(V.mul(sk.headU, -0.1 * k), V.mul(sk.headF, 0.02 * k)));
      this._group([{ pts: this._blob([[t0, 0.05], [t1, 0.042]]), pal: MASK_PAD }]);
    }

    _face(sk, look) {
      if (look.face === 'simple') {
        for (const s of [-1, 1]) this._decal(sk, s * 0.4, -0.02, 0.12, 0.17, INK);
        return;
      }
      const villain = look.face === 'villain';
      for (const s of [-1, 1]) {
        this._decal(sk, s * 0.4, -0.02, 0.25, 0.27, INK, 1.0);
        this._decal(sk, s * 0.4, -0.02, 0.2, 0.22, this.angry ? '#ffb3a0' : '#ffffff', 1.01);
        this._decal(sk, s * 0.34, -0.05, 0.1, 0.13, this.angry ? '#c4122b' : INK, 1.02);
        this._decal(sk, s * 0.34 - 0.03, 0.01, 0.035, 0.045, '#ffffff', 1.03);
        // 안쪽으로 내려간 눈썹 = 투지, 악역은 더 가파르게
        this._stroke3(sk, [[s * 0.14, villain ? 0.1 : 0.17], [s * 0.4, 0.26], [s * 0.66, villain ? 0.34 : 0.27]], look.hair, villain ? 0.048 : 0.038);
      }
      const nose = this._onHead(sk, 0, -0.2, 1.06);
      if (this._facing(nose, sk.headF) > -0.4) {
        this._group([{ pts: this._blob([[nose, 0.045]]), pal: look.skin }]);
      }
      if (villain) {
        this._stroke3(sk, [[-0.2, -0.72], [0.06, -0.72], [0.3, -0.6]], INK, 0.022);
        for (const s of [-1, 1]) { // 콧수염
          this._stroke3(sk, [[s * 0.04, -0.46], [s * 0.26, -0.52], [s * 0.46, -0.44], [s * 0.58, -0.28]], look.hair, 0.046);
        }
      } else {
        this._stroke3(sk, [[-0.24, -0.56], [0, -0.64], [0.24, -0.56]], INK, 0.022);
        // 볼의 짧은 선(수염처럼 보이는 결). clean이면 그리지 않는다(원태인).
        if (!look.clean) for (const s of [-1, 1]) this._stroke3(sk, [[s * 0.3, -0.38], [s * 0.46, -0.37], [s * 0.6, -0.34]], INK, 0.03);
      }
    }

    /** 법선 N 쪽 반구만 샘플링해 모자/헬멧 껍질을 만든다. */
    _cap(sk, look) {
      const R = BB.BODY.head * (look.helmet ? 1.16 : 1.08) * this.k;
      const tilt = look.helmet ? 0.42 : 0.2; // 헬멧은 뒤통수를 더 깊게 덮는다
      const N = V.add(V.mul(sk.headU, Math.cos(tilt)), V.mul(sk.headF, -Math.sin(tilt)));
      const cut = look.helmet ? 0.12 : 0.3;
      const pts = [];
      for (let e = -9; e <= 9; e++) {
        const el = (e / 9) * (Math.PI / 2);
        for (let i = 0; i < 32; i++) {
          const n = this._dir(sk, (i / 32) * TAU, el);
          if (V.dot(n, N) > cut) pts.push(this.cam.project(V.add(sk.head, V.mul(n, R))));
        }
      }
      const items = [{ pts: hull(pts), pal: look.cap }];
      if (look.helmet) { // 귀 보호대
        for (const a of [-1.5, 1.5]) {
          if (this._facing(sk.head, this._dir(sk, a, 0)) > -0.2) {
            items.push({ pts: this._blob([[this._onHead(sk, a, 0.1, 0.96), 0.085], [this._onHead(sk, a, -0.34, 0.96), 0.07]]), pal: look.cap });
          }
        }
      }
      this._group(items);
      if (look.helmet) {
        for (const a of [-1.5, 1.5]) this._decal(sk, a, -0.14, 0.13, 0.13, INK, 1.2);
        this._decal(sk, 2.2, 0.62, 0.32, 0.13, 'rgba(255,255,255,.6)', 1.17);
      } else {
        this._decal(sk, 0, 0.62, 0.22, 0.2, look.trim, 1.09); // 모자 로고
      }
    }

    /** @param {boolean} back 거꾸로 쓴 모자(챙이 뒤로) */
    _brim(sk, look, toCam, back = false) {
      const R = BB.BODY.head, pts = [], flip = back ? -1 : 1, off = back ? Math.PI : 0;
      const el = look.helmet ? 0.34 : 0.36;
      for (let i = 0; i <= 12; i++) {
        const a = -1.05 + (i / 12) * 2.1;
        pts.push(this.cam.project(this._onHead(sk, a + off, el, 1.06)));
        const reach = 1.06 + Math.cos(a * 1.4) * (back ? 0.55 : 0.72);
        const tip = V.add(sk.head, V.add(
          V.add(V.mul(sk.headF, flip * Math.cos(a) * R * reach * this.k), V.mul(sk.headR, flip * Math.sin(a) * R * 1.06 * this.k)),
          V.mul(sk.headU, R * 0.3 * this.k)));
        pts.push(this.cam.project(tip));
      }
      this._group([{ pts: hull(pts), pal: toCam >= 0 ? [look.cap[1], look.cap[2], look.cap[2]] : look.cap }]);
    }

    // ───────── 장비 ─────────

    _glove(p, sk, look) {
      const k = this.k;
      const f = (u, v) => V.add(p, V.add(V.mul(sk.axis, u * k), { x: 0, y: v * k, z: 0 }));
      if (look.mitt) { // 포수 미트: 손가락 구분 없이 크고 둥글며 테두리가 두툼하다
        this._group([{ pts: this._blob([[f(0, 0.03), 0.135], [f(0.03, 0.08), 0.12]]), pal: look.glove }]);
        this._fill(this._blob([[f(0.01, 0.05), 0.075]]), look.glove[2]);
        this._fill(this._blob([[f(0.01, 0.05), 0.04]]), look.glove[1]);
        return;
      }
      this._group([
        { pts: this._blob([[f(0, 0), 0.1], [f(0.02, 0.09), 0.1]]), pal: look.glove },
        { pts: this._blob([[f(0.1, 0.0), 0.045], [f(0.12, 0.09), 0.04]]), pal: look.glove },
      ]);
      this._fill(this._blob([[f(0.01, 0.06), 0.045]]), look.glove[2]);
    }

    _bat(grip, dir) {
      const k = this.k;
      const at = (d) => V.add(grip, V.mul(dir, d * k));
      this._group([
        { pts: this._blob([[at(-0.07), 0.036]]), pal: WOOD },
        { pts: this._blob([[at(-0.07), 0.021], [at(0.34), 0.026]]), pal: ['#6a6384', '#38324f', '#1d182e'] },
        { pts: this._blob([[at(0.3), 0.025], [at(0.6), 0.047]]), pal: WOOD },
        { pts: this._blob([[at(0.6), 0.047], [at(0.9), 0.055]]), pal: WOOD },
      ]);
      this._fill(this._blob([[at(0.57), 0.046], [at(0.6), 0.047]]), '#1f5fc4');
    }

    /** 타격 후 타석에 떨어뜨린 배트 */
    drawDroppedBat(p) {
      this.k = 1;
      this.line = BB.M.clamp(this.cam.project(p).s * 0.02, 0.8, 5);
      this._bat(p, V.norm({ x: 0.75, y: 0, z: 0.65 }));
    }

    /** 스윙 잔상 리본 */
    _trail(trail) {
      const { ctx } = this;
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1], b = trail[i];
        const q = [a.a, a.b, b.b, b.a].map((p) => this.cam.project(p));
        ctx.beginPath(); this._trace(q);
        ctx.fillStyle = `rgba(255,255,255,${(1 - b.age / 0.11) * 0.55})`;
        ctx.fill();
      }
    }
  }

  BB.CharacterRenderer = CharacterRenderer;
})(globalThis.BB = globalThis.BB || {});
