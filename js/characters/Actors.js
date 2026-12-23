/** Actors.js - 팀 색상과 캐릭터 생성 팩토리. 색상은 [밝은 면, 기본, 그림자] 순서다. */
(function (BB) {
  'use strict';

  const WHITE = ['#ffffff', '#e6ecf7', '#a9b4cd'];
  const HOME = { // 파란색
    jersey: ['#4b8cf0', '#1f5fc4', '#143c86'], pants: WHITE,
    sleeve: WHITE, cap: ['#4b8cf0', '#1a52ad', '#103371'],
    sock: ['#4b8cf0', '#1f5fc4', '#143c86'], belt: '#0e2550', trim: '#ffffff', num: '#ffffff',
    gear: ['#3a6cc4', '#1b3f88', '#0c2352'], // 포수 보호대(유니폼보다 어둡게)
  };
  const AWAY = { // 빨간색
    jersey: ['#f0525a', '#cf2637', '#8b1730'], pants: ['#f4eee6', '#dcd2c8', '#a3948f'],
    sleeve: ['#ffd95a', '#f5b321', '#bd7714'], cap: ['#e8434d', '#b51f33', '#74122a'],
    sock: ['#f0525a', '#cf2637', '#8b1730'], belt: '#3d0c1c', trim: '#ffd95a', num: '#ffffff',
    gear: ['#9a3040', '#62182a', '#3a0b18'],
  };
  const SKIN = [
    ['#ffd9b0', '#f2b684', '#c47f58'],
    ['#e3a878', '#c4824f', '#8a5230'],
    ['#b97a4e', '#925731', '#5f351d'],
  ];
  const UMP = { // 심판: 남색 셔츠, 회색 바지
    jersey: ['#40527e', '#24315a', '#131c37'], pants: ['#c3c6d0', '#9498a6', '#62667a'],
    sleeve: ['#40527e', '#24315a', '#131c37'], cap: ['#3a3f52', '#1f2333', '#0f121c'],
    sock: ['#40527e', '#24315a', '#131c37'], belt: '#0c0f18', trim: '#24315a', num: '#ffffff', number: '',
  };
  const SHOE = ['#5a5470', '#2e2942', '#191527'];
  const LEATHER = ['#d98b45', '#a85e28', '#6b3717'];

  const { ACTORS } = BB.CONFIG;
  /** 포수 장비: 거꾸로 쓴 모자 + 쇠창살 마스크 + 가슴·정강이 보호대(팀 색) */
  const CATCHER_GEAR = (team) => ({ helmet: false, capBack: true, mask: true, chestPad: true, shin: true, mitt: true, gear: team.gear });

  /** 공격·수비 때 입을 두 벌을 달아 둔다. dress()가 지금 반쪽 이닝에 맞는 쪽으로 갈아입힌다. */
  const twoLooks = (actor, away, home) => { actor.looks = { away, home }; actor.look = away; return actor; };

  BB.Actors = {
    /**
     * 공수에 맞춰 옷을 갈아입힌다. defense면 플레이어 팀(홈)이 수비하고 원정팀이 타격한다.
     * @param {BB.Actor[]} actors looks를 가진 액터들
     */
    dress(actors, defense) {
      for (const a of actors) {
        if (!a.looks) continue;
        // 수비 액터(투수·포수·야수)는 수비 팀 옷을, 타자·주자는 공격 팀 옷을 입는다.
        const fieldSide = defense ? 'home' : 'away', batSide = defense ? 'away' : 'home';
        a.look = a.looks[['batter', 'runner'].includes(a.role) ? batSide : fieldSide];
      }
    },

    createBatter: () => {
      const home = { ...HOME, skin: SKIN[0], shoe: SHOE, hand: ['#4b4668', '#2c2745', '#171329'], number: '24', helmet: true, hair: '#4a2415', face: 'hero' };
      const away = { ...AWAY, skin: SKIN[2], shoe: SHOE, hand: ['#4b4668', '#2c2745', '#171329'], number: '51', helmet: true, hair: '#2a1410', face: 'villain' };
      const a = new BB.Actor({ id: 'batter', role: 'batter', clip: 'batIdle', root: ACTORS.batter, look: home });
      a.looks = { home, away }; // 타자는 기본이 홈팀
      return a;
    },

    /**
     * 1루심·3루심은 파울 지역, 2루심은 2루 뒤 잔디에 선다. 타구와 수비 계산에는 끼지 않는다.
     * 주심은 타석 화면에서 카메라와 타석 사이에 있게 되므로 경기 중에는 그리지 않고, 항의 장면에만 나온다.
     */
    createUmpires: () => [[23.5, 16.5], [5.5, 44], [-23.5, 16.5]].map(([x, z], i) => new BB.Actor({
      id: `umpire${i}`, role: 'umpire', clip: 'umpIdle', phase: i * 0.8,
      root: { x, y: 0, z, yaw: Math.PI + Math.atan2(x, z), scale: 1.35 },
      look: { ...UMP, skin: SKIN[i], shoe: SHOE, hair: '#55505e', face: 'simple' },
    })),

    /** 주심: 앉은 포수 바로 뒤(두 타석 사이)에 서서 판정한다. 마스크를 쓴다. */
    createHomeUmpire: () => new BB.Actor({
      id: 'homeUmp', role: 'umpire', clip: 'umpSet', phase: 0.4,
      root: { x: 0.2, y: 0, z: -2.55, yaw: 0, scale: 1.35 },
      look: { ...UMP, skin: SKIN[0], shoe: SHOE, hair: '#55505e', face: 'simple', mask: true },
    }),

    /** 포수: 모자를 거꾸로 쓰고 마스크, 가슴 보호대, 정강이 보호대를 찬다. 등번호 2 */
    createCatcher: () => twoLooks(new BB.Actor({ id: 'catcher', role: 'catcher', clip: 'catcherSet', root: ACTORS.catcher, look: null }),
      { ...AWAY, ...CATCHER_GEAR(AWAY), skin: SKIN[2], shoe: SHOE, glove: LEATHER, number: '2', hair: '#2a1410', face: 'simple' },
      { ...HOME, ...CATCHER_GEAR(HOME), skin: SKIN[1], shoe: SHOE, glove: LEATHER, number: '22', hair: '#2a1410', face: 'simple' }),

    /** 원정팀 투수(66번)와 플레이어가 수비할 때 등판하는 원태인(18번) */
    createPitcher: () => twoLooks(new BB.Actor({ id: 'pitcher', role: 'pitcher', clip: 'pitchIdle', root: ACTORS.pitcher, look: null }),
      { ...AWAY, skin: SKIN[1], shoe: SHOE, glove: LEATHER, number: '66', hair: '#2a1410', face: 'villain' },
      { ...HOME, skin: SKIN[0], shoe: SHOE, glove: LEATHER, number: BB.CONFIG.ACE.number, hair: '#221410', face: 'hero', clean: true }),

    /** react: 반응 시간(초), speed: m/s, reach: 팔을 뻗는 범위(m). FieldingPlan이 사용한다. */
    createFielders: () => [
      ['1루수', 18.5, 26, 0.3, 6, 1.1], ['2루수', 10, 40, 0.3, 6.2, 1.2], ['유격수', -10, 40, 0.3, 6.4, 1.2], ['3루수', -18.5, 27, 0.3, 6, 1.1],
      ['좌익수', -36, 80, 0.75, 5.8, 1.1], ['중견수', 0.5, 90, 0.75, 6.1, 1.1], ['우익수', 36, 80, 0.75, 5.8, 1.1],
    ].map(([pos, x, z, react, speed, reach], i) => {
      const a = twoLooks(new BB.Actor({
        id: `fielder${i}`, role: 'fielder', clip: 'fieldIdle', phase: i * 1.37,
        root: { x, y: 0, z, yaw: Math.PI + Math.atan2(x, z), scale: 1.35 }, look: null,
      }), { ...AWAY, skin: SKIN[i % 3], shoe: SHOE, glove: LEATHER, number: String(7 + i * 11), hair: '#2a1410', face: 'simple' },
      { ...HOME, skin: SKIN[(i + 1) % 3], shoe: SHOE, glove: LEATHER, number: String(5 + i * 9), hair: '#2a1410', face: 'simple' });
      a.field = { pos, home: { x, z }, react, speed, reach };
      return a;
    }),

    /** 격투용 두 사람. 만화풍 큰 주먹으로 타격 방향이 잘 보이게 한다. */
    createFighters: () => {
      const make = (id, x, yaw, look) => new BB.Actor({ id, role: 'fighter', clip: 'guard', root: { x, y: 0, z: 4, yaw, scale: 1.15 }, look: { ...look, shoe: SHOE, fist: 0.105 } });
      const pitcher = make('fightPitcher', 0.6, -1.95, { ...AWAY, skin: SKIN[1], number: '66', hair: '#2a1410', face: 'villain' });
      return {
        player: make('fightBatter', -0.6, 1.95, { ...HOME, skin: SKIN[0], number: '24', helmet: true, hair: '#4a2415', face: 'hero' }),
        enemy: pitcher, // 지금 상대. 장면마다 아래 셋 중 하나로 바뀐다
        pitcher,
        // 플레이어가 투수일 때: 원태인(왼쪽)과 맞은 원정팀 타자(오른쪽)
        ace: make('fightAce', -0.6, 1.95, { ...HOME, skin: SKIN[0], number: BB.CONFIG.ACE.number, hair: '#221410', face: 'hero', clean: true }),
        awayBatter: make('fightAwayBatter', 0.6, -1.95, { ...AWAY, skin: SKIN[2], number: '51', helmet: true, hair: '#2a1410', face: 'villain' }),
      };
    },

    /** 더그아웃에서 뛰쳐나온 양 팀 선수들 */
    createBench: () => [[-5.1, 9.6], [-3.9, 11], [-2.8, 9.8], [-1.7, 12], [1.7, 12], [2.8, 9.8], [3.9, 11], [5.1, 9.6]].map(([x, z], i) => {
      const a = new BB.Actor({
        id: `bench${i}`, role: 'runner', clip: 'cheer', phase: 0,
        root: { x, y: 0, z, yaw: Math.PI + (x > 0 ? 0.35 : -0.35) * -1, scale: 1.1 },
        look: { ...(x < 0 ? HOME : AWAY), skin: SKIN[i % 3], shoe: SHOE, number: String(3 + i * 7), hair: '#2a1410', face: 'simple' },
      });
      a.clipTime = (i * 0.23) % 0.7;
      return a;
    }),

    createRunner: (n = 0) => {
      const home = { ...HOME, skin: SKIN[n % 3], shoe: SHOE, number: ['24', '8', '15', '31'][n % 4], helmet: true, hair: '#4a2415', face: 'simple' };
      const a = new BB.Actor({ id: `runner${n}`, role: 'runner', clip: 'runnerIdle', phase: n * 0.9, root: { x: 0, y: 0, z: 0, yaw: 0, scale: 1.25 }, look: home });
      a.looks = { home, away: { ...AWAY, skin: SKIN[(n + 2) % 3], shoe: SHOE, number: ['51', '9', '33', '4'][n % 4], helmet: true, hair: '#2a1410', face: 'simple' } };
      return a;
    },
  };

  /** 투수도 수비에 참여한다. 투구 동작 직후라 반응이 느리다. */
  // home은 공이 맞은 뒤 포수가 서는 자리: 두 타석 사이, 홈플레이트 바로 뒤(앉아 있던 ACTORS.catcher 자리와 거의 같다).
  // 예전에는 한쪽 타석 쪽(x 1.2)이라 그쪽 파울 플라이를 모두 잡아 버렸다.
  BB.CATCHER_FIELD = Object.freeze({ pos: '포수', home: Object.freeze({ x: 0.05, z: -1.5 }), react: 0.2, speed: 6.0, reach: 1 }); // 뒤로 물러난 만큼 번트에는 빨리 튀어나온다
  BB.PITCHER_FIELD = Object.freeze({ pos: '투수', home: Object.freeze({ x: 0, z: ACTORS.pitcher.z - 1 }), react: 0.75, speed: 4.6, reach: 0.9 });
})(globalThis.BB = globalThis.BB || {});
