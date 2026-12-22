/** HudRenderer.js - 중계 화면풍 점수판, 카운트, 스트라이크존, 조준점. 값은 BaseballRules에서 읽기만 한다. */
(function (BB) {
  'use strict';

  const { ZONE } = BB.CONFIG;
  const INK = '#1d1330', CREAM = '#fff6e2', RED = '#d62839', GOLD = '#ffcf3f';
  const FONT = '"Black Han Sans", "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

  class HudRenderer {
    constructor(ctx, camera) { this.ctx = ctx; this.cam = camera; }

    _panel(x, y, w, h, fill, r = 10) {
      const { ctx } = this;
      ctx.fillStyle = 'rgba(29,19,48,.35)'; ctx.beginPath(); ctx.roundRect(x + 3, y + 5, w, h, r); ctx.fill();
      ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 3.5; ctx.stroke();
    }

    _text(t, x, y, size, color, align = 'left', max) {
      const { ctx } = this;
      ctx.font = `${size}px ${FONT}`;
      ctx.textAlign = align; ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(t, x, y, max);
    }

    draw(game) {
      this._scoreBug(game.rules, 24, 22);
      this._pitchInfo(game.pitch, 1280 - 24 - 224, 22, game);
      const { touch } = game.input, D = game.defense;
      if (!D && !touch && !game.batted && !game.outcome?.brawl) this.controls('스윙', '피하기');
      if (!D && !game.batted && !game.outcome && !game.notice && game.swings < 2) this.swingTip(game.time, touch, game.batting.bunting);
      if (game.batted && !game.outcome && !game.fielding.ballPos && game.batted.distance > 5) this._liveDistance(game.batted);
      if (game.outcome) this._banner(game.outcome, game.sm.time - (game.outcome.bannerAt || 0));
      else if (game.notice) this._banner(game.notice, game.sm.time);
      if (!D && game.batting.last?.timing && game.outcome) this._timingBar(game.batting.last);
    }

    _scoreBug(r, x, y) {
      const { ctx } = this;
      this._panel(x, y, 372, 112, CREAM);
      // 팀과 점수
      const row = (i, name, color, score, batting) => {
        const yy = y + 8 + i * 35;
        ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x + 8, yy, 176, 31, 5); ctx.fill();
        if (batting) { ctx.fillStyle = GOLD; ctx.beginPath(); ctx.moveTo(x + 17, yy + 9); ctx.lineTo(x + 26, yy + 15.5); ctx.lineTo(x + 17, yy + 22); ctx.fill(); }
        this._text(name, x + 34, yy + 17, 20, '#fff', 'left', 116);
        this._text(String(score), x + 168, yy + 17, 25, '#fff', 'center');
      };
      row(0, BB.TEAMS.away.name, BB.TEAMS.away.color, r.score.away, r.top);
      row(1, BB.TEAMS.home.name, BB.TEAMS.home.color, r.score.home, !r.top);
      this._text(`${r.inning}회${r.top ? '초' : '말'}${r.inning > r.regulation ? ' 연장' : ` / ${r.regulation}`}`, x + 16, y + 94, 20, INK);

      // 주자 상황
      const base = (cx, cy, on) => {
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = on ? GOLD : '#e2d3bd'; ctx.strokeStyle = INK; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.rect(-11, -11, 22, 22); ctx.fill(); ctx.stroke(); ctx.restore();
      };
      const bx = x + 228, by = y + 44;
      base(bx, by - 18, r.bases[1]); base(bx - 20, by + 4, r.bases[2]); base(bx + 20, by + 4, r.bases[0]);
      const on = r.bases.map((b, i) => (b ? `${i + 1}루` : '')).filter(Boolean).join(' ');
      this._text(on || '주자 없음', bx, y + 94, 16, INK, 'center');

      // 볼카운트
      const dots = (i, label, n, max, color) => {
        const yy = y + 24 + i * 32;
        this._text(label, x + 286, yy + 1, 21, INK, 'center');
        for (let k = 0; k < max; k++) {
          ctx.beginPath(); ctx.arc(x + 307 + k * 21, yy, 8, 0, 7);
          ctx.fillStyle = k < n ? color : '#e2d3bd'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.5; ctx.stroke();
        }
      };
      dots(0, 'B', r.balls, 3, '#35a853'); dots(1, 'S', r.strikes, 2, GOLD); dots(2, 'O', r.outs, 2, RED);
    }

    /** 구종은 공이 지나가거나 맞은 뒤에만 공개한다. */
    _pitchInfo(pitch, x, y, game) {
      // 수비할 때는 내가 던지는 공이므로 고른 구종과 던진 공을 바로 보여 준다.
      const D = game?.defense, picked = D && !pitch.current ? { name: BB.PITCH_TYPES[game.aceType].name, shownKmh: '?', courseName: '조준 중' } : null;
      const p = picked || (pitch.revealed || (D && pitch.path) ? pitch.current : null);
      if (D) {
        this._panel(x, y - 2, 224, 30, BB.TEAMS.home.color, 8);
        this._text(`투수 ${BB.CONFIG.ACE.name} · ${BB.CONFIG.ACE.number}번`, x + 112, y + 13, 17, '#fff', 'center', 204);
        y += 34;
      }
      this._panel(x, y, 224, 104, INK);
      const row = (i, label, value, color) => {
        this._text(label, x + 16, y + 23 + i * 29, 16, '#c9bfe0');
        this._text(value, x + 208, y + 24 + i * 29, 20, color, 'right', 150);
      };
      row(0, '구종', p ? p.name : '?', '#fff');
      row(1, '구속', p ? (p.shownKmh === '?' ? '?' : `${p.shownKmh ?? p.kmh} km/h`) : '?', GOLD);
      row(2, '코스', p ? p.courseName : '?', '#fff');
    }

    _liveDistance(b) {
      this._panel(640 - 80, 24, 160, 52, INK);
      this._text(`${Math.round(b.distance)}m`, 640, 52, 30, GOLD, 'center');
    }

    _banner(o, t) {
      if (t <= 0) return;
      const { ctx } = this, k = Math.min(1, t / 0.16);
      const pop = k < 1 ? 0.6 + k * 0.5 : 1 + Math.max(0, 0.1 - (t - 0.16));
      const color = { great: GOLD, good: '#fff', calm: CREAM, bad: '#ff8f86' }[o.tone];
      ctx.save();
      ctx.translate(640, 330); ctx.scale(pop, pop); ctx.rotate(-0.035);
      ctx.globalAlpha = k; ctx.lineJoin = 'round';
      const line = (text, y, size, c) => {
        ctx.font = `${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.strokeStyle = INK; ctx.lineWidth = size * 0.26; ctx.strokeText(text, 0, y);
        ctx.fillStyle = c; ctx.fillText(text, 0, y);
      };
      line(o.title, 0, o.homeRun ? 104 : 62, color);
      line(o.sub, o.homeRun ? 78 : 54, 27, '#fff');
      ctx.restore();
    }

    /** 스윙이 얼마나 빨랐는지/늦었는지 보여 줘 다음 공에 반영할 수 있게 한다. */
    _timingBar(r) {
      const { ctx } = this, x = 640, y = 672, w = 300;
      this._panel(x - w / 2 - 66, y - 22, w + 132, 44, INK);
      this._text('빠름', x - w / 2 - 34, y + 1, 18, '#c9bfe0', 'center');
      this._text('늦음', x + w / 2 + 34, y + 1, 18, '#c9bfe0', 'center');
      ctx.fillStyle = '#4a3f66'; ctx.fillRect(x - w / 2, y - 7, w, 14);
      ctx.fillStyle = '#35a853'; ctx.fillRect(x - w * 0.25, y - 7, w * 0.5, 14);
      ctx.fillStyle = GOLD; ctx.fillRect(x - w * 0.08, y - 7, w * 0.16, 14);
      const n = BB.M.clamp(Math.sign(r.dt) * r.tn, -1.9, 1.9) * w * 0.25;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(x + n - 4, y - 14, 8, 28, 4); ctx.fill(); ctx.stroke();
    }

    /**
     * 도착 지점 표시. 난이도가 높을수록 늦게 나타나 판단 시간이 줄어든다.
     * 노란 원은 공이 홈플레이트에 닿는 순간 과녁 크기가 되도록 줄어든다(쉬움은 항상, 그 밖에는 ringOn일 때).
     */
    hint(pitch, diff, ringOn = false) {
      const u = pitch.progress;
      if (u > 1 || u < diff.hintAt) return;
      const { ctx } = this, p = this.cam.project(pitch.path.to);
      const danger = pitch.current.course === 'body'; // 몸으로 오는 공은 붉은 경고
      if (danger) { ctx.fillStyle = 'rgba(214,40,57,.45)'; ctx.beginPath(); ctx.arc(p.x, p.y, 26, 0, 7); ctx.fill(); }
      ctx.strokeStyle = danger ? '#ff5a4d' : 'rgba(255,255,255,.9)'; ctx.lineWidth = danger ? 5 : 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, danger ? 26 : 11, 0, 7); ctx.stroke();
      if (diff.ring || ringOn) {
        ctx.strokeStyle = 'rgba(255,207,63,.9)';
        ctx.beginPath(); ctx.arc(p.x, p.y, 11 + (1 - u) * 62, 0, 7); ctx.stroke();
      }
    }

    /** 고의 사구 뒤의 대치: 위아래 띠, 어두운 화면, 두 사람 사이의 불꽃 */
    showdown(k, batter, pitcher, time) {
      const { ctx } = this;
      ctx.fillStyle = `rgba(60,0,30,${0.26 * k})`; ctx.fillRect(0, 0, 1280, 720);
      const a = this.cam.project(batter.sk.head), b = this.cam.project(pitcher.sk.head);
      const x0 = a.x + (b.x - a.x) * 0.36, y0 = a.y + (b.y - a.y) * 0.36, x1 = a.x + (b.x - a.x) * 0.84, y1 = a.y + (b.y - a.y) * 0.84;
      const jag = Math.floor(time * 18);
      for (const [c, w] of [[INK, 11], ['#ff5a36', 6], [GOLD, 2.5]]) {
        ctx.strokeStyle = c; ctx.lineWidth = w * k; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x0, y0);
        for (let i = 1; i < 9; i++) {
          const u = i / 9, n = (i % 2 ? 1 : -1) * (9 + 9 * Math.abs(Math.sin((jag + i) * 12.9898)));
          ctx.lineTo(x0 + (x1 - x0) * u - n * 0.4, y0 + (y1 - y0) * u + n);
        }
        ctx.lineTo(x1, y1); ctx.stroke();
      }
      ctx.fillStyle = INK;
      ctx.fillRect(0, 0, 1280, 74 * k); ctx.fillRect(0, 720 - 74 * k, 1280, 74 * k);
    }

    /** 공이 홈플레이트를 통과한 위치와 심판 판정. 존 밖이면 초록 '볼', 안이면 빨강 '스트라이크' */
    pitchMark(pitch, outcome) {
      const { ctx } = this, p = this.cam.project(pitch.path.to), ok = pitch.inZone;
      const color = ok ? RED : '#1f8f4a';
      ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, 7); ctx.fill(); ctx.stroke();

      const swung = outcome.kind === 'swinging';
      const text = ok ? (swung ? '존 안' : '스트라이크') : swung ? '존 밖' : '볼';
      ctx.font = `25px ${FONT}`;
      const w = ctx.measureText(text).width + 28, left = pitch.path.to.x < 0;
      const edge = this.cam.project({ x: left ? Math.min(-ZONE.halfW, pitch.path.to.x) : Math.max(ZONE.halfW, pitch.path.to.x), y: 0, z: 0 }).x;
      // 왼쪽은 타자가 가리므로 항상 존 오른쪽에 붙이고 선으로 잇는다.
      const right = Math.max(edge, this.cam.project({ x: ZONE.halfW, y: 0, z: 0 }).x) + 30;
      ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(p.x + 15, p.y); ctx.lineTo(right, p.y); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(p.x + 15, p.y); ctx.lineTo(right, p.y); ctx.stroke();
      this._panel(right, p.y - 21, w, 42, color, 8);
      this._text(text, right + w / 2, p.y + 1, 25, '#fff', 'center');
    }

    // ───────── 격투 ─────────

    drawFight(game) {
      const { fight } = game;
      if (!fight.player) return;
      if (fight.phase === 'talk') { this._dialogue(fight, game); this._curtain(fight.t); return; }
      if (game.eject) { // 퇴장 장면에는 체력바가 없다
        const e = game.eject, t = e.kickAt === null ? -1 : game.sm.time - e.kickAt - 0.9;
        if (t >= 0) this._banner({ title: '퇴장!', sub: '심판에게 걷어차여 타석에서 쫓겨났다', tone: 'bad', homeRun: true }, t);
        return;
      }
      this._hpBar(40, game.hero.name, fight.player, BB.TEAMS.home.color, false);
      this._hpBar(1240, game.foe.name, fight.enemy, game.foe.color, true);
      if (fight.active) {
        if (!game.input.touch) this.controls('공격', '회피');
        this._threat(game);
        this._aimFight(game);
        this._cooldown(470, '공격', 1 - fight.player.atkCd / 0.85, game.input.touch ? '탭' : '클릭');
        this._cooldown(650, '회피', 1 - fight.player.evadeCd / BB.Fight.TIMING.evadeCd, game.input.touch ? '버튼' : '우클릭');
      }
      if (fight.phase === 'intro') {
        if (fight.t < 1.25) this._banner({ title: game.protest ? '포수와 한판!' : '벤치클리어링!', sub: game.input.touch ? '상대의 머리, 상체, 복부를 눌러 공격 · 피하기 버튼으로 회피' : '상대의 머리, 상체, 복부를 클릭해 공격 · 오른쪽 클릭으로 회피', tone: 'great' }, fight.t);
        else this._banner({ title: '파이트!', sub: '', tone: 'bad', homeRun: true }, fight.t - 1.25);
        if (!fight.talk.length) this._curtain(fight.t);
      }
      if (fight.phase === 'ko' && fight.t > 0.15) this._banner({ title: 'K.O.', sub: '', tone: 'great', homeRun: true }, fight.t - 0.15);
    }

    /** 장면 전환 막 */
    _curtain(t) {
      const { ctx } = this, k = 1 - Math.min(1, t / 0.4);
      if (k <= 0) return;
      ctx.fillStyle = INK; ctx.fillRect(0, 0, 1280, 360 * k); ctx.fillRect(0, 720 - 360 * k, 1280, 360 * k);
    }

    /** 말싸움 대화창. 글자가 한 자씩 찍히고, 다 나오면 다음 표시가 깜박인다. */
    _dialogue(fight, game) {
      const { ctx } = this, { who, text } = fight.current, left = who === 'player';
      const foe = game.foe, team = left ? BB.TEAMS.home : foe, done = fight.typed === text.length;
      const loud = !done && /!{3,}$/.test(text) && !game.reducedMotion;
      const x = 120 + (loud ? Math.sin(game.time * 80) * 4 : 0), y = 462 + (loud ? Math.cos(game.time * 67) * 3 : 0), w = 1040, h = 160;
      this._panel(x, y, w, h, CREAM, 18);
      ctx.strokeStyle = team.color; ctx.lineWidth = 6; ctx.beginPath(); ctx.roundRect(x + 9, y + 9, w - 18, h - 18, 12); ctx.stroke();

      const name = left ? game.hero.name : foe.name;
      ctx.font = `26px ${FONT}`;
      const nw = ctx.measureText(name).width + 44, nx = left ? x + 34 : x + w - 34 - nw;
      this._panel(nx, y - 26, nw, 50, team.color, 10);
      this._text(name, nx + nw / 2, y, 26, '#fff', 'center');

      // 줄바꿈 위치는 전체 문장으로 미리 정해, 찍히는 도중에 글자가 다음 줄로 튀지 않게 한다.
      ctx.font = `42px ${FONT}`;
      const lines = [''];
      for (const word of text.split(/(?<= )/)) {
        for (const part of ctx.measureText(word).width > w - 110 ? [...word] : [word]) {
          if (ctx.measureText(lines.at(-1) + part).width > w - 110) lines.push('');
          lines[lines.length - 1] += part;
        }
      }
      let rest = fight.typed;
      lines.forEach((line, i) => {
        this._text(line.slice(0, Math.max(0, rest)), x + 52, y + (lines.length > 1 ? 56 : 82) + i * 50, 42, INK);
        rest -= line.length;
      });
      if (done) {
        const by = y + h - 34 + Math.sin(game.time * 7) * 4;
        ctx.fillStyle = team.color; ctx.beginPath(); ctx.moveTo(x + w - 58, by - 8); ctx.lineTo(x + w - 34, by - 8); ctx.lineTo(x + w - 46, by + 8); ctx.fill();
      }
      this._text(game.input.touch ? '화면을 누르면 다음' : '좌클릭 다음 · 우클릭 건너뛰기', 640, y + h + 20, 18, '#fff', 'center');
    }

    _hpBar(x, name, f, color, mirror) {
      const { ctx } = this, w = 470, left = mirror ? x - w : x, k = f.hp / 100;
      f.shown = f.shown === undefined || f.shown < k ? k : Math.max(k, f.shown - 0.006); // 깎인 만큼 천천히 따라 줄어든다
      this._panel(left, 26, w, 40, INK, 8);
      const bar = (v, c) => { const bw = (w - 12) * v; ctx.fillStyle = c; ctx.fillRect(mirror ? left + w - 6 - bw : left + 6, 32, bw, 28); };
      bar(1, '#4a3f66'); bar(f.shown, '#fff6e2'); bar(k, k < 0.3 ? '#ffb020' : color);
      const tx = mirror ? x : x, al = mirror ? 'right' : 'left';
      ctx.lineJoin = 'round'; ctx.font = `24px ${FONT}`; ctx.textAlign = al; ctx.textBaseline = 'middle';
      ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.strokeText(name, tx, 88); ctx.fillStyle = '#fff'; ctx.fillText(name, tx, 88);
      ctx.font = `22px ${FONT}`; ctx.textAlign = al; ctx.strokeText(`${Math.ceil(f.hp)}`, mirror ? left + w - 18 : left + 18, 47);
      this._text(`${Math.ceil(f.hp)}`, mirror ? left + w - 18 : left + 18, 47, 22, '#fff', al);
    }

    _cooldown(x, label, v, key) {
      const { ctx } = this, k = BB.M.clamp(v, 0, 1), w = 164, y = 648;
      this._panel(x, y, w, 46, INK, 8);
      ctx.fillStyle = k >= 1 ? '#35a853' : '#6d6290'; ctx.beginPath(); ctx.roundRect(x + 5, y + 5, (w - 10) * k, 36, 5); ctx.fill();
      this._text(`${label} ${key}`, x + w / 2, y + 24, 20, '#fff', 'center');
    }

    /** 투수의 공격 예고: 노리는 부위에 줄어드는 원. 원이 닫히기 직전에 피하면 된다. */
    _threat(game) {
      const { ctx } = this, th = game.fight.threat;
      if (!th) return;
      const c = this.cam.project(BB.Fight.regionCenter(game.fighters.player.sk, th.region)), hot = th.left < 0.45;
      ctx.lineWidth = 6; ctx.strokeStyle = hot ? '#ff3b30' : GOLD;
      ctx.beginPath(); ctx.arc(c.x, c.y, 34 + th.left * 70, 0, 7); ctx.stroke();
      ctx.fillStyle = hot ? 'rgba(255,59,48,.35)' : 'rgba(255,207,63,.2)';
      ctx.beginPath(); ctx.arc(c.x, c.y, 34, 0, 7); ctx.fill();
      const h = this.cam.project(game.fighters.enemy.sk.head);
      ctx.font = `64px ${FONT}`; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = 14; ctx.strokeText('!', h.x, h.y - 96);
      ctx.fillStyle = hot ? '#ff3b30' : GOLD; ctx.fillText('!', h.x, h.y - 96);
    }

    _aimFight(game) {
      const { ctx } = this, p = game.input.pointer, region = game.targetRegion;
      const color = region ? GOLD : '#fff';
      for (const [c, w] of [[INK, 8], [color, 4]]) {
        ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(p.x, p.y, region ? 20 : 15, 0, 7);
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; ctx.moveTo(p.x + Math.cos(a) * 14, p.y + Math.sin(a) * 14); ctx.lineTo(p.x + Math.cos(a) * 29, p.y + Math.sin(a) * 29); }
        ctx.stroke();
      }
      if (!region) return;
      this._panel(p.x + 34, p.y - 19, 64, 38, GOLD, 7);
      this._text(BB.Fight.REGIONS[region].name, p.x + 66, p.y + 1, 22, INK, 'center');
    }

    /** 마우스 그림. side: 강조할 버튼 */
    _mouse(x, y, side, k = 1) {
      const { ctx } = this;
      ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
      ctx.fillStyle = CREAM; ctx.beginPath(); ctx.roundRect(-11, -16, 22, 32, 11); ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = RED; ctx.fillRect(side === 'left' ? -11 : 0, -16, 11, 14); ctx.restore();
      ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.roundRect(-11, -16, 22, 32, 11); ctx.moveTo(-11, -2); ctx.lineTo(11, -2); ctx.moveTo(0, -16); ctx.lineTo(0, -2); ctx.stroke();
      ctx.restore();
    }

    /** 화면 왼쪽 아래의 상시 조작 안내 */
    controls(left, right) {
      const { ctx } = this, x = 168, y = 650;
      ctx.globalAlpha = 0.92;
      this._panel(x, y, 206, 46, INK, 8);
      this._mouse(x + 22, y + 23, 'left'); this._text(left, x + 40, y + 24, 19, '#fff');
      this._mouse(x + 112, y + 23, 'right'); this._text(right, x + 130, y + 24, 19, '#fff');
      ctx.globalAlpha = 1;
    }

    /** 재개 카운트다운. 0.6초마다 3, 2, 1 */
    resumeCount(left) {
      const { ctx } = this, n = Math.ceil(left / 0.6), k = (left / 0.6) % 1 || 1;
      ctx.fillStyle = 'rgba(29,19,48,.35)'; ctx.fillRect(0, 0, 1280, 720);
      ctx.font = `${130 + k * 50}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = 34; ctx.strokeText(n, 640, 330);
      ctx.fillStyle = GOLD; ctx.fillText(n, 640, 330);
    }

    /** 처음 두 번 스윙할 때까지만 나오는 말풍선 */
    swingTip(time, touch, bunting) {
      const { ctx } = this, x = 800, y = 430 + Math.sin(time * 4) * 4;
      this._panel(x, y, 236, 66, CREAM, 12);
      ctx.fillStyle = CREAM; ctx.strokeStyle = INK; ctx.lineWidth = 3.5; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(x + 2, y + 22); ctx.lineTo(x - 18, y + 33); ctx.lineTo(x + 2, y + 44); ctx.fill(); ctx.stroke();
      ctx.fillRect(x + 1.5, y + 20, 5, 26);
      const [a, b] = bunting ? ['번트 자세', touch ? '배트를 댈 곳을 누르세요' : '배트를 공 높이에 · 풀려면 B'] : touch ? ['터치 = 스윙', '공이 올 곳을 누르세요!'] : ['좌클릭 = 스윙', '공이 다 왔을 때 클릭!'];
      const mouse = !touch && !bunting, tx = x + (mouse ? 58 : 22);
      if (mouse) this._mouse(x + 32, y + 33, 'left', 1.25);
      this._text(a, tx, y + 24, 25, INK, 'left', 236 - (tx - x) - 12);
      this._text(b, tx, y + 48, 16, RED, 'left', 236 - (tx - x) - 12);
    }

    strikeZone() {
      const { ctx, cam } = this;
      const a = cam.project({ x: -ZONE.halfW, y: ZONE.top, z: 0 }), b = cam.project({ x: ZONE.halfW, y: ZONE.bottom, z: 0 });
      const w = b.x - a.x, h = b.y - a.y;
      ctx.fillStyle = 'rgba(255,255,255,.1)'; ctx.fillRect(a.x, a.y, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,.38)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const t of [1 / 3, 2 / 3]) {
        ctx.moveTo(a.x + w * t, a.y); ctx.lineTo(a.x + w * t, b.y);
        ctx.moveTo(a.x, a.y + h * t); ctx.lineTo(b.x, a.y + h * t);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(29,19,48,.45)'; ctx.lineWidth = 6; ctx.strokeRect(a.x, a.y, w, h);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(a.x, a.y, w, h);
    }

    /** 포수 미트. 공을 받기 직전부터 보이고, 받은 뒤에는 공이 미트 안에 들어 있다. */
    mitt(m, holding) {
      const { ctx } = this, p = this.cam.project(m), r = 0.15 * p.s;
      ctx.save(); ctx.globalAlpha = 0.35 + 0.65 * m.shown; ctx.translate(p.x, p.y); ctx.lineJoin = 'round';
      const shape = () => { // 엄지가 왼쪽에 붙은 둥근 포수 미트(투수 쪽을 향한 손바닥 면)
        ctx.beginPath(); ctx.ellipse(r * 0.08, 0, r, r * 0.92, 0, 0, 7);
        ctx.moveTo(-r * 0.62, r * 0.25); ctx.ellipse(-r * 0.86, r * 0.12, r * 0.34, r * 0.5, -0.5, 0, 7);
      };
      if (m.bean) { // 타자 몸을 겨냥: 고의 투구(위협구) 경고
        ctx.fillStyle = 'rgba(214,40,57,.35)'; ctx.beginPath(); ctx.arc(0, 0, r * 1.7, 0, 7); ctx.fill();
        ctx.strokeStyle = '#ff5a4d'; ctx.lineWidth = 4; ctx.stroke();
      }
      ctx.fillStyle = '#a85e28'; ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2.5, r * 0.12); shape(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#6b3717'; ctx.beginPath(); ctx.ellipse(r * 0.1, r * 0.06, r * 0.56, r * 0.5, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = '#ffcf9a'; ctx.lineWidth = Math.max(1.2, r * 0.05);
      ctx.beginPath(); for (const a of [-0.9, -0.3, 0.3, 0.9]) { ctx.moveTo(Math.cos(a + 1.57) * r * 0.95 + r * 0.08, -Math.sin(a + 1.57) * r * 0.87); ctx.lineTo(Math.cos(a + 1.57) * r * 0.72 + r * 0.08, -Math.sin(a + 1.57) * r * 0.66); } ctx.stroke();
      if (holding) {
        const br = 0.037 * 1.6 * p.s;
        ctx.fillStyle = '#fff'; ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(r * 0.1, r * 0.04, br, 0, 7); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
      if (m.aim) { // 조준 중에는 공이 지나갈 정확한 지점을 점으로 찍어 준다
        ctx.fillStyle = RED; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, 7); ctx.fill(); ctx.stroke();
      }
      if (m.bean) {
        ctx.save(); ctx.font = `24px ${FONT}`; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
        ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.strokeText('위협구!', p.x, p.y - r * 2.1);
        ctx.fillStyle = '#ff8f86'; ctx.fillText('위협구!', p.x, p.y - r * 2.1); ctx.restore();
      }
    }

    reticle(aim, pressed) {
      const { ctx } = this, p = this.cam.project(aim);
      const r = pressed ? 19 : 25;
      for (const [c, w] of [[INK, 7], [GOLD, 3.5]]) {
        ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7);
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2, cx = Math.cos(a), sy = Math.sin(a);
          ctx.moveTo(p.x + cx * (r - 7), p.y + sy * (r - 7)); ctx.lineTo(p.x + cx * (r + 9), p.y + sy * (r + 9));
        }
        ctx.stroke();
      }
      ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, 7); ctx.fill();
    }
  }

  BB.HudRenderer = HudRenderer;
})(globalThis.BB = globalThis.BB || {});
