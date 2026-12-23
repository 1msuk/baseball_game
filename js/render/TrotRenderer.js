/**
 * TrotRenderer.js - 홈런 타자 베이스 러닝 연출(타자 머리 바로 뒤에서 따라가는 시점).
 * 경기 카메라는 좌우로 돌지 않고 원경을 한 방향으로 미리 구워 두기 때문에, 이 연출은 전용 회전 카메라로
 * 하늘·관중석·담장·내야를 직접 그린다. 경기 장면과 상태는 건드리지 않고 화면 전체를 잠시 덮을 뿐이다.
 * 위치와 사건 시각은 모두 BB.HomerTrot에서 읽고, 파티 폭죽·불꽃놀이도 '사건 이후 경과 시간'의 함수로 그려
 * 렌더러 자신은 상태를 쌓지 않는다(일시정지·건너뛰기에도 안전하다).
 */
(function (BB) {
  'use strict';

  const { VIEW, FIELD: F } = BB.CONFIG;
  const T = BB.HomerTrot;
  const W = VIEW.W, H = VIEW.H;
  const INK = '#1d1330', GOLD = '#ffcf3f', FONT = '"Black Han Sans", "Malgun Gothic", sans-serif';
  const FOCAL = 560, HORIZON = 300, NEAR = 0.35;
  // 따라가는 카메라: 주자 뒤 BACK m, 높이 UP m. 끝에서는 앞으로 돌아 얼굴을 비춘다.
  const BACK = 3.3, UP = 2.35;
  // 관중석 고리. 실제 구장처럼 홈 뒤까지 감싸도록, 내야 가운데를 중심으로 한 원으로 단순화했다.
  const RING = Object.freeze({ cx: 0, cz: 44, wall: 76, seg: 72 });
  const SHIRTS = ['#f2505a', '#ffd04a', '#fff6e2', '#3fb6b2', '#ff8b3d', '#6fa8ff', '#f48fb1', '#ffffff'];
  const POP = ['#ff4f6d', '#ffd23f', '#3ddc97', '#4cc9f0', '#f72585', '#ff9f1c', '#ffffff', '#b388ff'];
  const easeOut = (u) => 1 - (1 - u) ** 3;
  const back = (u) => { const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };

  class TrotRenderer {
    constructor(ctx) {
      this.ctx = ctx;
      this.eye = { x: 0, y: 1.7, z: 0, cos: 1, sin: 0 };
      this._crowd = this._makeCrowd();
      // 게임 캐릭터 렌더러에 이 회전 카메라를 끼워 실제 3D 선수를 그린다(project와 위치만 쓴다).
      const self = this;
      this.view = {
        get x() { return self.eye.x; }, get y() { return self.eye.y; }, get z() { return self.eye.z; },
        project(p) { const c = self._cam(p), d = Math.max(NEAR, c.z), k = FOCAL / d; return { x: W / 2 + c.x * k, y: HORIZON - c.y * k, s: k, d }; },
      };
      this.chars = new BB.CharacterRenderer(ctx, this.view);
      const A = BB.Actors;
      this.cast = {
        hero: A.createRunner(0),
        mates: [1, 2, 3].map((n) => A.createRunner(n)), // 앞선 주자들(같은 팀)
        nextUp: A.createRunner(3), // 홈에서 맞이하는 다음 타자
        fielders: [...A.createFielders(), A.createPitcher(), A.createCatcher()],
        umps: [...A.createUmpires(), A.createHomeUmpire()],
      };
    }

    /** 시각 time의 클립 자세를 그대로 계산한다(누적 상태 없이). 반복하지 않는 클립은 마지막 자세에서 멈춘다. */
    _pose(a, clip, time, root) {
      const d = BB.CLIPS[clip].duration;
      Object.assign(a.root, root);
      a.clipName = clip; a._fade = 1; a._from = null; a.time = time;
      a.clipTime = BB.CLIPS[clip].loop ? ((time % d) + d) % d : Math.min(Math.max(0, time), d - 1e-3);
      a.pose = a._sample(); a.sk = a._solve();
    }

    // ───────── 회전 카메라 ─────────

    /** 월드 → 카메라 공간. z는 앞쪽 깊이 */
    _cam(p) {
      const e = this.eye, dx = p.x - e.x, dz = p.z - e.z;
      return { x: dx * e.cos - dz * e.sin, y: p.y - e.y, z: dx * e.sin + dz * e.cos };
    }

    _screen(c) { const s = FOCAL / c.z; return { x: W / 2 + c.x * s, y: HORIZON - c.y * s, s }; }

    /** 한 점 투영. 카메라 뒤면 null */
    _project(p) { const c = this._cam(p); return c.z < NEAR ? null : this._screen(c); }

    /** 근평면으로 잘라 낸 다각형을 채운다. 카메라 뒤로 이어지는 지면·관중석에 필요하다. */
    _poly(pts, fill, stroke) {
      const cs = pts.map((p) => this._cam(p)), out = [];
      for (let i = 0; i < cs.length; i++) {
        const a = cs[i], b = cs[(i + 1) % cs.length], ain = a.z >= NEAR, bin = b.z >= NEAR;
        if (ain) out.push(this._screen(a));
        if (ain !== bin) {
          const k = (NEAR - a.z) / (b.z - a.z);
          out.push(this._screen({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: NEAR }));
        }
      }
      if (out.length < 3) return;
      const { ctx } = this;
      ctx.beginPath(); ctx.moveTo(out[0].x, out[0].y);
      for (let i = 1; i < out.length; i++) ctx.lineTo(out[i].x, out[i].y);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
    }

    /** 고리 위 점(방위각 a, 중심에서 반지름 r, 높이 y) */
    _ring(a, r, y) { return { x: RING.cx + Math.sin(a) * r, y, z: RING.cz + Math.cos(a) * r }; }

    _makeCrowd() {
      const rnd = BB.M.seeded(311), list = [];
      for (let i = 0; i < RING.seg; i++) {
        for (let k = 0; k < 16; k++) list.push({ seg: i, u: rnd(), v: rnd(), c: SHIRTS[Math.floor(rnd() * SHIRTS.length)], ph: rnd() * 6.28 });
      }
      return list;
    }

    // ───────── 장면 ─────────

    /**
     * @param {{t:number, delay:number, dur:number, look:object, team:object, number:string, dist:number, allowed:boolean, runs:number, broken:boolean}} c
     * @param {boolean} calm 움직임 줄이기 설정: 머리 흔들림·섬광·화면 기울기를 뺀다
     */
    draw(c, calm = false) {
      const t = c.t - c.delay;
      if (t < 0 || t > T.DURATION) return;
      const { ctx } = this, v = T.at(t), finish = T.TIME.start + T.TIME.run;
      // 주자 뒤 머리 높이에서 따라간다. 홈에 들어오면 카메라가 주자 둘레를 돌아 앞에서 얼굴을 비춘다.
      const orbit = v.done ? easeOut((t - finish) / (T.DURATION - finish)) * 3.0 : 0;
      const yaw = v.yaw + orbit, back = BACK - (v.done ? 0.7 * easeOut((t - finish) / 0.8) : 0);
      const bob = calm ? 0 : v.y - 1.72;
      this.eye = { x: v.x - Math.sin(yaw) * back, y: UP + bob * 0.6, z: v.z - Math.cos(yaw) * back, cos: Math.cos(yaw), sin: Math.sin(yaw), yaw };

      // 들어올 때와 나갈 때 가운데에서 원이 열리고 닫힌다(조리개 전환).
      const open = Math.min(1, t / 0.32), close = Math.max(0, (t - (T.DURATION - 0.32)) / 0.32);
      const iris = easeOut(open) * (1 - easeOut(close));
      ctx.save();
      ctx.beginPath(); ctx.arc(W / 2, H / 2, 40 + iris * 760, 0, 7); ctx.clip();
      ctx.save();
      if (!calm && v.roll) { ctx.translate(W / 2, H / 2); ctx.rotate(v.roll * 0.5); ctx.translate(-W / 2, -H / 2); }
      this._sky(t);
      this._groundBase();
      this._stands(t, c);
      this._field();
      if (!c.allowed) this._fireworks(t, calm); // 외야 위 하늘에서 터지므로 관중석보다 앞에 그린다
      this._players(c, t, v);
      ctx.restore();
      if (!c.allowed) this._poppers(t);
      this._overlay(c, t);
      ctx.restore();
      if (!calm && t < 0.1) { ctx.fillStyle = `rgba(255,255,255,${0.8 * (1 - t / 0.1)})`; ctx.fillRect(0, 0, W, H); }
    }

    _sky(t) {
      const { ctx } = this, g = ctx.createLinearGradient(0, -60, 0, HORIZON);
      g.addColorStop(0, '#1b6fae'); g.addColorStop(0.6, '#7cc6e6'); g.addColorStop(1, '#ffe2b0');
      ctx.fillStyle = g; ctx.fillRect(-80, -80, W + 160, HORIZON + 90);
      // 구름: 먼 하늘의 고정 방위에 두어 고개를 돌리면 같이 흘러간다.
      const rnd = BB.M.seeded(9);
      for (let i = 0; i < 14; i++) {
        const a = rnd() * Math.PI * 2, el = 0.12 + rnd() * 0.3, sz = 0.6 + rnd() * 0.8, d = this._yawDiff(a);
        if (Math.abs(d) > 1.2) continue;
        const x = W / 2 + Math.tan(d) * FOCAL, y = HORIZON - Math.tan(el) * FOCAL;
        for (const [dx, dy, r, col] of [[3, 5, 30, '#b9d9ea'], [-34, 4, 24, '#fff'], [0, -8, 34, '#fff'], [36, 2, 26, '#fff']]) {
          ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + dx * sz, y + dy * sz, r * sz, 0, 7); ctx.fill();
        }
      }
    }

    /** 방위각 a와 시선의 차이(-π~π) */
    _yawDiff(a) { let d = a - this.eye.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

    _groundBase() {
      const { ctx } = this, g = ctx.createLinearGradient(0, HORIZON, 0, H);
      g.addColorStop(0, '#5fb04a'); g.addColorStop(1, '#3f9a3d');
      ctx.fillStyle = g; ctx.fillRect(-80, HORIZON - 2, W + 160, H - HORIZON + 90);
    }

    /** 담장·계단식 관중석·지붕과 들썩이는 관중. 카메라가 고리 안에 있으므로 칸끼리는 겹치지 않는다. */
    _stands(t, c) {
      const { ctx } = this, n = RING.seg, R = RING.wall, step = (Math.PI * 2) / n;
      const rows = [[R + 1, 3.6, R + 9, 8.6, '#68458a'], [R + 9, 8.6, R + 17, 13.6, '#5b3a78'], [R + 17, 13.6, R + 25, 18.6, '#68458a'], [R + 25, 18.6, R + 33, 23.6, '#5b3a78']];
      for (let i = 0; i < n; i++) {
        const a0 = i * step, a1 = a0 + step * 1.02, mid = a0 + step / 2;
        if (Math.abs(this._yawDiff(Math.atan2(this._ring(mid, R, 0).x - this.eye.x, this._ring(mid, R, 0).z - this.eye.z))) > 1.45) continue;
        const q = (r0, y0, r1, y1, fill) => this._poly([this._ring(a0, r0, y0), this._ring(a1, r0, y0), this._ring(a1, r1, y1), this._ring(a0, r1, y1)], fill);
        q(R, 0, R, 3.6, i % 2 ? '#1f6b4a' : '#1c6344'); // 담장
        q(R, 3.4, R, 3.6, GOLD);
        for (const [r0, y0, r1, y1, f] of rows) q(r0, y0, r1, y1, f);
        q(R + 33, 23.6, R + 34, 28.5, '#8c3f5e'); // 지붕 앞면
        q(R + 33, 27.8, R + 34, 28.5, '#f4eee0');
      }
      // 관중: 칸마다 정해 둔 자리에서 위아래로 들썩인다.
      const jump = c.allowed ? 0.15 : 0.55;
      for (const p of this._crowd) {
        const a = (p.seg + p.u) * step, r = R + 2 + p.v * 30, y = 4.4 + p.v * 18.5 + Math.max(0, Math.sin(t * 9 + p.ph)) * jump;
        const s = this._project(this._ring(a, r, y));
        if (!s || s.x < -20 || s.x > W + 20) continue;
        const rad = Math.max(1.2, s.s * 0.42);
        ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(s.x, s.y, rad, 0, 7); ctx.fill();
        ctx.fillStyle = '#f0c49a'; ctx.beginPath(); ctx.arc(s.x, s.y - rad * 1.3, rad * 0.62, 0, 7); ctx.fill();
      }
      this._screenBoard(c, t);
    }

    /** 가운데 담장 위 대형 스크린. 경기 중에 깨졌다면 깨진 채로, 아니면 HOME RUN을 띄운다. */
    _screenBoard(c, t) {
      const z = RING.cz + RING.wall + 3, y0 = 9, y1 = 21, hw = 11;
      const corners = [{ x: -hw, y: y1, z }, { x: hw, y: y1, z }, { x: hw, y: y0, z }, { x: -hw, y: y0, z }].map((p) => this._project(p));
      if (corners.some((p) => !p)) return;
      const { ctx } = this;
      this._poly([{ x: -hw - 1, y: y1 + 1, z }, { x: hw + 1, y: y1 + 1, z }, { x: hw + 1, y: y0 - 1, z }, { x: -hw - 1, y: y0 - 1, z }], INK);
      this._poly([{ x: -hw, y: y1, z }, { x: hw, y: y1, z }, { x: hw, y: y0, z }, { x: -hw, y: y0, z }], c.broken ? '#14121c' : (Math.floor(t * 5) % 2 ? '#e0313f' : '#1f5fc4'));
      const [tl, tr, br, bl] = corners;
      ctx.save();
      // 화면 사각형의 세 꼭짓점에 맞춘 근사(아핀) 변환으로 글자를 그린다.
      const w = 220, h = 120;
      ctx.transform((tr.x - tl.x) / w, (tr.y - tl.y) / w, (bl.x - tl.x) / h, (bl.y - tl.y) / h, tl.x, tl.y);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (c.broken) {
        ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2;
        for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.3; ctx.beginPath(); ctx.moveTo(110, 60); ctx.lineTo(110 + Math.cos(a) * 130, 60 + Math.sin(a) * 80); ctx.stroke(); }
        if (Math.floor(t * 2) % 2) { ctx.fillStyle = '#fff'; ctx.font = `26px ${FONT}`; ctx.fillText('신호 없음', 110, 62); }
      } else {
        ctx.fillStyle = '#fff'; ctx.font = `40px ${FONT}`; ctx.fillText(c.allowed ? 'OOPS..' : 'HOME RUN!!', 110, 62);
      }
      ctx.restore();
    }

    /** 내야: 흙, 잔디 다이아몬드, 베이스 길, 파울 라인, 베이스와 홈플레이트, 마운드 */
    _field() {
      const B = F.base, CLAY = '#d98d4f', disc = (cx, cz, r, fill, n = 36) => {
        const pts = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push({ x: cx + Math.sin(a) * r, y: 0, z: cz + Math.cos(a) * r }); }
        this._poly(pts, fill);
      };
      // 외야 잔디 줄무늬
      for (let k = -5; k <= 5; k++) this._poly([{ x: k * 14, y: 0, z: 30 }, { x: k * 14 + 7, y: 0, z: 30 }, { x: k * 14 + 7, y: 0, z: 118 }, { x: k * 14, y: 0, z: 118 }], 'rgba(20,90,40,.13)');
      // 내야 흙: 2루 뒤로 둥글게 이어지는 부채꼴
      const fan = [{ x: 0, y: 0, z: -4 }];
      for (let i = 0; i <= 24; i++) { const a = -Math.PI / 4 - 0.05 + (i / 24) * (Math.PI / 2 + 0.1); fan.push({ x: Math.sin(a) * (B * 2 + 4) * 0.72, y: 0, z: Math.cos(a) * (B * 2 + 4) * 0.72 + 2 }); }
      this._poly(fan, CLAY);
      // 내야 잔디 다이아몬드(베이스 길만 흙으로 남긴다)
      const g = 2.2;
      this._poly([{ x: 0, y: 0, z: g * 1.6 }, { x: B - g, y: 0, z: B }, { x: 0, y: 0, z: 2 * B - g * 1.6 }, { x: -B + g, y: 0, z: B }], '#58ad45');
      disc(0, F.moundZ, F.moundR, CLAY);
      disc(0, F.moundZ, 0.7, '#e6a066');
      disc(0, 0, 3.6, CLAY);
      // 파울 라인과 베이스 길 흰 선
      const line = (x0, z0, x1, z1, w = 0.09) => {
        const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz), nx = (-dz / L) * w, nz = (dx / L) * w;
        this._poly([{ x: x0 + nx, y: 0.01, z: z0 + nz }, { x: x1 + nx, y: 0.01, z: z1 + nz }, { x: x1 - nx, y: 0.01, z: z1 - nz }, { x: x0 - nx, y: 0.01, z: z0 - nz }], '#fffaf0');
      };
      const far = RING.wall * 1.25;
      line(0, 0, far * Math.SQRT1_2, far * Math.SQRT1_2); line(0, 0, -far * Math.SQRT1_2, far * Math.SQRT1_2);
      // 베이스
      for (const [x, z] of [[B, B], [0, 2 * B], [-B, B]]) {
        const h = 0.48;
        this._poly([{ x, y: 0.02, z: z - h }, { x: x + h, y: 0.02, z }, { x, y: 0.02, z: z + h }, { x: x - h, y: 0.02, z }], '#c9bfb5');
        this._poly([{ x, y: 0.16, z: z - h }, { x: x + h, y: 0.16, z }, { x, y: 0.16, z: z + h }, { x: x - h, y: 0.16, z }], '#fffdf6', INK);
      }
      const p = 0.3;
      this._poly([{ x: -p, y: 0.02, z: p }, { x: p, y: 0.02, z: p }, { x: p, y: 0.02, z: 0 }, { x: 0, y: 0.02, z: -p }, { x: -p, y: 0.02, z: 0 }], '#fffdf6', INK);
    }

    /** 불꽃놀이. 사건마다 외야 위로 쏘아 올려 터지고, 불티가 중력으로 떨어지며 사라진다. */
    _fireworks(t, calm) {
      const { ctx } = this;
      ctx.save(); ctx.lineCap = 'round';
      for (const e of T.EVENTS) {
        if (e.type !== 'firework' || t < e.t || t > e.t + 2.4) continue;
        const rnd = BB.M.seeded(e.seed), look = T.at(e.t).yaw + e.spread * 0.45;
        const r = 78 + rnd() * 22, ox = T.at(e.t).x + Math.sin(look) * r, oz = T.at(e.t).z + Math.cos(look) * r;
        const top = (e.big ? 19 : 15) + rnd() * 7, rise = 0.55, u = t - e.t;
        const color = POP[Math.floor(rnd() * POP.length)], color2 = POP[Math.floor(rnd() * POP.length)];
        if (u < rise) { // 꼬리를 끌며 올라가는 로켓
          const k = easeOut(u / rise), a = this._project({ x: ox, y: 4 + (top - 4) * k, z: oz }), b = this._project({ x: ox, y: 4 + (top - 4) * Math.max(0, k - 0.14), z: oz });
          if (a && b) { ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(a.x, a.y); ctx.stroke(); }
          continue;
        }
        const tau = u - rise, fade = Math.max(0, 1 - tau / 1.85), n = e.big ? 52 : 40, sp = e.big ? 34 : 26;
        if (tau < 0.12 && !calm) { const c = this._project({ x: ox, y: top, z: oz }); if (c) { ctx.fillStyle = `rgba(255,255,230,${0.9 - tau * 7})`; ctx.beginPath(); ctx.arc(c.x, c.y, c.s * 3.5, 0, 7); ctx.fill(); } }
        for (let i = 0; i < n; i++) {
          // 구 위에 고르게 흩어진 방향(피보나치 구)
          const y = 1 - ((i + 0.5) / n) * 2, rr = Math.sqrt(1 - y * y), th = i * 2.39996;
          const vx = Math.cos(th) * rr * sp, vy = y * sp, vz = Math.sin(th) * rr * sp;
          const drag = (1 - Math.exp(-2.2 * tau)) / 2.2, p = { x: ox + vx * drag, y: top + vy * drag - 4.5 * tau * tau, z: oz + vz * drag };
          const q = { x: ox + vx * drag * 0.82, y: top + vy * drag * 0.82 - 4.5 * tau * tau * 0.8, z: oz + vz * drag * 0.82 };
          const a = this._project(p), b = this._project(q);
          if (!a || !b) continue;
          const w = Math.max(2.5, a.s * 0.42);
          ctx.globalAlpha = fade * 0.35; ctx.strokeStyle = i % 3 ? color : color2; ctx.lineWidth = w * 2.6; // 번짐
          ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(a.x, a.y); ctx.stroke();
          ctx.globalAlpha = fade; ctx.lineWidth = w;
          ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(a.x, a.y); ctx.stroke();
          ctx.fillStyle = '#fffbe6'; ctx.beginPath(); ctx.arc(a.x, a.y, w * 0.55, 0, 7); ctx.fill(); // 불티 끝의 하얀 심
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    /** 파티 폭죽(크래커): 화면 아래 구석에서 색종이와 꼬불꼬불한 리본이 터져 나와 흩날린다. */
    _poppers(t) {
      const { ctx } = this;
      for (const e of T.EVENTS) {
        if (e.type !== 'popper' || t < e.t || t > e.t + 2.2) continue;
        const u = t - e.t, sides = e.side === 0 || e.big ? [-1, 1] : [e.side];
        for (const side of sides) {
          const rnd = BB.M.seeded(Math.round(e.t * 1000) + (side > 0 ? 7 : 3)), x0 = side < 0 ? 120 : W - 120, y0 = H + 10, n = e.big ? 80 : 56;
          // 크래커 몸통(원뿔)
          if (u < 0.5) {
            ctx.save(); ctx.translate(x0, y0 - 40); ctx.rotate(side < 0 ? -2.5 : 2.5); // 입구가 화면 가운데 위를 향한다
            ctx.fillStyle = '#ffcf3f'; ctx.strokeStyle = INK; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(-26, -6); ctx.lineTo(26, -6); ctx.lineTo(0, 80); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#e0313f'; ctx.fillRect(-20, 14, 40, 9);
            ctx.restore();
          }
          for (let i = 0; i < n; i++) {
            const ang = -Math.PI / 2 - side * (0.2 + rnd() * 0.75), sp = 900 + rnd() * 1100, spin = (rnd() - 0.5) * 22; // 가운데 위로 뿜는다
            const k = 3.2, drag = (1 - Math.exp(-k * u)) / k;
            const x = x0 + Math.cos(ang) * sp * drag + Math.sin(u * 3 + i) * 18 * u;
            const y = y0 - 50 + Math.sin(ang) * sp * drag + 160 * u * u;
            if (y > H + 30) continue;
            const col = POP[Math.floor(rnd() * POP.length)], a = Math.max(0, 1 - u / 2.2);
            ctx.globalAlpha = a; ctx.fillStyle = col;
            if (i % 6 === 0) { // 리본
              ctx.strokeStyle = col; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(x, y);
              for (let s = 1; s <= 6; s++) ctx.lineTo(x - Math.cos(ang) * s * 9 + Math.sin(s * 1.7 + u * 12) * 7, y - Math.sin(ang) * s * 9);
              ctx.stroke();
            } else {
              ctx.save(); ctx.translate(x, y); ctx.rotate(spin * u + i);
              ctx.fillRect(-8, -4.5, 16, 9 * Math.abs(Math.cos(u * 8 + i)) + 2);
              ctx.restore();
            }
          }
          ctx.globalAlpha = 1;
        }
      }
    }

    /**
     * 경기장의 선수들: 달리는 홈런 타자, 앞서 홈으로 들어가는 같은 팀 주자, 홈에서 기다리는 다음 타자,
     * 제자리에서 고개를 돌려 주자를 지켜보는 상대 수비 9명, 심판 3명. 먼 사람부터 그려 가림이 맞게 한다.
     */
    _players(c, t, v) {
      const K = this.cast, bat = c.allowed ? 'away' : 'home', field = c.allowed ? 'home' : 'away';
      const finish = T.TIME.start + T.TIME.run, list = [];
      const dress = (a, side, extra) => { a.look = extra ? { ...a.looks[side], ...extra } : a.looks[side]; };
      const face = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);
      // 홈런 타자: 출발 전엔 타구를 바라보며 주먹을 쥐고, 달릴 땐 걸음에 맞춘 달리기, 홈에 오면 환호
      const H0 = K.hero;
      dress(H0, bat, { number: c.number });
      if (t < T.TIME.start) this._pose(H0, 'fistPump', t + 0.3, { x: v.x, z: v.z, yaw: v.yaw, scale: 1.25 });
      else if (!v.done) this._pose(H0, 'run', (v.stride / 2) * BB.CLIPS.run.duration, { x: v.x, z: v.z, yaw: v.yaw, scale: 1.25 });
      else this._pose(H0, c.allowed ? 'fistPump' : 'cheer', t - finish, { x: v.x, z: v.z, yaw: v.yaw, scale: 1.25 });
      list.push(H0);
      // 앞선 주자: 자기 베이스에서 같은 속도로 달려 먼저 홈인하고, 홈 옆에서 기다린다.
      const s = T.distanceAt(t), mates = Math.max(0, Math.min(3, (c.runs || 1) - 1));
      for (let j = 0; j < mates; j++) {
        const a = K.mates[j], from = 3 - j, d = T.LEG * from + s; // 3루 주자가 가장 앞
        dress(a, bat);
        if (d < T.LENGTH) {
          const p = T.pointAt(d), q = T.pointAt(Math.min(T.LENGTH, d + 1));
          this._pose(a, 'run', (d / 4.2) * BB.CLIPS.run.duration, { x: p.x, z: p.z, yaw: face(p.x, p.z, q.x, q.z), scale: 1.25 });
        } else {
          const since = t - T.timeAtDistance(T.LENGTH - T.LEG * from), k = Math.min(1, since / 0.6);
          const x = -1.5 - j * 1.1, z = -0.6 - j * 0.4;
          this._pose(a, 'cheer', since, { x: x * k, z: z * k, yaw: face(x, z, v.x, v.z), scale: 1.25 });
        }
        list.push(a);
      }
      // 다음 타자: 홈 3루 쪽 뒤에서 헬멧을 쓰고 기다린다(출발 화면에서는 카메라 뒤라 가리지 않는다)
      dress(K.nextUp, bat, { number: c.allowed ? '12' : '47' });
      this._pose(K.nextUp, t > finish - 1.2 ? 'cheer' : 'runnerIdle', t, { x: -2.9, z: -1.1, yaw: face(-2.9, -1.1, v.x, v.z), scale: 1.25 });
      list.push(K.nextUp);
      // 상대 수비: 제자리에서 낙담한 채 주자를 눈으로 좇는다. 투수는 마운드, 포수는 홈 뒤에 선다.
      K.fielders.forEach((a, i) => {
        dress(a, field);
        const home = a.field ? a.field.home : a.role === 'pitcher' ? { x: 0.3, z: BB.CONFIG.ACTORS.pitcher.z } : { x: -2.2, z: -4.3 }; // 포수는 백네트 쪽으로 물러나 있다(출발 화면을 가리지 않게)
        const clip = a.role === 'catcher' ? 'catcherStand' : 'dejected';
        this._pose(a, clip, Math.min(t * 0.8, 1.8) + i * 0.05, { x: home.x, z: home.z, yaw: face(home.x, home.z, v.x, v.z), scale: 1.35 });
        list.push(a);
      });
      K.umps.forEach((a) => {
        const home = a.id === 'homeUmp', x = home ? 1.3 : a.root.x, z = home ? -3.2 : a.root.z; // 주심은 홈 뒤에서 홈인을 지켜본다
        this._pose(a, 'umpIdle', t + a.phase, { x, z, yaw: face(x, z, v.x, v.z) }); list.push(a);
      });

      // 카메라 뒤나 너무 가까운 사람은 빼고, 먼 사람부터 그린다.
      const depth = (a) => this._cam({ x: a.root.x, y: 1, z: a.root.z }).z;
      const shown = list.map((a) => ({ a, d: depth(a) })).filter((o) => o.d > 0.9).sort((p, q) => q.d - p.d);
      for (const { a } of shown) this.chars.drawShadow(a, 0);
      for (const { a } of shown) this.chars.draw(a, {});
    }

    /** 위아래 띠와 홈런 자막, 건너뛰기 안내. 베이스를 지날 때의 글자는 없다(폭죽과 홈런 자막만). */
    _overlay(c, t) {
      const { ctx } = this;
      ctx.fillStyle = INK; ctx.fillRect(0, 0, W, 44); ctx.fillRect(0, H - 34, W, 34);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `17px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.fillText('클릭하거나 화면을 누르면 건너뜁니다', W / 2, H - 17);
      // 홈런 자막: 크게 튀어나온 뒤 위쪽에서 계속 맥동한다
      const title = c.allowed ? '홈런 허용..' : '홈런!!';
      const pop = back(Math.min(1, t / 0.35)), settle = easeOut(Math.min(1, Math.max(0, t - 1.2) / 0.5));
      const size = 112 - 34 * settle, y = 170 - 60 * settle, beat = c.allowed ? 0 : Math.sin(t * 7) * 0.035 * settle;
      this._bigText(title, W / 2, y, pop * (1 + beat), 1, size, c.allowed);
    }

    _bigText(text, x, y, scale, alpha, size, gloomy) {
      if (alpha <= 0 || scale <= 0) return;
      const { ctx } = this;
      ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(-0.05); ctx.scale(scale, scale);
      ctx.font = `${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = size * 0.26; ctx.strokeStyle = INK; ctx.strokeText(text, 0, size * 0.06);
      ctx.lineWidth = size * 0.12; ctx.strokeStyle = gloomy ? '#5c6a85' : '#e0313f'; ctx.strokeText(text, 0, 0);
      const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
      if (gloomy) { g.addColorStop(0, '#eef2f8'); g.addColorStop(1, '#9aa6bd'); } else { g.addColorStop(0, '#fff6b0'); g.addColorStop(0.5, '#ffcf3f'); g.addColorStop(1, '#ff8a1f'); }
      ctx.fillStyle = g; ctx.fillText(text, 0, 0);
      ctx.restore();
    }
  }

  BB.TrotRenderer = TrotRenderer;
})(globalThis.BB = globalThis.BB || {});
