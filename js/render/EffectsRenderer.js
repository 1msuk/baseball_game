/**
 * EffectsRenderer.js - 공, 타격 이펙트, 파티클.
 * 파티클은 월드 좌표로 움직이므로 카메라가 이동해도 제자리에 남는다.
 */
(function (BB) {
  'use strict';

  const INK = '#1d1330';
  const { BALL, SUN } = BB.CONFIG;
  const GRADE = { perfect: ['#ffcf3f', '#ff5a36', 92], good: ['#fff6e2', '#ffcf3f', 68], normal: ['#ffffff', '#cfe9ff', 50], weak: ['#e8e1f2', '#b7a9cf', 36] };

  class EffectsRenderer {
    constructor(ctx, camera) {
      this.ctx = ctx; this.cam = camera;
      this.clear();
    }

    clear() { this.bursts = []; this.parts = []; this.trail = []; this.labels = []; }

    /** 떠오르며 사라지는 글자 */
    label(p, text, color, size = 34) { this.labels.push({ p: { ...p }, text, color, size, age: 0 }); }

    burst(p, grade) { this.bursts.push({ p: { ...p }, grade, age: 0, rot: Math.random() * 6 }); }

    dust(p, n = 7) {
      for (let i = 0; i < n; i++) {
        this._add({ p: { ...p }, v: { x: (Math.random() - 0.5) * 4, y: 1 + Math.random() * 2, z: (Math.random() - 0.5) * 4 }, r: 0.16 + Math.random() * 0.2, life: 0.5, g: 3, color: '#f3cfa0' });
      }
    }

    puff(p, v) { this._add({ p: { ...p }, v: { ...v }, r: 0.22, life: 0.45, g: 0, color: '#ffffff' }); }

    /** 몸에 맞았을 때 튀는 별 조각 */
    sparks(p) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 6.283;
        this._add({ p: { ...p }, v: { x: Math.cos(a) * 2.4, y: Math.sin(a) * 2.4 + 1, z: 0 }, r: 0.07, life: 0.55, g: 5, color: i % 2 ? '#ffcf3f' : '#fff6e2', square: true });
      }
    }

    confetti(p) {
      const C = ['#ffcf3f', '#f2505a', '#3fb6b2', '#fff6e2', '#6fa8ff'];
      for (let i = 0; i < 90; i++) {
        const a = Math.random() * 6.283, s = 4 + Math.random() * 15;
        this._add({ p: { ...p }, v: { x: Math.cos(a) * s, y: 6 + Math.random() * 14, z: Math.sin(a) * 3 }, r: 0.28 + Math.random() * 0.25, life: 1.6 + Math.random(), g: 11, color: C[i % C.length], square: true });
      }
    }

    _add(q) { if (this.parts.length < 220) this.parts.push({ age: 0, ...q }); }

    update(dt, ball) {
      for (const l of this.labels) { l.age += dt; l.p.y += dt * 0.5; }
      this.labels = this.labels.filter((l) => l.age < 0.8);
      for (const b of this.bursts) b.age += dt;
      this.bursts = this.bursts.filter((b) => b.age < 0.34);
      for (const q of this.parts) {
        q.age += dt; q.v.y -= q.g * dt;
        q.p.x += q.v.x * dt; q.p.y = Math.max(0, q.p.y + q.v.y * dt); q.p.z += q.v.z * dt;
      }
      this.parts = this.parts.filter((q) => q.age < q.life);
      for (const t of this.trail) t.age += dt;
      this.trail = this.trail.filter((t) => t.age < 0.2);
      if (ball) this.trail.push({ p: { ...ball }, age: 0 });
    }

    drawBall(p, spin, batted) {
      const { ctx, cam } = this;
      if (p.y < 8) { // 지면 그림자: 높이와 깊이를 읽는 단서
        const g = cam.project({ x: p.x + p.y * SUN.shadowX * 0.3, y: 0.01, z: p.z + p.y * SUN.shadowZ * 0.3 });
        const r = Math.max(2, BALL.drawR * g.s * (1 + p.y * 0.15));
        ctx.fillStyle = `rgba(38,14,62,${0.42 / (1 + p.y * 0.3)})`;
        ctx.beginPath(); ctx.ellipse(g.x, g.y, r * 1.2, r * 0.42, 0, 0, 7); ctx.fill();
      }
      // 공은 실제보다 크게 그려야 보이지만, 멀어질수록 작아져야 거리감이 산다.
      // 화면 1m당 픽셀(q.s)에 비례하는 최소 크기를 둬서 가까우면 크게, 100m 밖에서는 2~3px까지 줄어든다.
      const q = cam.project(p);
      const minR = batted ? BB.M.clamp(1.6 + q.s * 0.09, 2.2, 5.5) : 3.6;
      const r = Math.max(minR, BALL.drawR * q.s);
      // 잔상
      for (let i = 1; i < this.trail.length; i++) {
        const a = cam.project(this.trail[i - 1].p), b = cam.project(this.trail[i].p);
        const k = 1 - this.trail[i].age / 0.2;
        ctx.strokeStyle = `rgba(255,255,255,${k * (batted ? 0.6 : 0.3)})`;
        ctx.lineWidth = Math.max(batted ? r * 0.75 : 2, BALL.drawR * b.s * 1.5) * k; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(q.x, q.y, r + Math.max(1.2, r * 0.14), 0, 7); ctx.fill();
      const g = ctx.createRadialGradient(q.x - r * 0.35, q.y - r * 0.4, r * 0.1, q.x, q.y, r);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.65, '#f7f1ea'); g.addColorStop(1, '#b9aec6');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 7); ctx.fill();
      if (r > 5) { // 실밥 회전
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(spin);
        ctx.strokeStyle = '#d62839'; ctx.lineWidth = Math.max(1, r * 0.13);
        ctx.beginPath(); ctx.arc(-r * 1.05, 0, r * 0.85, -0.85, 0.85); ctx.stroke();
        ctx.beginPath(); ctx.arc(r * 1.05, 0, r * 0.85, Math.PI - 0.85, Math.PI + 0.85); ctx.stroke();
        ctx.restore();
      }
    }

    draw() {
      const { ctx, cam } = this;
      for (const q of this.parts) {
        const s = cam.project(q.p), r = Math.max(1.5, q.r * s.s * 0.5), k = 1 - q.age / q.life;
        ctx.globalAlpha = Math.min(1, k * 2); ctx.fillStyle = q.color;
        if (q.square) { ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(q.age * 9 + q.r * 20); ctx.fillRect(-r, -r * 0.6, r * 2, r * 1.2); ctx.restore(); }
        else { ctx.beginPath(); ctx.arc(s.x, s.y, r * (1.6 - k * 0.6), 0, 7); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
      for (const b of this.bursts) this._star(b);
      for (const l of this.labels) {
        const q = cam.project(l.p);
        ctx.globalAlpha = Math.min(1, (0.8 - l.age) * 4);
        ctx.font = `${l.size}px "Black Han Sans", "Noto Sans KR", sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        ctx.strokeStyle = INK; ctx.lineWidth = l.size * 0.28; ctx.strokeText(l.text, q.x, q.y);
        ctx.fillStyle = l.color; ctx.fillText(l.text, q.x, q.y);
      }
      ctx.globalAlpha = 1;
    }

    /** 만화식 별 모양 충돌 표시 */
    _star(b) {
      const { ctx } = this, q = this.cam.project(b.p), [c1, c2, size] = GRADE[b.grade];
      const t = b.age / 0.34, R = size * (0.5 + 0.7 * Math.sqrt(t)) * Math.min(1, (1 - t) * 2.5);
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(b.rot);
      const star = (r, n, inner) => { ctx.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (i * Math.PI) / n, k = i % 2 ? r * inner : r * (i % 4 ? 0.8 : 1); ctx.lineTo(Math.cos(a) * k, Math.sin(a) * k); } ctx.closePath(); };
      star(R, 9, 0.5); ctx.strokeStyle = INK; ctx.lineWidth = 8; ctx.lineJoin = 'round'; ctx.stroke(); ctx.fillStyle = c2; ctx.fill();
      star(R * 0.62, 9, 0.55); ctx.fillStyle = c1; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283 + 0.3; const r0 = size * (0.9 + t * 1.3), r1 = r0 + size * 0.5 * (1 - t); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); }
      ctx.stroke();
      ctx.restore();
    }
  }

  BB.EffectsRenderer = EffectsRenderer;
})(globalThis.BB = globalThis.BB || {});
