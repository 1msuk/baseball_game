/**
 * AudioManager.js - 모든 소리를 Web Audio API로 실시간 합성한다.
 * 음원 파일이 없어 file:// 실행과 저작권 문제가 없고, 용량도 늘지 않는다.
 * 오디오를 쓸 수 없거나 음소거 상태여도 게임은 그대로 진행된다(play는 절대 예외를 던지지 않는다).
 */
(function (BB) {
  'use strict';

  const STORE_KEY = 'baseball-brawl:muted';
  const MAX_VOICES = 44; // 관중 함성·야유는 목소리 여러 개를 겹쳐 만들기 때문에 넉넉히 둔다

  /**
   * 효과음 레시피. s.tone: 음정이 있는 소리, s.noise: 필터를 통과한 잡음
   * 시간은 초, 주파수는 Hz. p.power(0~1)는 타격 세기
   */
  const RECIPES = {
    ui: (s) => s.tone({ type: 'triangle', f0: 520, f1: 780, dur: 0.08, gain: 0.22 }),
    pitch: (s) => { s.noise({ f0: 700, f1: 2600, q: 1.2, dur: 0.22, gain: 0.3 }); },
    swing: (s) => s.noise({ f0: 2400, f1: 500, q: 1.6, dur: 0.17, gain: 0.5, attack: 0.04 }),
    catch: (s) => { s.noise({ type: 'lowpass', f0: 1500, f1: 300, dur: 0.07, gain: 0.7 }); s.tone({ f0: 170, f1: 80, dur: 0.09, gain: 0.4 }); },
    hit: (s, p) => { // 나무 배트: 짧은 클릭 + 공명음 + 저음
      const k = 0.45 + 0.55 * (p.power ?? 0.5);
      s.noise({ type: 'highpass', f0: 2200, f1: 1800, dur: 0.035, gain: 0.8 * k });
      s.tone({ type: 'triangle', f0: 980 + 260 * k, f1: 620, dur: 0.1, gain: 0.55 * k });
      s.tone({ f0: 240, f1: 90, dur: 0.16, gain: 0.7 * k });
    },
    foul: (s) => { s.tone({ type: 'square', f0: 330, f1: 320, dur: 0.11, gain: 0.12 }); s.tone({ type: 'square', f0: 247, f1: 240, dur: 0.2, gain: 0.12, delay: 0.13 }); },
    bounce: (s) => s.tone({ f0: 150, f1: 70, dur: 0.07, gain: 0.25 }),
    shatter: (s) => { // 스크린 유리가 깨지는 소리
      s.noise({ type: 'highpass', f0: 2600, f1: 5200, dur: 0.5, gain: 0.5 });
      [2400, 3100, 3800, 2900, 4300].forEach((f, i) => s.tone({ type: 'triangle', f0: f, f1: f * 0.9, dur: 0.12, gain: 0.08, delay: 0.04 + i * 0.05 }));
      s.noise({ type: 'lowpass', f0: 500, f1: 120, dur: 0.3, gain: 0.5 });
    },
    whoosh: (s) => s.noise({ type: 'bandpass', f0: 400, f1: 2600, dur: 0.35, gain: 0.35 }),
    wall: (s) => { s.noise({ type: 'lowpass', f0: 700, f1: 160, dur: 0.18, gain: 0.6 }); },
    strike: (s) => { s.tone({ type: 'square', f0: 392, f1: 388, dur: 0.09, gain: 0.12 }); s.tone({ type: 'square', f0: 523, f1: 520, dur: 0.14, gain: 0.12, delay: 0.09 }); },
    ball: (s) => s.tone({ type: 'triangle', f0: 440, f1: 430, dur: 0.16, gain: 0.2 }),
    out: (s) => [392, 330, 262].forEach((f, i) => s.tone({ type: 'triangle', f0: f, f1: f * 0.98, dur: 0.16, gain: 0.22, delay: i * 0.12 })),
    score: (s) => [523, 659, 784].forEach((f, i) => s.tone({ type: 'square', f0: f, f1: f, dur: 0.13, gain: 0.12, delay: i * 0.08 })),
    homerun: (s) => { // 팡파르 + 불꽃놀이
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => { s.tone({ type: 'square', f0: f, f1: f, dur: i === 5 ? 0.55 : 0.14, gain: 0.13, delay: i * 0.13 }); s.tone({ type: 'triangle', f0: f / 2, f1: f / 2, dur: 0.2, gain: 0.16, delay: i * 0.13 }); });
      [0.25, 0.7, 1.2].forEach((d) => s.noise({ type: 'lowpass', f0: 2600, f1: 120, dur: 0.5, gain: 0.35, delay: d }));
    },
    cheer: (s, p) => { // 여러 대역의 잡음이 부풀었다 가라앉는 함성
      const k = p.power ?? 0.6, d = 1 + 1.6 * k;
      s.noise({ f0: 700, f1: 1000, q: 0.7, dur: d, gain: 0.5 * k, attack: d * 0.22 });
      s.noise({ f0: 1700, f1: 2200, q: 1.1, dur: d * 0.9, gain: 0.24 * k, attack: d * 0.18 });
      for (let i = 0; i < 4; i++) s.tone({ type: 'sine', f0: 1500 + i * 170, f1: 2300 + i * 120, dur: 0.28, gain: 0.035 * k, delay: 0.15 + i * 0.21 });
      RECIPES.roar(s, { power: k * 0.7 }); // 사람 목소리 함성을 겹친다
      if (k > 0.55) RECIPES.clap(s, { n: Math.round(20 * k), len: d });
    },
    aww: (s) => { s.noise({ f0: 620, f1: 300, q: 1.4, dur: 0.9, gain: 0.32, attack: 0.15 }); },
    // 관중 목소리. 음정이 조금씩 다른 톱니파 여러 개를 모음 대역(포먼트) 필터에 통과시켜 사람 소리처럼 들리게 한다.
    roar: (s, p) => { // "와아아" 하고 올라가는 환호
      const k = p.power ?? 0.5, d = 1.1 + k;
      for (let i = 0; i < 7; i++) {
        const f = 210 + Math.random() * 190;
        s.voice({ f0: f, f1: f * (1.18 + Math.random() * 0.2), dur: d * (0.7 + Math.random() * 0.4), gain: 0.05 * k, attack: 0.18 + Math.random() * 0.25, delay: Math.random() * 0.25, vowel: [850, 1250] });
      }
      s.noise({ f0: 900, f1: 1300, q: 0.7, dur: d, gain: 0.22 * k, attack: d * 0.25 });
    },
    boo: (s, p) => { // "우우우" 하고 길게 깔리는 야유
      const k = p.power ?? 0.8, d = 1.9 + 0.6 * k;
      for (let i = 0; i < 9; i++) {
        const f = 105 + Math.random() * 75;
        s.voice({ f0: f, f1: f * (0.88 + Math.random() * 0.06), dur: d * (0.75 + Math.random() * 0.3), gain: 0.075 * k, attack: 0.25 + Math.random() * 0.3, delay: Math.random() * 0.35, vowel: [320, 760] });
      }
      s.noise({ type: 'lowpass', f0: 520, f1: 380, dur: d, gain: 0.2 * k, attack: 0.4 });
    },
    // 비디오 판독: 중계 전환음, 정지 화면 셔터, 판정 발표(번복 팡파르 / 원심 유지 둔탁한 소리)
    review: (s) => {
      s.noise({ type: 'bandpass', f0: 600, f1: 4000, q: 0.8, dur: 0.35, gain: 0.25, attack: 0.15 });
      for (const [f, d] of [[660, 0.3], [880, 0.42], [1320, 0.55]]) s.tone({ type: 'square', f0: f, f1: f, dur: 0.12, gain: 0.07, delay: d });
    },
    shutter: (s) => { s.noise({ type: 'highpass', f0: 3000, f1: 2000, dur: 0.04, gain: 0.35 }); s.noise({ type: 'highpass', f0: 2600, f1: 1800, dur: 0.05, gain: 0.25, delay: 0.07 }); },
    overturn: (s) => {
      for (const [f, d] of [[523, 0], [659, 0.1], [784, 0.2], [1047, 0.32]]) s.tone({ type: 'triangle', f0: f, f1: f, dur: 0.35, gain: 0.16, delay: d });
      RECIPES.roar(s, { power: 0.6 });
    },
    uphold: (s) => { s.tone({ f0: 180, f1: 90, dur: 0.4, gain: 0.4 }); s.tone({ type: 'square', f0: 392, f1: 392, dur: 0.25, gain: 0.06, delay: 0.05 }); },
    // 홈런 베이스 러닝 연출
    step: (s) => s.noise({ type: 'lowpass', f0: 420, f1: 160, dur: 0.06, gain: 0.22 }), // 흙을 밟는 발소리
    touch: (s) => { s.tone({ f0: 210, f1: 120, dur: 0.1, gain: 0.45 }); s.noise({ type: 'lowpass', f0: 900, f1: 300, dur: 0.08, gain: 0.4 }); }, // 베이스를 밟는 소리
    popper: (s, p) => { // 파티 폭죽(크래커): '펑' + 종이가 흩날리는 바스락 소리
      const k = p.big ? 1 : 0.75;
      s.noise({ type: 'highpass', f0: 1800, f1: 900, dur: 0.05, gain: 0.9 * k });
      s.tone({ f0: 320, f1: 90, dur: 0.12, gain: 0.5 * k });
      s.noise({ type: 'bandpass', f0: 5200, f1: 3600, q: 0.9, dur: 0.6, gain: 0.12 * k, delay: 0.05, attack: 0.05 });
    },
    firework: (s, p) => { // 불꽃놀이: 휘익 올라가 '쿵' 터지고 '타닥' 불티가 튄다
      const k = p.big ? 1 : 0.65;
      s.tone({ type: 'sine', f0: 900, f1: 2600, dur: 0.45, gain: 0.05 * k });
      s.tone({ f0: 120, f1: 40, dur: 0.5, gain: 0.55 * k, delay: 0.5 });
      s.noise({ type: 'lowpass', f0: 1600, f1: 160, dur: 0.6, gain: 0.45 * k, delay: 0.5 });
      for (let i = 0; i < 6; i++) s.noise({ type: 'highpass', f0: 3000, f1: 2500, dur: 0.025, gain: 0.18 * k, delay: 0.62 + i * 0.07 + Math.random() * 0.05 });
    },
    clap: (s, p) => { // 박수. 짧은 잡음을 여러 번 흩뿌린다
      const n = p.n ?? 14, len = p.len ?? 1.2;
      for (let i = 0; i < n; i++) s.noise({ type: 'bandpass', f0: 1300 + Math.random() * 900, f1: 900, q: 1.3, dur: 0.035, gain: 0.07 + Math.random() * 0.05, delay: Math.random() * len });
    },
    hitByPitch: (s) => { s.noise({ type: 'lowpass', f0: 900, f1: 200, dur: 0.1, gain: 0.9 }); s.tone({ f0: 190, f1: 60, dur: 0.2, gain: 0.7 }); s.tone({ type: 'sawtooth', f0: 620, f1: 260, dur: 0.28, gain: 0.1, delay: 0.1 }); },
    tension: (s) => { s.tone({ type: 'sawtooth', f0: 73, f1: 69, dur: 1.5, gain: 0.22, attack: 0.1 }); s.tone({ type: 'sawtooth', f0: 110, f1: 116, dur: 1.5, gain: 0.14, attack: 0.3 }); [0, 0.42, 0.84].forEach((d) => s.tone({ f0: 95, f1: 45, dur: 0.22, gain: 0.7, delay: d })); },
    brawl: (s) => { [0, 0.16, 0.32].forEach((d) => { s.tone({ type: 'sine', f0: 1240, f1: 1225, dur: 0.6, gain: 0.2, delay: d }); s.tone({ type: 'sine', f0: 2090, f1: 2070, dur: 0.35, gain: 0.09, delay: d }); }); },
    punch: (s, p) => { const k = 0.6 + 0.4 * (p.power ?? 0.5); s.noise({ type: 'lowpass', f0: 1700, f1: 240, dur: 0.09, gain: 0.8 * k }); s.tone({ f0: 210 + 70 * k, f1: 55, dur: 0.15, gain: 0.8 * k }); },
    hurt: (s) => { s.noise({ type: 'lowpass', f0: 1000, f1: 180, dur: 0.11, gain: 0.8 }); s.tone({ type: 'sawtooth', f0: 300, f1: 120, dur: 0.18, gain: 0.16 }); },
    evade: (s) => s.noise({ f0: 900, f1: 3200, q: 2, dur: 0.14, gain: 0.3 }),
    talk: (s, p) => s.tone({ type: 'square', f0: p.low ? 190 : 300, f1: p.low ? 170 : 330, dur: 0.045, gain: 0.1 }),
    warn: (s) => { s.tone({ type: 'square', f0: 880, f1: 880, dur: 0.06, gain: 0.1 }); s.tone({ type: 'square', f0: 880, f1: 880, dur: 0.06, gain: 0.1, delay: 0.1 }); },
    knockout: (s) => { s.noise({ type: 'lowpass', f0: 2400, f1: 90, dur: 0.6, gain: 0.9 }); s.tone({ f0: 320, f1: 38, dur: 0.7, gain: 0.8 }); },
    win: (s) => [523, 523, 523, 698, 880, 1047].forEach((f, i) => { const d = [0, 0.12, 0.24, 0.36, 0.54, 0.72][i]; s.tone({ type: 'square', f0: f, f1: f, dur: i === 5 ? 0.7 : 0.15, gain: 0.13, delay: d }); s.tone({ type: 'triangle', f0: f / 2, f1: f / 2, dur: 0.2, gain: 0.18, delay: d }); }),
    lose: (s) => [392, 370, 349, 262].forEach((f, i) => s.tone({ type: 'triangle', f0: f, f1: f * 0.96, dur: i === 3 ? 0.8 : 0.24, gain: 0.28, delay: i * 0.25 })),
  };

  class AudioManager {
    /** @param {() => BaseAudioContext} create 테스트에서 오프라인 컨텍스트를 주입할 수 있다 */
    constructor(create = () => new (window.AudioContext || window.webkitAudioContext)()) {
      this._create = create;
      this.ctx = null;
      this.voices = 0;
      this.crowdLevel = 0;
      this.held = false; // 일시정지 중에는 클릭해도 소리를 다시 켜지 않는다
      this.muted = false;
      try { this.muted = localStorage.getItem(STORE_KEY) === '1'; } catch { /* 저장소가 막힌 환경 */ }
    }

    /** 브라우저 정책상 첫 클릭·키 입력 안에서 호출해야 소리가 켜진다. */
    unlock() {
      try {
        if (!this.ctx) this._setup(this._create());
        if (!this.held && this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume().catch(() => {});
      } catch (err) {
        console.warn('[오디오] 사용할 수 없어 무음으로 진행합니다:', err.message);
        this.ctx = null;
      }
    }

    _setup(ctx) {
      this.ctx = ctx;
      // resume()과 suspend()는 비동기라 연달아 부르면 순서가 뒤바뀔 수 있다. 멈춰야 하는데 켜졌으면 다시 멈춘다.
      ctx.onstatechange = () => { if (this.held && ctx.state === 'running') ctx.suspend().catch(() => {}); };
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      const limiter = ctx.createDynamicsCompressor(); // 소리가 겹쳐도 깨지지 않게 한다
      limiter.threshold.value = -14; limiter.ratio.value = 12; limiter.attack.value = 0.002;
      this.master.connect(limiter).connect(ctx.destination);

      // 잡음 2초를 한 번만 만들어 모든 효과음과 관중 소리가 공유한다.
      const rnd = BB.M.seeded(77), buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
      this.buffer = buf;
      this._startCrowd();
    }

    /**
     * 경기장 바닥에 깔리는 관중 소리. 낮은 웅성거림과 높은 함성 대역 두 겹이고,
     * 느린 진동(LFO)으로 크기가 출렁여 사람들이 계속 떠드는 것처럼 들린다.
     */
    _startCrowd() {
      const { ctx } = this;
      this.crowd = ctx.createGain();
      this.crowd.gain.value = 0;
      this.crowd.connect(this.master);
      [[520, 0.55, 1, 0.11], [1350, 0.9, 0.45, 0.07]].forEach(([freq, q, gain, rate], i) => {
        const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
        src.buffer = this.buffer; src.loop = true;
        f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
        g.gain.value = gain;
        lfo.frequency.value = rate; depth.gain.value = gain * 0.35;
        lfo.connect(depth).connect(g.gain);
        src.connect(f).connect(g).connect(this.crowd);
        src.start(0, i * 0.7); lfo.start(); // 두 겹이 같은 잡음 위치를 쓰지 않게 시작점을 어긋낸다
      });
      this._ambT = 2; // 다음 자연 함성까지 남은 시간(초)
    }

    /**
     * @param {number} level 0(조용)~1(열광). 관중 소리 크기
     * @param {boolean} live 경기 중인지. 타이틀·결과 화면에서는 관중 소리를 내린다
     */
    setCrowd(level, live = true) {
      if (!this.ctx) return;
      const target = live ? 0.07 + level * 0.14 : 0;
      if (Math.abs(target - this.crowdLevel) < 0.004) return;
      this.crowdLevel = target;
      this.crowd.gain.setTargetAtTime(target, this.ctx.currentTime, live ? 0.4 : 0.6);
    }

    /**
     * 경기 중 가끔 터지는 자연스러운 함성과 박수. 게임 루프에서 매 스텝 부른다.
     * @param {number} dt 경과 시간(초), @param {boolean} live 경기 중인지, @param {boolean} quiet 큰 소리가 나는 중이면 이번 차례는 쉰다
     */
    ambience(dt, live, quiet = false) {
      if (!this.ctx || !live || this.held) return;
      this._ambT -= dt;
      if (this._ambT > 0) return;
      this._ambT = 4 + Math.random() * 5;
      if (quiet) return;
      if (Math.random() < 0.45) this.play('clap', { n: 10 + Math.floor(Math.random() * 10), len: 1 + Math.random() });
      else this.play('roar', { power: 0.18 + Math.random() * 0.17 });
    }

    /** 일시정지·종료 시 재생 중이던 소리까지 그대로 멈추고, 해제하면 이어서 재생한다. */
    hold(on) {
      this.held = on;
      if (this.ctx) (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.02);
      try { localStorage.setItem(STORE_KEY, this.muted ? '1' : '0'); } catch { /* 저장 실패는 무시 */ }
      return this.muted;
    }

    play(name, params = {}) {
      if (!this.ctx || this.muted || this.voices > MAX_VOICES) return;
      const recipe = RECIPES[name];
      if (!recipe) { console.warn(`[오디오] 없는 효과음: ${name}`); return; }
      try { recipe(this, params); } catch (err) { console.warn('[오디오] 재생 실패:', err.message); }
    }

    /** 공통 음량 곡선: 짧게 올라가고 지수적으로 사라진다. */
    _envelope(node, src, { dur, gain, delay = 0, attack = 0.004 }) {
      const t = this.ctx.currentTime + delay, g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
      const end = t + Math.max(dur, attack + 0.02);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * 0.06), end);
      g.gain.linearRampToValueAtTime(0.0001, end + 0.04); // 끝에서 '툭' 끊기는 소리를 막는다
      node.connect(g).connect(this.master);
      this.voices++;
      src.onended = () => { this.voices--; g.disconnect(); };
      src.start(t);
      src.stop(end + 0.05);
    }

    tone({ type = 'sine', f0, f1, dur, ...rest }) {
      const o = this.ctx.createOscillator(), t = this.ctx.currentTime + (rest.delay || 0);
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      this._envelope(o, o, { dur, ...rest });
    }

    /** 사람 목소리 한 개: 톱니파 + 약한 떨림 + 모음 두 대역(vowel) 필터 */
    voice({ f0, f1, dur, vowel = [700, 1200], ...rest }) {
      const { ctx } = this, o = ctx.createOscillator(), t = ctx.currentTime + (rest.delay || 0);
      const vib = ctx.createOscillator(), vd = ctx.createGain(), mix = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      vib.frequency.value = 4 + Math.random() * 3; vd.gain.value = f0 * 0.025;
      vib.connect(vd).connect(o.frequency);
      for (const fv of vowel) { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fv; b.Q.value = 4; o.connect(b).connect(mix); }
      vib.start(t); vib.stop(t + dur + 0.2);
      this._envelope(mix, o, { dur, ...rest, gain: rest.gain * 3 }); // 좁은 필터를 거치며 줄어든 음량 보정
    }

    noise({ type = 'bandpass', f0, f1, q = 0.8, dur, ...rest }) {
      const n = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), t = this.ctx.currentTime + (rest.delay || 0);
      n.buffer = this.buffer; n.loop = true;
      f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      n.connect(f);
      this._envelope(f, n, { dur, ...rest, gain: rest.gain * 2.2 }); // 필터를 거치며 줄어든 음량 보정
    }
  }

  AudioManager.NAMES = Object.freeze(Object.keys(RECIPES));
  BB.AudioManager = AudioManager;
})(globalThis.BB = globalThis.BB || {});
