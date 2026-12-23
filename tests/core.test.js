/** 외부 패키지 없이 실행되는 로직 테스트: npm test */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

for (const f of ['config', 'core/math', 'core/StateMachine', 'core/Camera', 'core/HomerTrot', 'physics/PitchTrajectory', 'physics/BattedBall', 'physics/FieldingPlan', 'characters/clips', 'characters/Actor', 'characters/Actors', 'physics/HitBox', 'managers/EnemyAI', 'managers/BaseballRules', 'managers/PitchManager', 'managers/BattingManager', 'managers/FieldingManager', 'managers/FightManager', 'managers/AudioManager', 'managers/StatsManager', 'managers/ReviewManager']) {
  require(`../js/${f}.js`);
}
const { BB } = globalThis;
const { V } = BB.M;
const S = BB.State;
const STEP = BB.CONFIG.LOOP.STEP;
const run = (obj, sec) => { for (let i = 0; i < Math.round(sec / STEP); i++) obj.update(STEP); };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const newCam = () => new BB.Camera(BB.CONFIG.CAMERA, BB.CONFIG.VIEW);

test('카메라: 투영과 역투영이 서로 역함수다', () => {
  const cam = newCam(), p = { x: 0.21, y: 0.93, z: 0 };
  const q = cam.project(p), r = cam.unproject(q.x, q.y, 0);
  near(r.x, p.x); near(r.y, p.y);
});

test('카메라: 가까울수록 크게 보인다', () => {
  const cam = newCam();
  const size = [18, 12, 6, 0].map((z) => cam.project({ x: 0, y: 1, z }).s);
  assert.deepEqual(size, [...size].sort((a, b) => a - b));
});

test('화면 배치: 투수가 존 위쪽, 타자가 존 왼쪽에 있다', () => {
  const cam = newCam(), { pitcher, batter } = BB.CONFIG.ACTORS, Z = BB.CONFIG.ZONE;
  const top = cam.project({ x: 0, y: Z.top, z: 0 });
  assert.ok(cam.project(pitcher).y < top.y);
  assert.ok(cam.project(batter).x < cam.project({ x: -Z.halfW, y: 0, z: 0 }).x);
});

test('상태 머신: 허용되지 않은 전환을 거부한다', () => {
  const sm = new BB.StateMachine(S.TITLE, BB.TRANSITIONS);
  assert.equal(sm.go(S.FIGHT), false);
  assert.equal(sm.go(S.READY), true);
  assert.equal(sm.go(S.READY), false);
});

test('상태 머신: 상태를 벗어나면 예약 작업이 폐기된다', () => {
  const sm = new BB.StateMachine(S.READY, BB.TRANSITIONS);
  let n = 0;
  sm.after(0.5, () => n++);
  sm.go(S.PITCHING);
  run(sm, 2);
  assert.equal(n, 0);
});

test('상태 머신: 중단은 어느 상태에서든 가능하고 종료 처리와 예약 폐기를 거친다', () => {
  for (const from of Object.values(S).filter((x) => x !== S.TITLE)) {
    const sm = new BB.StateMachine(from, BB.TRANSITIONS);
    let late = 0, exits = 0;
    sm.on(from, { exit: () => exits++ });
    sm.after(0.1, () => late++);
    assert.equal(sm.abort(S.TITLE), true);
    run(sm, 1);
    assert.deepEqual([sm.current, late, exits], [S.TITLE, 0, 1]);
    assert.equal(sm.go(S.FIGHT), false, '중단 뒤에도 전환표는 그대로다');
  }
});

test('투구: 릴리스는 한 번만 발생하고 대기 동작으로 복귀한다', () => {
  const p = BB.Actors.createPitcher(), pm = new BB.PitchManager(p, new BB.EnemyAI(BB.M.seeded(1)));
  let n = 0;
  pm.start(BB.CONFIG.DIFFICULTY.normal, undefined, () => n++);
  run(p, 1); assert.equal(n, 0); assert.equal(pm.ballInHand, true);
  run(p, 4); assert.equal(n, 1); assert.equal(pm.ballInHand, false);
  assert.equal(p.clipName, 'pitchIdle');
});

test('스윙: 진행 중 연타는 무시되고 컨택 이벤트는 한 번이다', () => {
  const b = BB.Actors.createBatter(), bm = new BB.BattingManager(b, newCam());
  let n = 0;
  assert.equal(bm.swing(() => n++), true);
  run(b, 0.1);
  assert.equal(bm.swing(() => n++), false);
  run(b, 2);
  assert.equal(n, 1);
  assert.equal(bm.swing(), false, '투구당 스윙은 한 번');
  bm.reset();
  assert.equal(bm.swing(), true);
});

test('릭: 모든 동작에서 팔다리 길이가 유지되고 NaN이 없다', () => {
  const B = BB.BODY;
  for (const [actor, clip] of [[BB.Actors.createBatter(), 'swing'], [BB.Actors.createPitcher(), 'pitch']]) {
    actor.play(clip);
    for (let i = 0; i < 300; i++) {
      actor.update(STEP);
      const { sk } = actor;
      for (const l of [sk.legL, sk.legR]) near(V.len(V.sub(l.hip, l.knee)), B.thigh * sk.k, 1e-3);
      for (const a of [sk.armL, sk.armR]) near(V.len(V.sub(a.elbow, a.hand)), B.fore * sk.k, 1e-3);
      assert.ok(Number.isFinite(sk.head.x + sk.head.y + sk.head.z));
    }
  }
});

test('스윙: 컨택 순간 배럴이 조준점 근처를 지난다', () => {
  const Z = BB.CONFIG.ZONE;
  for (const y of [Z.bottom, 0.8, Z.top]) for (const x of [-0.2, 0, 0.25]) {
    const b = BB.Actors.createBatter();
    let d = Infinity;
    b.aim = { x, y, z: 0 };
    b.play('swing', { contact: () => {
      for (let r = 0.45; r <= 0.95; r += 0.02) {
        const q = V.add(b.sk.bat.grip, V.mul(b.sk.bat.dir, r));
        d = Math.min(d, Math.hypot(q.x - x, q.y - y));
      }
    } });
    run(b, 0.3);
    assert.ok(d < 0.1, `조준(${x}, ${y}) 배럴 거리 ${d.toFixed(3)}m`);
  }
});

const D = BB.CONFIG.DIFFICULTY;
const release = { x: -0.4, y: 2.3, z: 16.6 };

test('투구: 모든 구종이 목표 지점을 정확히 통과하고 궤적은 서로 다르다', () => {
  const mids = Object.keys(BB.PITCH_TYPES).map((type) => {
    const t = new BB.PitchTrajectory({ type, kmh: 140, target: { x: 0.1, y: 0.7 } }, release, 0.5);
    const end = t.at(t.duration), start = t.at(0), m = t.at(t.duration / 2);
    near(end.x, 0.1); near(end.y, 0.7); near(end.z, 0);
    near(start.x, release.x); near(start.y, release.y);
    return `${m.x.toFixed(2)},${m.y.toFixed(2)}`;
  });
  assert.equal(new Set(mids).size, Object.keys(BB.PITCH_TYPES).length);
  assert.ok(BB.PITCH_TYPES.splitter, '스플리터가 있다');
});

