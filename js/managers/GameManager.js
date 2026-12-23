/**
 * GameManager.js - 전체 상태와 게임 루프.
 * 업데이트는 120Hz 고정 스텝, 렌더링은 requestAnimationFrame 주기로 분리한다.
 *
 *   READY → PITCHING → BATTING ┬ 컨택 → BALL_IN_PLAY → RESULT
 *                              ├ 헛스윙·지켜봄 ──────→ RESULT
 *                              └ 몸에 맞음 ──────────→ RESULT ─ 고의면 → FIGHT
 *   RESULT → READY (다음 투구 또는 다음 이닝) 또는 GAME_OVER
 *
 * 초(원정팀 공격)에는 플레이어가 투수 원태인이 되어 같은 상태들을 거친다(defense).
 * READY에서 클릭한 곳으로 던지고, 상대 타자는 EnemyAI.planSwing이 정한 대로 휘두른다.
 *
 * 규칙 판정은 BaseballRules, 수비 판정은 FieldingPlan이 하고 여기서는 순서만 조율한다.
 */
(function (BB) {
  'use strict';

  const { State: S, CONFIG } = BB;
  const RESUME_DELAY = 1.8; // 재개 전 카운트다운(초). 투구 도중 멈췄다가 바로 공이 날아오는 것을 막는다
  const CALL_DELAY = 0.65; // 포구 후 심판이 볼·스트라이크를 선언하기까지(초)
  const PLAY_SPEED = 1.5; // 타구·수비·주루 재생 속도
  // 타자 교체 장면: 아웃된 타자가 걸어 나가는 곳과 다음 타자가 들어오는 곳(타석 왼쪽, 화면 밖)
  const EXIT = Object.freeze({ x: -3.6, z: -0.4 });
  const LINEUP = Object.freeze({ home: ['24', '8', '15', '31', '47', '10', '52', '3', '7'], away: ['51', '9', '33', '4', '27', '12', '44', '6', '19'] });
  const BATTER_OUT = 2.7, BATTER_IN = 0.75; // 걸어 나가는 속도(m/s)와 들어오는 시간(초)
  const SCREEN_AZ = 0.15, SCREEN_Y = 15;
  const RESULT_AFTER_TROT = 1.6;
  const REVIEW_OFFER = 3.6; // 판독 요청 버튼을 띄우는 동안 결과 안내 시간(초)
  const AI_REVIEW = Object.freeze({ wrong: 0.75, right: 0.12, delay: 1.2 }); // 상대 팀이 판독을 요청할 확률과 시점
  const NOT_OUT_FAR = 0.15; // 낫아웃 공이 멀리 빠질 확률
  const DIRT_MISS = Object.freeze({ contact: false, why: '원바운드 공에 헛스윙' }); // 홈런 연출이 끝난 뒤 결과 안내를 보여 주는 시간(초) // 중계 스크린이 걸린 방위각 범위(라디안)와 높이(m)
  const BEAN_X = -0.82; // 이보다 몸쪽을 겨냥하면 위협구(고의 투구)
  // 상대 타자의 타격 판정 기준. 플레이어 쪽 난이도 판정을 넓혀도 상대 타자는 그대로 두려고 따로 둔다. 실력 차는 bat 값으로 낸다
  const AI_BAT = Object.freeze({ window: 0.07, aimR: 0.23 });
  const INVERT = { great: 'bad', good: 'bad', bad: 'good', calm: 'calm' }; // 수비할 때는 좋고 나쁨이 뒤집힌다
  const GRADE_NAME = { perfect: '정타!', good: '좋은 타격', normal: '컨택', weak: '빗맞음' };

  class GameManager {
    constructor(canvas, ui) {
      this.ui = ui;
      this.diffKey = 'normal';
      this.camera = new BB.Camera(CONFIG.CAMERA, CONFIG.VIEW);
      this.input = new BB.InputManager(canvas, CONFIG.VIEW);
      this.rules = new BB.BaseballRules();
      this.audio = new BB.AudioManager();
      this.ai = new BB.EnemyAI();

      this.fighters = BB.Actors.createFighters();
      this._batterFighter = this.fighters.player;
      this.bench = BB.Actors.createBench();
      this.fight = new BB.FightManager(this.ai, this.fighters);
      this.fight.probe = (region, at) => this._stillThere(region, at);
      this.defenseOn = true; // 초에 투수로 수비할지. 끄면 원정팀 공격은 점수만 자동으로 정한다
      this.aceType = BB.ACE_PITCHES[0]; // 수비할 때 고른 구종
      this._chosen = null;  // 이번에 던질 투구
      this._aiPlan = null;  // 상대 타자의 이번 공 대응
      this.ringOn = true;    // 보통·어려움에서도 타이밍 원을 보여 줄지(쉬움은 항상)
      this.brawlOn = false; // 기본은 꺼짐. 꺼져 있으면 고의 사구도 1루 출루로만 처리한다
      let store = null;
      try { store = window.localStorage; } catch { /* 저장소가 막힌 환경 */ }
      this.stats = new BB.StatsManager(store);
      this.boost = 0; // 격투 승리 보상이 남은 투구 수

      this.batter = BB.Actors.createBatter();
      this.pitcher = BB.Actors.createPitcher();
      this.catcher = BB.Actors.createCatcher();
      this.fielders = BB.Actors.createFielders();
      this.umpires = BB.Actors.createUmpires();
      this.homeUmp = BB.Actors.createHomeUmpire();
      this.review = new BB.ReviewManager(); // 비디오 판독(접전 콜, 녹화, 재생)
      this._candidate = null; // 이번 플레이의 판독 대상
      this.jumbo = { broken: false, brokeAt: 0, hitX: 0, flashUntil: 0 }; // 중계 스크린 상태
      this.cutin = null;  // 홈런 1인칭 베이스 러닝 연출 진행 상황(화면 버튼을 숨기는 이름은 예전 컷인 그대로 쓴다)
      this._cutinEnd = -Infinity; // 연출이 끝난 시각. 결과 안내를 그 뒤로 충분히 보여 준다
      this._tvMsg = null; // 스크린 자막

      this.pitch = new BB.PitchManager(this.pitcher, this.ai);
      this.batting = new BB.BattingManager(this.batter, this.camera);
      this.fielding = new BB.FieldingManager(this.fielders, this.pitcher, this.catcher);
      this.batted = null;
      this.outcome = null;
      this.buntOn = false;
      this._buntShown = null;
      this.swings = 0; // 조작 안내 표시 여부에 사용
      this.deadBall = null; // 몸에 맞고 튄 공
      this.notice = null; // 이닝 시작 안내
      this.renderer = new BB.Renderer(canvas, this);
      this.effects = this.renderer.effects;

      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.time = 0;
      this.excitement = 0.15;
      this._freeze = 0;
      this.paused = false;
      this.countdown = 0; // 재개까지 남은 시간
      this._acc = 0;
      this._last = 0;
      this._raf = 0;

      this.sm = new BB.StateMachine(S.TITLE, BB.TRANSITIONS);
      this._defineStates();
      this.sm.onChange((next) => { this.input.flush(); this.ui.onState(next); if (next !== S.RESULT) { this._offer = false; this.ui.onReview?.(false); } });
      this.ui.onState(S.TITLE);
    }

    get state() { return this.sm.current; }
    /** 지금 플레이어가 투수로 수비 중인지(초) */
    get defense() { return this.rules.top; }
    /** 격투에서 이기면 잠시 타격 판정이 넓어지고 투수의 구속이 떨어진다. */
    get diff() {
      let d = CONFIG.DIFFICULTY[this.diffKey];
      if (this.boost > 0) d = { ...d, kmh: d.kmh - 5, window: d.window * 1.2, aimR: d.aimR * 1.15 };
      if (this.input.touch) {
        const T = CONFIG.TOUCH;
        d = { ...d, window: d.window * T.window, aimR: d.aimR * T.aimR, hintAt: d.hintAt * T.hintAt, lag: T.lag };
      }
      return d;
    }

    /** 난이도는 타이틀에서만 바꿀 수 있다. */
    setDifficulty(key) {
      if (this.state === S.TITLE && Object.hasOwn(CONFIG.DIFFICULTY, key)) this.diffKey = key;
    }

    /** 지금 화면에 그릴 공의 위치. 없으면 null */
    get ball() {
      if (this.state === S.REVIEW) return this.review.ball;
      if (this.batted) {
        const p = this.fielding.ballPos || this.batted.p;
        return p.z > -5.5 ? p : null; // 카메라 뒤로 넘어간 파울은 그리지 않는다
      }
      if (this.deadBall) return this.deadBall.p;
      return this.state === S.BATTING && !this.pitch.caught && !this.pitch.inMitt ? this.pitch.ball : null;
    }

    /** 현재 장면에 그릴 캐릭터 */
    get scene() {
      if (this.state === S.REVIEW) return this.review.scene || [];
      if (this.state === S.FIGHT) return [...this.bench, this.fighters.player, this.fighters.enemy];
      // 포수와 주심은 늘 홈 뒤에 있다. 카메라 바로 앞이면 렌더러가 반투명하게, 카메라 뒤면 그리지 않는다.
      const list = [this.pitcher, ...this.umpires, this.homeUmp, this.catcher, ...this.fielders, ...this.fielding.visibleRunners];
      if (!this.fielding.batterGone) list.push(this.batter);
      return list;
    }

    _defineStates() {
      this.sm
        .on(S.TITLE, { enter: () => { this.review.reset(); this._candidate = null; this._freeze = 0; this.boost = 0; this.notice = null; this.rules.reset(); this._dress(); this._clearPlay(); this._fixScreen(); this._tvMsg = null; } })
        .on(S.READY, {
          enter: (_p, prev) => {
            if (prev === S.TITLE || prev === S.GAME_OVER) {
              this._fixScreen();
              this.rules.reset();
              this.ai.calm();
              this.boost = 0;
              this._startTop();
            }
            this._clearPlay();
            const entering = this._nextBatter();
            if (this.notice) this._tvMsg = { text: this.notice.title, tone: this.notice.tone };
            if (this._booNotice) { this._booNotice = false; this.audio.play('boo', { power: 0.7 }); }
            if (this.defense) { // 수비할 때는 플레이어가 클릭해야 던진다. 안내는 조준을 가리지 않게 잠시 뒤 지운다
              if (this.notice) this.sm.after(2.4, () => { this.notice = null; });
              this._syncDefense();
              return;
            }
            // 투구 간격도 무작위라 리듬만으로 타이밍을 맞출 수 없다.
            const wait = Math.max((this.notice ? 2.4 : 0.9) + Math.random() * 1.1, entering ? BATTER_IN + 0.35 : 0);
            this.sm.after(wait, () => this.sm.go(S.PITCHING));
          },
          exit: () => { this.notice = null; if (this.boost > 0) this.boost--; },
        })
        .on(S.PITCHING, {
          enter: () => {
            const chosen = this.defense ? this._chosen : null;
            this._chosen = null;
            this._syncDefense();
            this._dirtShown = false;
            this._candidate = null; // 지난 플레이의 판독 대상은 이 투구와 상관없다
            this.pitch.start(this.diff, this.rules, () => {
              this.audio.play('pitch');
              this._aiPlan = this.defense ? this.ai.planSwing(this.pitch.current, this.pitch.path.to, this.diff, this.rules) : null;
              // 벤치클리어링을 켜 두었다면 위협구에 타자는 반반 확률로 피하거나 그대로 맞는다(맞으면 격투).
              if (this._aiPlan && this.pitch.current.intent === 'bean' && this.brawlOn) this._aiPlan.dodge = Math.random() < 0.5;
              this.sm.go(S.BATTING);
            }, chosen);
          },
        })
        .on(S.BATTING, {
          update: (dt) => {
            if (this.pitch.caught) return; // 포수가 잡은 뒤 판정을 기다리는 중
            const caught = this.pitch.update(dt), { prev, ball } = this.pitch;
            const path = this.pitch.path;
            if (path.bounce && !this._dirtShown && this.pitch.t >= path.bounceU * path.duration) { // 원바운드: 홈 앞 흙먼지
              this._dirtShown = true;
              this.effects.dust(path.bouncePoint, 7);
              this.audio.play('bounce');
            }
            if (this.defense && this._aiBat()) return;
            if (this.batting.bunting && !this.batting.swung && this.pitch.offset >= 0 && this._bunt()) return;
            const hit = BB.HitBox.test(prev, ball, this.batter.sk, this.batting.swung || this.batting.bunting);
            if (hit) this._hitBatter(hit);
            else if (caught) {
              // 공이 미트에 꽂히는 소리가 먼저 나고, 한 박자 뒤에 판정이 뜬다.
              this.pitch.caught = true;
              this.batting.closed = true;
              this.audio.play('catch');
              this.sm.after(CALL_DELAY, () => this._ballCaught());
            }
          },
        })
        .on(S.BALL_IN_PLAY, {
          enter: (swing) => this._launch(swing),
          update: (dt) => {
            this._stepPlay(dt);
            if (this.state !== S.BALL_IN_PLAY) return; // 파울 콜로 플레이가 이미 끝났다
            if (this.fielding.finished || (!this.swing.notOut && this.batted.p.z < -5.5)) this._finishPlay(); // 낫아웃 공은 홈 뒤로 구른다
          },
        })
        .on(S.REVIEW, {
          enter: ({ by }) => {
            const team = BB.TEAMS[by === 'player' ? 'home' : 'away'].name;
            this.review.begin(this._candidate, by, team);
            this._revPhase = 'intro';
            this.audio.play('review');
          },
          update: (dt) => {
            const done = this.review.step(dt), ph = this.review.phase;
            if (ph !== this._revPhase) {
              if (ph === 'freeze') this.audio.play('shutter');
              if (ph === 'verdict') this.audio.play(this.review.active.overturn ? 'overturn' : 'uphold');
              this._revPhase = ph;
            }
            if (done) this._endReview();
          },
        })
        .on(S.RESULT, {
          enter: (outcome) => {
            this.outcome = outcome;
            this._tvMsg = { text: outcome.title, tone: outcome.tone };
            this.buntOn = false; // 번트는 투구마다 다시 정한다
            if (outcome.kind === 'hitByPitch') this._stageHit(outcome);
            if (this._batterOut(outcome)) this._swap = true; // 다음 READY에서 새 타자가 걸어 들어온다
            if (outcome.event === 'strikeout') this.sm.after(0.55, () => { this.batter.play('walkSad'); this._leaving = true; });
            // 홈런 연출 중이면 끝날 때까지 기다리고, 끝난 뒤에도 결과 안내를 잠시 보여 준다.
            const next = () => {
              if (this.cutin) { this.sm.after(0.1, next); return; }
              const wait = this._cutinEnd + RESULT_AFTER_TROT - this.time;
              if (wait > 0.02) { this.sm.after(wait, next); return; }
              if (outcome.beaned) this.ai.calm(); // 한 번 맞히고 나면 긴장이 풀린다
              if (outcome.brawl && this.brawlOn) this.sm.go(S.FIGHT);
              else this._advance();
            };
            this._offerReview(outcome);
            this.sm.after(outcome.hold || 1.5, next);
          },
          update: (dt) => { if (this.batted) this._stepPlay(dt); if (this.deadBall) this._dropBall(dt); },
        })
        .on(S.FIGHT, {
          enter: () => {
            this._clearPlay();
            this._fightSlow = 0;
            if (this.defense) { // 원태인이 맞힌 원정팀 타자와 붙는다
              this.fighters.player = this.fighters.ace;
              this.fighters.enemy = this.fighters.awayBatter;
              this._defTalk = BB.FightManager.pickTalk(BB.DEFENSE_TALKS, this._defTalk);
              this.fight.start(this.diff, this._defTalk);
            } else {
              this.fighters.enemy = this.fighters.pitcher;
              this.ai.calm(); // 한 번 폭발하면 긴장이 풀린다
              this._talk = BB.FightManager.pickTalk(BB.BRAWL_TALKS, this._talk);
              this.fight.start(this.diff, this._talk);
            }
            this.bench.forEach((a, i) => { a.play('standoff'); a.clipTime = (i * 0.37) % 1.6; });
            this._fightSlow = 0;
            Object.assign(this.camera, this._fightShot());
            this.audio.play('tension');
            this.audio.play('boo', { power: 1 }); // 벤치클리어링에는 관중석에서 야유가 쏟아진다
          },
          update: (dt) => this._updateFight(dt),
          exit: () => {
            this.fight.stop(); this.effects.clear(); Object.assign(this.camera, this.camera.home());
            this.fighters.enemy = this.fighters.pitcher;
            this.fighters.player = this._batterFighter;
            this.fighters.player.root.y = 0;
          },
        })
        .on(S.GAME_OVER, {
          enter: () => {
            this._clearPlay();
            this.audio.play(this.rules.result === 'win' ? 'win' : 'lose');
            this.ui.onGameOver(this.rules);
          },
        });
    }

    // ───────── 중계 스크린과 홈런 연출 ─────────

    /** 중계 스크린에 띄울 정보 */
    get tv() {
      const r = this.rules, j = this.jumbo;
      return {
        away: r.score.away, home: r.score.home, inning: r.inning, top: r.top, balls: r.balls, strikes: r.strikes, outs: r.outs,
        msg: this._tvMsg?.text, tone: this._tvMsg?.tone, broken: j.broken, brokeAt: j.brokeAt, hitX: j.hitX,
        flash: j.flashUntil > this.time ? 'HOME RUN!!' : null,
      };
    }

    _fixScreen() {
      this.jumbo = { broken: false, brokeAt: 0, hitX: 0, flashUntil: 0 };
      this.cutin = null;
      this._cutinEnd = -Infinity;
      if (this._cutinShown) { this._cutinShown = false; this.ui.onCutin?.(false); }
    }

    /**
     * 홈런 연출. 가운데(스크린 쪽)로 넘어가면 공이 스크린을 깨뜨리고, 다른 방향이면 스크린이 HOME RUN으로 번쩍인다.
     * 어느 쪽이든 잠시 뒤 홈런 타자의 1인칭 시점으로 1루·2루·3루를 거쳐 홈까지 달린다(파티 폭죽·불꽃놀이).
     * 상대 홈런(수비 중)이면 같은 장면을 폭죽 없이 보여 준다.
     */
    _homerCinema() {
      const p = this.batted.p, az = Math.atan2(p.x, p.z), smash = Math.abs(az) < SCREEN_AZ;
      if (smash) {
        this.jumbo = { ...this.jumbo, broken: true, brokeAt: this.time, hitX: az / SCREEN_AZ };
        const R = CONFIG.FIELD.wallR, at = { x: Math.sin(az) * R, y: SCREEN_Y, z: Math.cos(az) * R };
        this.effects.burst(at, 'perfect'); this.effects.sparks(at); this.effects.dust(at, 14);
        this.audio.play('shatter');
        if (!this.reducedMotion) this.camera.shake(12);
      } else this.jumbo.flashUntil = this.time + 3.2;
      const side = this.defense ? 'away' : 'home';
      const runs = this.fielding.plan?.type === 'homer' ? this.fielding.plan.moves.length : 1; // 홈런 타구라면 홈을 밟는 사람 수
      this.cutin = {
        t: 0, delay: smash ? 0.85 : 0.6, dur: BB.HomerTrot.DURATION, allowed: this.defense, broken: smash,
        look: this.batter.looks[side], team: BB.TEAMS[side], number: this.batter.looks[side].number, runs,
        dist: Math.round(BB.BattedBall.predict({ x: 0, y: 0.8, z: 0 }, this.swing.hit).distance),
      };
    }

    /** 연출이 끝날 때까지 남은 시간(초) */
    get cutinLeft() { return this.cutin ? Math.max(0, this.cutin.delay + this.cutin.dur - this.cutin.t) : 0; }

    /** 연출 시간을 dt만큼 진행하고, 그 사이에 일어난 사건(폭죽·베이스 밟기·불꽃·발소리)의 소리를 낸다. */
    _stepCutin(dt) {
      const c = this.cutin, from = c.t - c.delay;
      c.t += dt;
      const to = c.t - c.delay;
      if (to > 0) {
        if (from <= 0) this.audio.play(c.allowed ? 'boo' : 'cheer', { power: c.allowed ? 0.8 : 1 });
        for (const e of BB.HomerTrot.between(Math.max(from, -1), to)) {
          if (e.type === 'step') this.audio.play('step');
          else if (e.type === 'base') { this.audio.play('touch'); if (e.index === 3 && !c.allowed) this.audio.play('cheer', { power: 1 }); }
          else if (!c.allowed && e.type === 'popper') this.audio.play('popper', { big: e.big });
          else if (!c.allowed && e.type === 'firework') this.audio.play('firework', { big: e.big });
        }
      }
      if (c.t > c.delay + c.dur) { this.cutin = null; this._cutinEnd = this.time; }
    }

    /** 연출을 건너뛴다(클릭·터치·Space). 스윙 클릭이 바로 건너뛰지 않도록 시작하고 잠시 뒤부터 받는다. */
    _skipCutin() {
      const c = this.cutin;
      if (!c || c.t < c.delay + 0.5) return false;
      this.cutin = null; this._cutinEnd = this.time;
      return true;
    }

    /** 타자가 아웃돼 타석을 떠나는 결과인지(삼진, 뜬공·땅볼·병살 아웃) */
    _batterOut(o) {
      return o.event === 'strikeout' || (o.kind === 'play' && ['fly', 'groundOut', 'doublePlay', 'notOut'].includes(o.event));
    }

    /**
     * 타석이 바뀌었으면 다음 타자의 등번호를 달아 준다. 아웃 뒤라면 새 타자가 타석까지 걸어 들어온다.
     * @returns {boolean} 걸어 들어오는 중인지
     */
    _nextBatter() {
      const { rules, batter } = this;
      this._leaving = false;
      if (rules.pa !== this._pa) {
        this._pa = rules.pa;
        const side = this.defense ? 'away' : 'home', list = LINEUP[side];
        this._order = { ...this._order, [side]: ((this._order?.[side] ?? -1) + 1) % list.length };
        batter.looks[side].number = list[this._order[side]];
      }
      if (!this._swap) { this._entry = null; return false; }
      this._swap = false;
      Object.assign(batter.root, { x: EXIT.x, y: 0, z: EXIT.z, yaw: Math.PI / 2 });
      batter.play('walkIn');
      this._entry = { t: 0 };
      return true;
    }

    /** 타자 교체 장면의 움직임(아웃된 타자 퇴장, 다음 타자 입장) */
    _stepBatter(dt) {
      const r = this.batter.root, home = CONFIG.ACTORS.batter;
      if (this._leaving) { // 화면 밖으로 걸어 나간다
        const dx = EXIT.x - r.x, dz = EXIT.z - r.z, d = Math.hypot(dx, dz);
        r.yaw = Math.atan2(dx, dz);
        if (d > 0.05) { const k = Math.min(1, (BATTER_OUT * dt) / d); r.x += dx * k; r.z += dz * k; }
      } else if (this._entry) {
        const e = this._entry;
        e.t += dt;
        const k = Math.min(1, e.t / BATTER_IN);
        r.x = EXIT.x + (home.x - EXIT.x) * k; r.z = EXIT.z + (home.z - EXIT.z) * k;
        r.yaw = k < 1 ? Math.atan2(home.x - EXIT.x, home.z - EXIT.z) : home.yaw;
        if (k >= 1) { this._entry = null; this.batter.play('batIdle'); }
      }
    }

    /** 새 타자가 아직 타석에 들어오는 중인지 */
    get entering() { return Boolean(this._entry); }

    _clearPlay() {
      this.pitch.reset();
      this.batting.reset();
      this.effects.clear();
      this.fielding.reset(this.rules.bases, this.state === S.READY);
      this.batted = null;
      this.deadBall = null;
      this.outcome = null;
      this._leaving = false; this._entry = null;
      Object.assign(this.batter.root, CONFIG.ACTORS.batter);
      if (this.batter.clipName !== 'batIdle') this.batter.play('batIdle');
    }

    // ───────── 이닝 진행 ─────────

    /** 원정팀 공격(초)을 자동으로 처리하고 말 공격 안내를 준비한다. */
    _playTop() {
      const { rules } = this, runs = this.ai.simulateTop(this.diff);
      rules.playTop(runs);
      this._booNotice = runs > 0; // 말 공격 안내가 뜰 때 상대 득점에 야유한다
      this.notice = {
        title: `${rules.inning}회말 공격`,
        sub: `${rules.inning}회초 ${BB.TEAMS.away.name} ${runs ? `${runs}점` : '무득점'}`,
        tone: 'good',
      };
    }

    /** 초 공격을 시작한다. 수비를 켜 두면 플레이어가 투수로 던지고, 끄면 점수만 자동으로 정한다. */
    _startTop() {
      const { rules } = this;
      if (!this.defenseOn) { this._playTop(); this._dress(); return; }
      rules.startTop();
      this._awayAtTop = rules.score.away;
      const A = CONFIG.ACE;
      this.notice = { title: `${rules.inning}회초 수비`, sub: `마운드 ${A.name} (${A.number}번) · ${this.input.touch ? '던질 곳을 터치' : '던질 곳을 클릭'}`, tone: 'good' };
      this._dress();
    }

    _advance() {
      const { rules } = this;
      if (!rules.over && rules.inningOver) {
        this._fixScreen(); // 공수가 바뀌면 깨진 스크린을 고쳐 둔다
        if (rules.top) { // 수비 끝 → 말 공격
          const runs = rules.score.away - this._awayAtTop;
          if (!rules.endTop()) this.notice = { title: `${rules.inning}회말 공격`, sub: `${rules.inning}회초 ${runs ? `${runs}점 실점` : '무실점'}`, tone: runs ? 'calm' : 'good' };
        } else if (!rules.endBottom()) this._startTop();
        this._dress();
      }
      this.sm.go(rules.over ? S.GAME_OVER : S.READY);
    }

    /** 공수에 맞춰 선수들의 유니폼을 갈아입힌다. */
    _dress() {
      BB.Actors.dress([this.pitcher, this.catcher, ...this.fielders, this.batter, ...this.fielding.pool], this.defense);
    }

    // ───────── 투구(수비) ─────────

    /** 구종 고르기(키 1~5 또는 화면 버튼) */
    selectPitch(type) {
      if (!BB.ACE_PITCHES.includes(type)) return;
      this.aceType = type;
      this._syncDefense();
    }

    /** 수비 화면의 구종 버튼 상태를 맞춘다. */
    _syncDefense() {
      const on = this.defense && this.state === S.READY && !this.paused, d = this.defense;
      if (this._defShown !== on || this._defType !== this.aceType || this._defMode !== d) {
        this._defShown = on; this._defType = this.aceType; this._defMode = d;
        this.ui.onDefense?.(on, this.aceType, d);
      }
    }

    /** 지금 조준점이 가리키는 홈플레이트 평면 좌표 */
    get pitchAim() { return this.camera.unproject(this.input.pointer.x, this.input.pointer.y, 0); }

    /**
     * 조준한 곳으로 던진다. 제구 오차만큼 조금 빗나가며, 타자 몸을 겨냥했으면 고의 투구(intent 'bean')다.
     * 공은 고른 지점을 반드시 지나도록 궤적이 만들어진다(PitchTrajectory).
     */
    _throw() {
      if (this.state !== S.READY || this.sm.time < 0.4 || this.entering) return; // 타자가 타석에 들어온 뒤 던진다
      const d = this.diff, { clamp, lerp } = BB.M, aim = this.pitchAim, spec = BB.PITCH_TYPES[this.aceType];
      const Z = CONFIG.ZONE, bean = aim.x < BEAN_X, g = () => this.ai._gauss() * d.bat.ctrl;
      // 위협구는 타자 몸통(x -1.15 ~ -0.88, 무릎~어깨) 안으로 보낸다. 그 밖의 공은 몸에 닿지 않는 몸쪽 끝까지만 간다.
      const target = bean
        ? { x: clamp(aim.x + g(), -1.15, -0.88), y: clamp(aim.y + g(), 0.5, 1.25) }
        : { x: clamp(aim.x + g(), -0.72, 1.1), y: clamp(aim.y + g(), 0.12, 1.85) };
      const to = { ...target, z: 0 };
      let course = 'zone';
      if (bean) course = 'body';
      else if (!BB.PitchTrajectory.inZone(to)) {
        const out = { high: target.y - Z.top, low: Z.bottom - target.y, inside: -Z.halfW - target.x, outside: target.x - Z.halfW };
        course = Object.entries(out).sort((a, b) => b[1] - a[1])[0][0];
      }
      this._chosen = {
        type: this.aceType, name: spec.name, kmh: Math.round(lerp(spec.kmh[0], spec.kmh[1], Math.random()) + d.kmh),
        course, courseName: BB.EnemyAI.COURSE[course], target, intent: bean ? 'bean' : 'normal',
      };
      this.sm.go(S.PITCHING);
    }

    /**
     * 상대 타자의 피하기·스윙. 판정은 플레이어 타격과 같은 BattingManager.judge로 한다.
     * @returns {boolean} 공을 맞혀 인플레이로 넘어갔으면 true
     */
    _aiBat() {
      const plan = this._aiPlan, off = this.pitch.offset, b = this.batting;
      if (!plan) return false;
      if (plan.dodge && !b.dodged && off >= -0.32) b.dodge();
      if (plan.swing && !b.swung && off >= plan.dt - CONFIG.SWING_LEAD) { b.aim = { ...plan.aim }; b.swing(); this.audio.play('swing'); }
      if (plan.swing && !plan.judged && off >= plan.dt) {
        plan.judged = true;
        const r = this.pitch.path.bounce ? DIRT_MISS : b.judge(plan.dt, plan.aim, this.pitch.path.to, AI_BAT);
        b.last = r;
        if (r.contact) { this.sm.go(S.BALL_IN_PLAY, r); return true; }
      }
      return false;
    }

    // ───────── 타격 ─────────

    /** 공이 홈플레이트에 닿는 순간의 번트 판정. 맞으면 true */
    _bunt() {
      const r = this.batting.judgeBunt(this.batting.aim, this.pitch.path.to, this.diff);
      this.batting.swung = true;
      this.batting.last = r;
      if (r.contact) this.sm.go(S.BALL_IN_PLAY, r);
      return r.contact;
    }

    /** 원하는 번트 상태를 타자 자세에 반영한다. */
    _syncBunt() {
      const s = this.state;
      this.batting.setBunt(this.buntOn && (s === S.READY || s === S.PITCHING || s === S.BATTING));
      if (this._buntShown !== this.buntOn) { this._buntShown = this.buntOn; this.ui.onBunt(this.buntOn); }
    }

    _swing() {
      if (this.batting.bunting) { this.buntOn = false; this.batting.setBunt(false); } // 번트 자세에서 강공으로 전환
      // 배트가 홈플레이트에 도달한 순간에만 판정한다.
      const ok = this.batting.swing((aim) => {
        if (this.state !== S.BATTING) { this.batting.last = { contact: false, why: '스윙이 빨랐다' }; return; }
        const { diff, pitch } = this;
        // 포수가 이미 잡은 공은 판정이 넓어져 있어도 칠 수 없다.
        const dt = pitch.caught ? Math.max(pitch.offset, diff.window * 1.01) : pitch.offset - (diff.lag || 0);
        // 땅에 튄 원바운드 공은 배트에 맞힐 수 없다(헛스윙).
        const r = pitch.path.bounce ? DIRT_MISS : this.batting.judge(dt, aim, pitch.path.to, diff);
        this.batting.last = r;
        if (r.contact) this.sm.go(S.BALL_IN_PLAY, r);
      });
      if (ok) { this.audio.play('swing'); this.swings++; }
      if (ok && this.state === S.READY) this.batting.swung = false; // 투구 전 연습 스윙
    }

    /** 공이 포수에게 도달: 볼, 스트라이크, 삼진, 볼넷 */
    _ballCaught() {
      const { swung, last } = this.batting, { inZone, current } = this.pitch;
      // 낫아웃(야구규칙 5.09(a)(2)): 2스트라이크에서 원바운드 공에 헛스윙하면 포수가 공을 잡지 못한 것이므로
      // 삼진이 아니라 타자가 1루로 뛴다. 1루가 비어 있거나 2아웃일 때만 해당한다. 포수가 공을 주워 1루에 던진다.
      if (swung && !last?.bunt && this.pitch.path.bounce && this.rules.strikes === 2 && (!this.rules.bases[0] || this.rules.outs === 2)) {
        this.sm.go(S.BALL_IN_PLAY, { notOut: true, contact: false, grade: 'weak', timing: '', why: '낫아웃' });
        return;
      }
      this.pitch.finish();
      if (!this.defense && current.course !== 'body' && !last?.bunt) this._logPitch(false, swung ? last : null);
      const call = swung ? 'swinging' : inZone ? 'called' : 'ball';
      const { event, runs } = this.rules.pitch(call);
      // 판정 이유를 존 기준으로 먼저 알려 준다.
      const where = inZone ? '스트라이크존 통과' : '스트라이크존 밖';
      const D = this.defense;
      const info = swung && D ? `헛스윙을 이끌어 냈다${inZone ? '' : ' · 존 밖 유인구'} · ${current.name}`
        : swung ? `${last?.why || '스윙이 늦었다'}${inZone ? '' : ' · 존 밖 볼이었다'}`
        : current.course === 'body' ? '몸을 향한 공을 피했다'
            : `${where} · ${current.name} ${current.shownKmh ?? current.kmh}km/h`;
      this.audio.play({ ball: 'ball', walk: 'score', strike: 'strike', strikeout: 'out' }[event]);
      if (event === 'strikeout') { this.batter.play('dejected'); this.pitcher.play('fistPump'); this.audio.play('aww'); }
      const view = D ? {
        ball: ['볼', 'calm', 1.4],
        strike: [swung ? '헛스윙!' : '스트라이크', 'good', 1.5],
        walk: [runs ? '밀어내기 볼넷 허용' : '볼넷 허용', 'bad', 1.9],
        strikeout: [swung ? '헛스윙 삼진!' : '루킹 삼진!', 'great', 1.9],
      }[event] : {
        ball: ['볼', 'calm', 1.4],
        strike: [last?.bunt ? '번트 실패' : swung ? '헛스윙' : '스트라이크', 'bad', 1.5],
        walk: [runs ? '밀어내기 볼넷!' : '볼넷', 'good', 1.9],
        strikeout: [last?.bunt ? '번트 실패 삼진' : swung ? '헛스윙 삼진' : '루킹 삼진', 'bad', 1.9],
      }[event];
      const outcome = { kind: call, event, runs, title: view[0], tone: view[1], hold: view[2] };
      this._show(outcome, info);
    }

    /** 지금 격투·대화 상대의 이름표 */
    get foe() {
      const f = this.fighters;
      if (f.enemy === f.awayBatter) return { name: `${BB.TEAMS.away.name} 타자`, color: BB.TEAMS.away.color };
      return { name: `${BB.TEAMS.away.name} 투수`, color: BB.TEAMS.away.color };
    }

    /** 격투·대화에서 플레이어 쪽 이름표 */
    get hero() {
      return { name: this.fighters.player === this.fighters.ace ? `${CONFIG.ACE.name} (${CONFIG.ACE.number})` : `${BB.TEAMS.home.name} 타자`, color: BB.TEAMS.home.color };
    }

    // ───────── 몸에 맞는 공 ─────────

    /**
     * 출루 여부는 규칙이, 고의 여부는 던지기 전에 정해진 투수의 의도가 결정한다.
     * 벤치클리어링 조건 = 고의 투구(intent 'bean') AND 실제로 맞음 AND 사구로 인정됨.
     */
    _hitBatter({ part, point }) {
      const { pitch, batting, rules } = this, { current } = pitch;
      pitch.finish();
      const call = rules.hitByPitch({
        // 플레이어가 던진 위협구는 타자가 피할 틈이 없었던 것으로 본다(맞으면 사구 인정).
        swung: batting.swung || batting.bunting, inZone: BB.PitchTrajectory.inZone(point), attempted: batting.dodged,
        avoidable: this.defense && current.intent === 'bean' ? false : pitch.avoidable,
      });
      const beaned = current.intent === 'bean' && call.awarded;
      const brawl = beaned && this.brawlOn;

      this.deadBall = { p: { ...point }, v: { x: 1.6, y: 2.6, z: 2.4 } };
      this.effects.clear();
      this.effects.burst(point, brawl ? 'good' : 'normal');
      this.effects.sparks(point);
      if (!this.reducedMotion) this.camera.shake(brawl ? 13 : 7);
      this._freeze = brawl ? 0.16 : 0.08;
      this.batter.play('hurt');
      this.audio.play('hitByPitch');

      if (this.defense) this.audio.play(beaned ? 'cheer' : 'aww', { power: 0.4 });
      const title = beaned ? '고의 사구!' : { hitByPitch: call.runs ? '밀어내기 사구!' : '몸에 맞는 공', walk: '볼넷', ball: '볼', strike: '스트라이크', strikeout: '삼진' }[call.event];
      this._show({
        kind: 'hitByPitch', event: call.event, runs: call.runs, awarded: call.awarded, beaned, brawl, part, title,
        tone: brawl ? 'bad' : call.awarded ? (this.defense ? 'bad' : 'good') : 'calm', hold: brawl ? 3.6 : 2.2, bannerAt: brawl ? 1.75 : 0.25,
      }, `${part}에 맞음 · ${call.reason}`);
    }

    /** RESULT 진입 직후 예약하는 사구 연출 */
    _stageHit(outcome) {
      if (!outcome.brawl) {
        // 고의였다면 사과 대신 도발만 하고 경기를 이어 간다.
        this.sm.after(0.45, () => { this.pitcher.angry = outcome.beaned && !this.defense; this.pitcher.play(outcome.beaned ? 'taunt' : 'apology'); });
        return;
      }
      // 고통 → 투수를 노려봄 → 화면 정지 → 대치. 연출이 끝나면 FIGHT로 넘어간다.
      this.sm.after(1.0, () => this.batter.play('glare'));
      this.sm.after(1.15, () => { this.pitcher.angry = !this.defense; this.pitcher.play('taunt'); });
      this.sm.after(1.7, () => { this._freeze = 0.45; if (!this.reducedMotion) this.camera.shake(6); this.audio.play('tension'); });
    }

    /** 0~1. 고의 사구 뒤 대치 장면의 진행 정도(화면 연출용) */
    get showdown() {
      return this.outcome?.brawl ? BB.M.clamp((this.sm.time - 1.05) / 0.4, 0, 1) : 0;
    }

    // ───────── 벤치클리어링 격투 ─────────

    /** 타격 순간, 상대 몸의 해당 부위가 아직 클릭한 자리에 있는지 확인 */
    _stillThere(region, at) {
      if (!at) return false;
      const hit = BB.Fight.regionAt(this.camera, this.fighters.enemy.sk, this.camera.project(at), 1.35);
      return hit !== null && (hit === region || this._nearRegion(region, at));
    }

    _nearRegion(region, at) {
      const c = BB.Fight.regionCenter(this.fighters.enemy.sk, region);
      return Math.hypot(c.x - at.x, c.y - at.y) < 0.5;
    }

    /** 커서가 가리키는 상대 부위 */
    get targetRegion() {
      return this.state === S.FIGHT ? BB.Fight.regionAt(this.camera, this.fighters.enemy.sk, this.input.pointer) : null;
    }

    /** 두 사람의 중간을 따라가는 격투 구도. 멀어지면 줌아웃한다. */
    _fightShot() {
      const { player, enemy } = this.fight, t = this.camera.home();
      if (this.fight.current) { // 말하는 쪽으로 카메라가 다가간다
        t.x = (this.fight.current.who === 'player' ? player : enemy).x * 0.55;
        t.focal = 2450; t.horizon = 250;
        return t;
      }
      t.x = (player.x + enemy.x) / 2 * 0.8;
      t.focal = BB.M.clamp(2350 - (enemy.x - player.x - 1.2) * 330, 1850, 2350);
      t.horizon = 232;
      return t;
    }

    _updateFight(dt) {
      this._fightSlow = Math.max(0, this._fightSlow - dt);
      for (const e of this.fight.update(this._fightSlow > 0 ? dt * 0.3 : dt)) this._onFightEvent(e);
    }

    _onFightEvent(e) {
      const { enemy, player } = this.fight, fx = this.effects;
      const spot = (f, region = 'head') => {
        const c = BB.Fight.regionCenter(f.actor.sk, region);
        return { x: c.x + f.side * -0.14, y: c.y, z: c.z - 0.25 };
      };
      switch (e.type) {
        case 'hit': {
          const p = spot(e.who, e.region), big = e.counter || e.region === 'head' || e.ko;
          fx.burst(p, e.ko ? 'perfect' : big ? 'good' : 'normal');
          fx.sparks(p);
          fx.label({ ...p, y: p.y + 0.35 }, `${e.counter ? '카운터! ' : ''}-${e.damage}`, e.who === enemy ? '#ffcf3f' : '#ff8f86', e.counter ? 46 : 36);
          if (!this.reducedMotion) this.camera.shake(e.ko ? 18 : big ? 10 : 6);
          this._freeze = e.ko ? 0.2 : big ? 0.07 : 0.045;
          if (e.ko) {
            this._fightSlow = 0.9;
            this.sm.after(1.1, () => { // 이긴 팀만 환호한다
              this.fight.winner.actor.play('cheer');
              for (const a of this.bench) if ((a.root.x < 0) !== (this.fight.winner === player)) a.play('runnerIdle');
            });
          }
          if (e.ko) { this.audio.play('knockout'); this.audio.play('cheer', { power: 0.9 }); }
          else this.audio.play(e.who === player ? 'hurt' : 'punch', { power: big ? 1 : 0.5 });
          break;
        }
        case 'dodged': fx.label(spot(e.who), '회피!', '#9be8ff', 38); break;
        case 'whiff': fx.label(spot(enemy), '빗나감', '#e8e1f2', 30); break;
        case 'say':
          if (e.last && !this.reducedMotion) this.camera.shake(12);
          break;
        case 'blip': this.audio.play('talk', { low: e.who === enemy }); break;
        case 'ready':
          this.bench.forEach((a, i) => { a.play('cheer'); a.clipTime = (i * 0.23) % 0.7; });
          this.audio.play('cheer', { power: 0.9 });
          break;
        case 'evade': this.audio.play('evade'); break;
        case 'windup': this.audio.play('warn'); break;
        case 'swing': this.audio.play('swing'); break;
        case 'begin': this.audio.play('brawl'); break;
        case 'done': {
          const win = this.fight.winner === player;
          this.stats.addFight(win);
          if (win && !this.defense) this.boost = 6; // 타격 보상이라 수비 중 격투에는 없다
          this.audio.play(win ? 'win' : 'lose');
          this.ui.onFightEnd({ win, defense: this.defense, ...this.fight.stats });
          break;
        }
        default: break;
      }
    }

    _dropBall(dt) {
      const { p, v } = this.deadBall;
      v.y -= 9.8 * dt;
      p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
      if (p.y < 0.05) { p.y = 0.05; v.y = Math.abs(v.y) * 0.4; v.x *= 0.7; v.z *= 0.7; }
    }

    /** 득점·공수교대·경기 종료 문구를 덧붙여 결과 상태로 넘긴다. */
    _show(outcome, info) {
      const { rules } = this, extra = [];
      if (this._overturned) { // 비디오 판독으로 번복된 결과
        this._overturned = false;
        Object.assign(outcome, { reviewed: true, title: `판정 번복! ${outcome.title}`, hold: Math.max(outcome.hold || 1.5, 2.6) });
      }
      if (this.defense) { // 수비 중: 실점 문구, 투수 AI의 분노는 쌓지 않는다
        if (outcome.runs) { extra.push(`${outcome.runs}점 실점`); this.audio.play('boo', { power: Math.min(1, 0.65 + outcome.runs * 0.12) }); } // 상대 득점에는 홈 관중이 야유한다
        extra.push(info);
        if (rules.inningOver) { extra.push('3아웃 공수교대'); outcome.hold = Math.max(outcome.hold, 2.1); }
        this.sm.go(S.RESULT, { ...outcome, sub: extra.join(' · ') });
        return;
      }
      this.ai.provoke((outcome.homeRun ? 0.35 : 0) + outcome.runs * 0.1 + (['hit', 'groundRule'].includes(outcome.event) ? 0.1 : 0));
      if (outcome.runs) extra.push(`${outcome.runs}점 득점`);
      extra.push(info);
      if (rules.over) { extra.push('끝내기!'); outcome.hold = Math.max(outcome.hold, 2.6); outcome.tone = 'great'; }
      else if (rules.inningOver) { extra.push('3아웃 공수교대'); outcome.hold = Math.max(outcome.hold, 2.1); }
      this.sm.go(S.RESULT, { ...outcome, sub: extra.join(' · ') });
    }

    /** 타격 기록. 몸에 맞은 공은 치려고 한 공이 아니므로 남기지 않는다. */
    _logPitch(contact, judge) {
      const { pitch, batting } = this;
      this.stats.addPitch({ diff: this.diffKey, type: pitch.current.type, inZone: pitch.inZone, swung: batting.swung, contact, judge });
    }

    _launch(swing) {
      if (swing.notOut) { this._launchNotOut(swing); return; }
      const from = { ...this.pitch.ball };
      this.pitch.finish();
      this.batted = new BB.BattedBall(from, swing.hit);
      this._beginCalls();
      // 수비할 때는 플레이어 팀 야수가 잡으므로 실책을 조금 덜 한다. 1루 접전은 심판의 콜대로 진행한다.
      this.fielding.start(from, swing.hit, this.rules.bases, this.rules.outs, this.diff.error * (this.defense ? 0.6 : 1), Boolean(swing.bunt), (p) => this._umpire(p));
      this._fumbleShown = false;
      if (!swing.bunt && !this.defense) this._logPitch(true, swing);
      this.swing = swing;
      this.effects.clear();
      this.effects.burst(from, swing.grade);
      const power = { perfect: 1, good: 0.6, normal: 0.35, weak: 0.18 }[swing.grade];
      if (!this.reducedMotion) this.camera.shake(16 * power);
      this._freeze = 0.04 + 0.1 * power; // 히트스톱: 강한 타격일수록 길게 멈춘다
      this.audio.play('hit', { power });
      if (power >= 0.6 && !this.defense) this.audio.play('cheer', { power: power * 0.6 }); // 홈 관중은 상대 타자의 잘 맞은 타구에는 환호하지 않는다
    }

    /**
     * 낫아웃 플레이 시작: 원바운드로 포수 미트를 빠져나간 공이 홈 뒤로 굴러가고, 타자는 1루로 뛴다.
     * 공이 멀리 빠지면(패스트 볼) 포수가 늦게 주워 타자가 살 수도 있다.
     */
    _launchNotOut(swing) {
      // 공은 포수 앞(미트 높이 아래)에서 장비를 맞고 옆이나 뒤로 튕겨 나간다.
      const from = { x: CONFIG.ACTORS.catcher.x + 0.1, y: 0.12, z: CONFIG.ACTORS.catcher.z + 0.45 };
      this.pitch.finish();
      const far = Math.random() < NOT_OUT_FAR;
      const hit = { speed: far ? 12.5 : 3.4 + Math.random() * 1.6, launch: 6, spray: 180 + (Math.random() * 2 - 1) * 75 };
      this.batted = new BB.BattedBall(from, hit);
      this._beginCalls();
      this.fielding.startNotOut(from, hit, this.rules.bases, this.rules.outs, (p) => this._umpire(p));
      this.swing = { ...swing, hit, bunt: false };
      this._fumbleShown = false;
      this.effects.clear();
      this.effects.label({ x: from.x, y: 2.6, z: from.z }, '낫아웃!', '#ffcf3f', 46);
      this.audio.play('bounce'); this.audio.play('cheer', { power: 0.35 });
      if (!this.defense) this._logPitch(false, this.batting.last);
    }

    /** 새 플레이: 녹화와 판정 기록을 비운다 */
    _beginCalls() {
      this.review.clear();
      this._candidate = null; this._calledFoul = false; this._lineChecked = false; this._overturned = false;
    }

    /** 1루 접전이면 심판의 눈(오차 포함)으로 콜을 정하고, 그 콜대로 플레이를 진행한다. */
    _umpire(p) {
      const r = this.review.callBase(p);
      this._candidate = r.candidate;
      return r.plan;
    }

    /** 타구, 야수, 주자를 같은 시계로 진행한다. */
    _stepPlay(dt) {
      const t = dt * PLAY_SPEED;
      this.fielding.update(t);
      this.review.record(this.fielding.t, this.scene, this.ball); // 비디오 판독용 녹화
      if (this.fielding.loose && !this._fumbleShown) {
        this._fumbleShown = true;
        const p = this.fielding.plan.fumble.point;
        this.effects.label({ x: p.x, y: p.y + 3.2, z: p.z }, '놓쳤다!', '#ffcf3f', 40);
        this.audio.play('bounce'); this.audio.play('cheer', { power: 0.4 });
      }
      if (this.fielding.ballPos) return; // 이미 야수가 잡았다
      for (const e of this.batted.update(t)) {
        if (e === 'bounce' && this.batted.bounces < 4) this.effects.dust(this.batted.p, this.batted.bounces === 1 ? 9 : 4);
        if (e === 'bounce' && this.batted.bounces < 3) this.audio.play('bounce');
        if (e === 'wall') { this.audio.play('wall'); this.effects.dust(this.batted.p, 10); if (!this.reducedMotion) this.camera.shake(4); }
        if (e === 'homerun') {
          if (this.defense) this.audio.play('aww'); // 상대 홈런: 탄식(연출이 시작되면 야유)
          else { this.effects.confetti(this.batted.p); this.audio.play('homerun'); this.audio.play('cheer', { power: 1 }); }
          this._homerCinema();
        }
      }
      // 파울라인 근처에 떨어진 공: 심판이 파울로 부르면(가끔 틀린다) 그 자리에서 플레이가 멈춘다.
      if (!this._lineChecked && this.batted.landing && !this.batted.homeRun) {
        this._lineChecked = true;
        const c = this.review.callLine(this.batted.landing, this.fielding.t, this.fielding.plan.type !== 'foul');
        if (c) {
          this._candidate = c;
          if (c.truth === 'fair' && c.call === 'foul') { this._calledFoul = true; this._finishPlay(); }
        }
      }
    }

    _finishPlay() {
      const { plan, crew } = this.fielding, { rules, swing } = this;
      this._pre = rules.snapshot(); // 비디오 판독으로 번복되면 여기로 되돌린다
      const contact = swing.bunt ? '번트' : `${GRADE_NAME[swing.grade]} · ${swing.timing}`;
      if (plan.type === 'foul' && swing.bunt) {
        const { event } = rules.pitch('buntFoul'), k = event === 'strikeout';
        this.audio.play(k ? 'out' : 'foul');
        this._show({ kind: 'foul', event, runs: 0, title: k ? '스리번트 아웃' : '번트 파울', tone: k ? 'bad' : 'calm', hold: k ? 1.9 : 1.2 }, k ? '2스트라이크 이후 번트 파울' : '페어 지역 안쪽으로 대 보세요');
        return;
      }
      if (plan.type === 'foul' || this._calledFoul) {
        const two = rules.strikes === 2;
        rules.pitch('foul');
        this.audio.play('foul');
        const line = this._candidate?.kind === 'line';
        this._show({ kind: 'foul', event: 'foul', runs: 0, title: line ? '파울! (라인 근처)' : '파울', tone: 'calm', hold: line ? 1.6 : 1.2 }, two ? '2스트라이크 유지' : contact);
        return;
      }
      const outsBefore = rules.outs;
      const runs = rules.applyPlay(plan);
      if (plan.notOut) { this._finishNotOut(plan, runs); return; }
      const who = plan.fielder === undefined ? '' : this.fielding.everyone[plan.fielder].field.pos;
      const far = plan.point ? Math.hypot(plan.point.x, plan.point.z) > 52 : false;
      const area = far ? '외야' : '내야';
      const liner = swing.hit.launch < 16;
      let title, info = contact, tone = 'good', hold = 1.9;
      switch (plan.type) {
        case 'homer': {
          const m = Math.round(BB.BattedBall.predict({ x: 0, y: 0.8, z: 0 }, swing.hit).distance);
          title = ['홈런!', '2점 홈런!', '3점 홈런!', '만루 홈런!'][plan.moves.length - 1]; info = `비거리 ${m}m`; tone = 'great'; hold = 3;
          break;
        }
        case 'groundRule': title = '인정 2루타!'; break;
        case 'hit': title = plan.hit === 1 ? (far ? '안타!' : '내야 안타!') : `${plan.hit}루타!`; break;
        case 'fly':
          title = plan.infieldFly ? '인필드 플라이 아웃' : plan.sacrifice ? '희생플라이!' : liner ? '직선타 아웃' : `${area} 플라이 아웃`;
          info = `${who} 포구`; tone = plan.sacrifice ? 'good' : 'bad';
          break;
        case 'error': title = '실책으로 출루!'; info = `${who} 실책`; break;
        case 'groundOut': title = `${area} 땅볼 아웃`; info = `${who} → 1루 송구`; tone = 'bad'; break;
        case 'forceOut': title = '2루 포스아웃'; info = `${who} → 2루 송구`; tone = 'bad'; break;
        case 'homeOut': title = '홈 포스아웃'; info = `${who} → 홈 송구 · 실점 저지`; tone = 'bad'; break;
        case 'doublePlay': title = '병살타'; info = plan.home ? `${who} → 홈 → 1루` : `${who} → 2루 → 1루`; tone = 'bad'; break;
        default: throw new Error(`처리되지 않은 타구 결과: ${plan.type}`);
      }
      // 3아웃이 타자주자 아웃·포스아웃이면 주자가 그보다 먼저 홈을 밟았어도 득점이 아니다(야구 규칙).
      // 화면에서는 주자가 홈을 밟으므로 점수가 왜 안 올랐는지 결과 문구로 알려 준다.
      if (!runs && rules.inningOver && plan.moves.some((m) => !m.out && m.to === 4)) info = `${info} · 3아웃이 먼저라 홈인 무효`;
      if (swing.bunt) {
        const moved = plan.moves.some((m) => m.from > 0 && !m.out && m.to > m.from);
        if (plan.type === 'hit') title = '번트 안타!';
        if (plan.type === 'fly') title = '번트 뜬공 아웃';
        if (plan.type === 'groundOut') {
          const ok = moved && outsBefore < 2;
          title = runs ? '스퀴즈 성공!' : ok ? '희생번트 성공!' : '번트 아웃';
          if (ok) tone = 'good';
        }
      }
      if (this.defense) { // 수비 중: 안타·홈런은 허용, 아웃은 잘 막은 것
        tone = INVERT[tone];
        if (['hit', 'homer', 'groundRule'].includes(plan.type)) title = `${title.replace(/!$/, '')} 허용`;
        if (plan.type === 'error') title = '실책으로 출루 허용';
        if (plan.type === 'fly' && plan.sacrifice) title = '희생플라이 허용';
        if (runs || plan.hit || plan.type === 'error' || plan.type === 'homer') { if (!runs) this.audio.play('aww'); } // 실점했다면 _show에서 야유가 나온다
        else { this.audio.play('out'); this.audio.play('cheer', { power: 0.6 }); }
      } else if (plan.type !== 'homer') {
        if (runs) { this.audio.play('score'); this.audio.play('cheer', { power: 0.7 }); }
        else if (plan.hit || plan.type === 'error') this.audio.play('cheer', { power: 0.45 });
        else { this.audio.play('out'); this.audio.play('aww'); }
      }
      this._show({ kind: 'play', event: plan.type, runs, homeRun: plan.type === 'homer', title, tone, hold }, info);
    }

    /**
     * 비디오 판독 제안. 이번 콜로 손해를 본 쪽이 요청할 수 있다. 플레이어라면 버튼을 띄우고 결과 안내를 조금 길게 보여 주며,
     * 상대라면 콜이 틀렸을 때 높은 확률로(맞았을 때도 가끔) 직접 요청한다.
     */
    _offerReview(outcome) {
      this._offer = false;
      const c = this._candidate;
      if (!c || c.used || outcome.reviewed) return;
      const batHurt = BB.ReviewManager.hurt(c) === 'bat', playerHurt = batHurt !== this.defense;
      if (playerHurt) {
        if (this.review.left.player <= 0) return;
        this._offer = true;
        this.ui.onReview?.(true, this.review.left.player);
        outcome.hold = Math.max(outcome.hold || 1.5, REVIEW_OFFER);
      } else if (this.review.left.ai > 0 && Math.random() < (c.truth !== c.call ? AI_REVIEW.wrong : AI_REVIEW.right)) {
        this.sm.after(AI_REVIEW.delay, () => this._requestReview('ai'));
      }
    }

    _requestReview(by) {
      const c = this._candidate;
      if (!c || c.used || this.state !== S.RESULT) return;
      c.used = true; this._offer = false;
      this.ui.onReview?.(false);
      this.sm.go(S.REVIEW, { by });
    }

    /** 판독 종료: 원심 유지면 결과를 그대로 다시 보여 주고, 번복이면 상태를 되돌려 진짜 결과를 적용한다. */
    _endReview() {
      const r = this.review.finish(), c = r.c;
      if (!r.overturn) {
        this.sm.go(S.RESULT, { ...this.outcome, reviewed: true, title: `원심 유지 · ${this.outcome.title}`, hold: 2.2 });
        return;
      }
      this.rules.restore(this._pre);
      this._calledFoul = false;
      if (c.kind === 'base') this.fielding.plan = c.truthPlan;
      this._swap = false;
      this._overturned = true;
      this._finishPlay();
    }

    /** 낫아웃 결과 문구와 소리. 타자 아웃이면 삼진 처리(투수 탈삼진)이고, 살면 '낫아웃 출루'다. */
    _finishNotOut(plan, runs) {
      const who = this.fielding.everyone[plan.fielder].field.pos, safe = plan.type === 'notOutSafe';
      const last = plan.throws.at(-1), base = ['', '1루', '2루', '3루', '홈'][last?.to || 1];
      let title = safe ? '낫아웃 출루!' : '낫아웃 · 1루 송구 아웃', tone = safe ? 'good' : 'bad';
      if (!safe && plan.type !== 'groundOut') title = `낫아웃 · ${base} 포스아웃`;
      const info = safe ? `공이 뒤로 빠졌다 · ${who}가 늦게 주웠다` : `${who} → ${base} 송구`;
      if (this.defense) { tone = INVERT[tone]; if (safe) title = '낫아웃 출루 허용'; }
      const good = this.defense ? !safe : safe;
      this.audio.play(good ? 'cheer' : 'out', { power: 0.6 });
      if (!good) this.audio.play('aww');
      this._show({ kind: 'play', event: safe ? 'notOutSafe' : 'notOut', runs, title, tone, hold: 2 }, info);
    }

    // ───────── 입력과 루프 ─────────

    _handle(ev) {
      if (ev.type === 'pause') { this.pause(); return; }
      if (ev.type === 'mute') { this.ui.onMute(this.audio.toggleMute()); return; }
      if (this.cutin) { if (['primary', 'start'].includes(ev.type)) this._skipCutin(); return; } // 홈런 연출 중 다른 입력은 받지 않는다
      const s = this.state;
      if (s === S.REVIEW) { if (['primary', 'start', 'review'].includes(ev.type)) this.review.skip(); return; }
      if (s === S.RESULT && ev.type === 'review') { if (this._offer) this._requestReview('player'); return; }
      if (s === S.TITLE || s === S.GAME_OVER) {
        if (ev.type === 'start') this.sm.go(S.READY);
        if (ev.type === 'title') this.sm.go(S.TITLE);
        return;
      }
      if (s === S.FIGHT) {
        if (this.fight.phase === 'talk') { // 좌클릭·Space·버튼은 다음 대사, 우클릭은 건너뛰기
          if (ev.type === 'secondary' && !ev.key) this.fight.skipTalk();
          else if (['primary', 'secondary', 'start'].includes(ev.type)) this.fight.advanceTalk();
          return;
        }
        if (this.fight.phase === 'done') { if (ev.type === 'start') this._leaveFight(); }
        else if (ev.type === 'primary') {
          if (this.fight.attack(this.targetRegion, this.camera.unproject(ev.x, ev.y, this.fighters.enemy.sk.hip.z))) this.audio.play('swing');
        }
        else if (ev.type === 'secondary') this.fight.dodge();
        return;
      }
      if (this.defense) { // 투수로 수비 중: 클릭·터치로 던지고 1~5로 구종을 고른다
        if (ev.type === 'pitchType' && s === S.READY) this.selectPitch(ev.value);
        if (ev.type === 'primary' && s === S.READY) this._throw();
        return;
      }
      if (ev.type === 'bunt' && (s === S.READY || s === S.PITCHING || s === S.BATTING)) this.buntOn = !this.buntOn;
      // 번트 자세에서 클릭·터치는 배트를 댈 위치만 정한다. 클릭 한 번에 번트가 풀려 강공으로 바뀌던 문제를 막는다.
      // 강공으로 돌아가려면 번트 버튼(B)을 다시 누른다.
      if (ev.type === 'primary' && this.buntOn) return;
      if (ev.type === 'primary' && (s === S.READY || s === S.PITCHING || s === S.BATTING)) this._swing();
      if (ev.type === 'secondary' && (s === S.PITCHING || s === S.BATTING) && this.batting.dodge()) this.buntOn = false;
    }

    /** 격투를 마치고 맞았던 타자가 1루에 나간 상황 그대로 경기를 재개한다. */
    _leaveFight() {
      const win = this.fight.winner === this.fight.player;
      const defense = this.defense;
      this._advance();
      if (this.state === S.READY && win && !defense) {
        this.notice = this.notice || { title: '기세 상승!', sub: `다음 ${this.boost}구 동안 타격 판정이 넓어집니다`, tone: 'great' };
      }
    }

    // ───────── 일시정지와 중단 ─────────

    get canPause() { return this.state !== S.TITLE && this.state !== S.GAME_OVER; }

    /** 일시정지는 별도 상태가 아니라 시계를 멈추는 것이라, 어느 장면에서든 멈춘 자리에서 이어진다. */
    pause() {
      if (this.paused || !this.canPause) return;
      this.paused = true;
      this.countdown = 0;
      this.input.flush();
      this.audio.hold(true);
      this.ui.onPause(true, { rules: this.rules, diffKey: this.diffKey });
    }

    resume() {
      if (!this.paused) return;
      this._unpause();
      this.countdown = RESUME_DELAY;
    }

    /** @param {boolean} silent 종료할 때처럼 소리를 되살리지 않고 정지만 푼다 */
    _unpause(silent = false) {
      this.paused = false;
      this.countdown = 0;
      this.input.flush();
      if (!silent) this.audio.hold(false);
      this.ui.onPause(false);
    }

    /** 진행 중인 경기를 버리고 초기화면으로 나간다. */
    toTitle() {
      this.buntOn = false;
      if (this.paused) this._unpause();
      this.countdown = 0; // 카운트다운 중에 나가도 숫자가 남지 않게 한다
      this.sm.abort(S.TITLE);
    }

    /** 점수를 초기화하고 고른 난이도로 1회부터 다시 시작한다. */
    restart(diffKey = this.diffKey) {
      this.toTitle();
      this.setDifficulty(diffKey);
      this.sm.go(S.READY);
    }

    /** 게임을 끝낸다. 루프와 소리를 모두 멈춘다. */
    quit() {
      if (this.paused) this._unpause(true);
      this.toTitle();
      this.stop();
      Object.assign(this.camera, this.camera.home());
      this.renderer.render(); // 멈춘 화면에 이전 경기 장면이 남지 않게 한다
      this.audio.hold(true);
    }

    /** 종료 화면에서 다시 켠다. */
    reopen() {
      this.audio.hold(false);
      this.start();
    }

    /** 고정 스텝 로직. 렌더링 API를 호출하지 않는다. */
    update(dt) {
      if (this.paused || this.countdown > 0) {
        for (const ev of this.input.drain()) {
          if (ev.type === 'mute') this._handle(ev);
          if (ev.type === 'pause') { if (this.paused) this.resume(); else this.pause(); }
        }
        if (!this.paused) {
          this.countdown = Math.max(0, this.countdown - dt);
          if (!this.defense) this.batting.update(this.input.pointer); // 기다리는 동안 조준은 미리 맞출 수 있다
        }
        return;
      }
      this.time += dt;
      for (const ev of this.input.drain()) {
        const before = this.state;
        this._handle(ev);
        if (this.paused) return;
        if (this.state !== before) break; // 전환 이전에 쌓인 입력은 폐기
      }
      if (this._freeze > 0) { // 히트스톱 중에는 카메라 흔들림과 이펙트만 진행
        this._freeze -= dt;
      } else {
        this.sm.update(dt);
        this._stepBatter(dt);
        if (this.cutin) this._stepCutin(dt);
        if (Boolean(this.cutin) !== this._cutinShown) { this._cutinShown = Boolean(this.cutin); this.ui.onCutin?.(this._cutinShown); }
        for (const a of this.scene) a.update(dt);
        if (this.fielding.batterGone) this.batter.update(dt);
      }
      this._syncBunt();
      if (!this.defense) this.batting.update(this.input.pointer); // 수비 중에는 상대 타자 AI가 조준한다
      this._aimMitt(dt);
      this._syncDefense();
      if (!this.defense && this.batter.clipName === 'swing' && this.batter.clipTime < CONFIG.SWING_LEAD) this.batter.aim = { ...this.batting.aim };
      this.excitement += ((this.outcome?.homeRun || this.rules.over || this.state === S.FIGHT ? 1 : this.outcome?.runs ? 0.8 : this.batted ? 0.4 : 0.15) - this.excitement) * dt * 1.5;
      if (this.pitcher.angry && (this.showdown || CONFIG.DIFFICULTY[this.diffKey].hintAt < 0.5)) this._steam(dt);
      this.effects.update(dt, this._freeze > 0 ? null : this.ball);
      if (!this.batted) this.fielding.jogHome(dt);
      // 경기 중에는 관중 소리를 깔고 가끔 자연 함성·박수를 낸다. 타이틀·결과 화면에서는 조용히 한다.
      const live = this.state !== S.TITLE && this.state !== S.GAME_OVER;
      this.audio.setCrowd(this.excitement, live);
      this.audio.ambience(dt, live, this.excitement > 0.5 || this.state === S.FIGHT);
      this._updateCamera(dt);
    }

    /**
     * 포수 미트 위치(월드 좌표). 타석 화면에서 포수 몸은 카메라와 타석 사이에 있어 존을 통째로 가리므로
     * 몸은 그리지 않고 미트만 보여 준다. 처음에는 가운데에 두고 공이 거의 다 왔을 때 받을 곳으로 옮긴다.
     * 미리 움직이면 공이 올 위치를 알려 주는 셈이라 난이도별 힌트보다 늦게 반응한다.
     */
    _aimMitt(dt) {
      const { pitch } = this, zm = BB.CONFIG.BALL.mittZ;
      // 수비할 때는 내 포수가 던질 곳에 미트를 대 주므로 미트가 곧 조준점이다.
      const aimAt = (p) => { const q = this.camera.project({ ...p, z: 0 }); return this.camera.unproject(q.x, q.y, zm); };
      if (this.defense && (this.state === S.READY || this.state === S.PITCHING) && !this.paused) {
        const a = this.state === S.READY ? this.pitchAim : (pitch.current?.target || this.pitchAim);
        this.mitt = { ...aimAt(a), z: zm, shown: 1, bean: a.x < BEAN_X, aim: this.state === S.READY };
        return;
      }
      if (!pitch.path || this.batted || this.deadBall || ![S.BATTING, S.RESULT].includes(this.state)) { this.mitt = null; return; }
      const center = this.defense ? { ...aimAt(pitch.current.target), z: zm } : { x: 0, y: 0.8, z: zm };
      const u = 1 - zm / pitch.path.from.z, catchAt = pitch.path.at(u * pitch.path.duration);
      const w = pitch.caught || pitch.inMitt ? 1 : BB.M.clamp((pitch.progress - 0.72) / 0.22, 0, 1);
      const want = { x: center.x + (catchAt.x - center.x) * w, y: center.y + (catchAt.y - center.y) * w, z: zm };
      const prev = this.mitt || center, s = Math.min(1, dt * (pitch.caught ? 30 : 14));
      this.mitt = { x: prev.x + (want.x - prev.x) * s, y: prev.y + (want.y - prev.y) * s, z: zm, shown: this.defense ? 1 : w };
    }

    /** 화난 투수의 콧김. 쉬움·보통에서는 고의 투구를 미리 알아챌 단서가 된다. */
    _steam(dt) {
      this._steamT = (this._steamT || 0) + dt;
      if (this._steamT < 0.11) return;
      this._steamT = 0;
      const h = this.pitcher.sk.head;
      for (const s of [-1, 1]) this.effects.puff({ x: h.x + s * 0.34, y: h.y + 0.05, z: h.z }, { x: s * 1.5, y: 0.9, z: 0 });
    }

    _updateCamera(dt) {
      const cam = this.camera, p = this.input.pointer;
      if (this.state === S.REVIEW && this.review.active) { Object.assign(cam, this.review.camera(), { shakeX: 0, shakeY: 0 }); return; } // 판독 중계 카메라
      let t = cam.home();
      cam.follow = 5;
      if (this.state === S.FIGHT) {
        t = this._fightShot();
        cam.follow = 6;
      } else if (this.batted && this._freeze <= 0) {
        t = cam.track(this.ball || this.batted.p);
        cam.follow = 7;
      } else if (this.showdown > 0) { // 타자와 투수를 한 화면에 크게 잡는다
        t.focal = 1900; t.cx = 800; t.horizon = 235;
        cam.follow = 6;
      } else if (!this.reducedMotion && (this.state === S.TITLE || this.state === S.GAME_OVER)) {
        t.x = Math.sin(this.time * 0.35) * 0.55;
        t.y += 0.12 + Math.sin(this.time * 0.22) * 0.1;
      } else if (!this.reducedMotion && this.state === S.READY && !this.defense) {
        t.x = (p.inside ? p.x / CONFIG.VIEW.W - 0.5 : 0) * 0.3;
      }
      // 투구 중에는 카메라를 고정해 조준 좌표가 손을 떼도 움직이지 않게 한다.
      cam.target = t;
      cam.update(dt);
    }

    start() {
      if (this._raf) return; // 루프 중복 실행 방지
      const frame = (now) => {
        this._raf = requestAnimationFrame(frame);
        const elapsed = Math.min((now - (this._last || now)) / 1000, CONFIG.LOOP.MAX_FRAME);
        this._last = now;
        this._acc += elapsed;
        while (this._acc >= CONFIG.LOOP.STEP) {
          this.update(CONFIG.LOOP.STEP);
          this._acc -= CONFIG.LOOP.STEP;
        }
        this.renderer.render();
      };
      this._raf = requestAnimationFrame(frame);
    }

    stop() { cancelAnimationFrame(this._raf); this._raf = 0; this._last = 0; this._acc = 0; }
  }

  BB.GameManager = GameManager;
})(globalThis.BB = globalThis.BB || {});
