/**
 * CutinRenderer.js - 홈런 컷인. 몇 초 동안 화면 전체를 애니메이션 한 장면처럼 바꾼다.
 * 집중선·망점(스크린톤)·사선 프레임·큰 효과 글자 위에 홈런 타자를 클로즈업으로 그린다.
 * 타자는 경기 카메라와 별개인 전용 카메라와 전용 액터로 그려 경기 장면에 영향을 주지 않는다.
 */
(function (BB) {
  'use strict';

  const { VIEW } = BB.CONFIG;
  const INK = '#1d1330';
  const easeOut = (u) => 1 - (1 - u) ** 3;
  const back = (u) => { const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; }; // 살짝 튀어나왔다 돌아오는 팝

  class CutinRenderer {
    constructor(ctx) {
      this.ctx = ctx;
      this.cam = new BB.Camera({ x: 0, y: 1.3, z: -3.3, focal: 800, horizon: 400 }, VIEW);
      this.chars = new BB.CharacterRenderer(ctx, this.cam);
      this.actor = new BB.Actor({ id: 'cutin', role: 'batter', clip: 'hrPose', root: { x: -0.8, y: 0, z: 0, yaw: Math.PI, scale: 1 }, look: null });
      this._last = null;
    }

    /**
     * @param {{t:number, delay:number, dur:number, look:object, team:object, number:string, dist:number, allowed:boolean}} c 컷인 상태
     * @param {boolean} calm 움직임 줄이기 설정이면 번쩍임과 흔들림을 뺀다
     */
    draw(c, calm = false) {
      const u = (c.t - c.delay) / c.dur;
      if (u < 0 || u > 1) return;
      const { ctx } = this, W = VIEW.W, H = VIEW.H;
      if (this._last !== c) { this._last = c; this.actor.look = c.look; this.actor.play('hrPose'); this.actor.update(0); }
      this.actor.update(1 / 60);
      const inU = easeOut(Math.min(1, u / 0.12)), outU = u > 0.88 ? (u - 0.88) / 0.12 : 0;
      ctx.save();
      // 들어올 때 오른쪽에서 사선으로 밀고 들어오고, 나갈 때 왼쪽으로 빠진다.
      const slide = (1 - inU) * W * 1.2 - outU * W * 1.3;
      ctx.beginPath();
      ctx.moveTo(slide + 90, 0); ctx.lineTo(slide + W + 400, 0); ctx.lineTo(slide + W + 310, H); ctx.lineTo(slide - 0, H); ctx.closePath();
      ctx.clip();
      this._background(c, u, calm);
      this._hero(c, u);
      this._title(c, u);
      this._frame();
      ctx.restore();
      if (!calm && u < 0.06) { ctx.fillStyle = `rgba(255,255,255,${1 - u / 0.06})`; ctx.fillRect(0, 0, W, H); } // 임팩트 섬광
    }

    /** 팀 색 배경 + 회전하는 집중선 + 구석의 망점 */
    _background(c, u, calm) {
      const { ctx } = this, W = VIEW.W, H = VIEW.H, cx = W * 0.42, cy = H * 0.48;
      const g = ctx.createRadialGradient(cx, cy, 40, cx, cy, 900);
      g.addColorStop(0, '#fff6d8'); g.addColorStop(0.35, c.team.color); g.addColorStop(1, INK);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const rnd = BB.M.seeded(calm ? 3 : 3 + Math.floor(u * 40)), spin = calm ? 0 : u * 0.5;
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (let i = 0; i < 64; i++) { // 집중선
        const a = (i / 64) * Math.PI * 2 + spin + rnd() * 0.05, a2 = a + 0.012 + rnd() * 0.02, r0 = 150 + rnd() * 120;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * 1600, cy + Math.sin(a) * 1600);
        ctx.lineTo(cx + Math.cos(a2) * 1600, cy + Math.sin(a2) * 1600);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(29,19,48,.35)';
      for (let y = 0; y < H; y += 18) for (let x = 0; x < W; x += 18) { // 망점: 가장자리로 갈수록 커진다
        const d = Math.hypot(x - cx, y - cy) / 900, r = Math.max(0, (d - 0.45) * 9);
        if (r > 0.3) { ctx.beginPath(); ctx.arc(x + (y % 36 ? 9 : 0), y, Math.min(r, 8), 0, 7); ctx.fill(); }
      }
    }

    /** 홈런 타자 클로즈업. 짙은 그림자를 한 번 깔고 그 위에 그려 셀 애니메이션처럼 보이게 한다. */
    _hero(c, u) {
      const { ctx } = this;
      this.cam.focal = 800 + easeOut(Math.min(1, u * 1.3)) * 110; // 천천히 다가가는 줌
      ctx.save();
      ctx.filter = 'drop-shadow(10px 10px 0 rgba(29,19,48,.85)) contrast(1.15) saturate(1.25)';
      this.chars.draw(this.actor);
      ctx.restore();
    }

    /** "홈런!!" 효과 글자와 부제 */
    _title(c, u) {
      const { ctx } = this, k = back(Math.min(1, Math.max(0, (u - 0.06) / 0.16)));
      if (k <= 0) return;
      ctx.save();
      ctx.translate(960, 250); ctx.rotate(-0.12); ctx.transform(1, 0, -0.18, 1, 0, 0); ctx.scale(k, k);
      ctx.font = '150px "Black Han Sans", "Arial Black", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      const word = c.allowed ? '홈런 허용!!' : '홈런!!';
      const size = c.allowed ? 112 : 150;
      ctx.font = `${size}px "Black Han Sans", "Arial Black", sans-serif`;
      ctx.strokeStyle = INK; ctx.lineWidth = 34; ctx.strokeText(word, 8, 10);
      ctx.strokeStyle = '#d62839'; ctx.lineWidth = 22; ctx.strokeText(word, 0, 0);
      ctx.strokeStyle = INK; ctx.lineWidth = 9; ctx.strokeText(word, 0, 0);
      const fill = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
      fill.addColorStop(0, '#fffbe6'); fill.addColorStop(0.55, '#ffcf3f'); fill.addColorStop(1, '#ff8b3d');
      ctx.fillStyle = fill; ctx.fillText(word, 0, 0);
      ctx.restore();
      const s = Math.min(1, Math.max(0, (u - 0.2) / 0.12));
      if (s <= 0) return;
      ctx.save();
      ctx.globalAlpha = s; ctx.translate(960, 400); ctx.rotate(-0.12);
      ctx.font = '40px "Black Han Sans", "Arial Black", sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      const sub = `${c.team.name} ${c.number}번 · 비거리 ${c.dist}m`;
      ctx.strokeStyle = INK; ctx.lineWidth = 10; ctx.strokeText(sub, 0, 0);
      ctx.fillStyle = '#fff'; ctx.fillText(sub, 0, 0);
      ctx.restore();
    }

    /** 위아래 사선 띠: 애니메이션 컷 프레임 */
    _frame() {
      const { ctx } = this, W = VIEW.W, H = VIEW.H;
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 40); ctx.lineTo(0, 82); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W, H); ctx.lineTo(W, H - 82); ctx.lineTo(0, H - 40); ctx.fill();
    }
  }

  BB.CutinRenderer = CutinRenderer;
})(globalThis.BB = globalThis.BB || {});