test('투수 AI: 난이도가 오르면 구속, 변화구 비율, 볼 비율이 모두 오른다', () => {
  const stat = (k) => {
    const ai = new BB.EnemyAI(BB.M.seeded(11)), N = 4000, types = new Set(), courses = new Set();
    let brk = 0, out = 0, time = 0;
    for (let i = 0; i < N; i++) {
      const p = ai.choosePitch(D[k]);
      types.add(p.type); courses.add(p.course);
      if (!p.type.endsWith('seam')) brk++;
      if (!BB.PitchTrajectory.inZone(p.target)) out++;
      time += new BB.PitchTrajectory(p, release, D[k].timeScale).duration;
      if (p.course !== 'body') assert.ok(p.target.x > -0.6);
    }
    assert.equal(types.size, Object.keys(BB.PITCH_TYPES).length); assert.equal(courses.size, 6);
    return { brk: brk / N, out: out / N, time: time / N };
  };
  const [e, n, h] = ['easy', 'normal', 'hard'].map(stat);
  assert.ok(e.brk < n.brk && n.brk < h.brk);
  assert.ok(e.out < n.out && n.out < h.out);
  assert.ok(e.time > n.time && n.time > h.time);
});

const judge = (dt, ax, ay, d = D.normal, seed = 3) => new BB.BattingManager(BB.Actors.createBatter(), newCam(), BB.M.seeded(seed)).judge(dt, { x: ax, y: ay }, { x: 0, y: 0.8 }, d);

test('타격: 타이밍이나 조준이 허용 범위를 벗어나면 헛스윙이다', () => {
  assert.equal(judge(0, 0, 0.8).grade, 'perfect');
  assert.equal(judge(0.095, 0, 0.8).contact, false);
  assert.equal(judge(-0.095, 0, 0.8).contact, false);
  assert.equal(judge(0, 0.36, 0.8).contact, false);
});

test('난이도: 타격 허용 범위는 쉬움 > 보통 > 어려움이고, 어려움도 예전(0.055초, 0.18m)보다 조금 넓다', () => {
  const { easy, normal, hard } = BB.CONFIG.DIFFICULTY;
  assert.ok(easy.window > normal.window && normal.window > hard.window);
  assert.ok(easy.aimR > normal.aimR && normal.aimR > hard.aimR);
  assert.ok(hard.window > 0.055 && hard.window < 0.065 && hard.aimR > 0.18 && hard.aimR < 0.21);
  assert.ok(normal.window > 0.07 && normal.aimR > 0.23 && easy.window > 0.09 && easy.aimR > 0.3);
});

test('타격: 빠르면 좌측, 늦으면 우측, 공 아래를 치면 높이 뜬다', () => {
  assert.ok(judge(-0.04, 0, 0.8).hit.spray < -15);
  assert.ok(judge(0.04, 0, 0.8).hit.spray > 15);
  assert.ok(judge(0, 0, 0.7).hit.launch > judge(0, 0, 0.9).hit.launch + 20);
  assert.ok(judge(0, 0, 0.8).hit.speed > judge(0.045, 0, 0.8).hit.speed + 5);
});

test('타구: 물리 결과가 호출 주기와 무관하다', () => {
  const sim = (dt) => {
    const b = new BB.BattedBall({ x: 0, y: 0.8, z: 0 }, { speed: 40, launch: 25, spray: 12 });
    for (let i = 0; i < Math.round(6 / dt); i++) b.update(dt);
    return b;
  };
  const a = sim(1 / 30), b = sim(1 / 120);
  near(a.landing.x, b.landing.x, 1e-6); near(a.landing.z, b.landing.z, 1e-6);
});

test('타구: 홈런, 담장 직격, 파울을 구분한다', () => {
  const p = (speed, launch, spray) => BB.BattedBall.predict({ x: 0, y: 0.8, z: 0 }, { speed, launch, spray });
  assert.equal(p(50, 30, 0).homeRun, true);
  assert.equal(p(30, 30, 0).homeRun, false);
  assert.equal(p(50, 30, 60).homeRun, false);
  assert.equal(p(35, 20, 60).fair, false);
  assert.equal(p(35, 20, 30).fair, true);
});

// ───────── 순서 3: 규칙 ─────────
const rulesWith = (o = {}) => Object.assign(new BB.BaseballRules(), o);

test('규칙: 스트라이크 3개는 삼진, 볼 4개는 볼넷이고 카운트가 초기화된다', () => {
  const r = rulesWith();
  assert.equal(r.pitch('called').event, 'strike');
  assert.equal(r.pitch('swinging').event, 'strike');
  assert.equal(r.pitch('called').event, 'strikeout');
  assert.deepEqual([r.outs, r.strikes, r.balls], [1, 0, 0]);
  for (let i = 0; i < 3; i++) assert.equal(r.pitch('ball').event, 'ball');
  assert.equal(r.pitch('ball').event, 'walk');
  assert.deepEqual([r.bases, r.balls, r.outs], [[true, false, false], 0, 1]);
});

test('규칙: 파울은 2스트라이크까지만 스트라이크를 늘린다', () => {
  const r = rulesWith();
  for (let i = 0; i < 6; i++) r.pitch('foul');
  assert.deepEqual([r.strikes, r.outs], [2, 0]);
});

test('규칙: 볼넷은 밀려나는 주자만 진루시킨다', () => {
  const walk = (bases) => { const r = rulesWith({ bases, balls: 3 }); const { runs } = r.pitch('ball'); return [r.bases, runs]; };
  assert.deepEqual(walk([false, true, false]), [[true, true, false], 0]);
  assert.deepEqual(walk([false, false, true]), [[true, false, true], 0]);
  assert.deepEqual(walk([true, false, true]), [[true, true, true], 0]);
  assert.deepEqual(walk([true, true, true]), [[true, true, true], 1]);
});

test('규칙: 만루 홈런은 4점이고 루가 비워진다', () => {
  const r = rulesWith({ bases: [true, true, true] });
  assert.equal(r.applyPlay({ hit: 4, moves: [0, 1, 2, 3].map((from) => ({ from, to: 4 })) }), 4);
  assert.deepEqual([r.bases, r.score.home, r.stats.homeRuns], [[false, false, false], 4, 1]);
});

test('규칙: 포스아웃으로 이닝이 끝나면 득점은 무효다', () => {
  const r = rulesWith({ outs: 2, bases: [true, true, true] });
  assert.equal(r.applyPlay({ moves: [{ from: 3, to: 4 }, { from: 2, to: 3 }, { from: 1, to: 2, out: true }, { from: 0, to: 1 }] }), 0);
  assert.equal(r.inningOver, true);
  assert.throws(() => r.pitch('ball'));
});

test('규칙: 끝내기, 말 공격 생략, 연장, 무승부', () => {
  const walkOff = rulesWith({ inning: 3, score: { away: 1, home: 1 }, bases: [false, true, true] });
  assert.equal(walkOff.applyPlay({ hit: 1, moves: [{ from: 3, to: 4 }, { from: 2, to: 4 }, { from: 0, to: 1 }] }), 1);
  assert.equal(walkOff.over, true);
  const skip = rulesWith({ inning: 3, score: { away: 0, home: 2 } });
  skip.playTop(1);
  assert.equal(skip.over, true); assert.equal(skip.result, 'win');
  const tie = rulesWith({ inning: 3, outs: 3 });
  assert.equal(tie.endBottom(), false); assert.equal(tie.inning, 4);
  Object.assign(tie, { inning: 5, outs: 3 });
  assert.equal(tie.endBottom(), true); assert.equal(tie.result, 'draw');
});

const crew = [...BB.Actors.createFielders().map((a) => a.field), BB.PITCHER_FIELD];
const field = (speed, launch, spray, bases = [false, false, false], outs = 0) =>
  BB.Fielding.plan({ x: 0, y: 0.8, z: 0.2 }, { speed, launch, spray }, crew, bases, outs);

