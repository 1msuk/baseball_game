/**
 * HomerTrot.js - 홈런 타자가 베이스를 도는 1인칭 연출의 시간표.
 * 그리기와 소리가 모두 이 순수 함수들을 읽기 때문에, 같은 시각에는 항상 같은 장면과 같은 사건이 나온다
 * (일시정지·건너뛰기·프레임 속도와 무관). 상태를 갖지 않으므로 node 테스트에서 그대로 검사할 수 있다.
 *
 * 시간 구성: [홈에서 잠깐 멈춤 START] → [1루·2루·3루를 거쳐 홈까지 RUN] → [홈에서 세리머니 END]
 */
(function (BB) {
  'use strict';

  const B = BB.CONFIG.FIELD.base;
  const PATH = Object.freeze([{ x: 0, z: 0 }, { x: B, z: B }, { x: 0, z: 2 * B }, { x: -B, z: B }, { x: 0, z: 0 }]);
  const LEG = Math.hypot(B, B);
  const LENGTH = LEG * 4;
  // 느긋하지만 지루하지 않게: 4개 구간(약 110m)을 6.4초에 돈다. 출발과 도착은 천천히, 중간은 조금 빠르게.
  const TIME = Object.freeze({ start: 0.45, run: 6.4, end: 1.1 });
  const DURATION = TIME.start + TIME.run + TIME.end;
  const EYE = 1.72, STRIDE = 2.1, LOOK_AHEAD = 8; // 몇 m 앞을 바라보는지. 클수록 베이스를 돌 때 시선이 부드럽게 꺾인다
  const BASE_NAMES = Object.freeze(['1루', '2루', '3루', '홈']);

  /** 0~1 진행률 → 0~1 이동 거리 비율. 출발·도착 속도가 중간의 60% 정도(단조 증가). */
  const ease = (u) => u - (0.25 * Math.sin(2 * Math.PI * u)) / (2 * Math.PI);

  /** 경로 위 거리 s(m)의 지점 */
  function pointAt(s) {
    const c = BB.M.clamp(s, 0, LENGTH), i = Math.min(3, Math.floor(c / LEG)), k = (c - i * LEG) / LEG;
    const a = PATH[i], b = PATH[i + 1];
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, leg: i };
  }

  /** 시각 t에 달린 거리(m) */
  function distanceAt(t) {
    if (t <= TIME.start) return 0;
    return LENGTH * ease(Math.min(1, (t - TIME.start) / TIME.run));
  }

  /**
   * 시각 t의 눈 위치와 시선.
   * @returns {{x,y,z,yaw,roll,stride,leg,running,done}} yaw: 0이면 +z(투수 쪽), 양수면 오른쪽(1루 쪽)으로 돈 각도
   */
  function at(t) {
    const s = distanceAt(t), p = pointAt(s);
    // 몇 걸음 앞을 바라봐서 베이스를 돌 때 시선이 자연스럽게 먼저 꺾인다. 마지막 구간에서는 3루→홈 방향을 유지한다.
    const last = PATH[3], home = PATH[4];
    const yaw = s + LOOK_AHEAD <= LENGTH
      ? (() => { const a = pointAt(s + LOOK_AHEAD); return Math.atan2(a.x - p.x, a.z - p.z); })()
      : Math.atan2(home.x - last.x, home.z - last.z);
    const running = t > TIME.start && t < TIME.start + TIME.run;
    const stride = s / STRIDE; // 걸음 수(소수). 머리 흔들림과 팔 동작의 위상
    const speed = running ? 1 - 0.25 * Math.cos(2 * Math.PI * ((t - TIME.start) / TIME.run)) : 0; // 0.75~1.25
    const bob = running ? Math.abs(Math.sin(stride * Math.PI)) * 0.07 * speed : 0;
    return {
      x: p.x, y: EYE + bob, z: p.z, yaw, leg: p.leg, stride, running,
      roll: running ? Math.sin(stride * Math.PI) * 0.018 : 0,
      done: t >= TIME.start + TIME.run,
    };
  }

  /** 거리 s에 처음 닿는 시각(이분 탐색) */
  function timeAtDistance(s) {
    let lo = TIME.start, hi = TIME.start + TIME.run;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (distanceAt(m) < s) lo = m; else hi = m; }
    return hi;
  }

  /**
   * 연출 중 일어나는 사건. 시간순으로 정렬돼 있다.
   * popper: 파티 폭죽(크래커)이 터짐(달리는 내내 이어진다), base: 베이스를 밟음(index 0~3, 3이 홈), firework: 하늘 불꽃(az 방위, seed), step: 발소리
   */
  const EVENTS = Object.freeze((() => {
    const list = [{ t: 0.12, type: 'popper', side: 0 }];
    for (let i = 1; i <= 4; i++) {
      const t = timeAtDistance(LEG * i - 1e-6);
      list.push({ t, type: 'base', index: i - 1, name: BASE_NAMES[i - 1] });
      list.push({ t: t + 0.02, type: 'popper', side: i % 2 ? 1 : -1, big: i === 4 });
    }
    // 베이스를 밟을 때뿐 아니라 달리는 내내 좌우 번갈아 파티 폭죽을 터뜨린다.
    for (let t = 0.75, k = 0; t < DURATION - 0.5; t += 0.62, k++) list.push({ t, type: 'popper', side: k % 2 ? 1 : -1 });
    const rnd = BB.M.seeded(1846);
    for (let t = 0.55; t < DURATION - 0.5; t += 0.42 + rnd() * 0.36) list.push({ t, type: 'firework', spread: rnd() * 2 - 1, seed: Math.floor(rnd() * 1e6) });
    const finish = TIME.start + TIME.run;
    for (let i = 0; i < 4; i++) list.push({ t: finish + 0.08 + i * 0.12, type: 'firework', spread: (i - 1.5) * 0.45, seed: 900 + i, big: true });
    for (let k = 1; k * STRIDE < LENGTH; k++) list.push({ t: timeAtDistance(k * STRIDE), type: 'step' });
    return list.sort((a, b) => a.t - b.t).map(Object.freeze);
  })());

  /** (from, to] 구간에 일어난 사건들 */
  const between = (from, to) => EVENTS.filter((e) => e.t > from && e.t <= to);

  BB.HomerTrot = Object.freeze({ PATH, LEG, LENGTH, TIME, DURATION, EVENTS, BASE_NAMES, at, distanceAt, pointAt, timeAtDistance, between });
})(globalThis.BB = globalThis.BB || {});
