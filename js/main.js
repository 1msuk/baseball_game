/** main.js - 진입점. DOM과 GameManager를 연결한다. */
(function (BB) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const ui = {
    onState(state) {
      $('title').hidden = state !== BB.State.TITLE;
      const over = state === BB.State.GAME_OVER;
      $('controls').hidden = over || state === BB.State.TITLE;
      $('over').hidden = !over;
      $('fightEnd').hidden = true;
    },
    onMute(muted) {
      $('btnMute').textContent = muted ? '소리 꺼짐' : '소리 켜짐';
      $('btnMute').setAttribute('aria-pressed', String(muted));
    },
    onFightEnd({ win, landed, thrown, evaded }) {
      $('fightTitle').textContent = win ? '격투 승리!' : '격투 패배';
      $('fightInfo').textContent = `적중 ${landed}/${thrown} · 회피 성공 ${evaded}`;
      $('fightReward').textContent = win ? '보상: 다음 6구 동안 타격 판정이 넓어지고 구속이 떨어집니다.' : '불이익 없이 1루 출루 상황에서 경기를 이어 갑니다.';
      $('fightEnd').hidden = false;
      $('controls').hidden = true;
    },
    onGameOver({ score, result, stats }) {
      $('overTitle').textContent = { win: '승리!', lose: '패배', draw: '무승부' }[result];
      $('overScore').textContent = `홈 브롤러스 ${score.home} : ${score.away} 원정 바이퍼스`;
      $('overStats').textContent = `안타 ${stats.hits} · 홈런 ${stats.homeRuns} · 볼넷 ${stats.walks} · 사구 ${stats.hitByPitch} · 삼진 ${stats.strikeouts}`;
    },
  };

  try {
    const game = new BB.GameManager($('game'), ui);
    const bind = (id, type) => $(id).addEventListener('click', (e) => {
      game.input.inject(type);
      e.currentTarget.blur(); // 이후 Space 입력이 버튼을 다시 누르지 않게 한다
    });
    bind('btnStart', 'start');
    bind('btnTitle', 'title');
    bind('btnDodge', 'secondary');
    bind('btnAgain', 'start');
    bind('btnHome', 'title');
    bind('btnReturn', 'start');
    bind('btnMute', 'mute');
    ui.onMute(game.audio.muted);
    // 브라우저 자동재생 정책: 사용자 입력 안에서만 오디오를 켤 수 있다.
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => game.audio.unlock(), { passive: true });
    document.addEventListener('click', (e) => { if (e.target.closest('button, label')) game.audio.play('ui'); });
    document.addEventListener('visibilitychange', () => { // 다른 탭으로 가면 관중 소리를 멈춘다
      const { ctx } = game.audio;
      if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {});
    });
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