test('수비: 타구 성질에 따라 홈런, 뜬공, 땅볼, 안타, 파울이 나온다', () => {
  assert.equal(field(50, 30, 0).type, 'homer');
  assert.equal(field(34, 40, 0).type, 'fly');
  assert.equal(field(28, -8, -14).type, 'groundOut');
  assert.equal(field(30, 14, 0).type, 'hit');
  assert.equal(field(35, 15, 65).type, 'foul');
});

test('수비: 1루 주자가 있으면 병살, 2사면 포스아웃 하나로 끝난다', () => {
  assert.equal(field(40, -4, -14, [true, false, false], 0).type, 'doublePlay');
  const two = field(40, -4, -14, [true, false, false], 2);
  assert.equal(two.type, 'forceOut');
  assert.equal(two.moves.filter((m) => m.out).length, 1);
});

test('수비: 깊은 외야 플라이는 2사 전에만 희생플라이가 된다', () => {
  const deep = (outs) => field(40, 42, 0, [false, false, true], outs);
  assert.equal(deep(0).sacrifice, true);
  assert.notEqual(deep(2).sacrifice, true);
});

test('수비+규칙: 무작위 타구 6000개에서 주자 중복·추월·소실이 없다', () => {
  const rnd = BB.M.seeded(99), seen = new Set();
  for (let i = 0; i < 6000; i++) {
    const bases = [rnd() < 0.5, rnd() < 0.4, rnd() < 0.3], outs = Math.floor(rnd() * 3);
    const p = field(16 + rnd() * 36, -25 + rnd() * 85, -75 + rnd() * 150, bases, outs);
    seen.add(p.type + (p.hit || ''));
    if (p.type === 'foul') continue;
    const before = bases.filter(Boolean).length + 1, r = rulesWith({ bases, outs });
    const runs = r.applyPlay(p), out = p.moves.filter((m) => m.out).length;
    const home = p.moves.filter((m) => !m.out && m.to === 4).length;
    assert.equal(r.bases.filter(Boolean).length + out + home, before);
    assert.ok(runs === home || (r.inningOver && runs === 0));
    assert.ok(r.outs <= 3);
    const order = [...p.moves].filter((m) => !m.out).sort((a, b) => b.from - a.from);
    for (let k = 1; k < order.length; k++) assert.ok(order[k].to < order[k - 1].to || order[k - 1].to === 4);
  }
  for (const t of ['homer4', 'fly', 'groundOut', 'doublePlay', 'forceOut', 'hit1', 'hit2', 'hit3']) assert.ok(seen.has(t), `${t} 미발생`);
});

// ───────── 순서 4: 사구 ─────────
const call = (o, r = rulesWith()) => r.hitByPitch({ swung: false, inZone: false, attempted: false, avoidable: false, ...o });

test('사구: 피할 수 없었거나 피하려 했다면 1루로 나간다', () => {
  for (const o of [{}, { attempted: true, avoidable: true }]) {
    const r = rulesWith({ balls: 2, strikes: 1 }), c = call(o, r);
    assert.deepEqual([c.event, c.awarded, r.bases[0], r.balls, r.strikes], ['hitByPitch', true, true, 0, 0]);
  }
  assert.equal(call({}, rulesWith({ bases: [true, true, true] })).runs, 1);
});

test('사구 예외: 스윙, 존 안, 회피하지 않음은 출루가 아니라 볼/스트라이크다', () => {
  assert.deepEqual([call({ swung: true }).event, call({ swung: true }).awarded], ['strike', false]);
  assert.equal(call({ swung: true }, rulesWith({ strikes: 2 })).event, 'strikeout');
  assert.equal(call({ inZone: true }).event, 'strike');
  assert.equal(call({ avoidable: true }).event, 'ball');
  assert.equal(call({ avoidable: true }, rulesWith({ balls: 3 })).event, 'walk');
});

/** 투구 하나를 실제 타자 골격에 던져 충돌을 확인한다. */
const throwAt = (pitch, diff, { dodgeAt = null, warm = 0 } = {}) => {
  const b = BB.Actors.createBatter(), path = new BB.PitchTrajectory(pitch, release, diff.timeScale);
  run(b, warm);
  let prev = path.at(0), dodged = false;
  for (let t = STEP; prev.z > BB.CONFIG.BALL.endZ; t += STEP) {
    if (dodgeAt !== null && !dodged && t >= path.duration - dodgeAt) { b.play('dodge'); dodged = true; }
    b.update(STEP);
    const p = path.at(t), hit = BB.HitBox.test(prev, p, b.sk);
    if (hit) return hit.part;
    prev = p;
  }
  return null;
};

test('충돌: 정상 투구는 맞지 않고, 고의 투구는 가만히 있으면 반드시 맞는다', () => {
  for (const k of Object.keys(D)) {
    const ai = new BB.EnemyAI(BB.M.seeded(5));
    for (let i = 0; i < 400; i++) {
      const p = ai.choosePitch({ ...D[k], bean: 0, wild: 0 });
      assert.equal(throwAt(p, D[k], { warm: (i % 9) * 0.21 }), null, JSON.stringify(p));
    }
    for (let i = 0; i < 60; i++) {
      const p = ai.choosePitch({ ...D[k], bean: 1 });
      assert.equal(p.intent, 'bean');
      assert.ok(p.kmh > 133, '고의 투구는 피하기 어려운 빠른 공이다');
      const part = throwAt(p, D[k], { warm: (i % 9) * 0.21 });
      assert.ok(part && part !== '머리', `${part} ${JSON.stringify(p.target)}`);
    }
  }
});

test('회피: 제때 피하면 고의 투구도 맞지 않고, 늦으면 맞는다', () => {
  for (const k of Object.keys(D)) {
    const ai = new BB.EnemyAI(BB.M.seeded(8));
    for (let i = 0; i < 60; i++) {
      const p = ai.choosePitch({ ...D[k], bean: 1 });
      assert.equal(throwAt(p, D[k], { dodgeAt: 0.22 }), null, JSON.stringify(p.target));
      assert.ok(throwAt(p, D[k], { dodgeAt: 0.02 }));
    }
  }
});

test('투수 AI: 고의 비율은 난이도와 긴장도에 따라 오르고 제구 실수와 구분된다', () => {
  const rate = (k, tension) => { const ai = new BB.EnemyAI(); ai.tension = tension; return ai.beanRate(D[k], {}); };
  assert.ok(rate('easy', 0) < rate('normal', 0) && rate('normal', 0) < rate('hard', 0));
  assert.ok(rate('normal', 1) > rate('normal', 0) * 3);
  const ai = new BB.EnemyAI(BB.M.seeded(2)), n = { bean: 0, wild: 0 };
  for (let i = 0; i < 8000; i++) { const p = ai.choosePitch(D.normal); if (p.course === 'body') n[p.intent === 'bean' ? 'bean' : 'wild']++; }
  assert.ok(n.bean > 150 && n.wild > 80, JSON.stringify(n));
});

// ───────── 순서 5: 격투 ─────────
const newFight = (k = 'normal', seed = 4) => {
  const ai = new BB.EnemyAI(BB.M.seeded(seed)), f = new BB.FightManager(ai, BB.Actors.createFighters());
  f.start(D[k]);
  run(f, BB.Fight.TIMING.intro + 0.05);
  assert.equal(f.phase, 'fight');
  return f;
};
const spin = (f, sec) => { const out = []; for (let i = 0; i < Math.round(sec / STEP); i++) out.push(...f.update(STEP)); return out; };
const calm = (f) => { f.think = 99; f.ai.willEvade = () => false; return f; };

