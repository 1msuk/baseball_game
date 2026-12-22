/**
 * clips.js - 포즈와 키프레임 데이터.
 * 로컬 좌표: +z 캐릭터 정면, +x 캐릭터의 오른쪽, +y 위. 각도는 도(degree).
 * 손·발의 목표 위치만 적고 팔꿈치·무릎은 IK가 계산하므로 동작 추가가 쉽다.
 */
(function (BB) {
  'use strict';

  /** 모든 포즈의 기본값. 키프레임에는 달라지는 값만 적는다. */
  const REST = Object.freeze({
    hipX: 0, hipY: 0.8, hipZ: 0,
    lean: 4, side: 0, hipYaw: 0, chestYaw: 0, headYaw: 0, headPitch: 0,
    hLx: -0.28, hLy: 0.75, hLz: 0.08, hRx: 0.28, hRy: 0.75, hRz: 0.08,
    fLx: -0.15, fLy: 0, fLz: 0, fRx: 0.15, fRy: 0, fRz: 0,
    fLYaw: -12, fRYaw: 12,
    gx: 0, gy: 1, gz: 0.3, batYaw: 0, batPitch: 0,
    slide: 0.11, // 배트를 쥔 두 손 사이 거리. 번트에서는 오른손을 배럴 쪽으로 옮긴다
  });

  const BAT = Object.freeze({
    ...REST, hipX: 0.04, hipY: 0.74, lean: 14, hipYaw: 4, chestYaw: 12, headYaw: -72, headPitch: 4,
    fLx: -0.34, fLz: 0.03, fRx: 0.34, fRz: 0, fLYaw: -14, fRYaw: 8,
    gx: 0.27, gy: 1.27, gz: 0.2, batYaw: 138, batPitch: 60,
  });

  const SET = Object.freeze({
    ...REST, hipY: 0.81, lean: 3,
    hLx: -0.05, hLy: 1.1, hLz: 0.3, hRx: 0.05, hRy: 1.08, hRz: 0.27,
  });

  const FIELD = Object.freeze({
    ...REST, hipY: 0.62, hipZ: -0.1, lean: 38, headPitch: -12,
    hLx: -0.24, hLy: 0.62, hLz: 0.36, hRx: 0.24, hRy: 0.62, hRz: 0.34,
    fLx: -0.32, fRx: 0.32, fLYaw: -20, fRYaw: 20,
  });

  const MOVE = Object.freeze({ ...REST, hipY: 0.79, lean: 17, headPitch: -6 });
  const STAND = Object.freeze({ ...REST, hipY: 0.72, lean: 20, hLx: -0.24, hLy: 0.78, hLz: 0.26, hRx: 0.24, hRy: 0.78, hRz: 0.26, fLx: -0.26, fRx: 0.26 });
  const READY = Object.freeze({ ...REST, hLx: -0.12, hLy: 1.05, hLz: 0.32, hRx: 0.1, hRy: 1.02, hRz: 0.3 });

  const GUARD = Object.freeze({
    ...REST, hipY: 0.75, lean: 10, hipYaw: 22, chestYaw: 18, headPitch: 4,
    hLx: -0.12, hLy: 1.3, hLz: 0.44, hRx: 0.16, hRy: 1.22, hRz: 0.3, fLx: -0.14, fLz: 0.24, fRx: 0.16, fRz: -0.24,
  });

  const key = (base, t, over) => ({ t, pose: { ...base, ...over } });

  BB.REST = REST;
  BB.CLIPS = Object.freeze({
    batIdle: { duration: 2.4, loop: true, keys: [key(BAT, 0, {})] },
    pitchIdle: { duration: 3, loop: true, keys: [key(SET, 0, {})] },
    fieldIdle: { duration: 2, loop: true, keys: [key(FIELD, 0, {})] },

    runnerIdle: { duration: 2, loop: true, keys: [key(STAND, 0, {})] },

    // 달리기: 상체를 조금 숙이고, 팔꿈치를 굽힌 채 다리와 반대로 앞뒤로 흔든다(손은 몸 가까이).
    // 한 주기 = 오른발 착지 → 왼다리 앞으로 → 왼발 착지 → 오른다리 앞으로
    run: {
      duration: 0.46, loop: true, still: true,
      keys: (() => {
        const L = { hLx: -0.17, hRx: 0.17, fLx: -0.11, fRx: 0.11 };
        const reachR = { ...L, hipY: 0.79, fRz: 0.44, fRy: 0.04, fLz: -0.42, fLy: 0.26, hLz: 0.3, hLy: 1.08, hRz: -0.2, hRy: 0.86, chestYaw: 10, hipYaw: -6 };
        const passR = { ...L, hipY: 0.82, fRz: -0.04, fRy: 0, fLz: 0.12, fLy: 0.4, hLz: 0.06, hLy: 0.98, hRz: 0.02, hRy: 0.96, chestYaw: 0 };
        const reachL = { ...L, hipY: 0.79, fLz: 0.44, fLy: 0.04, fRz: -0.42, fRy: 0.26, hRz: 0.3, hRy: 1.08, hLz: -0.2, hLy: 0.86, chestYaw: -10, hipYaw: 6 };
        const passL = { ...L, hipY: 0.82, fLz: -0.04, fLy: 0, fRz: 0.12, fRy: 0.4, hRz: 0.06, hRy: 0.98, hLz: 0.02, hLy: 0.96, chestYaw: 0 };
        return [[0, reachR], [0.115, passR], [0.23, reachL], [0.345, passL], [0.46, reachR]].map(([t, p]) => key(MOVE, t, { lean: 13, headPitch: -2, ...p }));
      })(),
    },
    catchHigh: { duration: 0.7, next: 'fieldIdle', keys: [key(READY, 0, { hLx: -0.1, hLy: 1.72, hLz: 0.26, hRx: 0.12, hRy: 1.5, hRz: 0.24, headPitch: -22 }), key(READY, 0.3, { hLy: 1.2 }), key(READY, 0.7, {})] },
    scoop: { duration: 0.6, next: 'fieldIdle', keys: [key(FIELD, 0, { hipY: 0.5, lean: 62, hLx: -0.06, hLy: 0.16, hLz: 0.5, hRx: 0.1, hRy: 0.26, hRz: 0.46 }), key(FIELD, 0.22, { hipY: 0.56, lean: 45, hLy: 0.4, hRy: 0.45 }), key(READY, 0.6, {})] },
    throwBall: {
      duration: 0.75, next: 'fieldIdle', events: [{ t: 0.2, name: 'release' }],
      keys: [
        key(READY, 0, { chestYaw: 70, hipYaw: 45, hRx: 0.45, hRy: 1.42, hRz: -0.2, hLx: -0.1, hLy: 1.15, hLz: 0.5, fLz: 0.35 }),
        key(READY, 0.2, { chestYaw: -20, lean: 20, hRx: 0.26, hRy: 1.5, hRz: 0.5, hLx: -0.3, hLy: 0.95, hLz: 0.1, fLz: 0.5, fRz: -0.3, fRy: 0.1 }),
        key(READY, 0.4, { chestYaw: -50, lean: 34, hRx: -0.2, hRy: 0.7, hRz: 0.5, hLx: -0.3, hLy: 0.9, hLz: 0, fLz: 0.5, fRz: -0.2, fRy: 0.2 }),
        key(READY, 0.75, {}),
      ],
    },

    // 포수: 쪼그려 앉아 미트를 내민다. 미트는 Actor가 조준점(aim)으로 옮긴다
    catcherSet: {
      duration: 2.2, loop: true, still: true,
      keys: [0, 1.1, 2.2].map((t) => key(REST, t, { hipY: t === 1.1 ? 0.455 : 0.465, hipZ: -0.05, lean: 24, headPitch: -16, fLx: -0.36, fLz: 0.1, fRx: 0.36, fRz: 0.1, fLYaw: -32, fRYaw: 32, hLx: -0.12, hLy: 0.86, hLz: 0.5, hRx: 0.3, hRy: 0.55, hRz: 0.16 })),
    },
    // 누심: 무릎에 손을 얹고 타구를 지켜본다
    umpIdle: { duration: 2.6, loop: true, keys: [key(FIELD, 0, { hipY: 0.66, lean: 30, headPitch: -16, hLx: -0.22, hLy: 0.5, hLz: 0.26, hRx: 0.22, hRy: 0.5, hRz: 0.26 })] },
    // 포수가 일어나 홈플레이트를 지킨다
    catcherStand: { duration: 2, loop: true, keys: [key(READY, 0, { hipY: 0.74, lean: 14, fLx: -0.26, fRx: 0.26 })] },

    // 번트: 투수 쪽으로 몸을 돌리고 배트를 홈플레이트 위에 눕힌다
    bunt: {
      duration: 1, loop: true, still: true,
      keys: [0, 0.5, 1].map((t) => key(BAT, t, { hipX: -0.06, hipY: t === 0.5 ? 0.645 : 0.655, lean: 16, hipYaw: -58, chestYaw: -66, headYaw: -82, headPitch: 8, fLx: -0.34, fLz: 0.08, fRx: 0.2, fRz: 0, fLYaw: -60, fRYaw: -44, gx: -0.3, gy: 0.78, gz: 0.4, batYaw: 0, batPitch: 8, slide: 0.42 })),
    },
    dodge: {
      duration: 0.95, next: 'batIdle',
      keys: [
        key(BAT, 0, {}),
        key(BAT, 0.13, { hipZ: -0.62, hipY: 0.66, lean: -8, headYaw: -60, headPitch: 10, fLz: -0.42, fRz: -0.5, fLy: 0.06, gx: 0.2, gy: 1.16, gz: -0.36, batYaw: 150, batPitch: 70 }),
        key(BAT, 0.5, { hipZ: -0.66, hipY: 0.62, lean: -6, headYaw: -64, headPitch: 12, fLz: -0.44, fRz: -0.56, gx: 0.2, gy: 1.12, gz: -0.4, batYaw: 150, batPitch: 72 }),
        key(BAT, 0.95, {}),
      ],
    },
    hurt: {
      duration: 1.05, next: 'batIdle',
      keys: [
        key(BAT, 0, { hipZ: -0.12, lean: 30, headPitch: 26, gy: 1.0, batPitch: 10 }),
        key(BAT, 0.12, { hipZ: -0.34, hipY: 0.82, side: -14, lean: 44, headYaw: -10, headPitch: 34, fLy: 0.22, fLz: -0.2, fRy: 0.14, fRz: -0.3, gx: 0.12, gy: 0.82, gz: 0.1, batYaw: 80, batPitch: -38 }),
        key(BAT, 0.4, { hipZ: -0.4, hipY: 0.6, side: 10, lean: 52, headYaw: 0, headPitch: 30, fLz: -0.36, fRz: -0.4, gx: 0.1, gy: 0.74, gz: 0.04, batYaw: 70, batPitch: -48 }),
        key(BAT, 0.7, { hipZ: -0.36, hipY: 0.64, side: -8, lean: 46, headPitch: 26, fLz: -0.34, fRz: -0.36, gx: 0.1, gy: 0.78, gz: 0.06, batYaw: 75, batPitch: -46 }),
        key(BAT, 1.05, {}),
      ],
    },
    // 투수를 배트로 가리키며 노려본다
    glare: {
      duration: 2, loop: true, still: true,
      keys: [0, 1, 2].map((t) => key(BAT, t, { hipY: 0.79 + (t === 1 ? 0.012 : 0), lean: 8, hipYaw: -62, chestYaw: -66, headYaw: -88, headPitch: 2, fLx: -0.2, fLz: 0.2, fRx: 0.2, fRz: -0.08, fLYaw: -80, fRYaw: -50, gx: -0.4, gy: 1.14, gz: 0.2, batYaw: -84, batPitch: t === 1 ? 14 : 9 })),
    },
    // 고의 투구 뒤 도발: 두 팔을 벌리고 손짓
    taunt: {
      duration: 1.2, loop: true, still: true,
      keys: [
        key(REST, 0, { hipY: 0.81, lean: -6, hLx: -0.58, hLy: 1.12, hLz: 0.2, hRx: 0.58, hRy: 1.12, hRz: 0.2, fLx: -0.24, fRx: 0.24, headPitch: -8 }),
        key(REST, 0.6, { hipY: 0.79, lean: -2, hLx: -0.5, hLy: 1.34, hLz: 0.3, hRx: 0.5, hRy: 1.34, hRz: 0.3, fLx: -0.24, fRx: 0.24, headPitch: -8 }),
        key(REST, 1.2, { hipY: 0.81, lean: -6, hLx: -0.58, hLy: 1.12, hLz: 0.2, hRx: 0.58, hRy: 1.12, hRz: 0.2, fLx: -0.24, fRx: 0.24, headPitch: -8 }),
      ],
    },
    // 실수로 맞힌 뒤 사과: 모자챙을 잡고 고개를 숙인다
    apology: {
      duration: 1.7, next: 'pitchIdle',
      keys: [
        key(SET, 0, {}),
        key(SET, 0.35, { lean: 12, headPitch: 8, hRx: 0.12, hRy: 1.56, hRz: 0.3, hLx: -0.28, hLy: 0.78, hLz: 0.1 }),
        key(SET, 0.75, { lean: 34, headPitch: 34, hRx: 0.08, hRy: 1.38, hRz: 0.62, hLx: -0.28, hLy: 0.72, hLz: 0.2 }),
        key(SET, 1.2, { lean: 34, headPitch: 34, hRx: 0.08, hRy: 1.38, hRz: 0.62, hLx: -0.28, hLy: 0.72, hLz: 0.2 }),
        key(SET, 1.7, {}),
      ],
    },

    // 삼진: 고개를 떨구고 배트를 내린다 / 투수는 주먹을 불끈 쥔다
    dejected: { duration: 1.9, next: 'batIdle', keys: [
      key(BAT, 0, {}),
      key(BAT, 0.35, { hipY: 0.78, lean: 12, chestYaw: -10, headYaw: -20, headPitch: 30, gx: 0.02, gy: 0.82, gz: 0.3, batYaw: 20, batPitch: -62 }),
      key(BAT, 1.6, { hipY: 0.77, lean: 14, chestYaw: -10, headYaw: -10, headPitch: 34, gx: 0.02, gy: 0.8, gz: 0.3, batYaw: 20, batPitch: -64 }),
      key(BAT, 1.9, {})] },
    // 타자 교체: 아웃된 타자는 고개를 푹 숙이고 배트를 늘어뜨린 채 터덜터덜, 다음 타자는 고개를 들고 걸어 들어온다.
    walkSad: {
      duration: 0.62, loop: true, still: true,
      keys: [0, 0.155, 0.31, 0.465, 0.62].map((t, i) => key(BAT, t, {
        hipY: i % 2 ? 0.8 : 0.77, lean: 18, chestYaw: 0, hipYaw: 0, headYaw: 0, headPitch: 36,
        fLx: -0.12, fRx: 0.12, fLz: [0.26, 0, -0.26, 0, 0.26][i], fRz: [-0.26, 0, 0.26, 0, -0.26][i], fLy: i === 3 ? 0.1 : 0, fRy: i === 1 ? 0.1 : 0,
        gx: 0.16, gy: 0.74, gz: 0.1, batYaw: 0, batPitch: -78,
      })),
    },
    walkIn: {
      duration: 0.5, loop: true, still: true,
      keys: [0, 0.125, 0.25, 0.375, 0.5].map((t, i) => key(BAT, t, {
        hipY: i % 2 ? 0.82 : 0.79, lean: 6, chestYaw: 0, hipYaw: 0, headYaw: 0, headPitch: -2,
        fLx: -0.12, fRx: 0.12, fLz: [0.32, 0, -0.32, 0, 0.32][i], fRz: [-0.32, 0, 0.32, 0, -0.32][i], fLy: i === 3 ? 0.14 : 0, fRy: i === 1 ? 0.14 : 0,
        gx: 0.2, gy: 1.05, gz: 0.08, batYaw: 0, batPitch: 62,
      })),
    },
    // 홈런 컷인: 배트를 하늘로 치켜들고 하늘을 올려다본다
    hrPose: {
      duration: 1.2, loop: true, still: true,
      keys: [0, 0.6, 1.2].map((t) => key(BAT, t, {
        hipX: 0, hipY: 0.8 + (t === 0.6 ? 0.012 : 0), lean: -6, hipYaw: 0, chestYaw: -8, headYaw: 6, headPitch: 14,
        fLx: -0.3, fRx: 0.3, fLz: 0.04, fRz: -0.04, fLYaw: -20, fRYaw: 20,
        gx: 0.5, gy: 1.6, gz: 0.04, batYaw: 10, batPitch: 70,
      })),
    },
    fistPump: { duration: 1.3, next: 'pitchIdle', keys: [
      key(SET, 0, {}),
      key(SET, 0.2, { hipY: 0.72, lean: 16, chestYaw: 20, hRx: 0.4, hRy: 1.0, hRz: 0.2, hLx: -0.3, hLy: 0.9, hLz: 0.2 }),
      key(SET, 0.42, { hipY: 0.86, lean: -8, chestYaw: -10, headPitch: -12, hRx: 0.3, hRy: 1.72, hRz: 0.25, hLx: -0.34, hLy: 0.95, hLz: 0.15 }),
      key(SET, 0.95, { hipY: 0.83, lean: -5, chestYaw: -8, headPitch: -10, hRx: 0.3, hRy: 1.64, hRz: 0.28, hLx: -0.34, hLy: 0.95, hLz: 0.15 }),
      key(SET, 1.3, {})] },

    // ── 격투: 타격 시점은 모두 0.14초(BB.Fight.TIMING.impact) ──
    guard: { duration: 1, loop: true, keys: [key(GUARD, 0, {})] },
    punchHead: { duration: 0.4, next: 'guard', keys: [
      key(GUARD, 0, { chestYaw: 52, hRx: 0.36, hRy: 1.36, hRz: -0.12 }),
      key(GUARD, 0.14, { hipZ: 0.36, hipYaw: -24, chestYaw: -40, lean: 18, hRx: 0, hRy: 1.56, hRz: 1.12, fLz: 0.5, fRz: -0.2, fRy: 0.06 }),
      key(GUARD, 0.22, { hipZ: 0.36, hipYaw: -24, chestYaw: -46, lean: 18, hRx: -0.06, hRy: 1.52, hRz: 1.1, fLz: 0.5, fRz: -0.2, fRy: 0.06 }),
      key(GUARD, 0.4, {})] },
    punchChest: { duration: 0.4, next: 'guard', keys: [
      key(GUARD, 0, { chestYaw: -14, hLz: 0.2 }),
      key(GUARD, 0.14, { hipZ: 0.32, chestYaw: 48, lean: 14, hLx: 0, hLy: 1.16, hLz: 1.12, fLz: 0.5, fRz: -0.16 }),
      key(GUARD, 0.2, { hipZ: 0.32, chestYaw: 48, lean: 14, hLx: 0, hLy: 1.16, hLz: 1.1, fLz: 0.5, fRz: -0.16 }),
      key(GUARD, 0.4, {})] },
    punchBelly: { duration: 0.4, next: 'guard', keys: [
      key(GUARD, 0, { hipY: 0.62, chestYaw: 44, hRx: 0.34, hRy: 0.82, hRz: -0.1 }),
      key(GUARD, 0.14, { hipZ: 0.36, hipY: 0.6, hipYaw: -20, chestYaw: -36, lean: 30, hRx: 0, hRy: 0.94, hRz: 1.08, fLz: 0.52, fRz: -0.2 }),
      key(GUARD, 0.22, { hipZ: 0.36, hipY: 0.64, hipYaw: -20, chestYaw: -40, lean: 26, hRx: 0, hRy: 1.04, hRz: 1.06, fLz: 0.52, fRz: -0.2 }),
      key(GUARD, 0.4, {})] },
    windHead: { duration: 0.24, loop: true, still: true, keys: [
      key(GUARD, 0, { hipZ: -0.14, hipYaw: 50, chestYaw: 74, lean: -6, hRx: 0.4, hRy: 1.62, hRz: -0.3 }),
      key(GUARD, 0.12, { hipZ: -0.15, hipYaw: 50, chestYaw: 77, lean: -6, hRx: 0.4, hRy: 1.65, hRz: -0.31 }),
      key(GUARD, 0.24, { hipZ: -0.14, hipYaw: 50, chestYaw: 74, lean: -6, hRx: 0.4, hRy: 1.62, hRz: -0.3 })] },
    windChest: { duration: 0.24, loop: true, still: true, keys: [
      key(GUARD, 0, { hipZ: -0.1, chestYaw: -52, lean: 2, hLx: -0.42, hLy: 1.18, hLz: -0.1 }),
      key(GUARD, 0.12, { hipZ: -0.11, chestYaw: -55, lean: 2, hLx: -0.43, hLy: 1.2, hLz: -0.12 }),
      key(GUARD, 0.24, { hipZ: -0.1, chestYaw: -52, lean: 2, hLx: -0.42, hLy: 1.18, hLz: -0.1 })] },
    windBelly: { duration: 0.24, loop: true, still: true, keys: [
      key(GUARD, 0, { hipY: 0.54, hipZ: -0.1, chestYaw: 60, lean: 24, hRx: 0.42, hRy: 0.62, hRz: -0.24 }),
      key(GUARD, 0.12, { hipY: 0.53, hipZ: -0.11, chestYaw: 63, lean: 24, hRx: 0.43, hRy: 0.6, hRz: -0.26 }),
      key(GUARD, 0.24, { hipY: 0.54, hipZ: -0.1, chestYaw: 60, lean: 24, hRx: 0.42, hRy: 0.62, hRz: -0.24 })] },
    hitHead: { duration: 0.42, next: 'guard', keys: [
      key(GUARD, 0, { lean: -8, headPitch: -18 }),
      key(GUARD, 0.1, { hipZ: -0.16, lean: -30, headPitch: -38, headYaw: 24, hLx: -0.4, hLy: 1.2, hLz: 0.2, hRx: 0.42, hRy: 1.1, hRz: 0.1, fLy: 0.08 }),
      key(GUARD, 0.42, {})] },
    hitChest: { duration: 0.42, next: 'guard', keys: [
      key(GUARD, 0, { lean: 14 }),
      key(GUARD, 0.1, { hipZ: -0.26, lean: 26, headPitch: 20, hLx: -0.36, hLy: 1.12, hLz: 0.46, hRx: 0.36, hRy: 1.08, hRz: 0.42 }),
      key(GUARD, 0.42, {})] },
    hitBelly: { duration: 0.46, next: 'guard', keys: [
      key(GUARD, 0, { lean: 24 }),
      key(GUARD, 0.1, { hipZ: -0.34, hipY: 0.7, lean: 56, headPitch: 22, hLx: -0.08, hLy: 0.86, hLz: 0.2, hRx: 0.08, hRy: 0.86, hRz: 0.2 }),
      key(GUARD, 0.46, {})] },
    evade: { duration: 0.5, next: 'guard', keys: [
      key(GUARD, 0, {}),
      key(GUARD, 0.07, { hipZ: -0.5, hipY: 0.62, side: 16, lean: -18, headPitch: -4, fLz: -0.06, fLy: 0.08, fRz: -0.62 }),
      key(GUARD, 0.34, { hipZ: -0.54, hipY: 0.6, side: 18, lean: -20, headPitch: -4, fLz: -0.1, fRz: -0.64 }),
      key(GUARD, 0.5, {})] },
    knockout: { duration: 1.3, next: 'down', keys: [
      key(GUARD, 0, { lean: -20, headPitch: -30 }),
      key(GUARD, 0.28, { hipY: 1.12, hipZ: -0.5, lean: -62, headPitch: -20, hLx: -0.5, hLy: 1.5, hLz: 0.1, hRx: 0.5, hRy: 1.5, hRz: 0.1, fLy: 0.75, fLz: 0.2, fRy: 0.62, fRz: 0.1 }),
      key(GUARD, 0.62, { hipY: 0.17, hipZ: -0.8, lean: -88, hLx: -0.6, hLy: 0.12, hLz: -1.1, hRx: 0.6, hRy: 0.12, hRz: -1.1, fLy: 0.3, fLz: 0.05, fRy: 0.2, fRz: 0.02 }),
      key(GUARD, 0.8, { hipY: 0.34, hipZ: -0.86, lean: -84, hLx: -0.58, hLy: 0.3, hLz: -1.1, hRx: 0.58, hRy: 0.3, hRz: -1.1, fLy: 0.2, fLz: 0, fRy: 0.12, fRz: 0 }),
      key(GUARD, 1.0, { hipY: 0.17, hipZ: -0.9, lean: -89, hLx: -0.6, hLy: 0.1, hLz: -1.1, hRx: 0.6, hRy: 0.1, hRz: -1.1, fLz: -0.12, fRz: -0.1, fLYaw: -40, fRYaw: 40 }),
      key(GUARD, 1.3, { hipY: 0.17, hipZ: -0.9, lean: -89, hLx: -0.6, hLy: 0.1, hLz: -1.1, hRx: 0.6, hRy: 0.1, hRz: -1.1, fLz: -0.12, fRz: -0.1, fLYaw: -40, fRYaw: 40 })] },
    down: { duration: 2, loop: true, still: true, keys: [0, 1, 2].map((t) => key(GUARD, t, { hipY: t === 1 ? 0.185 : 0.17, hipZ: -0.9, lean: -89, hLx: -0.6, hLy: 0.1, hLz: -1.1, hRx: 0.6, hRy: 0.1, hRz: -1.1, fLz: -0.12, fRz: -0.1, fLYaw: -40, fRYaw: 40 })) },
    // 말싸움: 허리에 손을 얹고 노려보기 / 삿대질하며 소리치기
    standoff: { duration: 1.6, loop: true, still: true, keys: [0, 0.8, 1.6].map((t) => key(REST, t, { hipY: t === 0.8 ? 0.79 : 0.8, lean: 2, hLx: -0.3, hLy: 0.86, hLz: 0.1, hRx: 0.3, hRy: 0.86, hRz: 0.1, fLx: -0.22, fRx: 0.22, headPitch: t === 0.8 ? 3 : 0 })) },
    shout: { duration: 0.36, loop: true, still: true, keys: [
      key(REST, 0, { hipY: 0.78, hipZ: 0.06, lean: 20, chestYaw: -16, headPitch: -8, hRx: 0.1, hRy: 1.3, hRz: 0.62, hLx: -0.36, hLy: 0.84, hLz: -0.06, fLz: 0.26, fRz: -0.16 }),
      key(REST, 0.18, { hipY: 0.8, hipZ: 0.1, lean: 25, chestYaw: -22, headPitch: -14, hRx: 0.08, hRy: 1.42, hRz: 0.68, hLx: -0.38, hLy: 0.88, hLz: -0.1, fLz: 0.26, fRz: -0.16 }),
      key(REST, 0.36, { hipY: 0.78, hipZ: 0.06, lean: 20, chestYaw: -16, headPitch: -8, hRx: 0.1, hRy: 1.3, hRz: 0.62, hLx: -0.36, hLy: 0.84, hLz: -0.06, fLz: 0.26, fRz: -0.16 })] },
    cheer: { duration: 0.7, loop: true, still: true, keys: [
      key(REST, 0, { hipY: 0.74, hLx: -0.3, hLy: 1.55, hLz: 0.16, hRx: 0.3, hRy: 1.55, hRz: 0.16 }),
      key(REST, 0.35, { hipY: 0.92, hLx: -0.36, hLy: 1.86, hLz: 0.1, hRx: 0.36, hRy: 1.86, hRz: 0.1, fLy: 0.12, fRy: 0.12 }),
      key(REST, 0.7, { hipY: 0.74, hLx: -0.3, hLy: 1.55, hLz: 0.16, hRx: 0.3, hRy: 1.55, hRz: 0.16 })] },

    // 하체 → 골반 → 상체 → 손 → 배트 순서로 회전이 전달된다.
    swing: {
      duration: 0.95, next: 'batIdle', events: [{ t: 0.13, name: 'contact' }],
      keys: [
        key(BAT, 0, {}),
        key(BAT, 0.045, { chestYaw: 24, gx: 0.34, gy: 1.26, fLx: -0.4, fLy: 0.1, batYaw: 142, batPitch: 50 }),
        key(BAT, 0.09, { hipX: -0.02, hipYaw: -30, chestYaw: 2, gx: 0.24, gy: 1.1, gz: 0.3, fLx: -0.46, batYaw: 100, batPitch: 12 }),
        key(BAT, 0.13, { hipX: -0.08, hipY: 0.71, hipYaw: -68, chestYaw: -48, headYaw: -50, headPitch: 14, gx: 0, gy: 0.94, gz: 0.48, fLx: -0.46, fRYaw: -40, batYaw: 4, batPitch: -8 }),
        key(BAT, 0.21, { hipX: -0.1, hipY: 0.72, hipYaw: -84, chestYaw: -88, headYaw: -56, headPitch: 8, gx: -0.36, gy: 1.06, gz: 0.28, fLx: -0.46, fRy: 0.05, fRYaw: -62, batYaw: -100, batPitch: 8 }),
        key(BAT, 0.35, { hipX: -0.12, lean: 4, hipYaw: -90, chestYaw: -116, headYaw: -70, gx: -0.3, gy: 1.34, gz: -0.06, fLx: -0.46, fRy: 0.07, fRYaw: -75, batYaw: -205, batPitch: 30 }),
        key(BAT, 0.65, { hipX: -0.12, lean: 3, hipYaw: -90, chestYaw: -118, headYaw: -72, gx: -0.29, gy: 1.36, gz: -0.08, fLx: -0.46, fRy: 0.07, fRYaw: -75, batYaw: -214, batPitch: 34 }),
        key(BAT, 0.95, { batYaw: -222 }),
      ],
    },

    // 와인드업 → 다리 들기 → 스트라이드 → 팔 코킹 → 릴리스 → 팔로스루
    pitch: {
      duration: 2.3, next: 'pitchIdle', events: [{ t: 1.06, name: 'release' }],
      keys: [
        key(SET, 0, {}),
        key(SET, 0.26, { hipZ: -0.05, lean: -4, hLy: 1.36, hRy: 1.34, hLz: 0.22, hRz: 0.2, fLz: -0.12 }),
        key(SET, 0.62, { hipY: 0.84, lean: -2, hipYaw: 70, chestYaw: 76, fLx: 0.18, fLy: 0.5, fLz: 0.26, fLYaw: 60, fRYaw: 80, hLx: 0.24, hLy: 1.14, hLz: 0.16, hRx: 0.24, hRy: 1.12, hRz: 0.08 }),
        key(SET, 0.86, { hipY: 0.68, hipZ: 0.42, lean: -2, hipYaw: 45, chestYaw: 84, fLx: -0.06, fLy: 0.08, fLz: 1.02, fLYaw: 10, fRYaw: 80, hLx: -0.02, hLy: 1.22, hLz: 0.95, hRx: 0.2, hRy: 1.2, hRz: -0.12 }),
        key(SET, 0.97, { hipY: 0.62, hipZ: 0.6, lean: 4, side: -8, hipYaw: -8, chestYaw: 42, fLx: -0.06, fLz: 1.06, fLYaw: 0, fRy: 0.04, fRYaw: 50, hLx: -0.34, hLy: 1.08, hLz: 0.95, hRx: 0.5, hRy: 1.5, hRz: 0.2 }),
        key(SET, 1.06, { hipY: 0.62, hipZ: 0.72, lean: 30, side: -12, hipYaw: -14, chestYaw: -22, headPitch: -14, fLx: -0.06, fLz: 1.06, fLYaw: 0, fRy: 0.12, fRz: 0.05, fRYaw: 20, hLx: -0.36, hLy: 0.95, hLz: 0.86, hRx: 0.32, hRy: 1.56, hRz: 1.2 }),
        key(SET, 1.24, { hipY: 0.66, hipZ: 0.82, lean: 58, side: -8, hipYaw: -30, chestYaw: -62, headPitch: -34, fLx: -0.06, fLz: 1.06, fLYaw: 0, fRx: 0.2, fRy: 0.42, fRz: 0.15, fRYaw: 0, hLx: -0.4, hLy: 0.9, hLz: 0.7, hRx: -0.26, hRy: 0.5, hRz: 1.36 }),
        key(SET, 1.6, { hipY: 0.7, hipZ: 0.86, lean: 24, headPitch: -12, fLx: -0.2, fLz: 1.02, fRx: 0.24, fRz: 0.86, hLx: -0.2, hLy: 0.95, hLz: 1.3, hRx: 0.22, hRy: 0.9, hRz: 1.26 }),
        key(SET, 2.3, {}),
      ],
    },
  });
})(globalThis.BB = globalThis.BB || {});
