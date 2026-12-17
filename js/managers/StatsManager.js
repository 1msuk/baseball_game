/**
 * StatsManager.js - 타격 기록과 난이도 제안.
 * 시뮬레이션으로 맞춘 난이도를 실제 플레이 기록으로 다시 조정하기 위한 자료를 모은다.
 * 기록은 이 브라우저에만 저장되고 외부로 보내지 않는다. 개인정보는 담지 않는다.
 */
(function (BB) {
  'use strict';

  const KEY = 'baseball-brawl:log:v1', LIMIT = 300, MIN_SWINGS = 15;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const num = (v) => typeof v === 'number' && Number.isFinite(v);

  class StatsManager {
    constructor(store = null) {
      this.store = store;
      this.pitches = [];
      this.fights = { win: 0, lose: 0 };
      this._load();
    }

    _load() {
      try {
        const d = JSON.parse(this.store?.getItem(KEY) || 'null');
        if (!d || !Array.isArray(d.pitches)) return;
        // 저장소 내용은 손상됐을 수 있으므로 형식이 맞는 것만 받아들인다.
        this.pitches = d.pitches.filter((p) => p && BB.PITCH_TYPES[p.type] && BB.CONFIG.DIFFICULTY[p.diff]).slice(-LIMIT);
        if (num(d.fights?.win) && num(d.fights?.lose)) this.fights = { win: d.fights.win, lose: d.fights.lose };
      } catch { /* 손상된 기록은 버리고 새로 시작 */ }
    }

    _save() {
      try { this.store?.setItem(KEY, JSON.stringify({ pitches: this.pitches, fights: this.fights })); } catch { /* 저장 실패는 무시 */ }
    }

    /** @param {{diff,type,inZone,swung,contact,judge}} p judge는 BattingManager.judge의 결과(없을 수 있음) */
    addPitch({ diff, type, inZone, swung, contact = false, judge = null }) {
      const r = { diff, type, inZone, swung, contact };
      if (judge && num(judge.dt)) {
        r.ms = Math.round(judge.dt * 1000);
        r.dx = Math.round(judge.dx * 100); // cm, +는 공보다 오른쪽을 조준
        r.dy = Math.round(judge.dy * 100); // cm, +는 공보다 위를 조준
      }
      this.pitches.push(r);
      if (this.pitches.length > LIMIT) this.pitches.shift();
      this._save();
    }

    addFight(win) { this.fights[win ? 'win' : 'lose']++; this._save(); }

    clear() { this.pitches = []; this.fights = { win: 0, lose: 0 }; this._save(); }

    /** 한 난이도의 요약. 기록이 없으면 비율은 null */
    summary(diff) {
      const all = this.pitches.filter((p) => p.diff === diff), swings = all.filter((p) => p.swung);
      const timed = swings.filter((p) => num(p.ms)), out = all.filter((p) => !p.inZone);
      const rate = (a, f) => (a.length ? a.filter(f).length / a.length : null);
      return {
        diff, pitches: all.length, swings: swings.length, timed,
        contact: rate(swings, (p) => p.contact),
        chase: rate(out, (p) => p.swung),
        ms: mean(timed.map((p) => p.ms)), absMs: mean(timed.map((p) => Math.abs(p.ms))),
        dx: mean(timed.map((p) => p.dx)), dy: mean(timed.map((p) => p.dy)), absCm: mean(timed.map((p) => Math.hypot(p.dx, p.dy))),
        types: Object.entries(BB.PITCH_TYPES).map(([key, t]) => {
          const s = swings.filter((p) => p.type === key);
          return { name: t.name, swings: s.length, contact: rate(s, (p) => p.contact) };
        }),
      };
    }

    /** 요약에서 바로 실천할 수 있는 조언을 만든다. 표본이 적으면 판단을 미룬다. */
    advice(s) {
      const label = (k) => BB.CONFIG.DIFFICULTY[k].label;
      if (s.swings < MIN_SWINGS) return [`스윙 ${MIN_SWINGS - s.swings}번이 더 쌓이면 난이도를 제안합니다.`];
      const out = [], keys = Object.keys(BB.CONFIG.DIFFICULTY), i = keys.indexOf(s.diff);
      if (s.contact > 0.8) out.push(i < keys.length - 1 ? `잘 맞히고 있습니다. ${label(keys[i + 1])}에 도전해 보세요.` : '가장 어려운 난이도도 충분히 맞히고 있습니다.');
      else if (s.contact < 0.35) out.push(i > 0 ? `지금은 어려운 편입니다. ${label(keys[i - 1])}으로 낮춰 보세요.` : '가장 쉬운 난이도도 어렵다면 판정 폭을 넓혀야 할 수 있습니다.');
      else out.push(`${label(s.diff)} 난이도가 잘 맞습니다.`);
      if (Math.abs(s.ms) > 15) out.push(`평균 ${Math.abs(Math.round(s.ms))}ms ${s.ms > 0 ? '늦습니다. 조금 일찍' : '빠릅니다. 조금 늦게'} 클릭해 보세요.`);
      if (Math.abs(s.dy) > 3) out.push(`공보다 평균 ${Math.abs(Math.round(s.dy))}cm ${s.dy > 0 ? '위를' : '아래를'} 조준합니다.`);
      if (Math.abs(s.dx) > 3) out.push(`공보다 평균 ${Math.abs(Math.round(s.dx))}cm ${s.dx > 0 ? '오른쪽을' : '왼쪽을'} 조준합니다.`);
      if (s.chase > 0.4) out.push(`존을 벗어난 공의 ${Math.round(s.chase * 100)}%에 스윙했습니다. 조금 더 골라 보세요.`);
      return out;
    }

    /** 난이도 조정에 쓸 수 있도록 복사하는 글 */
    report() {
      const pct = (v) => (v === null ? '-' : `${Math.round(v * 100)}%`);
      const lines = ['BASEBALL BRAWL 타격 기록'];
      for (const [k, d] of Object.entries(BB.CONFIG.DIFFICULTY)) {
        const s = this.summary(k);
        if (!s.pitches) continue;
        lines.push(`[${d.label}] 투구 ${s.pitches}, 스윙 ${s.swings}, 맞힘 ${pct(s.contact)}, 볼에 스윙 ${pct(s.chase)}`);
        lines.push(`  타이밍 평균 ${Math.round(s.ms)}ms (오차 ${Math.round(s.absMs)}ms), 조준 오차 ${s.absCm.toFixed(1)}cm (좌우 ${s.dx.toFixed(1)}, 상하 ${s.dy.toFixed(1)})`);
        lines.push(`  ${s.types.filter((t) => t.swings).map((t) => `${t.name} ${pct(t.contact)}/${t.swings}`).join(', ')}`);
      }
      lines.push(`격투 ${this.fights.win}승 ${this.fights.lose}패`);
      return lines.join('\n');
    }
  }

  BB.StatsManager = StatsManager;
})(globalThis.BB = globalThis.BB || {});