test('격투: 부위별 피해와 쿨타임이 다르고 상대가 넉백된다', () => {
  const loss = (r) => {
    const f = calm(newFight()); spin(f, 0.6);
    const x = f.enemy.x;
    assert.equal(f.attack(r), true);
    assert.equal(f.attack(r), false, '쿨타임 중 연타 불가');
    spin(f, 0.25);
    assert.ok(f.enemy.x > x + 0.05);
    return 100 - f.enemy.hp;
  };
  const [h, c, b] = ['head', 'chest', 'belly'].map(loss);
  assert.ok(h > b && b >= c && c > 0);
});

test('격투: 부위 밖을 클릭하거나 상대가 자리를 벗어나면 빗나간다', () => {
  const f = calm(newFight());
  f.attack(null);
  assert.ok(spin(f, 0.3).some((e) => e.type === 'whiff'));
  spin(f, 1);
  f.probe = () => false;
  f.attack('head');
  assert.ok(spin(f, 0.3).some((e) => e.type === 'whiff'));
  assert.equal(f.enemy.hp, 100);
});

test('격투: 제때 피하면 피해가 없고 빈틈에 카운터가 들어간다', () => {
  const attack = (f) => { f.think = 0; let n = 0; while (!f.enemy.act && n++ < 600) f.update(STEP); f.think = 99; return f.enemy.act.wind + 0.14; };
  const hit = calm(newFight()); spin(hit, attack(hit) + 0.05);
  assert.ok(hit.player.hp < 100);
  const f = calm(newFight()), w = attack(f);
  spin(f, w - 0.15); assert.equal(f.dodge(), true); assert.equal(f.dodge(), false);
  assert.ok(spin(f, 0.2).some((e) => e.type === 'dodged'));
  assert.equal(f.player.hp, 100);
  spin(f, 0.25); assert.equal(f.attack('chest'), true);
  assert.ok(spin(f, 0.2).some((e) => e.type === 'hit' && e.counter));
});

test('격투: 체력이 0이 되면 쓰러지고 승자가 정해지며 이후 입력은 무시된다', () => {
  const f = calm(newFight());
  f.enemy.hp = 1; f.attack('belly');
  const ev = spin(f, 0.2);
  assert.ok(ev.some((e) => e.ko));
  assert.equal(f.phase, 'ko'); assert.equal(f.winner, f.player); assert.equal(f.enemy.actor.clipName, 'knockout');
  assert.equal(f.attack('head'), false); assert.equal(f.dodge(), false);
  assert.equal(spin(f, 4).filter((e) => e.type === 'done').length, 1);
});

test('격투 AI: 같은 부위만 노리면 회피율이 크게 오르고, 섞으면 낮게 유지된다', () => {
  for (const k of Object.keys(D)) {
    const ai = new BB.EnemyAI(); ai.startFight();
    const base = ai.evadeChance('head', D[k]);
    for (let i = 0; i < 6; i++) ai.notePlayerAttack('head');
    const spam = ai.evadeChance('head', D[k]);
    assert.ok(spam > base + 0.4, `${k} ${base} ${spam}`);
    assert.ok(ai.evadeChance('belly', D[k]) < base + 0.05);
    ai.startFight();
    for (let i = 0; i < 6; i++) ai.notePlayerAttack(['head', 'chest', 'belly'][i % 3]);
    assert.ok(ai.evadeChance('head', D[k]) < spam / 2);
  }
});

test('격투 AI: 난이도가 오르면 빨라지고, 성급한 회피에는 엇박자로 대응한다', () => {
  assert.ok(D.easy.fight.windup > D.normal.fight.windup && D.normal.fight.windup > D.hard.fight.windup);
  const feints = (early) => {
    const ai = new BB.EnemyAI(BB.M.seeded(6)); ai.startFight();
    for (let i = 0; i < 6; i++) ai.notePlayerDodge(early);
    let n = 0; for (let i = 0; i < 500; i++) if (ai.decideFight(D.hard, { enemyHp: 80, playerHp: 80 }).feint) n++;
    return n;
  };
  assert.equal(feints(0.1), 0);
  assert.ok(feints(0.5) > 200);
});

test('격투: 화면에 보이는 부위와 판정 부위가 일치한다', () => {
  const cam = newCam(), { enemy } = BB.Actors.createFighters();
  for (const r of ['head', 'chest', 'belly']) {
    assert.equal(BB.Fight.regionAt(cam, enemy.sk, cam.project(BB.Fight.regionCenter(enemy.sk, r))), r);
  }
  assert.equal(BB.Fight.regionAt(cam, enemy.sk, { x: 40, y: 40 }), null);
});

// ───────── 순서 6: 사운드와 자세 ─────────
test('타자 대기 동작: 몸이 움직여도 팔·손·배트의 상대 위치는 고정된다', () => {
  const b = BB.Actors.createBatter(), rel = () => ['hand', 'elbow'].flatMap((j) => [b.sk.armL[j], b.sk.armR[j]].map((p) => V.sub(p, b.sk.chest)));
  const first = rel(), dir = { ...b.sk.bat.dir };
  let sway = 0;
  for (let i = 0; i < 1200; i++) {
    b.update(STEP);
    rel().forEach((p, k) => assert.ok(V.len(V.sub(p, first[k])) < 1e-6));
    assert.ok(V.len(V.sub(b.sk.bat.dir, dir)) < 1e-9);
    sway = Math.max(sway, Math.abs(b.pose.hipX - BB.CLIPS.batIdle.keys[0].pose.hipX));
  }
  assert.ok(sway > 0.01, '몸은 계속 움직인다');
});

test('사운드: 오디오를 쓸 수 없어도 예외 없이 무음으로 진행한다', () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const a = new BB.AudioManager(() => { throw new Error('no audio'); });
    a.unlock(); a.setCrowd(1);
    for (const n of BB.AudioManager.NAMES) a.play(n);
    assert.equal(a.ctx, null);
    assert.equal(a.toggleMute(), true); assert.equal(a.toggleMute(), false);
  } finally { console.warn = warn; }
});

