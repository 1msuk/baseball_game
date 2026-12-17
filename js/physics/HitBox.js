/**
 * HitBox.js - 공과 타자 몸의 충돌 판정.
 * 화면에 보이는 골격(Actor.sk)을 그대로 캡슐로 바꿔 검사하므로 피하는 동작이 곧 회피가 된다.
 * 빠른 공은 한 스텝에 약 20cm를 이동하므로 점이 아니라 이동 선분으로 검사해 관통을 막는다.
 */
(function (BB) {
  'use strict';

  const { V, clamp } = BB.M;
  const BALL_R = 0.05;

  /** 선분 p1q1과 p2q2의 최단 거리와, 첫 선분 위의 위치 s(0~1) */
  function segmentDistance(p1, q1, p2, q2) {
    const d1 = V.sub(q1, p1), d2 = V.sub(q2, p2), r = V.sub(p1, p2);
    const a = V.dot(d1, d1), e = V.dot(d2, d2), f = V.dot(d2, r);
    let s = 0, t = 0;
    if (a > 1e-9 && e > 1e-9) {
      const b = V.dot(d1, d2), c = V.dot(d1, r), den = a * e - b * b;
      s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    } else if (a > 1e-9) s = clamp(-V.dot(d1, r) / a, 0, 1);
    else if (e > 1e-9) t = clamp(f / e, 0, 1);
    return { s, d: V.len(V.sub(V.add(p1, V.mul(d1, s)), V.add(p2, V.mul(d2, t)))) };
  }

  /**
   * @param {object} sk 골격. 배트는 몸이 아니므로 포함하지 않는다.
   * @param {boolean} swinging 스윙 중에는 배트와 겹치는 팔을 제외해 정상 타격을 가로채지 않는다.
   */
  function capsules(sk, swinging) {
    const list = [
      ['머리', sk.head, sk.head, BB.BODY.head], ['몸통', sk.hip, sk.chest, 0.18], ['어깨', sk.shL, sk.shR, 0.09],
    ];
    for (const l of [sk.legL, sk.legR]) list.push(['허벅지', l.hip, l.knee, 0.11], ['다리', l.knee, l.ankle, 0.085], ['발', l.ankle, l.toe, 0.065]);
    if (!swinging) for (const a of [sk.armL, sk.armR]) list.push(['팔', a.shoulder, a.elbow, 0.085], ['팔', a.elbow, a.hand, 0.062]);
    return list;
  }

  /** @returns {{part:string, point:object}|null} 이번 이동 구간에서 가장 먼저 닿은 부위 */
  function test(from, to, sk, swinging = false) {
    if (to.z > 1.6 || from.z < -1.6) return null; // 타석에서 먼 구간은 바로 제외
    let best = null;
    for (const [part, a, b, r] of capsules(sk, swinging)) {
      const { s, d } = segmentDistance(from, to, a, b);
      if (d <= r * sk.k + BALL_R && (!best || s < best.s)) best = { part, s };
    }
    return best && { part: best.part, point: V.mix(from, to, best.s) };
  }

  BB.HitBox = { test, segmentDistance };
})(globalThis.BB = globalThis.BB || {});
