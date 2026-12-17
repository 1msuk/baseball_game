/** statsView.js - 기록 화면. 숫자는 모두 StatsManager에서 받고 textContent/SVG 속성으로만 넣는다. */
(function (BB) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const { clamp } = BB.M;

  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  /** 맞힘은 채운 원, 헛스윙은 빈 원. 색을 구분하지 못해도 읽을 수 있다. */
  const dot = (x, y, hit) => el('circle', hit
    ? { cx: x, cy: y, r: 4.5, fill: '#1f5fc4', 'fill-opacity': 0.75 }
    : { cx: x, cy: y, r: 4, fill: 'none', stroke: '#c4233a', 'stroke-width': 2 });

  function drawAim(svg, s, aimR) {
    const R = 45, k = 100 / R; // 화면 밖으로 크게 빗나간 점은 테두리에 붙인다
    svg.replaceChildren(
      el('rect', { x: -100, y: -100, width: 200, height: 200, fill: '#fff', rx: 8 }),
      el('circle', { cx: 0, cy: 0, r: aimR * 100 * k, fill: '#dcecd9', stroke: '#35a853', 'stroke-width': 2 }),
      el('path', { d: 'M-100 0H100M0 -100V100', stroke: '#cfc5b4', 'stroke-width': 1 }),
      el('circle', { cx: 0, cy: 0, r: 8, fill: '#fff', stroke: '#1d1330', 'stroke-width': 2 }),
      ...s.timed.slice(-60).map((p) => dot(clamp(p.dx * k, -95, 95), clamp(-p.dy * k, -95, 95), p.contact)),
    );
  }

  function drawTiming(svg, s, win) {
    const k = 190 / 200; // ±200ms
    svg.replaceChildren(
      el('rect', { x: -200, y: -26, width: 400, height: 52, fill: '#fff', rx: 8 }),
      el('rect', { x: -win * 1000 * k, y: -26, width: win * 2000 * k, height: 52, fill: '#dcecd9' }),
      el('path', { d: 'M0 -26V26', stroke: '#1d1330', 'stroke-width': 2 }),
      ...s.timed.slice(-60).map((p, i) => dot(clamp(p.ms * k, -193, 193), ((i * 7) % 5) * 8 - 16, p.contact)),
    );
  }

  function render(game, key) {
    const { stats } = game, s = stats.summary(key), d = BB.CONFIG.DIFFICULTY[key];
    const pct = (v) => (v === null ? '-' : `${Math.round(v * 100)}%`);
    $('logNums').textContent = `투구 ${s.pitches} · 스윙 ${s.swings} · 맞힘 ${pct(s.contact)} · 볼에 스윙 ${pct(s.chase)} · 격투 ${stats.fights.win}승 ${stats.fights.lose}패`;
    $('logAdvice').replaceChildren(...stats.advice(s).map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    drawAim($('logAim'), s, d.aimR);
    drawTiming($('logTiming'), s, d.window);
    $('logTypes').replaceChildren(...s.types.map((t) => {
      const tr = document.createElement('tr');
      for (const v of [t.name, `${t.swings}번`, pct(t.contact)]) tr.append(Object.assign(document.createElement('td'), { textContent: v }));
      return tr;
    }));
  }

  BB.StatsView = {
    init(game) {
      const pick = () => document.querySelector('input[name=logdiff]:checked').value;
      const close = () => { $('log').hidden = true; $('logText').hidden = true; };
      const open = () => {
        document.querySelector(`input[name=logdiff][value=${game.diffKey}]`).checked = true;
        $('logCopy').textContent = '기록 복사';
        render(game, game.diffKey);
        $('log').hidden = false;
        $('logClose').focus({ preventScroll: true });
        $('log').scrollTop = 0;
      };
      document.querySelectorAll('[data-log]').forEach((b) => b.addEventListener('click', open));
      document.querySelectorAll('input[name=logdiff]').forEach((r) => r.addEventListener('change', () => render(game, pick())));
      $('logClose').addEventListener('click', close);
      $('logClear').addEventListener('click', () => { // 실수로 지우지 않도록 두 번 눌러야 한다
        const b = $('logClear');
        if (b.dataset.sure) { game.stats.clear(); render(game, pick()); }
        b.dataset.sure = b.dataset.sure ? '' : '1';
        b.textContent = b.dataset.sure ? '한 번 더 누르면 삭제' : '기록 지우기';
      });
      $('logCopy').addEventListener('click', async () => {
        const text = game.stats.report();
        try {
          await navigator.clipboard.writeText(text);
          $('logCopy').textContent = '복사했습니다';
        } catch { // 클립보드가 막힌 환경에서는 직접 복사할 수 있게 글을 보여 준다
          const t = $('logText');
          t.value = text; t.hidden = false; t.focus(); t.select();
        }
      });
      // 기록 화면의 Esc는 이 화면만 닫고 게임에는 전달하지 않는다.
      document.addEventListener('keydown', (e) => {
        if ($('log').hidden) return;
        e.stopPropagation();
        if (e.code === 'Escape') close();
      }, true);
    },
  };
})(globalThis.BB = globalThis.BB || {});