test('사운드: 코드에서 부르는 효과음이 모두 존재한다', () => {
  const fs = require('node:fs'), path = require('node:path');
  const src = ['managers/GameManager.js', 'main.js'].map((f) => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8')).join('\n');
  const used = [...src.matchAll(/audio\.play\(([^;]*?)\)/g)].flatMap((m) => [...m[1].matchAll(/'([a-zA-Z]+)'/g)].map((x) => x[1]));
  assert.ok(used.length > 20);
  for (const n of new Set(used)) assert.ok(BB.AudioManager.NAMES.includes(n), n);
});

// ───────── 실책, 인필드 플라이, 기록 ─────────
const withError = (speed, launch, spray, bases = [false, false, false], outs = 0, always = true) =>
  BB.Fielding.plan({ x: 0, y: 0.8, z: 0.2 }, { speed, launch, spray }, crew, bases, outs, { errorRate: 1, rnd: () => (always ? 0 : 0.9999) });

test('실책: 아웃이 될 공을 놓치면 안타가 아닌 실책 출루가 되고, 원래 안타는 바뀌지 않는다', () => {
  assert.equal(field(28, -8, -14).type, 'groundOut');
  const e = withError(28, -8, -14);
  assert.deepEqual([e.type, e.hit], ['error', 0]);
  assert.ok(e.fumble.t < e.t);
  const r = rulesWith(); r.applyPlay(e);
  assert.deepEqual([r.bases[0] || r.bases[1], r.outs, r.stats.hits, r.stats.errors], [true, 0, 0, 1]);
  assert.equal(withError(34, 40, 0).type, 'error');
  assert.equal(withError(30, 14, 0).type, 'hit');
  assert.equal(withError(50, 30, 0).type, 'homer');
});

test('인필드 플라이: 2사 전 1·2루의 내야 뜬공은 놓쳐도 타자 아웃, 주자는 그대로다', () => {
  const pop = (bases, outs) => withError(24, 66, 8, bases, outs);
  const p = pop([true, true, false], 1);
  assert.equal(p.infieldFly, true);
  const r = rulesWith({ bases: [true, true, false], outs: 1 }); r.applyPlay(p);
  assert.deepEqual([r.outs, r.bases], [2, [true, true, false]]);
  assert.equal(pop([true, true, true], 0).infieldFly, true);
  for (const [b, o] of [[[true, false, false], 0], [[true, true, false], 2]]) assert.ok(!pop(b, o).infieldFly);
});

test('실책+규칙: 무작위 타구 6000개에서 주자 중복·추월·소실이 없다', () => {
  const rnd = BB.M.seeded(123); let errors = 0;
  for (let i = 0; i < 6000; i++) {
    const bases = [rnd() < 0.5, rnd() < 0.4, rnd() < 0.3], outs = Math.floor(rnd() * 3);
    const p = BB.Fielding.plan({ x: 0, y: 0.8, z: 0.2 }, { speed: 16 + rnd() * 36, launch: -25 + rnd() * 85, spray: -75 + rnd() * 150 }, crew, bases, outs, { errorRate: 0.6, rnd });
    if (p.type === 'error') errors++;
    if (p.type === 'foul') continue;
    const r = rulesWith({ bases, outs }); r.applyPlay(p);
    const gone = p.moves.filter((m) => m.out || m.to === 4).length;
    assert.equal(r.bases.filter(Boolean).length + gone, bases.filter(Boolean).length + 1);
  }
  assert.ok(errors > 300, String(errors));
});

test('기록: 요약과 조언이 실제 입력과 맞고, 손상된 저장값은 무시한다', () => {
  const mem = { v: {}, getItem(k) { return this.v[k] ?? null; }, setItem(k, x) { this.v[k] = x; } };
  const s = new BB.StatsManager(mem);
  for (let i = 0; i < 20; i++) s.addPitch({ diff: 'normal', type: 'curve', inZone: true, swung: true, contact: i < 19, judge: { dt: 0.03, dx: 0, dy: -0.06 } });
  for (let i = 0; i < 4; i++) s.addPitch({ diff: 'normal', type: 'slider', inZone: false, swung: i < 3 });
  const q = s.summary('normal');
  assert.deepEqual([q.pitches, q.swings, q.timed.length, Math.round(q.ms), Math.round(q.dy)], [24, 23, 20, 30, -6]);
  assert.equal(q.chase, 0.75);
  const text = s.advice(q).join(' ');
  for (const w of ['어려움에 도전', '늦습니다', '아래를', '75%']) assert.ok(text.includes(w), w);
  assert.equal(new BB.StatsManager(mem).pitches.length, 24);
  assert.match(s.advice(s.summary('easy'))[0], /15번이 더/);
  for (const bad of ['{', '{"pitches":[{"type":"x"},null]}', '[]']) { mem.v['baseball-brawl:log:v1'] = bad; assert.equal(new BB.StatsManager(mem).pitches.length, 0); }
  for (let i = 0; i < 400; i++) s.addPitch({ diff: 'easy', type: 'curve', inZone: true, swung: false });
  assert.equal(s.pitches.length, 300);
});

// ───────── 번트와 말싸움 ─────────
test('번트 규칙: 2스트라이크 이후 번트 파울은 삼진이다', () => {
  const r = rulesWith();
  assert.equal(r.pitch('buntFoul').event, 'foul'); assert.equal(r.pitch('buntFoul').event, 'foul');
  assert.equal(r.strikes, 2);
  assert.equal(r.pitch('buntFoul').event, 'strikeout');
  assert.deepEqual([r.outs, r.strikes], [1, 0]);
});

test('번트 판정: 멀면 실패하고, 공 아래에 대면 뜨고, 대체로 약한 땅볼이다', () => {
  const bm = new BB.BattingManager(BB.Actors.createBatter(), newCam(), BB.M.seeded(5)), at = (x, y) => bm.judgeBunt({ x, y }, { x: 0, y: 0.8 }, D.normal);
  assert.equal(at(0.4, 0.8).contact, false);
  assert.ok(at(0, 0.8).hit.launch < 5 && at(0, 0.8).hit.speed < 14);
  assert.ok(at(0, 0.66).hit.launch > at(0, 0.8).hit.launch + 15);
});

test('번트 자세: 배트가 조준점에 있고, 스윙이나 회피를 하면 풀린다', () => {
  for (const [x, y] of [[-0.2, 0.55], [0, 0.8], [0.15, 1.1]]) {
    const b = BB.Actors.createBatter(), bm = new BB.BattingManager(b, newCam());
    bm.aim = { x, y, z: 0 }; bm.setBunt(true); run(b, 0.4);
    let d = Infinity;
    for (let r = 0.2; r <= 0.95; r += 0.02) { const q = V.add(b.sk.bat.grip, V.mul(b.sk.bat.dir, r)); d = Math.min(d, Math.hypot(q.x - x, q.y - y)); }
    assert.ok(d < 0.12, `(${x}, ${y}) ${d.toFixed(3)}m`);
    assert.equal(bm.dodge(), true); assert.equal(bm.bunting, false);
    bm.setBunt(true); assert.equal(bm.bunting, false, '피한 뒤에는 번트를 댈 수 없다');
  }
});

test('번트 수비: 주자가 진루하고, 무작위 4000개에서 주자가 겹치지 않는다', () => {
  const bunt = (bases, outs, hit = { speed: 8, launch: -12, spray: 5 }) => BB.Fielding.plan({ x: 0, y: 0.8, z: 0 }, hit, crew, bases, outs, { bunt: true });
  const sac = bunt([false, true, false], 0);
  if (sac.type === 'groundOut') assert.ok(sac.moves.some((m) => m.from === 2 && m.to === 3));
  const rnd = BB.M.seeded(31); let moved = 0;
  for (let i = 0; i < 4000; i++) {
    const bases = [rnd() < 0.5, rnd() < 0.5, rnd() < 0.4], outs = Math.floor(rnd() * 3);
    const p = bunt(bases, outs, { speed: 6 + rnd() * 9, launch: -45 + rnd() * 100, spray: -43 + rnd() * 86 });
    if (p.type === 'foul') continue;
    const r = rulesWith({ bases, outs }); r.applyPlay(p);
    assert.equal(r.bases.filter(Boolean).length + p.moves.filter((m) => m.out || m.to === 4).length, bases.filter(Boolean).length + 1);
    if (p.moves.some((m) => m.from && m.to > m.from)) moved++;
  }
  assert.ok(moved > 500);
});

test('말싸움: 대사가 순서대로 나오고 끝나면 격투로 넘어가며, 건너뛰어도 한 번만 시작된다', () => {
  for (const talk of BB.BRAWL_TALKS) {
    const make = () => { const f = new BB.FightManager(new BB.EnemyAI(BB.M.seeded(4)), BB.Actors.createFighters()); f.start(D.normal, talk); return f; };
    const f = make();
    assert.equal(f.phase, 'talk'); assert.equal(f.attack('head'), false); assert.equal(f.dodge(), false);
    const said = [];
    for (const l of talk) {
      spin(f, 0.2); assert.ok(f.typed > 0 && f.typed < l.text.length);
      f.advanceTalk(); assert.equal(f.typed, l.text.length); // 한 번 누르면 끝까지 표시
      said.push(f.current.text); spin(f, 1); f.advanceTalk();
    }
    assert.deepEqual(said, talk.map((l) => l.text));
    assert.equal(f.phase, 'intro');
    assert.equal(spin(f, 3).filter((e) => e.type === 'begin').length, 1);
    const g = make(); g.skipTalk(); g.skipTalk(); g.advanceTalk();
    const ev = spin(g, 3);
    assert.deepEqual(['ready', 'begin'].map((t) => ev.filter((e) => e.type === t).length), [1, 1]);
  }
  const none = new BB.FightManager(new BB.EnemyAI(), BB.Actors.createFighters()); none.start(D.normal, []);
  assert.equal(none.phase, 'intro');
});

test('배포: 모든 CSS·JS 주소에 현재 버전이 붙어 있고 파일이 존재한다', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
  const { version } = require('../package.json'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const links = [...html.matchAll(/(?:href|src)="((?:css|js)\/[^"]+)"/g)].map((m) => m[1].split('?v='));
  assert.ok(links.length > 20);
  for (const [file, v] of links) { assert.equal(v, version, file); assert.ok(fs.existsSync(path.join(root, file)), file); }
});

test('터치: 누른 자리가 조준점이 되고 바로 스윙 입력이 들어간다(세로로 든 화면 포함)', () => {
  const saved = [globalThis.document, globalThis.window];
  globalThis.document = new EventTarget(); globalThis.window = new EventTarget();
  require('../js/managers/InputManager.js');
  try {
    const canvas = new EventTarget();
    const input = new BB.InputManager(canvas, { W: 1280, H: 720 });
    const fire = (type, x, y, id = 1, button = false) => {
      const e = Object.assign(new Event(type), { pointerType: 'touch', pointerId: id, clientX: x, clientY: y });
      Object.defineProperty(e, 'target', { value: { closest: () => button } });
      document.dispatchEvent(e);
    };
    const box = (left, top, width, height) => { canvas.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height }); };
    box(100, 0, 640, 360);
    fire('pointerdown', 420, 90);
    assert.deepEqual([input.pointer.x, input.pointer.y], [640, 180]);
    assert.deepEqual(input.drain().map((e) => [e.type, e.tap, e.x, e.y]), [['primary', true, 640, 180]]);
    fire('pointermove', 740, 360);
    assert.deepEqual([input.pointer.x, input.pointer.y], [1280, 720]);
    assert.equal(input.drain().length, 0); // 누른 채 움직이면 조준만 바뀐다
    fire('pointerdown', 420, 180, 2); // 첫 손가락이 화면에 남아 있어도 두 번째 터치가 먹는다
    assert.equal(input.drain().length, 1);
    fire('pointerdown', 10, 10, 3, true); // 버튼을 누른 손가락은 스윙이 아니다
    assert.equal(input.drain().length, 0);
    fire('pointerdown', 0, 180, 4); // 구장 밖 여백
    assert.equal(input.pointer.x, 0);
    input.rotated = true; box(0, 0, 360, 640);
    fire('pointerdown', 270, 160, 5);
    assert.deepEqual([input.pointer.x, input.pointer.y], [320, 180]);
    input.dispose();
  } finally { [globalThis.document, globalThis.window] = saved; }
});

