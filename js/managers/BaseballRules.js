/**
 * BaseballRules.js - 경기 상황의 단일 소유자이자 규칙 판정기.
 * 화면, 시간, 난수에 의존하지 않으므로 모든 규칙을 단위 테스트로 검증할 수 있다.
 * 플레이어는 홈팀이다. 말에는 타자로 공격하고, 초에는 투수로 수비하거나(startTop~endTop)
 * 수비를 건너뛸 때는 원정팀 득점만 전달받는다(playTop).
 */
(function (BB) {
  'use strict';

  const INNINGS = 3;     // 정규 이닝
  const MAX_INNINGS = 5; // 연장 포함 최대 이닝. 그래도 동점이면 무승부

  class BaseballRules {
    constructor() { this.reset(); }

    reset() {
      this.balls = 0;
      this.strikes = 0;
      this.outs = 0;
      this.inning = 1;
      this.top = false;
      this.score = { away: 0, home: 0 };
      this.bases = [false, false, false]; // 1루, 2루, 3루
      this.over = false;
      this.stats = { hits: 0, homeRuns: 0, walks: 0, strikeouts: 0, hitByPitch: 0, errors: 0 };
      // 플레이어가 투수일 때(초) 상대 타선의 기록. 타격 기록과 섞지 않는다.
      this.pitchStats = { hits: 0, homeRuns: 0, walks: 0, strikeouts: 0, hitByPitch: 0, errors: 0 };
    }

    /** 지금 공격 중인 팀의 기록 */
    get _st() { return this.top ? this.pitchStats : this.stats; }

    get inningOver() { return this.outs >= 3; }
    get regulation() { return INNINGS; }
    get result() {
      const d = this.score.home - this.score.away;
      return d > 0 ? 'win' : d < 0 ? 'lose' : 'draw';
    }

    /**
     * 인플레이가 아닌 투구 하나를 처리한다.
     * @param {'ball'|'called'|'swinging'|'foul'|'buntFoul'} kind
     * @returns {{event:'ball'|'strike'|'foul'|'walk'|'strikeout', runs:number}}
     */
    pitch(kind) {
      if (this.over || this.inningOver) throw new Error('종료된 이닝에는 투구를 처리할 수 없습니다.');
      if (kind === 'ball') {
        this.balls++;
        if (this.balls < 4) return { event: 'ball', runs: 0 };
        this._st.walks++;
        return { event: 'walk', runs: this.awardFirst() };
      }
      // 2스트라이크 이후의 번트 파울은 삼진이다.
      if (kind === 'foul' || (kind === 'buntFoul' && this.strikes < 2)) {
        // 2스트라이크 이후의 일반 파울은 카운트를 바꾸지 않는다.
        if (this.strikes < 2) this.strikes++;
        return { event: 'foul', runs: 0 };
      }
      if (!['called', 'swinging', 'buntFoul'].includes(kind)) throw new Error(`알 수 없는 투구 결과: ${kind}`);
      this.strikes++;
      if (this.strikes < 3) return { event: 'strike', runs: 0 };
      this.outs++;
      this._st.strikeouts++;
      this._newBatter();
      return { event: 'strikeout', runs: 0 };
    }

    /**
     * 투구가 타자 몸에 닿았을 때의 판정(야구규칙 5.05(b)(2) 기준). 어느 경우든 볼 데드다.
     *   1) 스윙했다면 맞았더라도 스트라이크
     *   2) 스트라이크존 안에서 맞았다면 스트라이크
     *   3) 피할 수 있었는데 피하려 하지 않았다면 볼
     *   4) 그 밖에는 사구로 1루 출루
     * 고의성은 출루 여부와 무관하므로 여기서 다루지 않는다.
     * @param {{swung:boolean, inZone:boolean, attempted:boolean, avoidable:boolean}} c
     */
    hitByPitch({ swung, inZone, attempted, avoidable }) {
      if (swung) return { ...this.pitch('swinging'), awarded: false, reason: '스윙 중 맞아 스트라이크' };
      if (inZone) return { ...this.pitch('called'), awarded: false, reason: '존 안에서 맞아 스트라이크' };
      if (avoidable && !attempted) return { ...this.pitch('ball'), awarded: false, reason: '피하지 않아 사구 불인정' };
      if (this.over || this.inningOver) throw new Error('종료된 이닝에는 투구를 처리할 수 없습니다.');
      this._st.hitByPitch++;
      return { event: 'hitByPitch', runs: this.awardFirst(), awarded: true, reason: '타자 1루 출루' };
    }

    /** 타자에게 1루를 주고, 밀려나는 주자만 진루시킨다(볼넷·사구 공용). */
    awardFirst() {
      const [a, b, c] = this.bases;
      const runs = a && b && c ? 1 : 0;
      this.bases = [true, a || b, (a && b) || c];
      this._newBatter();
      return this._score(runs);
    }

    /**
     * 인플레이 결과를 적용한다.
     * @param {{moves:Array<{from:number,to:number,out?:boolean}>, hit?:number}} play
     *   from 0은 타자, to 4는 홈. hit은 안타로 인정된 루타 수
     */
    applyPlay(play) {
      const { moves, hit = 0, type = '', notOut = false } = play;
      const outs = moves.filter((m) => m.out).length;
      this.outs = Math.min(3, this.outs + outs);
      // 포스아웃이나 타자주자의 1루 전 아웃으로 이닝이 끝나면 그 사이 득점은 무효다.
      const runs = this.inningOver && outs ? 0 : moves.filter((m) => !m.out && m.to === 4).length;
      const next = [false, false, false];
      for (const m of moves) {
        if (m.out || m.to === 4) continue;
        if (next[m.to - 1]) throw new Error(`${m.to}루에 주자가 중복됩니다.`);
        next[m.to - 1] = true;
      }
      this.bases = next;
      if (type === 'error') this._st.errors++; // 실책 출루는 안타로 세지 않는다
      if (notOut) this._st.strikeouts++; // 낫아웃은 출루해도 기록상 삼진이다
      if (hit) this._st.hits++;
      if (hit === 4) this._st.homeRuns++;
      this._newBatter();
      return this._score(runs, hit === 4);
    }

    /** 비디오 판독으로 판정이 번복될 때 되돌리기 위한 상태 사본 */
    snapshot() {
      const { balls, strikes, outs, inning, top, over, pa } = this;
      return JSON.parse(JSON.stringify({ balls, strikes, outs, inning, top, over, pa, score: this.score, bases: this.bases, stats: this.stats, pitchStats: this.pitchStats }));
    }

    restore(s) {
      const c = JSON.parse(JSON.stringify(s));
      Object.assign(this, c);
    }

    /** 다음 타자. pa는 타석 번호로, 화면에서 타자가 바뀌었는지 알아보는 데 쓴다. */
    _newBatter() { this.balls = 0; this.strikes = 0; this.pa = (this.pa || 0) + 1; }

    _score(runs, homeRun = false) {
      if (this.top) { this.score.away += runs; return runs; } // 원정팀 득점에는 끝내기가 없다
      const lastChance = this.inning >= INNINGS;
      const need = this.score.away - this.score.home + 1;
      if (lastChance && runs >= need) {
        // 끝내기: 홈런이 아니면 승리에 필요한 득점까지만 인정한다.
        const counted = homeRun ? runs : need;
        this.score.home += counted;
        this.over = true;
        return counted;
      }
      this.score.home += runs;
      return runs;
    }

    /** 플레이어가 투수로 던지는 원정팀 공격(초)을 시작한다. */
    startTop() {
      if (this.over) throw new Error('끝난 경기입니다.');
      this.top = true;
      this.outs = 0;
      this.bases = [false, false, false];
      this._newBatter();
    }

    /** 초 공격 3아웃 뒤 호출. 말 공격을 준비하고, 마지막 이닝에 홈팀이 앞서 있으면 경기를 끝낸다. */
    endTop() {
      if (!this.top || !this.inningOver) throw new Error('초 공격이 끝나지 않았습니다.');
      this.top = false;
      this.outs = 0;
      this.bases = [false, false, false];
      this._newBatter();
      if (this.inning >= INNINGS && this.score.home > this.score.away) this.over = true;
      return this.over;
    }

    /** 원정팀 공격(초) 결과를 반영하고 홈 공격을 시작한다. 수비를 건너뛸 때 쓴다. */
    playTop(awayRuns) {
      this.top = false;
      this.score.away += awayRuns;
      this.outs = 0;
      this.bases = [false, false, false];
      this._newBatter();
      // 마지막 이닝 초가 끝났을 때 홈팀이 앞서 있으면 말 공격 없이 종료
      if (this.inning >= INNINGS && this.score.home > this.score.away) this.over = true;
    }

    /** 3아웃 뒤 호출. 경기가 끝나지 않았으면 다음 이닝으로 넘어간다. */
    endBottom() {
      if (!this.inningOver) throw new Error('아웃카운트가 남아 있습니다.');
      if (this.top) throw new Error('초 공격 중에는 endTop을 호출해야 합니다.');
      const tied = this.score.home === this.score.away;
      if ((this.inning >= INNINGS && !tied) || this.inning >= MAX_INNINGS) this.over = true;
      else this.inning++;
      return this.over;
    }
  }

  BB.BaseballRules = BaseballRules;
})(globalThis.BB = globalThis.BB || {});
