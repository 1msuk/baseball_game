/**
 * ReviewRenderer.js - 비디오 판독 화면 위에 얹는 중계 그래픽.
 * 시작 전환(줄무늬 와이프), 판독 표시와 요청 팀, 리플레이 배속·타임코드, 정지 화면의 강조 원과 차이 수치,
 * 마지막 판정 발표 카드. 상태는 ReviewManager에서 읽기만 한다.
 */
(function (BB) {
  'use strict';

  const { VIEW } = BB.CONFIG;
  const W = VIEW.W, H = VIEW.H;
  const INK = '#1d1330', RED = '#d62839', GOLD = '#ffcf3f', FONT = '"Black Han Sans", "Malgun Gothic", sans-serif';
  const NAME = Object.freeze({ out: '아웃', safe: '세이프', fair: '페어', foul: '파울' });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const back = (u) => { u = clamp(u, 0, 1); const c = 2; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };

  class ReviewRenderer {
    constructor(ctx, camera) { this.ctx = ctx; this.cam = camera; }

    draw(game) {
      const R = game.review, a = R.active;
      if (!a) return;
      const { ctx } = this, ph = R.phase, c = a.c;
      ctx.save();
      // 중계 화면 느낌: 옅은 주사선과 가장자리 어둡게
      ctx.fillStyle = 'rgba(0,0,0,.06)';
      for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

      if (ph === 'freeze') this._highlight(c, a.clock);
      this._bug(a, game.time);
      this._lower(c, a);
      if (ph === 'replay' || ph === 'freeze') this._replayTag(R, ph, game.time);
      if (ph === 'intro') this._intro(a.clock, a.team);
      if (ph === 'verdict') this._verdict(a, R.verdictU);
      ctx.restore();
    }

    /** 왼쪽 위 판독 표시 */
    _bug(a, time) {
      const { ctx } = this;
      ctx.fillStyle = RED; this._round(24, 22, 236, 52, 10); ctx.fill();
      ctx.fillStyle = INK; this._round(24, 74, 236, 30, 8); ctx.fill();
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillStyle = '#fff'; ctx.font = `30px ${FONT}`; ctx.fillText('비디오 판독', 62, 49);
      if (Math.floor(time * 2) % 2) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(44, 49, 8, 0, 7); ctx.fill(); }
      ctx.font = `16px ${FONT}`; ctx.fillStyle = GOLD; ctx.fillText(`VIDEO REVIEW · ${a.team} 요청`, 38, 90);
    }

    /** 아래쪽 판독 대상과 원심 */
    _lower(c, a) {
      const { ctx } = this, what = c.kind === 'base' ? '1루 아웃 / 세이프' : '페어 / 파울', call = NAME[c.call];
      ctx.fillStyle = 'rgba(29,19,48,.88)'; this._round(W / 2 - 300, H - 92, 600, 58, 12); ctx.fill();
      ctx.fillStyle = RED; this._round(W / 2 - 300, H - 92, 150, 58, 12); ctx.fill();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff'; ctx.font = `22px ${FONT}`; ctx.fillText('판독 대상', W / 2 - 225, H - 63);
      ctx.textAlign = 'left'; ctx.font = `24px ${FONT}`;
      ctx.fillText(what, W / 2 - 130, H - 63);
      ctx.textAlign = 'right'; ctx.fillStyle = GOLD; ctx.fillText(`원심 ${call}`, W / 2 + 284, H - 63);
    }

    /** 오른쪽 위 리플레이 배속·타임코드 */
    _replayTag(R, ph, time) {
      const { ctx } = this, rate = R.rate, t = Math.max(0, R.playT || 0);
      ctx.fillStyle = 'rgba(29,19,48,.85)'; this._round(W - 254, 22, 230, 70, 10); ctx.fill();
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff'; ctx.font = `24px ${FONT}`;
      ctx.fillText(ph === 'freeze' ? '■ 정지 화면' : `▶ REPLAY ×${rate.toFixed(2)}`, W - 238, 44);
      const sec = Math.floor(t), cs = Math.floor((t - sec) * 100);
      ctx.font = `20px ${FONT}`; ctx.fillStyle = ph === 'freeze' && Math.floor(time * 4) % 2 ? GOLD : '#c9c3d6';
      ctx.fillText(`00:0${sec}.${String(cs).padStart(2, '0')}`, W - 238, 74);
    }

    /** 정지 화면: 결정적 지점을 원으로 감싸고 실제 차이를 적는다 */
    _highlight(c, clock) {
      const { ctx } = this, p = this.cam.project({ ...c.at, y: c.kind === 'base' ? 0.4 : 0.05 });
      const k = clamp((clock % 0.8) / 0.8, 0, 1), r = 64 + 12 * Math.sin(clock * 6);
      ctx.lineWidth = 6; ctx.strokeStyle = GOLD; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.stroke();
      ctx.lineWidth = 3; ctx.strokeStyle = `rgba(255,207,63,${1 - k})`; ctx.beginPath(); ctx.arc(p.x, p.y, r + 30 * k, 0, 7); ctx.stroke();
      const m = c.margin;
      const text = c.kind === 'base'
        ? (m > 0 ? `공이 ${m.toFixed(2)}초 먼저 도착` : `발이 ${(-m).toFixed(2)}초 먼저 도착`)
        : (m > 0 ? `라인 안쪽 ${Math.max(1, Math.round(m * 100))}cm` : `라인 바깥 ${Math.max(1, Math.round(-m * 100))}cm`);
      const y = Math.max(140, p.y - r - 44);
      ctx.font = `30px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const w = ctx.measureText(text).width + 40;
      ctx.fillStyle = INK; this._round(p.x - w / 2, y - 26, w, 52, 26); ctx.fill();
      ctx.fillStyle = GOLD; ctx.fillText(text, p.x, y + 1);
    }

    /** 시작 전환: 빨강·남색 줄무늬가 화면을 쓸고 지나가며 'VIDEO REVIEW' */
    _intro(clock, team) {
      const { ctx } = this, u = clock / 0.9, cover = u < 0.5 ? u / 0.5 : 1 - (u - 0.5) / 0.5;
      ctx.save();
      ctx.translate(W / 2, H / 2); ctx.rotate(-0.35);
      for (let i = -9; i <= 9; i++) {
        const w = 120 * cover, x = i * 120 - w / 2;
        ctx.fillStyle = i % 2 ? RED : INK; ctx.fillRect(x, -H, w, H * 2);
      }
      ctx.restore();
      if (cover > 0.55) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `96px ${FONT}`; ctx.lineJoin = 'round'; ctx.lineWidth = 16; ctx.strokeStyle = INK;
        ctx.strokeText('VIDEO REVIEW', W / 2, H / 2 - 30); ctx.fillStyle = '#fff'; ctx.fillText('VIDEO REVIEW', W / 2, H / 2 - 30);
        ctx.font = `40px ${FONT}`; ctx.lineWidth = 10; ctx.strokeText(`${team} 비디오 판독 요청`, W / 2, H / 2 + 50);
        ctx.fillStyle = GOLD; ctx.fillText(`${team} 비디오 판독 요청`, W / 2, H / 2 + 50);
      }
    }

    /** 판정 발표 카드 */
    _verdict(a, u) {
      const { ctx } = this, c = a.c, flip = a.overturn;
      ctx.fillStyle = `rgba(10,5,20,${0.55 * clamp(u * 4, 0, 1)})`; ctx.fillRect(0, 0, W, H);
      const s = back(u / 0.2);
      ctx.save(); ctx.translate(W / 2, H / 2 - 40); ctx.rotate(-0.04); ctx.scale(s, s);
      ctx.fillStyle = flip ? GOLD : '#f4f0ea'; this._round(-330, -110, 660, 220, 26); ctx.fill();
      ctx.lineWidth = 8; ctx.strokeStyle = INK; ctx.stroke();
      ctx.fillStyle = flip ? RED : INK; this._round(-330, -110, 660, 60, { tl: 26, tr: 26, br: 0, bl: 0 }); ctx.fill();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff'; ctx.font = `30px ${FONT}`; ctx.fillText('판독 결과', 0, -80);
      ctx.fillStyle = INK; ctx.font = `84px ${FONT}`; ctx.fillText(flip ? '판정 번복!' : '원심 유지', 0, 4);
      ctx.font = `36px ${FONT}`; ctx.fillStyle = flip ? RED : '#5c6a85';
      ctx.fillText(flip ? `${NAME[c.call]} → ${NAME[c.truth]}` : `${NAME[c.call]} 그대로`, 0, 76);
      ctx.restore();
    }

    _round(x, y, w, h, r) {
      const { ctx } = this, q = typeof r === 'number' ? { tl: r, tr: r, br: r, bl: r } : r;
      ctx.beginPath();
      ctx.moveTo(x + q.tl, y); ctx.lineTo(x + w - q.tr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + q.tr);
      ctx.lineTo(x + w, y + h - q.br); ctx.quadraticCurveTo(x + w, y + h, x + w - q.br, y + h);
      ctx.lineTo(x + q.bl, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - q.bl);
      ctx.lineTo(x, y + q.tl); ctx.quadraticCurveTo(x, y, x + q.tl, y); ctx.closePath();
    }
  }

  BB.ReviewRenderer = ReviewRenderer;
})(globalThis.BB = globalThis.BB || {});