test('말싸움 유형: 네 가지가 무작위로 고르게 나오고 같은 유형이 연달아 나오지 않는다', () => {
  assert.deepEqual(BB.BRAWL_TALKS.map((t) => t.map((l) => l.who[0]).join('')), ['peeep', 'pep', 'pep', 'ppeee']);
  const rnd = BB.M.seeded(9), count = new Map();
  let last = null;
  for (let i = 0; i < 4000; i++) {
    const t = BB.FightManager.pickTalk(BB.BRAWL_TALKS, last, rnd);
    assert.notEqual(t, last);
    count.set(t, (count.get(t) || 0) + 1); last = t;
  }
  assert.equal(count.size, 4);
  for (const n of count.values()) assert.ok(n > 850 && n < 1150, String(n));
  assert.deepEqual(BB.FightManager.pickTalk([]), []);
});

// ───────── 포수·심판·항의 ─────────
test('포수: 홈 송구는 투수가 아니라 포수가 받는다', () => {
  const fm = new BB.FieldingManager(BB.Actors.createFielders(), BB.Actors.createPitcher(), BB.Actors.createCatcher());
  let homeThrows = 0;
  const rnd = BB.M.seeded(11);
  for (let i = 0; i < 400; i++) {
    fm.reset([false, true, true]);
    const p = fm.start({ x: 0, y: 0.8, z: 0 }, { speed: 25 + rnd() * 25, launch: rnd() * 45, spray: (rnd() * 2 - 1) * 40 }, [false, true, true], 0);
    for (const th of p.throws.filter((t) => t.to === 4)) { homeThrows++; assert.equal(th.receiver.field.pos, '포수'); }
    assert.equal(fm.crew.at(-1).job?.to?.z === 1.6, false); // 투수가 홈으로 뛰지 않는다
  }
  assert.ok(homeThrows > 20, String(homeThrows));
});

test('표시 구속: 어려움을 기준으로 실제로 날아오는 빠르기에 비례한다', () => {
  const D2 = BB.CONFIG.DIFFICULTY, ref = BB.CONFIG.SPEED_REF;
  assert.equal(ref, D2.hard.timeScale);
  const shown = (d) => Math.round((150 * D2[d].timeScale) / ref);
  assert.deepEqual([shown('easy'), shown('normal'), shown('hard')], [98, 122, 150]);
});

// ───────── 투수로 수비하는 초 공격 ─────────
test('초 수비: 실점은 원정팀 점수에, 기록은 투수 기록에 쌓이고 3아웃이면 말 공격으로 넘어간다', () => {
  const r = new BB.BaseballRules();
  r.startTop();
  assert.equal(r.top, true);
  for (let i = 0; i < 4; i++) r.pitch('ball');                        // 볼넷 허용
  assert.deepEqual([r.bases, r.pitchStats.walks, r.stats.walks], [[true, false, false], 1, 0]);
  assert.equal(r.applyPlay({ moves: [{ from: 1, to: 4 }, { from: 0, to: 4 }], hit: 4 }), 2); // 2점 홈런 허용
  assert.deepEqual([r.score.away, r.score.home, r.pitchStats.homeRuns, r.stats.homeRuns, r.over], [2, 0, 1, 0, false]);
  for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) r.pitch('swinging');
  assert.deepEqual([r.outs, r.pitchStats.strikeouts, r.stats.strikeouts], [3, 3, 0]);
  assert.throws(() => r.endBottom());
  assert.equal(r.endTop(), false);
  assert.deepEqual([r.top, r.outs, r.bases, r.inning], [false, 0, [false, false, false], 1]);
});

test('초 수비: 마지막 이닝 초가 끝났을 때 홈팀이 앞서면 말 공격 없이 끝나고, 초에는 끝내기가 없다', () => {
  const r = new BB.BaseballRules();
  r.inning = 3; r.score = { away: 1, home: 3 };
  r.startTop();
  r.bases = [true, true, true];
  assert.equal(r.applyPlay({ moves: [{ from: 3, to: 4 }, { from: 2, to: 4 }, { from: 1, to: 3 }, { from: 0, to: 1 }], hit: 1 }), 2);
  assert.deepEqual([r.score.away, r.over], [3, false]);
  r.outs = 3;
  assert.equal(r.endTop(), false); // 동점이면 말 공격을 한다
  const w = new BB.BaseballRules();
  w.inning = 3; w.score = { away: 0, home: 2 }; w.startTop(); w.outs = 3;
  assert.equal(w.endTop(), true);
});

