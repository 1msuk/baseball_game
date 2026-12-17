/** math.js - 벡터, 보간, 2본 IK, 볼록 껍질 등 순수 함수 모음. */
(function (BB) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);

  const V = {
    add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }),
    sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }),
    mul: (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k }),
    dot: (a, b) => a.x * b.x + a.y * b.y + a.z * b.z,
    len: (a) => Math.hypot(a.x, a.y, a.z),
    norm: (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; },
    mix: (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) }),
  };

  /**
   * 코사인 법칙 기반 2본 IK. 목표가 사정거리 밖이면 팔다리 길이를 유지한 채 최대한 뻗는다.
   * @returns {{mid: object, end: object}} 중간 관절(팔꿈치/무릎)과 끝점
   */
  function ik2(root, target, l1, l2, pole) {
    const d = V.sub(target, root);
    const dist = clamp(V.len(d), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    const dir = V.len(d) < 1e-6 ? { x: 0, y: -1, z: 0 } : V.norm(d);
    const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    let side = V.sub(pole, V.mul(dir, V.dot(pole, dir)));
    if (V.len(side) < 1e-6) side = { x: dir.y, y: -dir.x, z: 0.01 };
    side = V.norm(side);
    return {
      mid: V.add(root, V.add(V.mul(dir, a), V.mul(side, h))),
      end: V.add(root, V.mul(dir, dist)),
    };
  }

  /** Andrew monotone chain 볼록 껍질. O(n log n). 입력 배열은 정렬되어 변형된다. */
  function hull(pts) {
    if (pts.length < 3) return pts;
    pts.sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const build = (list) => {
      const out = [];
      for (const p of list) {
        while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
        out.push(p);
      }
      out.pop();
      return out;
    };
    const lower = build(pts);
    return lower.concat(build(pts.reverse()));
  }

  /** 최단 회전 방향 각도 보간 */
  function lerpAngle(a, b, t) {
    const d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    return a + d * t;
  }

  /** 시드 고정 난수(mulberry32). 관중석·흙 질감이 매번 같은 모양이 되게 한다. */
  function seeded(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  BB.M = { clamp, lerp, smooth, V, ik2, hull, lerpAngle, seeded };
})(globalThis.BB = globalThis.BB || {});
