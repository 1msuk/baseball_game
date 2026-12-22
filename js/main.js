/** main.js - 진입점. DOM과 GameManager를 연결한다. */
(function (BB) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const ui = {
    onState(state) {
      document.body.dataset.state = state; // 장면별 버튼 배치에 사용
      $('title').hidden = state !== BB.State.TITLE;
      const over = state === BB.State.GAME_OVER;
      $('controls').hidden = over || state === BB.State.TITLE;
      $('over').hidden = !over;
      $('fightEnd').hidden = true;
      $('pause').hidden = true;
    },
    onPause(on, info) {
      $('pause').hidden = !on;
      if (!on) return;
      const { rules, diffKey } = info;
      $('pauseScore').textContent = `${rules.inning}회${rules.top ? '초' : '말'} · ${BB.TEAMS.home.name} ${rules.score.home} : ${rules.score.away} ${BB.TEAMS.away.name} · 난이도 ${BB.CONFIG.DIFFICULTY[diffKey].label}`;
      document.querySelector(`input[name=redo][value=${diffKey}]`).checked = true;
      $('btnResume').focus();
    },
    onEject(on) { document.body.toggleAttribute('data-eject', on); }, // 퇴장 장면에는 격투 버튼이 없다
    onProtest(on, left = 0) {
      $('protestBox').hidden = !on;
      if (on) $('protestLeft').textContent = `${left}초 안에 항의할 수 있습니다`;
    },
    /** @param {boolean} on 구종 버튼을 보일지, @param {boolean} defense 수비 중인지(타격 버튼 숨김) */
    onDefense(on, type, defense) {
      $('pitchPick').hidden = !on;
      document.body.toggleAttribute('data-defense', defense);
      document.querySelectorAll('#pitchPick [data-pitch]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pitch === type)));
    },
    onBunt(on) { $('btnBunt').setAttribute('aria-pressed', String(on)); },
    onMute(muted) {
      $('btnMute').textContent = muted ? '소리 꺼짐' : '소리 켜짐';
      $('btnMute').setAttribute('aria-pressed', String(muted));
    },
    onFightEnd(r) {
      if (!r) { $('fightEnd').hidden = true; return; } // 항의 격투에서 진 뒤 퇴장 장면으로 넘어갈 때
      const { win, landed, thrown, evaded, protest, defense } = r;
      $('fightTitle').textContent = win ? '격투 승리!' : '격투 패배';
      $('fightInfo').textContent = `적중 ${landed}/${thrown} · 회피 성공 ${evaded}`;
      $('fightReward').textContent = defense ? '맞은 타자가 1루로 나간 상황에서 수비를 이어 갑니다.'
        : protest ? (win ? '항의가 받아들여져 1루로 나갑니다.' : '심판이 다가옵니다…')
        : win ? '보상: 다음 6구 동안 타격 판정이 넓어지고 구속이 떨어집니다.' : '불이익 없이 1루 출루 상황에서 경기를 이어 갑니다.';
      $('btnReturn').textContent = protest && !win ? '계속' : '경기로 돌아가기';
      $('fightEnd').hidden = false;
      $('controls').hidden = true;
    },
    onGameOver({ score, result, stats }) {
      $('overTitle').textContent = { win: '승리!', lose: '패배', draw: '무승부' }[result];
      $('overScore').textContent = `${BB.TEAMS.home.name} ${score.home} : ${score.away} ${BB.TEAMS.away.name}`;
      $('overStats').textContent = `안타 ${stats.hits} · 홈런 ${stats.homeRuns} · 볼넷 ${stats.walks} · 사구 ${stats.hitByPitch} · 삼진 ${stats.strikeouts} · 상대 실책 ${stats.errors}`;
    },
  };

  try {
    const game = new BB.GameManager($('game'), ui);
    const bind = (id, type) => $(id).addEventListener('click', (e) => {
      game.input.inject(type);
      e.currentTarget.blur(); // 이후 Space 입력이 버튼을 다시 누르지 않게 한다
    });
    bind('btnStart', 'start');
    bind('btnPause', 'pause');
    // 타이밍이 중요한 버튼은 손을 뗄 때가 아니라 누르는 순간 반응한다. 키보드로 누른 경우(detail 0)만 click을 쓴다.
    const press = (id, type) => {
      $(id).addEventListener('pointerdown', (e) => { if (e.button === 0) game.input.inject(type); });
      $(id).addEventListener('click', (e) => { if (e.detail === 0) game.input.inject(type); e.currentTarget.blur(); });
    };
    press('btnBunt', 'bunt');
    press('btnDodge', 'secondary');
    bind('btnProtest', 'protest');
    bind('btnAccept', 'accept');
    // 터치 기기에서는 큰 버튼 배치로 바꾼다. 마우스를 쓰면 원래 배치로 돌아온다.
    const root = document.documentElement;
    /**
     * 화면 배치. 터치 기기를 세로로 들면 게임 전체를 90도 눕혀 항상 가로로 플레이하게 한다.
     * 기기의 회전 잠금이나 브라우저 종류와 무관하게 동작하고, 실제로 가로로 돌리면 원래대로 돌아온다.
     */
    const layout = () => {
      const w = window.innerWidth, h = window.innerHeight, rot = game.input.touch && h > w;
      const W = rot ? h : w, H = rot ? w : h;
      root.style.setProperty('--c', `${Math.min(W / 100, (H * 16) / 900)}px`);
      root.style.setProperty('--W', `${W}px`);
      root.style.setProperty('--H', `${H}px`);
      root.classList.toggle('rot', rot);
      root.classList.toggle('compact', H <= 500);
      root.classList.toggle('narrow', !game.input.touch && W <= 760);
      game.input.rotated = rot;
    };
    const setTouch = (on) => { game.input.touch = on; root.classList.toggle('touch', on); layout(); };
    window.addEventListener('resize', layout);
    setTouch(window.matchMedia('(pointer: coarse)').matches);
    window.addEventListener('pointerdown', (e) => setTouch(e.pointerType === 'touch'), true);
    bind('btnAgain', 'start');
    bind('btnHome', 'title');
    bind('btnReturn', 'start');
    bind('btnMute', 'mute');

    const pick = (name) => document.querySelector(`input[name=${name}]:checked`).value;
    const setTitleDiff = (key) => { document.querySelector(`input[name=diff][value=${key}]`).checked = true; };
    const on = (id, fn) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); fn(); });
    on('btnResume', () => game.resume());
    on('btnRestart', () => { const key = pick('redo'); setTitleDiff(key); game.restart(key); });
    on('btnToTitle', () => game.toTitle());
    const quit = () => {
      game.quit();
      $('bye').hidden = false;
      $('btnReopen').focus();
      window.close(); // 스크립트가 연 창에서만 닫힌다. 일반 탭이면 종료 화면이 남는다
    };
    on('btnQuit', quit);
    on('btnOverQuit', quit);
    on('btnReopen', () => { $('bye').hidden = true; game.reopen(); });
    // 다른 탭이나 창으로 가면 경기가 저절로 멈춘다.
    window.addEventListener('blur', () => game.pause());
    ui.onMute(game.audio.muted);
    // 브라우저 자동재생 정책: 사용자 입력 안에서만 오디오를 켤 수 있다.
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => game.audio.unlock(), { passive: true });
    document.addEventListener('click', (e) => { if (e.target.closest('button, label')) game.audio.play('ui'); });
    document.addEventListener('visibilitychange', () => { // 다른 탭으로 가면 관중 소리를 멈춘다
      if (document.hidden) { game.pause(); game.audio.hold(true); }
      else if (!game.paused && $('bye').hidden) game.audio.hold(false);
    });
    BB.StatsView.init(game);

    // 벤치클리어링 스위치: 시작 화면과 일시정지 메뉴의 값을 맞추고 다음 실행에도 기억한다.
    // 기본값이 켜짐이던 때의 저장값(baseball-brawl:brawl)은 쓰지 않도록 이름을 바꿨다.
    const BRAWL_KEY = 'baseball-brawl:brawl-on', switches = document.querySelectorAll('[data-brawl]');
    const setBrawl = (on, save) => {
      game.brawlOn = on;
      switches.forEach((c) => { c.checked = on; });
      if (save) try { localStorage.setItem(BRAWL_KEY, on ? '1' : '0'); } catch { /* 저장 실패는 무시 */ }
    };
    let saved = null;
    try { saved = localStorage.getItem(BRAWL_KEY); } catch { /* 저장소가 막힌 환경 */ }
    setBrawl(saved === '1', false); // 기본은 꺼짐. 직접 켠 적이 있으면 켜 둔다
    switches.forEach((c) => c.addEventListener('change', () => setBrawl(c.checked, true)));

    // 투수로 수비: 초에 원태인으로 직접 던진다. 기본은 켜짐. 경기 중에 바꾸면 다음 초부터 적용된다.
    const DEF_KEY = 'baseball-brawl:defense', defs = document.querySelectorAll('[data-defense]');
    const setDef = (on, save) => {
      game.defenseOn = on;
      defs.forEach((c) => { c.checked = on; });
      if (save) try { localStorage.setItem(DEF_KEY, on ? '1' : '0'); } catch { /* 저장 실패는 무시 */ }
    };
    let defSaved = null;
    try { defSaved = localStorage.getItem(DEF_KEY); } catch { /* 저장소가 막힌 환경 */ }
    setDef(defSaved !== '0', false);
    defs.forEach((c) => c.addEventListener('change', () => setDef(c.checked, true)));
    document.querySelectorAll('#pitchPick [data-pitch]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); game.selectPitch(b.dataset.pitch); b.blur(); }));

    // 타이밍 원: 쉬움에만 있던 노란 원을 보통·어려움에서도 보여 준다. 기본은 켜짐.
    const RING_KEY = 'baseball-brawl:ring', rings = document.querySelectorAll('[data-ring]');
    const setRing = (on, save) => {
      game.ringOn = on;
      rings.forEach((c) => { c.checked = on; });
      if (save) try { localStorage.setItem(RING_KEY, on ? '1' : '0'); } catch { /* 저장 실패는 무시 */ }
    };
    let ringSaved = null;
    try { ringSaved = localStorage.getItem(RING_KEY); } catch { /* 저장소가 막힌 환경 */ }
    setRing(ringSaved !== '0', false);
    rings.forEach((c) => c.addEventListener('change', () => setRing(c.checked, true)));

    const radios = document.querySelectorAll('input[name=diff]');
    const sync = () => radios.forEach((r) => { if (r.checked) game.setDifficulty(r.value); });
    radios.forEach((r) => r.addEventListener('change', sync));
    sync(); // 새로고침 시 브라우저가 복원한 선택값 반영
    game.start();
    BB.game = game; // 테스트와 디버깅용 진입점
  } catch (err) {
    console.error('[BASEBALL BRAWL] 초기화 실패:', err);
    $('error').hidden = false;
    $('error').textContent = `게임을 시작하지 못했습니다: ${err.message}`;
  }
})(globalThis.BB = globalThis.BB || {});
