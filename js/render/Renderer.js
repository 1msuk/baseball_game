/**
 * Renderer.js - 장면 합성. 게임 상태를 읽기만 하고 절대 변경하지 않는다.
 * 그리기 순서: 지면/원경 → 그림자 → 캐릭터·공(먼 순서) → 이펙트 → 광원 → HUD
 */
(function (BB) {
  'use strict';

  const { VIEW } = BB.CONFIG;
  const S = BB.State;

  class Renderer {
    constructor(canvas, game) {
      this.canvas = canvas;
      this.game = game;
      this.ctx = canvas.getContext('2d', { alpha: false });
      if (!this.ctx) throw new Error('이 브라우저는 Canvas 2D를 지원하지 않습니다.');
      this.field = new BB.FieldRenderer(this.ctx, game.camera);
      this.chars = new BB.CharacterRenderer(this.ctx, game.camera);
      this.effects = new BB.EffectsRenderer(this.ctx, game.camera);
      this.hud = new BB.HudRenderer(this.ctx, game.camera);
      this.trot = new BB.TrotRenderer(this.ctx);
      this.reviewArt = new BB.ReviewRenderer(this.ctx, game.camera);
      // 카메라 바로 앞의 포수·주심은 이 별도 캔버스에 또렷하게 그린 뒤 통째로 옅게 덮는다.
      // 사람을 바로 반투명으로 그리면 부위마다 외곽선이 겹쳐 비쳐 지저분해진다.
      this.ghostCanvas = document.createElement('canvas');
      this.gctx = this.ghostCanvas.getContext('2d');
      this.ghostChars = new BB.CharacterRenderer(this.gctx, game.camera);
      this.scale = 0;
      this.resize();
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(canvas);
      // 웹폰트가 늦게 도착하면 미리 구워 둔 담장 글자를 다시 그린다.
      document.fonts?.load('20px "Black Han Sans"', '불방망이').then(() => this.field.prepare(this.scale + 1e-6)).catch(() => {});
    }

    resize() {
      const cssW = this.canvas.clientWidth || VIEW.W;
      const dpr = Math.min(window.devicePixelRatio || 1, VIEW.MAX_DPR);
      const w = Math.round(BB.M.clamp(cssW * dpr, 480, VIEW.W * 2));
      const h = Math.round((w * VIEW.H) / VIEW.W);
      if (this.canvas.width === w && this.canvas.height === h && this.scale) return;
      this.canvas.width = w; this.canvas.height = h;
      this.scale = w / VIEW.W;
      this.field.prepare(this.scale);
    }

    render() {
      const { ctx, game } = this;
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      if (game.state === S.REVIEW) { // 판독 중계 카메라는 미리 구운 하늘 위쪽이 빌 수 있어 하늘색을 깔아 둔다
        ctx.fillStyle = '#2388c6'; ctx.fillRect(0, 0, VIEW.W, VIEW.H);
      }
      this.field.draw(game.time, game.excitement, game.tv);

      const { pitcher, batter, ball } = game, playing = ![S.TITLE, S.GAME_OVER, S.FIGHT, S.REVIEW].includes(game.state); // 판독 중에는 평소 HUD 대신 중계 그래픽만
      // 카메라는 늘 +z를 본다. 카메라 뒤(또는 바로 옆)의 사람은 보이지 않으므로 그리지 않는다
      // (수비 때 포수 시점이면 포수 자신과 뒤의 주심이 여기에 걸린다).
      const scene = game.scene.filter((a) => a.root.z - game.camera.z > 0.7);
      // 포수와 주심은 홈 바로 뒤에 있으므로, 카메라 바로 앞(8m 안)이면 반투명 실루엣으로 그려 시야를 가리지 않는다.
      // 공을 기다리는 타석 화면에서는 더 옅게 해 스트라이크 존이 잘 보이게 한다.
      const waiting = [S.READY, S.PITCHING, S.BATTING].includes(game.state) && !game.batted;
      const isGhost = (a) => (a.role === 'catcher' || a.id === 'homeUmp') && Math.hypot(a.root.x - game.camera.x, a.root.z - game.camera.z) < 8;
      const ghosts = scene.filter(isGhost), solid = scene.filter((a) => !isGhost(a));
      const drawActor = (r, a) => {
        // 화면에 조준 미트가 따로 떠 있을 때는 포수 손의 미트를 그리지 않는다(미트가 두 개로 보이지 않게)
        if (a.role === 'catcher' && game.mitt) { const keep = a.look; a.look = { ...keep, glove: null }; r.draw(a, {}); a.look = keep; return; }
        r.draw(a, { ball: a === pitcher && game.pitch.ballInHand });
      };
      for (const a of solid) this.chars.drawShadow(a, a.root.y * 0.6);

      // 공도 캐릭터와 같은 깊이 목록에 넣어 앞뒤 가림을 맞춘다.
      const items = solid.map((a) => ({ z: a.root.z, draw: () => drawActor(this.chars, a) }));
      if (ghosts.length) {
        items.push({ z: Math.max(...ghosts.map((a) => a.root.z)), draw: () => {
          const g = this.ghostCanvas, gc = this.gctx;
          if (g.width !== this.canvas.width || g.height !== this.canvas.height) { g.width = this.canvas.width; g.height = this.canvas.height; }
          gc.setTransform(1, 0, 0, 1, 0, 0); gc.clearRect(0, 0, g.width, g.height);
          gc.setTransform(this.scale, 0, 0, this.scale, 0, 0);
          const order = [...ghosts].sort((p, q) => q.root.z - p.root.z);
          for (const a of order) this.ghostChars.drawShadow(a, a.root.y * 0.6);
          for (const a of order) drawActor(this.ghostChars, a);
          ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = waiting ? 0.3 : 0.5; ctx.drawImage(g, 0, 0); ctx.restore();
        } });
      }
      if (game.fielding.batterGone) items.push({ z: 0.2, draw: () => this.chars.drawDroppedBat({ x: -0.95, y: 0.05, z: 0.2 }) });
      if (ball) {
        const spin = game.time * (game.batted ? 20 : (game.deadBall ? 6 : game.pitch.path.spec.spin));
        items.push({ z: ball.z, draw: () => this.effects.drawBall(ball, spin, Boolean(game.batted)) });
      }
      if (playing && !game.batted && !game.showdown) {
        items.push({ z: batter.root.z + 0.01, draw: () => {
          this.hud.strikeZone();
          if (game.state === S.RESULT && game.pitch.path && !game.deadBall) this.hud.pitchMark(game.pitch, game.outcome);
        } });
        if (game.state === S.BATTING) items.push({ z: -1, draw: () => this.hud.hint(game.pitch, game.diff, game.ringOn) }); // 미트보다 앞에 그린다
        if (game.mitt) items.push({ z: game.mitt.z, draw: () => this.hud.mitt(game.mitt, game.pitch.inMitt) });
      }
      items.sort((a, b) => b.z - a.z);
      for (const it of items) it.draw();

      this.effects.draw();
      this._light();
      if (game.state === S.FIGHT) this.hud.drawFight(game);
      if (playing) {
        if (game.showdown) this.hud.showdown(game.showdown, batter, pitcher, game.time);
        this.hud.draw(game);
        if (!game.defense && !game.batted && !game.outcome?.brawl && game.state !== S.REVIEW) this.hud.reticle(game.batting.aim, batter.clipName === 'swing' || game.batting.bunting);
      }
      if (game.state === S.REVIEW) this.reviewArt.draw(game); // 비디오 판독 중계 그래픽
      if (game.cutin) this.trot.draw(game.cutin, game.reducedMotion);
      if (game.countdown > 0) this.hud.resumeCount(game.countdown);
    }

    /** 왼쪽 위에서 드는 늦은 오후 햇빛과 가장자리 감광 */
    _light() {
      const { ctx } = this;
      if (!this._sun) {
        this._sun = ctx.createRadialGradient(60, 40, 20, 60, 40, 900);
        this._sun.addColorStop(0, 'rgba(255,226,140,.34)'); this._sun.addColorStop(1, 'rgba(255,200,120,0)');
        this._vig = ctx.createRadialGradient(640, 350, 420, 640, 360, 860);
        this._vig.addColorStop(0, 'rgba(50,15,70,0)'); this._vig.addColorStop(1, 'rgba(50,15,70,.42)');
      }
      ctx.fillStyle = this._sun; ctx.fillRect(0, 0, VIEW.W, VIEW.H);
      ctx.fillStyle = this._vig; ctx.fillRect(0, 0, VIEW.W, VIEW.H);
    }
  }

  BB.Renderer = Renderer;
})(globalThis.BB = globalThis.BB || {});