test('상대 타자 AI: 존 안 공에 더 자주 휘두르고, 어려울수록 잘 맞히며, 몸쪽 공은 피하려 한다', () => {
  const judge = new BB.BattingManager(null, null, BB.M.seeded(5));
  const run = (dk, to, type = 'fourseam', n = 3000) => {
    const ai = new BB.EnemyAI(BB.M.seeded(3)), d = BB.CONFIG.DIFFICULTY[dk];
    let sw = 0, hit = 0, dodge = 0;
    for (let i = 0; i < n; i++) {
      const p = ai.planSwing({ type, course: to.x < -0.62 ? 'body' : 'zone' }, { ...to, z: 0 }, d);
      if (p.dodge) dodge++;
      if (!p.swing) continue;
      sw++;
      if (judge.judge(p.dt, p.aim, { ...to, z: 0 }, BB.CONFIG.DIFFICULTY.normal).contact) hit++;
    }
    return { sw: sw / n, hit: hit / Math.max(1, sw), dodge: dodge / n };
  };
  const mid = { x: 0, y: 0.8 }, out = { x: 0.6, y: 0.4 }, body = { x: -1.05, y: 0.9 };
  for (const dk of ['easy', 'normal', 'hard']) {
    assert.ok(run(dk, mid).sw > run(dk, out).sw + 0.25, dk);
    assert.equal(run(dk, body).sw, 0);
  }
  assert.ok(run('hard', mid).hit > run('easy', mid).hit + 0.1);
  assert.ok(run('hard', body).dodge > run('easy', body).dodge);
  assert.ok(run('normal', mid, 'curve').hit < run('normal', mid).hit); // 변화구는 덜 맞는다
});

test('수비: 만루 번트·땅볼은 홈 송구가 빠르면 홈에서 포스아웃시켜 실점을 막는다(2사면 1루로)', () => {
  const loaded = [true, true, true], withC = [...crew, BB.CATCHER_FIELD]; // 실제 경기처럼 포수도 번트를 처리한다
  const bunt = BB.Fielding.plan({ x: 0, y: 0.8, z: 0.2 }, { speed: 9, launch: -14, spray: 4 }, withC, loaded, 0, { bunt: true });
  assert.ok(['homeOut', 'doublePlay'].includes(bunt.type), bunt.type);
  assert.equal(bunt.throws[0].to, 4);
  assert.ok(bunt.moves.find((m) => m.from === 3).out);
  const r = rulesWith({ bases: loaded, outs: 0 });
  assert.equal(r.applyPlay(bunt), 0); // 실점 없음
  assert.ok(['포수', '투수'].includes(withC[bunt.fielder].pos), withC[bunt.fielder].pos); // 홈 앞 번트는 배터리가 처리한다
  const two = BB.Fielding.plan({ x: 0, y: 0.8, z: 0.2 }, { speed: 9, launch: -14, spray: 4 }, withC, loaded, 2, { bunt: true });
  assert.notEqual(two.type, 'homeOut');
  // 3루 주자만 있을 때 번트: 포수가 빨리 잡으면 주자는 홈으로 뛰지 않는다(무리한 득점 시도 없음)
  const solo = BB.Fielding.plan({ x: 0, y: 0.8, z: 0.2 }, { speed: 9, launch: -14, spray: 4 }, withC, [false, false, true], 0, { bunt: true });
  assert.equal(solo.moves.find((m) => m.from === 3).to, 3);
  const grounder = field(18, -10, 0, loaded, 1);
  assert.ok(['homeOut', 'doublePlay'].includes(grounder.type) && grounder.throws[0].to === 4, grounder.type);
});

test('타격: 어려움도 같은 오차로 맞히면 보통과 같은 타구 질이 나온다(뜬공 아웃 과다 방지)', () => {
  const judge = (k) => new BB.BattingManager({}, {}, () => 0.5).judge(0.03, { x: 0.05, y: 0.76 }, { x: 0, y: 0.8 }, D[k]);
  const n = judge('normal'), h = judge('hard');
  assert.ok(n.contact && h.contact);
  assert.equal(h.grade, n.grade);
  near(h.hit.speed, n.hit.speed); near(h.hit.launch, n.hit.launch); near(h.hit.spray, n.hit.spray);
});

test('타격: 스윙은 클릭 SWING_LEAD초 뒤에 판정되고, 그 순간 누르면 정확한 타이밍이다', () => {
  assert.equal(BB.CLIPS.swing.events.find((e) => e.name === 'contact').t, BB.CONFIG.SWING_LEAD);
  const r = new BB.BattingManager({}, {}, () => 0.5).judge(0, { x: 0, y: 0.8 }, { x: 0, y: 0.8 }, D.hard);
  assert.ok(r.contact && r.grade === 'perfect');
});

test('홈런 연출: 1루·2루·3루를 거쳐 홈으로 돌아오고 사건은 시간순이다', () => {
  const H = BB.HomerTrot, B = BB.CONFIG.FIELD.base;
  const start = H.at(0), end = H.at(H.DURATION);
  near(start.x, 0); near(start.z, 0); near(end.x, 0); near(end.z, 0); assert.ok(end.done);
  const bases = H.EVENTS.filter((e) => e.type === 'base');
  assert.deepEqual(bases.map((e) => e.name), ['1루', '2루', '3루', '홈']);
  const at1 = H.at(bases[0].t); near(at1.x, B, 0.05); near(at1.z, B, 0.05);
  const at2 = H.at(bases[1].t); near(at2.x, 0, 0.05); near(at2.z, 2 * B, 0.05);
  for (let i = 1; i < H.EVENTS.length; i++) assert.ok(H.EVENTS[i].t >= H.EVENTS[i - 1].t);
  assert.ok(H.EVENTS.every((e) => e.t >= 0 && e.t <= H.DURATION));
  // 너무 느리지도 빠르지도 않게: 베이스 사이 1.1~1.9초
  for (let i = 0; i < 4; i++) { const d = bases[i].t - (i ? bases[i - 1].t : H.TIME.start); assert.ok(d > 1.1 && d < 1.9, d); }
  // 사건 구간 나누기: 겹치지 않고 빠짐없이
  const a = H.between(-1, 3).length + H.between(3, H.DURATION).length;
  assert.equal(a, H.EVENTS.length);
  // 시선은 끊기지 않는다(한 스텝 사이 회전이 작다)
  let worst = 0;
  for (let t = 0; t < H.DURATION; t += 1 / 120) {
    let d = Math.abs(H.at(t + 1 / 120).yaw - H.at(t).yaw); if (d > Math.PI) d = 2 * Math.PI - d; worst = Math.max(worst, d);
  }
  assert.ok(worst < 0.05, worst);
});

test('수비: 포수는 두 타석 사이 홈 뒤에 있고, 파울 지역 뜬공은 아무도 잡지 않는다', () => {
  assert.ok(Math.abs(BB.CATCHER_FIELD.home.x) < 0.3 && BB.CATCHER_FIELD.home.z < -1, '포수 위치');
  const withC = [...crew, BB.CATCHER_FIELD];
  let fouls = 0;
  for (let spray = -80; spray <= 80; spray += 4) for (const launch of [40, 55, 70, 80]) for (const speed of [14, 20, 28]) {
    const p = BB.Fielding.plan({ x: 0, y: 0.8, z: 0 }, { speed, launch, spray }, withC, [false, false, false], 0);
    if (p.type === 'fly') assert.ok(BB.BattedBall.isFair(p.point), `파울 지역 포구: spray ${spray} launch ${launch}`);
    if (p.type === 'foul') fouls++;
  }
  assert.ok(fouls > 0);
});

