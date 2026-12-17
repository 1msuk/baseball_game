/** Actors.js - 팀 색상과 캐릭터 생성 팩토리. 색상은 [밝은 면, 기본, 그림자] 순서다. */
(function (BB) {
  'use strict';

  const HOME = {
    jersey: ['#fffdf3', '#f6ead0', '#c9b39a'], pants: ['#fffdf3', '#f1e5cc', '#bfa98f'],
    sleeve: ['#f2505a', '#d62839', '#951a35'], cap: ['#ff6a66', '#d62839', '#8c1730'],
    sock: ['#f2505a', '#d62839', '#951a35'], belt: '#5b1426', trim: '#d62839', num: '#b51f33',
  };
  const AWAY = {
    jersey: ['#6b55c9', '#4a38a0', '#2d2170'], pants: ['#e8e4f2', '#cfc8e2', '#9086b3'],
    sleeve: ['#ffd95a', '#f5b321', '#bd7714'], cap: ['#6b55c9', '#43318f', '#271b62'],
    sock: ['#ffd95a', '#f5b321', '#bd7714'], belt: '#20164f', trim: '#f5b321', num: '#ffd95a',
  };
  const SKIN = [
    ['#ffd9b0', '#f2b684', '#c47f58'],
    ['#e3a878', '#c4824f', '#8a5230'],
    ['#b97a4e', '#925731', '#5f351d'],
  ];
  const SHOE = ['#5a5470', '#2e2942', '#191527'];
  const LEATHER = ['#d98b45', '#a85e28', '#6b3717'];

  const { ACTORS } = BB.CONFIG;

  BB.Actors = {
    createBatter: () => new BB.Actor({
      id: 'batter', role: 'batter', clip: 'batIdle', root: ACTORS.batter,
      look: { ...HOME, skin: SKIN[0], shoe: SHOE, hand: ['#4b4668', '#2c2745', '#171329'], number: '24', helmet: true, hair: '#4a2415', face: 'hero' },
    }),

    createPitcher: () => new BB.Actor({
      id: 'pitcher', role: 'pitcher', clip: 'pitchIdle', root: ACTORS.pitcher,
      look: { ...AWAY, skin: SKIN[1], shoe: SHOE, glove: LEATHER, number: '66', hair: '#2a1410', face: 'villain' },
    }),

    /** react: 반응 시간(초), speed: m/s, reach: 팔을 뻗는 범위(m). FieldingPlan이 사용한다. */
    createFielders: () => [
      ['1루수', 18.5, 26, 0.3, 6, 1.1], ['2루수', 10, 40, 0.3, 6.2, 1.2], ['유격수', -10, 40, 0.3, 6.4, 1.2], ['3루수', -18.5, 27, 0.3, 6, 1.1],
      ['좌익수', -36, 80, 0.75, 5.8, 1.1], ['중견수', 0.5, 90, 0.75, 6.1, 1.1], ['우익수', 36, 80, 0.75, 5.8, 1.1],
    ].map(([pos, x, z, react, speed, reach], i) => {
      const a = new BB.Actor({
        id: `fielder${i}`, role: 'fielder', clip: 'fieldIdle', phase: i * 1.37,
        root: { x, y: 0, z, yaw: Math.PI + Math.atan2(x, z), scale: 1.35 },
        look: { ...AWAY, skin: SKIN[i % 3], shoe: SHOE, glove: LEATHER, number: String(7 + i * 11), hair: '#2a1410', face: 'simple' },
      });
      a.field = { pos, home: { x, z }, react, speed, reach };
      return a;
    }),

    /** 격투용 두 사람. 만화풍 큰 주먹으로 타격 방향이 잘 보이게 한다. */
    createFighters: () => {
      const make = (id, x, yaw, look) => new BB.Actor({ id, role: 'fighter', clip: 'guard', root: { x, y: 0, z: 4, yaw, scale: 1.15 }, look: { ...look, shoe: SHOE, fist: 0.105 } });
      return {
        player: make('fightBatter', -0.6, 1.95, { ...HOME, skin: SKIN[0], number: '24', helmet: true, hair: '#4a2415', face: 'hero' }),
        enemy: make('fightPitcher', 0.6, -1.95, { ...AWAY, skin: SKIN[1], number: '66', hair: '#2a1410', face: 'villain' }),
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

    createRunner: (n = 0) => new BB.Actor({
      id: `runner${n}`, role: 'runner', clip: 'runnerIdle', phase: n * 0.9,
      root: { x: 0, y: 0, z: 0, yaw: 0, scale: 1.25 },
      look: { ...HOME, skin: SKIN[n % 3], shoe: SHOE, number: ['24', '8', '15', '31'][n % 4], helmet: true, hair: '#4a2415', face: 'simple' },
    }),
  };

  /** 투수도 수비에 참여한다. 투구 동작 직후라 반응이 느리다. */
  BB.PITCHER_FIELD = Object.freeze({ pos: '투수', home: Object.freeze({ x: 0, z: ACTORS.pitcher.z - 1 }), react: 0.75, speed: 4.6, reach: 0.9 });
})(globalThis.BB = globalThis.BB || {});
