/**
 * config.js - 게임 전역 상수.
 * 좌표계: 홈플레이트 중심이 원점. +x 화면 오른쪽(1루 방향), +y 위, +z 투수 방향. 단위는 미터.
 * ES 모듈은 file:// 에서 CORS로 차단되므로 전역 네임스페이스(BB) + 일반 스크립트 구조를 사용한다.
 */
(function (BB) {
  'use strict';

  BB.State = Object.freeze({
    TITLE: 'TITLE',
    READY: 'READY',
    PITCHING: 'PITCHING',
    BATTING: 'BATTING',
    BALL_IN_PLAY: 'BALL_IN_PLAY',
    FIGHT: 'FIGHT',
    RESULT: 'RESULT',
    GAME_OVER: 'GAME_OVER',
  });

  const S = BB.State;

  /** 허용된 상태 전환표. 여기 없는 전환은 StateMachine이 거부한다. */
  BB.TRANSITIONS = Object.freeze({
    [S.TITLE]: [S.READY],
    [S.READY]: [S.PITCHING, S.TITLE],
    [S.PITCHING]: [S.BATTING],
    [S.BATTING]: [S.READY, S.BALL_IN_PLAY, S.RESULT, S.FIGHT],
    [S.BALL_IN_PLAY]: [S.RESULT],
    [S.FIGHT]: [S.READY, S.GAME_OVER, S.TITLE, S.RESULT], // RESULT: 항의하다 퇴장당한 경우
    [S.RESULT]: [S.READY, S.FIGHT, S.GAME_OVER], // FIGHT: 고의 사구 벤치클리어링, 프레이밍 항의
    [S.GAME_OVER]: [S.TITLE, S.READY],
  });

  /** 팀 이름과 대표색. 이름을 바꾸려면 여기만 고치면 된다. */
  BB.TEAMS = Object.freeze({
    home: Object.freeze({ name: '삼성 라이온즈', color: '#1f5fc4' }),
    away: Object.freeze({ name: '신세계', color: '#cf2637' }),
  });

  /**
   * 벤치클리어링 직전의 말싸움. 묶음 하나가 한 유형이고, 벌어질 때마다 무작위로 하나가 나온다.
   * 한 줄은 [말하는 사람, 대사]이며 사람은 'player'(타자) 또는 'enemy'(투수)다.
   * 유형을 늘리려면 묶음을 추가하면 되고, 모두 비우면 바로 격투로 넘어간다.
   */
  BB.BRAWL_TALKS = Object.freeze([
    [
      ['player', '마 이 ㅅㅂ럼이 돌았나 개쉐ㄲ가'],
      ['enemy', '뭐라카노 구자욱도 없는 이제 우승도 못할 팀이??'],
      ['enemy', '아 맞다 이제 맛자욱은 우리꺼제???'],
      ['enemy', '아따 마 시ㅂ꺼 맛있게 묵었습니다잉~~'],
      ['player', '이 쉐ㄲ가 오늘 조상님 함 보러 가게 해줄께'],
    ],
    [
      ['player', '으이 투수양반 술쳐마시고 쳐 던짓소???'],
      ['enemy', '진로 두꺼비처럼 생긴자슥이 뭐라고 캐샀노'],
      ['player', '어무이가 가정교육을 독학으로 시켰나 마 드루와라'],
    ],
    [
      ['player', '마 니 내 누군지 아나??'],
      ['enemy', '니 누군데???'],
      ['player', '내 관음동 불주먹 장OO이다!!!!'],
    ],
    [
      ['player', '마 공을 왜 이리 ㅈ같이 던지노!!!'],
      ['player', '우리집 뽀삐가 던져도 그것보다 잘던지겄다!!!!'],
      ['enemy', '뭐라카노 나였으면 그 공 피했다!!!!'],
      ['enemy', '니가 그렇게 반사신경도 덜떨어지니까~~ 으이???'],
      ['enemy', '삼성이 그딴 버러지 팀인그다 으잉????'],
    ],
  ].map((talk) => Object.freeze(talk.map(([who, text]) => Object.freeze({ who, text })))));

  const lines = (list) => Object.freeze(list.map(([who, text]) => Object.freeze({ who, text })));
  /** 포수 프레이밍에 항의할 때의 대사. enemy는 각 장면의 상대(포수 또는 심판)다. */
  BB.PROTEST_TALK = Object.freeze({
    // 벤치클리어링이 켜져 있으면 심판이 말리지 않고 포수와 붙는다.
    brawl: lines([
      ['player', '심판님 이게 우째 스트라이크입니까!!'],
      ['enemy', '내 미트에 들어왔으면 스트라이크지~ 와?'],
      ['player', '니 미트질 다 봤다 이 사기꾼아!!'],
    ]),
    // 꺼져 있으면 심판이 바로 거절하고 내쫓는다.
    refused: lines([
      ['player', '심판님 이게 우째 스트라이크입니까!!'],
      ['enemy', '내가 틀렸겠냐 괘씸하구만'],
      ['enemy', '넌 나가라'],
    ]),
    // 포수와의 격투에서 지면 심판이 나와 내쫓는다.
    eject: lines([
      ['enemy', '내가 틀렸겠냐 괘씸하구만'],
      ['enemy', '넌 나가라'],
    ]),
  });

  /** 플레이어가 던질 수 있는 구종. 순서대로 키보드 1~4 */
  BB.ACE_PITCHES = Object.freeze(['fourseam', 'slider', 'curve', 'changeup']);

  /** 플레이어(원태인)가 일부러 맞혔을 때의 말싸움. player는 원태인, enemy는 맞은 원정팀 타자다. */
  BB.DEFENSE_TALKS = Object.freeze([
    lines([
      ['enemy', '야!!! 니 지금 일부러 맞췄제!!!'],
      ['player', '손에서 쪼매 빠졌다 와!!'],
      ['enemy', '빠지기는 뭐가 빠지노 이 사기꾼아!!'],
      ['player', '억울하면 마운드로 올라온나~'],
    ]),
    lines([
      ['enemy', '마!! 공을 어디다 던지노!!'],
      ['player', '니가 홈플레이트에 붙어 있으니까 그렇지!!'],
      ['enemy', '오늘 니 끝장이다!!!'],
    ]),
  ]);

  BB.CONFIG = Object.freeze({
    VIEW: Object.freeze({ W: 1280, H: 720, MAX_DPR: 2 }),
    LOOP: Object.freeze({ STEP: 1 / 120, MAX_FRAME: 0.1 }),
    CAMERA: Object.freeze({ x: 0, y: 1.9, z: -7, focal: 1500, horizon: 215 }),
    // 실제 규격은 폭 0.43m. 마우스 조준이 가능하도록 아케이드 비율로 확대했다.
    ZONE: Object.freeze({ halfW: 0.28, bottom: 0.5, top: 1.15 }),
    FIELD: Object.freeze({
      moundZ: 18.44, moundR: 2.74, moundH: 0.25,
      base: 19.4, secondZ: 38.8, infieldR: 29, wallR: 118, wallH: 4.6,
    }),
    ACTORS: Object.freeze({
      batter: Object.freeze({ x: -1.12, y: 0, z: 0.05, yaw: Math.PI / 2, scale: 1 }),
      // 투수는 멀리 있어도 실루엣이 읽히도록 1.35배 과장한다.
      // 포수는 홈플레이트 바로 뒤. 화면에서는 타자와 공보다 뒤에 그려 시야를 가리지 않는다.
      catcher: Object.freeze({ x: 0.05, y: 0, z: -1.45, yaw: 0, scale: 1 }),
      pitcher: Object.freeze({ x: 0, y: 0.25, z: 18.3, yaw: Math.PI, scale: 1.35 }),
    }),
    BALL: Object.freeze({
      judgeR: 0.037, // 판정용 실제 반지름
      drawR: 0.06,   // 먼 거리에서도 보이도록 과장한 표시용 반지름
      endZ: -2.2,    // 투구가 끝나는 지점. 늦은 스윙 판정 여유가 이 거리에 달려 있으므로 바꾸지 않는다
      mittZ: -0.9,   // 화면에 그리는 포수 미트 위치. 공이 여기에 닿으면 미트 안에 들어간 것으로 보인다
    }),
    // timeScale: 실제 구속 대비 비행 속도. 150km/h 공은 0.41초 만에 도착해 마우스로 반응할 수 없다.
    // window: 타이밍 허용 오차(초), aimR: 조준 허용 오차(m), hintAt: 도착 지점이 보이기 시작하는 비행 진행률,
    // ring: 도착 시점에 맞춰 줄어드는 원 표시 여부, awayRun: 원정팀이 추가점을 낼 확률
    // frame: 존 밖 공을 포수가 스트라이크로 속여 받는 확률(경계 근처 공만)
    // error: 야수가 아웃을 잡을 공을 놓치는 기본 비율
    // inside: 몸쪽 공 비중, wild: 실수로 몸에 향하는 비율, bean: 고의로 몸을 겨냥하는 기본 비율
    // bat: 플레이어가 투수일 때 상대 타자 AI. zone/chase 존 안·밖 공에 스윙할 확률, sdT 타이밍 오차(초), sdA 조준 오차(m),
    //      misread 변화구 꺾임을 못 읽는 정도(0~1), dodge 몸쪽 공을 피하려는 확률, ctrl 플레이어 투구의 제구 오차(m)
    // fight: windup 공격 예고 시간, rest 공격 간격, evade 기본 회피율, learn 패턴 학습 강도, feint 엇박자 비율, damage 피해 배율
    DIFFICULTY: Object.freeze({
      easy: Object.freeze({ label: '쉬움', timeScale: 0.42, kmh: -6, breaking: 0.3, zoneRate: 0.7, spread: 0.7, window: 0.09, aimR: 0.3, hintAt: 0, ring: true, frame: 0, awayRun: 0.35, error: 0.09, inside: 0.8, wild: 0.012, bean: 0.022,
        bat: Object.freeze({ zone: 0.62, chase: 0.34, sdT: 0.075, sdA: 0.16, misread: 0.45, dodge: 0.2, ctrl: 0.025 }),
        fight: Object.freeze({ windup: 0.72, rest: [1.1, 1.9], evade: 0.05, learn: 0.55, feint: 0, damage: 1.1 }) }),
      normal: Object.freeze({ label: '보통', timeScale: 0.52, kmh: 0, breaking: 0.48, zoneRate: 0.6, spread: 1, window: 0.07, aimR: 0.23, hintAt: 0.3, ring: false, frame: 0, awayRun: 0.45, error: 0.06, inside: 1.1, wild: 0.018, bean: 0.035,
        bat: Object.freeze({ zone: 0.7, chase: 0.27, sdT: 0.062, sdA: 0.13, misread: 0.32, dodge: 0.35, ctrl: 0.04 }),
        fight: Object.freeze({ windup: 0.54, rest: [0.6, 1.2], evade: 0.12, learn: 0.8, feint: 0.35, damage: 1.2 }) }),
      hard: Object.freeze({ label: '어려움', timeScale: 0.64, kmh: 5, breaking: 0.65, zoneRate: 0.5, spread: 1.25, window: 0.055, aimR: 0.18, hintAt: 0.5, ring: false, frame: 0.45, awayRun: 0.5, error: 0.035, inside: 1.6, wild: 0.024, bean: 0.055,
        bat: Object.freeze({ zone: 0.76, chase: 0.2, sdT: 0.052, sdA: 0.11, misread: 0.2, dodge: 0.5, ctrl: 0.055 }),
        fight: Object.freeze({ windup: 0.4, rest: [0.3, 0.8], evade: 0.2, learn: 0.9, feint: 0.7, damage: 1.6 }) }),
    }),
    // 터치 보정. 손가락은 굵고 화면까지 옮기는 시간이 걸린다.
    // window·aimR·hintAt: 난이도 값에 곱하는 배율, lag: 터치 화면의 입력 지연을 감안해 판정에서 빼 주는 시간(초)
    TOUCH: Object.freeze({ window: 1.25, aimR: 1.3, hintAt: 0.4, lag: 0.035 }),
    // 포수 프레이밍(어려움만): 존 경계에서 reach(m) 안쪽으로 빗나간 공을 frame 확률로 스트라이크로 받아 낸다.
    // delay: 판정이 뜬 뒤 항의 버튼이 나오기까지(초), window: 항의할 수 있는 시간(초). 그동안 경기는 기다린다.
    FRAMING: Object.freeze({ reach: 0.13, delay: 0.9, window: 8 }),
    // 화면에 보여 주는 구속의 기준. 난이도마다 공이 실제로 날아오는 빠르기(timeScale)가 다르므로
    // 표시 구속 = 투구 구속 × timeScale ÷ SPEED_REF 로 맞춰, 숫자와 체감 속도가 같이 움직이게 한다.
    SPEED_REF: 0.64,
    // 플레이어가 수비(초)할 때 마운드에 오르는 투수
    ACE: Object.freeze({ name: '원태인', number: '18' }),
    // 태양은 카메라 왼쪽 뒤. 높이 1m당 그림자가 x, z 방향으로 밀리는 거리.
    SUN: Object.freeze({ shadowX: 0.62, shadowZ: 0.5 }),
  });
})(globalThis.BB = globalThis.BB || {});
