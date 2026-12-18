import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { cases } from '../src/cases.js';
import { solve, linear, evaluate, yBus } from '../src/solver.js';

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(name + '.json', import.meta.url), 'utf8'));
const limits = { vm: 1e-7, va: 1e-5, pf: 1e-4, qf: 1e-4, pt: 1e-4, qt: 1e-4 };
console.log('绝对误差上限 (pu, °, MW, Mvar, MW, Mvar)', JSON.stringify(limits));
// 可选导出逐项验收记录。支路加前缀，避免表格软件将编号解释成日期。
const detail = ['算例,对象,量,JS结果,参考值,绝对误差,允许误差'];
let count = 0;
for (const n of [9, 14]) {
  const ref = fixture('ref' + n);
  const r = solve(cases[n]);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.buses.length, n);
  assert.equal(ref.bus.length, n);
  assert.equal(r.flows.length, n === 9 ? 9 : 20);
  assert.equal(r.flows.length, ref.branch.length);
  const max = {};
  function check(id, key, actual, expected) {
    const err = Math.abs(actual - expected);
    assert.ok(
      err <= limits[key],
      n + ' 节点 / ' + id + ' ' + key + ' ' + actual + ' vs ' + expected,
    );
    max[key] = Math.max(max[key] ?? 0, err);
    const target = typeof id === 'number' ? '节点' + id : '支路' + id;
    detail.push([n, target, key, actual, expected, err, limits[key]].join(','));
    count++;
  }
  for (const [i, [id, vm, va]] of ref.bus.entries()) {
    const b = r.buses[i];
    assert.equal(b.id, id);
    check(id, 'vm', b.vm, vm);
    check(id, 'va', b.va, va);
  }
  for (const [i, [f, t, ...values]] of ref.branch.entries()) {
    const flow = r.flows[i];
    assert.deepEqual([flow.f, flow.t], [f, t]);
    ['pf', 'qf', 'pt', 'qt'].forEach((key, j) => check(f + '-' + t, key, flow[key], values[j]));
  }
  assert.ok(r.trace.at(-1).norm < 1e-10);
  console.log(
    'PASS case' + n,
    n * 2 + 4 * r.flows.length,
    '项，最大绝对误差',
    Object.keys(max)
      .map((k) => k + '=' + max[k].toExponential(6))
      .join(' '),
  );
}
assert.equal(count, 162);
console.log('PASS 标准解', count, '/ 162');

const stress = solve(cases[14], { load: 1.3 });
assert.ok(stress.ok);
let dv = 0,
  da = 0;
const limited = fixture('limited14');
assert.equal(limited.length, 14);
for (const [i, [vm, va]] of limited.entries()) {
  dv = Math.max(dv, Math.abs(stress.buses[i].vm - vm));
  da = Math.max(da, Math.abs(stress.buses[i].va - va));
}
assert.ok(dv <= limits.vm && da <= limits.va);
assert.equal(stress.trace[0].J.length, 22);
assert.equal(stress.trace.at(-1).J.length, 26);
for (const [id, cap] of [
  [2, 50],
  [3, 40],
  [6, 24],
  [8, 24],
]) {
  assert.ok(
    stress.trace.some((s) =>
      s.events.some((e) => e.id === id && e.bound === cap && e.request > cap),
    ),
  );
  assert.equal(stress.buses[id - 1].type, 'PQ');
  assert.ok(Math.abs(stress.buses[id - 1].qg - cap) < 1e-6);
}
console.log(
  'PASS 130% / pandapower 14 节点，4 个 PV 转 PQ，最大误差',
  dv.toExponential(6),
  'pu',
  da.toExponential(6),
  '°',
);
const low = structuredClone(cases[9]);
low.generators[2][3] = 0;
const hit = solve(low);
assert.ok(hit.ok && Math.abs(hit.buses[2].qg) < 1e-6 && hit.buses[2].type === 'PQ');
assert.equal(solve(cases[14], { load: 1.3, limits: false }).trace.at(-1).J.length, 22);
console.log('PASS 人工下限与关闭限幅');
assert.deepEqual(
  linear(
    [
      [0, 2],
      [1, 3],
    ],
    [4, 7],
  ),
  [1, 2],
);
assert.throws(() =>
  linear(
    [
      [1, 1],
      [1, 1],
    ],
    [2, 2],
  ),
);
console.log('PASS 换行主元与奇异矩阵');

for (const n of [9, 14]) {
  let islands = 0,
    failed = 0;
  cases[n].branches.forEach((_, outage) => {
    const r = solve(cases[n], { outage });
    // pandapower 在这一工况也未收敛，关闭无功限值后才能与无约束解比较。
    if (n === 14 && outage === 0) {
      assert.equal(r.reason, 'diverged');
      assert.equal(r.flows, undefined);
      const noLimit = solve(cases[n], { outage, limits: false });
      assert.ok(Math.abs(noLimit.buses[1].qg - 83.72992568) < 1e-5);
      failed++;
      return;
    }
    if (!r.ok) {
      assert.equal(r.reason, 'island');
      islands++;
      return;
    }
    const l = r.flows[outage];
    assert.deepEqual([l.pf, l.qf, l.pt, l.qt], [0, 0, 0, 0]);
    const loss = r.flows.reduce((s, e) => s + e.pf + e.pt, 0);
    assert.ok(Math.abs(loss - r.buses.reduce((s, b) => s + b.pg - b.pd, 0)) < 1e-6);
  });
  assert.equal(islands, n === 9 ? 3 : 1);
  console.log(
    'PASS case' +
      n +
      ' 单支路逐条断开，孤岛 ' +
      islands +
      ' 条，连通未收敛 ' +
      failed +
      ' 条，其余收敛且功率平衡',
  );
}

// 对切换前后的全矩阵做中心差分，独立检查行列顺序和符号。
let worst = 0;
const Y = yBus(cases[14]);
for (const step of stress.trace) {
  const { J, v, a, types, pq, angles } = step;
  const h = 1e-6;
  function offset(j, d) {
    const A = a.slice(),
      V = v.slice();
    if (j < angles.length) A[angles[j]] += d;
    else V[pq[j - angles.length]] += d;
    const { p, q } = evaluate(Y, V, A, types);
    return angles.map((i) => p[i]).concat(pq.map((i) => q[i]));
  }
  for (let j = 0; j < J.length; j++) {
    const plus = offset(j, h),
      minus = offset(j, -h);
    for (let i = 0; i < J.length; i++) {
      worst = Math.max(worst, Math.abs((plus[i] - minus[i]) / (2 * h) - J[i][j]));
    }
  }
}
assert.ok(worst < 1e-7);
console.log('PASS 雅可比中心差分，最大绝对偏差', worst.toExponential(6));

if (process.argv.includes('--csv')) {
  writeFileSync(new URL('../docs/comparison.csv', import.meta.url), '\ufeff' + detail.join('\n') + '\n');
}