test('원바운드: 땅속을 겨눈 공은 홈 앞에서 튀어 낮게 들어오고, 정상 공은 튀지 않는다', () => {
  const rel = { x: 0.3, y: 1.9, z: 18.3 };
  const dirt = new BB.PitchTrajectory({ type: 'curve', kmh: 120, target: { x: 0, y: -0.35 } }, rel, 0.64);
  assert.ok(dirt.bounce);
  assert.ok(dirt.bouncePoint.z > 0.5 && dirt.bouncePoint.z < 4, dirt.bouncePoint.z);
  const plate = dirt.at(dirt.duration);
  assert.ok(plate.y > 0.05 && plate.y < BB.CONFIG.ZONE.bottom, plate.y);
  assert.ok(!BB.PitchTrajectory.inZone(plate), '원바운드는 볼');
  for (let t = 0; t <= dirt.duration; t += dirt.duration / 200) assert.ok(dirt.at(t).y >= BB.CONFIG.BALL.judgeR - 1e-9);
  const normal = new BB.PitchTrajectory({ type: 'curve', kmh: 120, target: { x: 0, y: 0.5 } }, rel, 0.64);
  assert.ok(!normal.bounce);
});

test('낫아웃: 포수가 공을 주워 1루에 던져 타자를 잡고, 공이 멀리 빠지면 타자가 산다', () => {
  const crew = [...BB.Actors.createFielders().map((a) => a.field), BB.PITCHER_FIELD, BB.CATCHER_FIELD], ci = crew.length - 1;
  const origin = { x: 0.15, y: 0.12, z: -1.0 };
  for (const spray of [110, 180, 250]) {
    const near = BB.Fielding.notOut(origin, { speed: 4, launch: 6, spray }, crew, ci, [false, false, false], 0);
    assert.equal(near.type, 'groundOut'); assert.ok(near.notOut); assert.equal(near.fielder, ci);
    assert.equal(near.throws.at(-1).to, 1);
    assert.ok(near.moves.find((m) => m.from === 0).out);
  }
  const far = BB.Fielding.notOut(origin, { speed: 12.5, launch: 6, spray: 180 }, crew, ci, [false, false, false], 0);
  assert.equal(far.type, 'notOutSafe'); assert.equal(far.hit, 0);
  const rules = new BB.BaseballRules(); rules.strikes = 2;
  rules.applyPlay(far);
  assert.deepEqual(rules.bases, [true, false, false]);
  assert.equal(rules.stats.strikeouts, 1, '낫아웃 출루도 기록상 삼진');
  assert.equal(rules.stats.hits, 0);
});

test('비디오 판독: 1루 접전 콜, 판정 바꾸기, 라인 판정, 손해 본 쪽', () => {
  const crew = [...BB.Actors.createFielders().map((a) => a.field), BB.PITCHER_FIELD, BB.CATCHER_FIELD];
  const o = { x: 0, y: 0.8, z: 0 };
  const safe = BB.Fielding.plan(o, { speed: 18, launch: -4, spray: -32 }, crew, [false, false, false], 0);
  const out = BB.Fielding.plan(o, { speed: 18, launch: -12, spray: -24 }, crew, [false, false, false], 0);
  assert.equal(safe.type, 'hit'); assert.ok(safe.bang.runner < safe.bang.ball);
  assert.equal(out.type, 'groundOut'); assert.ok(out.bang.runner > out.bang.ball);
  const R = new BB.ReviewManager(() => 0.5);
  R._gauss = () => 0; // 오차 없는 심판은 늘 맞게 부른다
  let r = R.callBase(safe);
  assert.equal(r.plan, safe); assert.equal(r.candidate.truth, 'safe'); assert.equal(r.candidate.call, 'safe');
  R._gauss = () => 3; // 크게 틀린 눈: 세이프를 아웃으로
  r = R.callBase(safe);
  assert.equal(r.candidate.call, 'out'); assert.equal(r.plan.type, 'groundOut');
  assert.ok(r.plan.moves.find((m) => m.from === 0).out); assert.equal(r.plan.throws.at(-1).to, 1);
  assert.equal(BB.ReviewManager.hurt(r.candidate), 'bat');
  R._gauss = () => -3; // 아웃을 세이프로
  r = R.callBase(out);
  assert.equal(r.plan.type, 'hit'); assert.equal(r.plan.hit, 1); assert.ok(!r.plan.moves.find((m) => m.from === 0).out);
  assert.equal(BB.ReviewManager.hurt(r.candidate), 'field');
  // 접전이 아니면 판독 대상이 아니다
  const easy = BB.Fielding.plan(o, { speed: 30, launch: -6, spray: 0 }, crew, [false, false, false], 0);
  if (easy.bang && Math.abs(easy.bang.runner - easy.bang.ball) > BB.ReviewManager.CLOSE.base) assert.equal(R.callBase(easy).candidate, null);
  // 라인: 안쪽 20cm 페어를 파울로 잘못 부를 수 있고, 멀리 떨어진 공은 대상이 아니다
  const L = { x: 30, y: 0, z: 30 + 0.2 * Math.SQRT2 };
  R._gauss = () => -2;
  const lc = R.callLine(L, 2, true);
  assert.equal(lc.truth, 'fair'); assert.equal(lc.call, 'foul'); assert.ok(Math.abs(lc.margin - 0.2) < 1e-9);
  assert.equal(R.callLine({ x: 10, y: 0, z: 30 }, 2, true), null);
  // 병살 ↔ 포스아웃 변환
  const dp = BB.Fielding.plan(o, { speed: 30, launch: -8, spray: 8 }, crew, [true, false, false], 0);
  if (dp.type === 'doublePlay') {
    const s = BB.ReviewManager.toSafe(dp);
    assert.equal(s.type, 'forceOut'); assert.equal(s.moves.filter((m) => m.out).length, 1);
    assert.equal(BB.ReviewManager.toOut(s).type, 'doublePlay');
  }
});

test('비디오 판독: 녹화 재생과 요청 횟수(번복이면 그대로, 유지면 하나 줄어든다)', () => {
  const R = new BB.ReviewManager(), a = BB.Actors.createRunner(0);
  for (let i = 0; i <= 120; i++) { a.root.x = i * 0.1; a.update(1 / 60); R.record(i / 60, [a], { x: i, y: 1, z: 0 }); }
  a.root.x = 99;
  R.begin({ kind: 'base', truth: 'safe', call: 'out', margin: -0.05, keyT: 1.5, at: { x: 1, y: 0, z: 1 } }, 'player', '팀');
  assert.equal(R.phase, 'intro'); assert.equal(R.left.player, 1);
  let n = 0; while (!R.step(1 / 30) && n++ < 1000) assert.ok(R.scene.length === 1);
  assert.ok(n < 1000, '판독이 끝난다');
  const done = R.finish();
  assert.ok(done.overturn); assert.equal(R.left.player, 2, '번복이면 요청 횟수를 돌려준다');
  assert.equal(a.root.x, 99, '판독 뒤 원래 상태로 돌아온다');
  R.begin({ kind: 'line', truth: 'foul', call: 'foul', margin: -0.1, keyT: 1, at: { x: 1, y: 0, z: 1 } }, 'player', '팀');
  R.skip(); assert.equal(R.phase, 'verdict');
  R.finish(); assert.equal(R.left.player, 1);
});
