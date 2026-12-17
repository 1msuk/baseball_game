/**
 * FieldRenderer.js - 야구장, 관중석, 하늘.
 * 원경(하늘·관중석·담장)은 오프스크린에 한 번만 그려 재사용하고,
 * 시차가 큰 지면은 매 프레임 실제 투영으로 그린다.
 */
(function (BB) {
  'use strict';

  const { FIELD: F, ZONE, CAMERA, VIEW } = BB.CONFIG;
  const INK = '#1d1330', SKY_TOP = '#2388c6';
  const FAR = { x: VIEW.W / 2 - 1760, y: -190, w: 3520, h: 480 }; // 타구 추적 시 양쪽 파울폴대까지 보이는 범위
  const SPAN = 0.95; // 원경을 그리는 방위각 범위(라디안)
  const CROWD_LAYERS = 3;

  class FieldRenderer {
    constructor(ctx, camera) {
      this.ctx = ctx;
      this.cam = camera;
      this.refCam = new BB.Camera(CAMERA, VIEW); // 원경을 굽는 고정 카메라
      this._specks = this._makeSpecks();
      this._dpr = 0;
    }

    /** 해상도가 바뀔 때만 원경을 다시 굽는다. */
    prepare(want) {
      const scale = Math.min(want, 1.5); // 넓어진 원경의 메모리 상한
      if (scale === this._dpr) return;
      this._dpr = scale;
      const layer = (paint) => {
        const c = document.createElement('canvas');
        c.width = Math.ceil(FAR.w * scale); c.height = Math.ceil(FAR.h * scale);
        const g = c.getContext('2d');
        g.scale(scale, scale); g.translate(-FAR.x, -FAR.y);
        paint(g);
        return c;
      };
      this.back = layer((g) => { this._sky(g); this._stands(g); });
      this.crowd = this._crowdLayers(layer);
      this.wall = layer((g) => this._wall(g));
    }

    /** @param {number} excitement 0(평상시)~1(환호). 순서 2 이후 홈런 등에서 높인다. */
    draw(time, excitement = 0.15) {
      this._ground();
      const { ctx, cam } = this;
      const depth = F.wallR;
      const s = cam.focal / (depth - cam.z), s0 = CAMERA.focal / (depth - CAMERA.z);
      const zoom = s / s0;
      ctx.save();
      ctx.translate(cam.cx - cam.x * s + cam.shakeX, cam.horizon + (cam.y - CAMERA.y) * s + cam.shakeY);
      ctx.scale(zoom, zoom);
      ctx.translate(-VIEW.W / 2, -CAMERA.horizon);
      ctx.fillStyle = SKY_TOP; ctx.fillRect(FAR.x, FAR.y - 900, FAR.w, 902); // 높은 뜬공용 하늘
      const put = (img, dy = 0) => ctx.drawImage(img, FAR.x, FAR.y + dy, FAR.w, FAR.h);
      put(this.back);
      this.crowd.forEach((c, i) => {
        put(c, -Math.abs(Math.sin(time * (2.2 + excitement * 5) + i * 1.7)) * (1.5 + excitement * 6));
      });
      put(this.wall);
      ctx.restore();
      this._groundDetail();
    }

    // ───────── 원경 ─────────

    /** 홈 기준 방위각 a, 반지름 r, 높이 y의 점을 고정 카메라로 투영 */
    _far(a, r, y) { return this.refCam.project({ x: Math.sin(a) * r, y, z: Math.cos(a) * r }); }

    _band(g, r0, y0, r1, y1, fill) {
      g.beginPath();
      const N = 70, A = SPAN;
      for (let i = 0; i <= N; i++) { const p = this._far(-A + (2 * A * i) / N, r0, y0); g.lineTo(p.x, p.y); }
      for (let i = N; i >= 0; i--) { const p = this._far(-A + (2 * A * i) / N, r1, y1); g.lineTo(p.x, p.y); }
      g.closePath();
      g.fillStyle = fill; g.fill();
    }

    _sky(g) {
      const sky = g.createLinearGradient(0, FAR.y, 0, 130);
      sky.addColorStop(0, SKY_TOP); sky.addColorStop(0.7, '#8fd3ea'); sky.addColorStop(1, '#ffe6b8');
      g.fillStyle = sky; g.fillRect(FAR.x, FAR.y, FAR.w, 410);

      const cloud = (x, y, s) => {
        const puffs = [[-46, 6, 20], [-22, -6, 28], [10, -14, 34], [40, -2, 25], [60, 8, 16]];
        for (const [dx, dy, r, c] of [...puffs.map((p) => [p[0] + 3, p[1] + 5, p[2], '#b9d9ea']), ...puffs.map((p) => [...p, '#ffffff'])]) {
          g.beginPath(); g.arc(x + dx * s, y + dy * s, r * s, 0, 7); g.fillStyle = c; g.fill();
        }
      };
      cloud(395, 34, 0.75); cloud(890, 22, 0.95); cloud(1240, 46, 0.6); cloud(40, 40, 0.7);
      cloud(640, -90, 1.3); cloud(150, -110, 0.9); cloud(1130, -120, 1.1); cloud(-420, -60, 1.4); cloud(1720, -70, 1.3); cloud(-820, -120, 1); cloud(2120, -120, 1.1);
    }

    _stands(g) {
      // 상단 지붕과 기둥
      this._band(g, 138, 15.5, 138, 19.5, '#8c3f5e');
      for (let i = -16; i <= 16; i++) {
        const a = i * 0.055, b = this._far(a, 138, 13), t = this._far(a, 138, 19);
        g.strokeStyle = '#5d2747'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(t.x, t.y); g.stroke();
      }
      this._band(g, 136, 18.4, 136, 20.6, '#f4eee0');
      this._band(g, 136, 18.0, 136, 18.5, '#d62839');
      // 계단식 좌석
      for (let row = 9; row >= 0; row--) {
        const r = F.wallR + 2 + row * 1.6, y = F.wallH - 0.6 + row * 1.15;
        this._band(g, r, y, r, y + 1.5, row % 2 ? '#5b3a78' : '#68458a');
      }
      // 조명탑
      for (const a of [-0.66, -0.36, 0.36, 0.66]) {
        const b = this._far(a, 140, 12), t = this._far(a, 140, 25);
        g.strokeStyle = '#4a4560'; g.lineWidth = 7; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(t.x, t.y); g.stroke();
        g.fillStyle = '#4a4560'; g.fillRect(t.x - 44, t.y - 22, 88, 38);
        for (let i = 0; i < 10; i++) {
          g.beginPath(); g.arc(t.x - 34 + (i % 5) * 17, t.y - 12 + (i > 4 ? 18 : 0), 6.5, 0, 7);
          g.fillStyle = '#fff7cf'; g.fill();
        }
      }
    }

    /** 관중을 4개 레이어로 나눠 각각 다른 위상으로 들썩이게 한다(개별 애니메이션 O(n) → O(1) 합성). */
    _crowdLayers(layer) {
      const rnd = BB.M.seeded(24);
      const shirts = ['#f2505a', '#ffd04a', '#fff6e2', '#3fb6b2', '#ff8b3d', '#6fa8ff', '#f48fb1', '#f2505a'];
      const skins = ['#ffd3a5', '#e3a878', '#a8693f', '#f5c08d'];
      const people = [];
      for (let row = 9; row >= 0; row--) {
        const r = F.wallR + 1 + row * 1.6, y = F.wallH + 0.2 + row * 1.15;
        for (let a = -SPAN; a < SPAN; a += 0.0118 * Math.cos(a)) {
          const aa = a + (rnd() - 0.5) * 0.005 + (row % 2) * 0.006;
          const v = [rnd(), rnd(), rnd(), rnd()];
          if (v[0] < 0.07 || Math.abs(aa) < 0.152) continue; // 빈 좌석과 전광판 뒤
          people.push({ ...this._far(aa, r, y), v, row });
        }
      }
      return Array.from({ length: CROWD_LAYERS }, (_, li) => layer((g) => {
        people.forEach((p, i) => {
          if (i % CROWD_LAYERS !== li) return;
          const [a, b, c, d] = p.v, h = 8.2 + a * 1.4, k = p.s / 12;
          g.save(); g.translate(p.x, p.y); g.scale(k, k); g.translate(-p.x, -p.y); // 옆 관중석은 더 가깝다
          g.fillStyle = shirts[Math.floor(b * shirts.length)];
          g.beginPath(); g.roundRect(p.x - 6.4, p.y - 2, 12.8, 16, 5); g.fill();
          if (d > 0.84) { // 손을 든 관중
            g.strokeStyle = g.fillStyle; g.lineWidth = 3.4; g.lineCap = 'round';
            g.beginPath(); g.moveTo(p.x - 5, p.y + 1); g.lineTo(p.x - 8.5, p.y - 12); g.moveTo(p.x + 5, p.y + 1); g.lineTo(p.x + 8.5, p.y - 12); g.stroke();
          }
          g.fillStyle = skins[Math.floor(c * skins.length)];
          g.beginPath(); g.arc(p.x, p.y - 5, h * 0.58, 0, 7); g.fill();
          g.fillStyle = d < 0.45 ? '#1f5fc4' : ['#3a2418', '#1f1720', '#8a5a2c'][i % 3];
          g.beginPath(); g.arc(p.x, p.y - 6, h * 0.6, Math.PI, 0); g.fill();
          g.restore();
        });
        g.fillStyle = 'rgba(45,18,70,.1)'; // 옅은 공기 원근
        g.globalCompositeOperation = 'source-atop';
        g.fillRect(FAR.x, FAR.y, FAR.w, FAR.h);
      }));
    }

    _wall(g) {
      const R = F.wallR, H = F.wallH;
      this._band(g, R, -0.1, R, H, '#176b57');
      this._band(g, R, -0.1, R, 0.8, '#0f4f43');
      this._band(g, R, H - 0.1, R, H + 0.45, '#ffcf3f');
      // 담장 광고판(가상 브랜드)
      const ads = [[-0.4, '#f6ead0', '#b51f33', '불방망이 버거'], [-0.25, '#ffcf3f', '#3a2168', '헛스윙 음료'], [0.25, '#f6ead0', '#176b57', '만루 세탁소'], [0.4, '#ff8b3d', '#3a1230', '9회말 치킨'], [-0.6, '#ff8b3d', '#3a1230', '역전 분식'], [0.6, '#ffcf3f', '#3a2168', '끝내기 철물점']];
      for (const [a, bg, fg, text] of ads) {
        const tl = this._far(a - 0.06, R, H - 0.7), br = this._far(a + 0.06, R, 0.9), tr = this._far(a + 0.06, R, H - 0.7), bl = this._far(a - 0.06, R, 0.9);
        g.fillStyle = bg; g.beginPath(); g.moveTo(tl.x, tl.y); g.lineTo(tr.x, tr.y); g.lineTo(br.x, br.y); g.lineTo(bl.x, bl.y); g.fill();
        g.save(); g.transform(1, (tr.y + br.y - tl.y - bl.y) / 2 / (tr.x - tl.x), 0, 1, (tl.x + br.x) / 2, (tl.y + tr.y + br.y + bl.y) / 4);
        g.fillStyle = fg; g.font = '900 21px "Black Han Sans", "Noto Sans KR", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(text, 0, 1);
        g.restore();
      }
      // 투수 뒤 배경막(batter's eye): 공의 궤적이 관중에 묻히지 않게 하는 실제 구장 설계를 따른다.
      const l = this._far(-0.15, R, 0), r = this._far(0.15, R, 0);
      const x = l.x, w = r.x - l.x, top = 52, base = l.y;
      g.fillStyle = INK; g.fillRect(x - 5, top - 5, w + 10, base - top + 5);
      const eye = g.createLinearGradient(0, top, 0, base);
      eye.addColorStop(0, '#0d3f3b'); eye.addColorStop(1, '#135247');
      g.fillStyle = eye; g.fillRect(x, top, w, base - top + 1);
      g.strokeStyle = 'rgba(0,0,0,.16)'; g.lineWidth = 2;
      for (let i = 1; i < 14; i++) { g.beginPath(); g.moveTo(x + (w * i) / 14, top + 66); g.lineTo(x + (w * i) / 14, base); g.stroke(); }
      // 전광판
      g.fillStyle = '#d62839'; g.fillRect(x, top, w, 60);
      g.fillStyle = '#a81d35'; g.fillRect(x, top + 50, w, 10);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 33px "Arial Black", Impact, sans-serif';
      g.fillStyle = '#5b1426'; g.fillText('BASEBALL BRAWL', x + w / 2 + 2, top + 28, w - 24);
      g.fillStyle = '#fff6e2'; g.fillText('BASEBALL BRAWL', x + w / 2, top + 25, w - 24);
      // 폴대
      for (const a of [-Math.PI / 4, Math.PI / 4]) {
        const p = this._far(a, R, 0), q = this._far(a, R, 16);
        g.strokeStyle = '#ffcf3f'; g.lineWidth = 6; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
      }
    }

    // ───────── 지면 ─────────

    _poly(pts, fill) {
      const q = this.cam.projectPoly(pts), { ctx } = this;
      if (q.length < 3) return;
      ctx.beginPath();
      q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
    }

    _disc(cx, cz, r, y, fill, n = 48) {
      const pts = [];
      for (let i = 0; i < n; i++) pts.push({ x: cx + Math.cos((i / n) * 6.2832) * r, y, z: cz + Math.sin((i / n) * 6.2832) * r });
      this._poly(pts, fill);
    }

    /** 두 지점을 잇는 폭 w의 분필선 */
    _chalk(x0, z0, x1, z1, w, color = '#fffaf0') {
      const l = Math.hypot(x1 - x0, z1 - z0), nx = (-(z1 - z0) / l) * w / 2, nz = ((x1 - x0) / l) * w / 2;
      this._poly([{ x: x0 + nx, y: 0, z: z0 + nz }, { x: x1 + nx, y: 0, z: z1 + nz }, { x: x1 - nx, y: 0, z: z1 - nz }, { x: x0 - nx, y: 0, z: z0 - nz }], color);
    }

    _ground() {
      const { ctx, cam } = this;
      const y0 = cam.horizon + cam.shakeY;
      const g = ctx.createLinearGradient(0, y0, 0, VIEW.H);
      g.addColorStop(0, '#5fb04a'); g.addColorStop(0.16, '#58ad45'); g.addColorStop(1, '#3f9a3d');
      ctx.fillStyle = g;
      ctx.fillRect(-40, y0 - 4, VIEW.W + 80, VIEW.H - y0 + 60);
      // 잔디 결: 가로띠와 세로띠가 겹쳐 체크무늬가 되고, 폭이 줄어들며 깊이를 만든다.
      for (let z = 44; z < 120; z += 14) this._poly([{ x: -z, y: 0, z }, { x: z, y: 0, z }, { x: z + 7, y: 0, z: z + 7 }, { x: -z - 7, y: 0, z: z + 7 }], 'rgba(190,232,110,.24)');
      for (let x = -70; x < 70; x += 14) this._poly([{ x, y: 0, z: 4 }, { x: x + 7, y: 0, z: 4 }, { x: x + 7, y: 0, z: 120 }, { x, y: 0, z: 120 }], 'rgba(20,90,40,.16)');
      this._warningTrack();
    }

    _warningTrack() {
      const pts = [], R = F.wallR;
      for (let i = 0; i <= 40; i++) { const a = -1 + i * 0.05; pts.push({ x: Math.sin(a) * (R + 1), y: 0, z: Math.cos(a) * (R + 1) }); }
      for (let i = 40; i >= 0; i--) { const a = -1 + i * 0.05; pts.push({ x: Math.sin(a) * (R - 9), y: 0, z: Math.cos(a) * (R - 9) }); }
      this._poly(pts, '#d08a4e');
    }

    _groundDetail() {
      const B = F.base, CLAY = '#d98d4f', EDGE = '#c0713a';
      // 내야 흙: 마운드 중심의 원호를 파울라인 바깥 2m까지 자른 모양
      const skin = (grow) => {
        const pts = [{ x: 0, y: 0, z: -3 }];
        for (let i = 0; i <= 40; i++) {
          const a = -2.05 + (4.1 * i) / 40, r = F.infieldR + grow;
          const x = Math.sin(a) * r, z = F.moundZ + Math.cos(a) * r;
          if (z >= Math.abs(x) - 2.6) pts.push({ x: -x, y: 0, z });
        }
        return pts;
      };
      this._poly(skin(0.35), EDGE);
      this._poly(skin(0), CLAY);
      // 내야 잔디 사각형
      const d = 1.9, grass = [{ x: 0, y: 0, z: d * 1.4 }, { x: B - d * 1.4, y: 0, z: B }, { x: 0, y: 0, z: 2 * B - d * 1.4 }, { x: -(B - d * 1.4), y: 0, z: B }];
      this._poly(grass, '#4fa83f');
      for (let i = 0; i < 6; i += 2) { // 사각형 안쪽 결 무늬
        const a = i / 6, b = (i + 1) / 6, mix = BB.M.V.mix;
        this._poly([mix(grass[0], grass[1], a), mix(grass[0], grass[1], b), mix(grass[3], grass[2], b), mix(grass[3], grass[2], a)], 'rgba(170,225,95,.28)');
      }
      // 파울라인(홈 쪽은 타석 앞에서 시작)
      for (const s of [-1, 1]) this._chalk(s * 1.75, 1.75, s * (F.wallR * 0.707 - 0.4), F.wallR * 0.707 - 0.4, 0.14);
      this._disc(0, 0.1, 4.25, 0, EDGE);
      this._disc(0, 0.1, 4.1, 0, '#df9656');
      for (const s of [-1, 1]) this._chalk(s * 1.75, 1.75, s * 4.2, 4.2, 0.14);
      this._specksDraw();
      this._mound();
      this._bases();
      this._plate();
    }

    _makeSpecks() {
      const rnd = BB.M.seeded(7), out = [];
      for (let i = 0; i < 170; i++) {
        const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 4;
        out.push({ p: { x: Math.cos(a) * r, y: 0, z: 0.1 + Math.sin(a) * r }, r: 0.012 + rnd() * 0.03, dark: rnd() > 0.45 });
      }
      return out.filter((s) => s.p.z > -2.2);
    }

    _specksDraw() {
      const { ctx } = this;
      for (const dark of [true, false]) {
        ctx.beginPath();
        for (const s of this._specks) {
          if (s.dark !== dark) continue;
          const q = this.cam.project(s.p), r = s.r * q.s;
          ctx.moveTo(q.x + r, q.y); ctx.ellipse(q.x, q.y, r, r * 0.32, 0, 0, 7);
        }
        ctx.fillStyle = dark ? 'rgba(140,72,34,.5)' : 'rgba(255,214,160,.55)';
        ctx.fill();
      }
    }

    _mound() {
      const z = F.moundZ, R = F.moundR;
      this._disc(0.35, z + 0.35, R + 0.1, 0, 'rgba(80,30,40,.28)');
      this._disc(0, z, R, 0, '#c97c40');
      this._disc(-0.08, z - 0.05, R * 0.8, 0.12, '#d98d4f');
      this._disc(-0.12, z - 0.05, R * 0.52, F.moundH, '#eaa765');
      const rub = (y, w, f) => this._poly([{ x: -w, y, z: z + 0.1 }, { x: w, y, z: z + 0.1 }, { x: w, y, z: z + 0.32 }, { x: -w, y, z: z + 0.32 }], f);
      rub(F.moundH, 0.48, '#fffaf0');
    }

    _bases() {
      const bag = (x, z) => {
        const h = 0.45, y = 0.16;
        const top = [[0, -h], [h, 0], [0, h], [-h, 0]].map(([a, b]) => ({ x: x + a, y, z: z + b }));
        this._poly([top[3], top[0], { ...top[0], y: 0 }, { ...top[3], y: 0 }], '#d9cfc4');
        this._poly([top[0], top[1], { ...top[1], y: 0 }, { ...top[0], y: 0 }], '#b3a6a8');
        this._poly(top, '#fffdf6');
      };
      bag(0, F.secondZ); bag(F.base, F.base); bag(-F.base, F.base);
    }

    _plate() {
      // 타석
      for (const s of [-1, 1]) {
        const x0 = s * (ZONE.halfW + 0.17), x1 = s * (ZONE.halfW + 1.42), z0 = -1.05, z1 = 1.1, w = 0.085;
        this._chalk(x0, z0, x0, z1, w); this._chalk(x1, z0, x1, z1, w);
        this._chalk(x0, z1, x1, z1, w); this._chalk(x0, z0, x1, z0, w);
      }
      // 오각형 홈플레이트: 꼭짓점이 포수(카메라) 쪽
      const h = ZONE.halfW, plate = (y, o = 0) => [
        { x: -h - o, y, z: h + o }, { x: h + o, y, z: h + o }, { x: h + o, y, z: -o * 0.4 }, { x: 0, y, z: -h - o * 1.4 }, { x: -h - o, y, z: -o * 0.4 },
      ];
      this._poly(plate(0, 0.05), INK);
      this._poly(plate(0.012), '#cfc3c8');
      this._poly(plate(0.035), '#fffdf6');
    }
  }

  BB.FieldRenderer = FieldRenderer;
})(globalThis.BB = globalThis.BB || {});
