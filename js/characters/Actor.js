/**
 * Actor.js - 애니메이션 재생기 + 3D 골격 계산.
 * 로직(포즈 계산)만 담당하며 그리기는 CharacterRenderer가 맡는다.
 */
(function (BB) {
  'use strict';

  const { V, ik2, lerp, lerpAngle, smooth } = BB.M;
  const DEG = Math.PI / 180;
  const FIELDS = Object.keys(BB.REST);

  /** 신체 비율(m). 머리를 크게 잡은 약 4등신 카툰 체형. */
  const BODY = Object.freeze({
    thigh: 0.4, shin: 0.4, ankle: 0.07, upper: 0.27, fore: 0.27,
    torso: 0.44, shoulder: 0.215, hip: 0.11, head: 0.215, headUp: 0.31,
  });

  const fwd = (a) => ({ x: Math.sin(a), y: 0, z: Math.cos(a) });
  const right = (a) => ({ x: Math.cos(a), y: 0, z: -Math.sin(a) });

  class Actor {
    constructor({ id, role, look, root, clip, phase = 0 }) {
      this.id = id;
      this.role = role;
      this.look = look;
      this.root = { ...root };
      this.phase = phase;
      this.time = phase;
      this.clipName = clip;
      this.clipTime = 0;
      this.trail = [];
      this.angry = false; // 눈이 붉어지고 김을 내뿜는다
      this.aim = null; // 스윙이 따라갈 월드 좌표
      this._events = {};
      this._from = null; // 크로스페이드 시작 포즈
      this._fade = 1;
      this.pose = this._sample();
      this.sk = this._solve();
    }

    play(name, events = {}) {
      if (!BB.CLIPS[name]) throw new Error(`알 수 없는 애니메이션: ${name}`);
      this._from = { ...this.pose };
      this._fade = 0;
      this.clipName = name;
      this.clipTime = 0;
      this._events = events;
    }

    update(dt) {
      this.time += dt;
      const clip = BB.CLIPS[this.clipName];
      const prev = this.clipTime;
      this.clipTime += dt;
      this._fade = Math.min(1, this._fade + dt / (this.clipName === 'swing' ? 0.05 : 0.12));

      // 구간 (prev, now] 검사이므로 스텝 크기와 무관하게 정확히 한 번만 발생한다.
      const fired = (clip.events || []).filter((e) => e.t > prev && e.t <= this.clipTime);
      if (this.clipTime >= clip.duration) {
        if (clip.loop) this.clipTime %= clip.duration;
        else this.play(clip.next);
      }
      this.pose = this._sample();
      this.sk = this._solve();
      this._recordTrail(dt);
      // play()가 _events를 교체하기 전에 처리되도록 이벤트는 클립 종료 시점보다 앞에 둔다.
      for (const e of fired) this._events[e.name]?.();
    }

    _sample() {
      const clip = BB.CLIPS[this.clipName];
      const { keys } = clip;
      let i = keys.length - 1;
      while (i > 0 && keys[i].t > this.clipTime) i--;
      const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
      const k = b === a ? 0 : smooth(BB.M.clamp((this.clipTime - a.t) / (b.t - a.t), 0, 1));
      const out = {};
      for (const f of FIELDS) out[f] = lerp(a.pose[f], b.pose[f], k);
      if (clip.loop && !clip.still) this._idle(out);
      if (this.clipName === 'swing' && this.aim) this._reachAim(out);
      if (this.clipName === 'bunt' && this.aim) this._holdBunt(out);
      if (this._fade < 1 && this._from) {
        const t = smooth(this._fade);
        for (const f of FIELDS) {
          out[f] = f.endsWith('Yaw')
            ? lerpAngle(this._from[f] * DEG, out[f] * DEG, t) / DEG
            : lerp(this._from[f], out[f], t);
        }
      }
      return out;
    }

    /** 번트 자세에서는 배트 전체가 조준점을 계속 따라간다. */
    _holdBunt(p) {
      const { clamp } = BB.M, y = clamp(this.aim.y, 0.3, 1.35);
      p.gy = y - 0.1;
      p.gz = clamp(this.aim.x + 0.4, 0.2, 0.6);
      p.hipY += Math.min(0, y - 0.8) * 0.35;
      p.lean += clamp((0.8 - y) * 24, -8, 12);
    }

    /** 컨택 전후에만 가중치를 줘서 배럴이 조준점을 지나가게 한다. */
    _reachAim(p) {
      const { clamp } = BB.M, t = this.clipTime, hit = BB.CONFIG.SWING_LEAD;
      const w = smooth(clamp(t < hit ? t / hit : 1 - (t - hit) / 0.2, 0, 1));
      if (w <= 0) return;
      const y = clamp(this.aim.y, 0.2, 1.6), reach = 0.72; // 손에서 스위트스폿까지
      const gy = 0.94 + (y - 0.84) * 0.6;
      const pitch = Math.asin(clamp((y - gy) / reach, -0.9, 0.9)) / DEG;
      p.gy = lerp(p.gy, gy, w);
      p.batPitch = lerp(p.batPitch, pitch, w);
      p.gz += clamp(this.aim.x - 0.08, -0.36, 0.16) * w;
      p.hipY += Math.min(0, y - 0.75) * 0.3 * w;
      p.lean += clamp((0.85 - y) * 26, -8, 16) * w;
    }

    /** 대기 동작: 호흡, 체중 이동, 역할별 습관 */
    _idle(p) {
      const t = this.time;
      const breath = Math.sin(t * 2.1);
      if (this.role === 'batter') {
        // 다리로만 체중을 옮긴다. 상체와 손에 같은 이동량을 더해 팔·손·배트가 한 덩어리로 고정된다.
        const dx = Math.sin(t * 1.5) * 0.016, dy = breath * 0.006 - 0.006;
        p.hipX += dx; p.gx += dx;
        p.hipY += dy; p.gy += dy;
        return;
      }
      p.hipY += breath * 0.008;
      p.hipX += Math.sin(t * 1.05) * 0.02;
      p.lean += breath * 0.9;
      if (this.role === 'fighter') { // 가벼운 스텝
        p.hipY += Math.abs(Math.sin(t * 5.2)) * 0.035 - 0.015;
        p.hLy += Math.sin(t * 5.2) * 0.02; p.hRy += Math.cos(t * 5.2) * 0.02;
      } else if (this.role === 'pitcher') {
        p.headYaw += Math.sin(t * 0.7) * 8;
        p.hLy += breath * 0.012; p.hRy += breath * 0.012;
      } else {
        p.side += Math.sin(t * 1.6) * 5;
        p.hipX += Math.sin(t * 1.6) * 0.05;
      }
    }

    /** 포즈 → 월드 좌표 관절. 길이 제약은 IK가 보장한다. */
    _solve() {
      const p = this.pose, B = BODY;
      const hipYaw = p.hipYaw * DEG, chestYaw = p.chestYaw * DEG;
      const lean = p.lean * DEG, side = p.side * DEG;
      const hip = { x: p.hipX, y: p.hipY, z: p.hipZ };
      const up = V.norm({ x: Math.sin(side), y: Math.cos(lean) * Math.cos(side), z: Math.sin(lean) });
      const chest = V.add(hip, V.mul(up, B.torso));

      // 어깨축을 척추와 직교화해 기울인 자세에서도 어깨가 함께 기운다.
      const r0 = right(chestYaw);
      const axis = V.norm(V.sub(r0, V.mul(up, V.dot(r0, up))));
      const front = V.norm({ // 척추와 어깨축의 외적
        x: axis.y * up.z - axis.z * up.y,
        y: axis.z * up.x - axis.x * up.z,
        z: axis.x * up.y - axis.y * up.x,
      });
      const shL = V.sub(chest, V.mul(axis, B.shoulder));
      const shR = V.add(chest, V.mul(axis, B.shoulder));
      const hr = right(hipYaw);
      const hipL = V.sub(hip, V.mul(hr, B.hip));
      const hipR = V.add(hip, V.mul(hr, B.hip));

      const leg = (h, f, yaw) => {
        const ankle = { x: f.x, y: f.y + B.ankle, z: f.z };
        const pole = V.add(fwd(yaw), V.mul(fwd(hipYaw), 0.6));
        const r = ik2(h, ankle, B.thigh, B.shin, pole);
        const toe = V.add(r.end, V.add(V.mul(fwd(yaw), 0.17), { x: 0, y: -0.02 - Math.min(f.y, 0.3) * 0.25, z: 0 }));
        return { hip: h, knee: r.mid, ankle: r.end, toe };
      };
      const legL = leg(hipL, { x: p.fLx, y: p.fLy, z: p.fLz }, p.fLYaw * DEG);
      const legR = leg(hipR, { x: p.fRx, y: p.fRy, z: p.fRz }, p.fRYaw * DEG);

      let bat = null;
      let tL = { x: p.hLx, y: p.hLy, z: p.hLz }, tR = { x: p.hRx, y: p.hRy, z: p.hRz };
      if (this.role === 'batter') {
        const by = p.batYaw * DEG, bp = p.batPitch * DEG;
        const dir = { x: Math.sin(by) * Math.cos(bp), y: Math.sin(bp), z: Math.cos(by) * Math.cos(bp) };
        const grip = { x: p.gx, y: p.gy, z: p.gz };
        tL = grip;                                // 우타자: 왼손이 노브 쪽
        tR = V.add(grip, V.mul(dir, p.slide));
        bat = { grip, dir };
      }
      const arm = (s, target, sign) => {
        const pole = V.add(V.mul(axis, sign * 0.7), V.add({ x: 0, y: -1, z: 0 }, V.mul(front, -0.35)));
        const r = ik2(s, target, B.upper, B.fore, pole);
        return { shoulder: s, elbow: r.mid, hand: r.end };
      };
      const armL = arm(shL, tL, -1), armR = arm(shR, tR, 1);
      if (bat) bat.grip = armL.hand; // 사정거리를 넘는 포즈에서도 배트가 손에서 떨어지지 않는다

      const hy = p.headYaw * DEG, hp = p.headPitch * DEG;
      const head = V.add(chest, V.add(V.mul(up, 0.14), { x: 0, y: B.headUp - 0.14, z: 0 }));
      const hf = V.norm({ x: Math.sin(hy) * Math.cos(hp), y: -Math.sin(hp), z: Math.cos(hy) * Math.cos(hp) });
      const hright = right(hy);
      const hup = {
        x: hf.y * hright.z - hf.z * hright.y,
        y: hf.z * hright.x - hf.x * hright.z,
        z: hf.x * hright.y - hf.y * hright.x,
      };

      // 로컬 → 월드
      const { root } = this, k = root.scale;
      const F = fwd(root.yaw), R = right(root.yaw);
      const dirW = (v) => ({ x: R.x * v.x + F.x * v.z, y: v.y, z: R.z * v.x + F.z * v.z });
      const ptW = (v) => { const d = dirW(v); return { x: root.x + d.x * k, y: root.y + d.y * k, z: root.z + d.z * k }; };
      const map = (o) => Object.fromEntries(Object.entries(o).map(([n, v]) => [n, ptW(v)]));

      return {
        k, hip: ptW(hip), chest: ptW(chest), shL: ptW(shL), shR: ptW(shR), hipL: ptW(hipL), hipR: ptW(hipR),
        axis: dirW(axis), front: dirW(front), up: dirW(up), hipAxis: dirW(hr), hipFront: dirW(fwd(hipYaw)),
        legL: map(legL), legR: map(legR), armL: map(armL), armR: map(armR),
        head: ptW(head), headF: dirW(hf), headR: dirW(hright), headU: dirW(hup),
        bat: bat && { grip: ptW(bat.grip), dir: dirW(bat.dir) },
      };
    }

    /** 스윙 궤적 리본용 배트 좌표 기록 */
    _recordTrail(dt) {
      for (const q of this.trail) q.age += dt;
      while (this.trail.length && this.trail[0].age > 0.11) this.trail.shift();
      const active = this.clipName === 'swing' && this.clipTime > 0.06 && this.clipTime < 0.27;
      if (active && this.sk.bat) {
        const { grip, dir } = this.sk.bat;
        this.trail.push({ age: 0, a: V.add(grip, V.mul(dir, 0.5)), b: V.add(grip, V.mul(dir, 0.94)) });
      }
    }
  }

  BB.Actor = Actor;
  BB.BODY = BODY;
})(globalThis.BB = globalThis.BB || {});
