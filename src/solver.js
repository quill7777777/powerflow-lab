// 本模块只处理内置算例的模型。节点编号从 1 连续递增，数组下标从 0 开始。
export const tolerance = 1e-10;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const zeros = (n) => range(n).map(() => Array(n).fill(0));

// 列主元高斯消元。先选当前列绝对值最大的行，再消元，最后从下往上回代。
export function linear(A, b) {
  const m = A.map((row, i) => [...row, b[i]]);
  const n = m.length,
    x = Array(n);
  for (let k = 0; k < n; k++) {
    let pivot = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(m[i][k]) > Math.abs(m[pivot][k])) pivot = i;
    [m[k], m[pivot]] = [m[pivot], m[k]];
    if (Math.abs(m[k][k]) < 1e-13) throw new RangeError('雅可比矩阵接近奇异');
    for (let i = k + 1; i < n; i++) {
      const factor = m[i][k] / m[k][k];
      for (let j = k; j <= n; j++) m[i][j] -= factor * m[k][j];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = m[i][n];
    for (let j = i + 1; j < n; j++) s -= m[i][j] * x[j];
    x[i] = s / m[i][i];
  }
  return x;
}

// 复导纳存成 [电导, 电纳]。π 型线路两端各分得 b/2，实变比放在首端。
// 支路局部导纳也保留下来，回算两端功率时便不会漏掉充电电流。
export function yBus({ base, buses, branches }, outage = -1) {
  const n = buses.length,
    G = zeros(n),
    B = zeros(n);
  buses.forEach(([, , , , gs, bs], i) => {
    G[i][i] = gs / base;
    B[i][i] = bs / base;
  });
  const edges = branches.map(([f, t, r, x, b, ratio], k) => {
    const i = f - 1,
      j = t - 1;
    const tap = ratio || 1,
      d = r * r + x * x;
    const g = k === outage ? 0 : r / d,
      h = k === outage ? 0 : -x / d;
    const c = k === outage ? 0 : h + b / 2;
    const ff = [g / tap ** 2, c / tap ** 2],
      ft = [-g / tap, -h / tap],
      tt = [g, c];
    for (const [u, v, [a, z]] of [
      [i, i, ff],
      [i, j, ft],
      [j, i, ft],
      [j, j, tt],
    ]) {
      G[u][v] += a;
      B[u][v] += z;
    }
    return { i, j, ff, ft, tt, open: k === outage };
  });
  return { G, B, edges };
}

function connected(edges, n, slack) {
  const reached = new Set([slack]);
  for (const u of reached) {
    for (const { i, j, open } of edges) {
      if (!open && (i === u || j === u)) reached.add(i === u ? j : i);
    }
  }
  return reached.size === n;
}

// V_i * conj(Y_ij V_j) 的实部和虚部，角度在求解中始终用弧度。
function term(v, a, i, j, g, h) {
  const c = v[i] * v[j] * Math.cos(a[i] - a[j]);
  const s = v[i] * v[j] * Math.sin(a[i] - a[j]);
  return [g * c + h * s, g * s - h * c];
}

// 每行对应一个注入功率，每列对应一个状态变量。先形成各项注入再复用它们求导。
export function evaluate({ G, B }, v, a, types) {
  const ids = range(v.length);
  const angles = ids.filter((i) => types[i] !== 'REF'),
    pq = ids.filter((i) => types[i] === 'PQ');
  const p = ids.map(() => 0),
    q = p.slice(),
    real = zeros(v.length),
    imag = zeros(v.length);
  for (const i of ids)
    for (const j of ids) {
      [real[i][j], imag[i][j]] = term(v, a, i, j, G[i][j], B[i][j]);
      p[i] += real[i][j];
      q[i] += imag[i][j];
    }
  // 四块依次为 H=∂P/∂θ、N=∂P/∂V、M=∂Q/∂θ、L=∂Q/∂V。
  // 对角元对本节点求导，需累加所有邻居；幅值变量是 ΔV 而非 ΔV/V。
  const J = [
    ...angles.map((i) => [
      ...angles.map((j) => (i === j ? -q[i] - B[i][i] * v[i] ** 2 : imag[i][j])),
      ...pq.map((j) => (i === j ? p[i] / v[i] + G[i][i] * v[i] : real[i][j] / v[j])),
    ]),
    ...pq.map((i) => [
      ...angles.map((j) => (i === j ? p[i] - G[i][i] * v[i] ** 2 : -real[i][j])),
      ...pq.map((j) => (i === j ? q[i] / v[i] - B[i][i] * v[i] : imag[i][j] / v[j])),
    ]),
  ];
  return { p, q, J, angles, pq };
}

function branchFlows(edges, v, a, base) {
  function end(i, j, self, mutual) {
    const [p, q] = term(v, a, i, i, ...self);
    const [u, w] = term(v, a, i, j, ...mutual);
    return [(p + u) * base, (q + w) * base];
  }
  return edges.map(({ i, j, ff, ft, tt, open }) => {
    const [pf, qf] = open ? [0, 0] : end(i, j, ff, ft);
    const [pt, qt] = open ? [0, 0] : end(j, i, tt, ft);
    return { f: i + 1, t: j + 1, pf, qf, pt, qt, open };
  });
}

export function solve(grid, { load = 1, outage = -1, limits = true } = {}) {
  const { base, buses, generators } = grid;
  const Y = yBus(grid, outage);
  const types = buses.map((b) => ['', 'PQ', 'PV', 'REF'][b[1]]);
  const trace = [];
  const fail = (reason) => ({ ok: false, reason, trace });
  if (!connected(Y.edges, buses.length, types.indexOf('REF'))) return fail('island');
  const gen = buses.map(([id]) => generators.find((g) => g[0] === id));
  const pd = buses.map((b) => b[2] * load),
    qd = buses.map((b) => b[3] * load);
  const ps = pd.map((d, i) => ((gen[i]?.[1] ?? 0) - d) / base);
  const qs = qd.map((d) => -d / base);
  // 平启动。PV 和平衡节点从给定幅值开始，平衡节点相角固定为 0。
  const v = gen.map((g) => g?.[4] ?? 1),
    a = v.map(() => 0);
  let updates = 0,
    round = 0;
  while (true) {
    const state = evaluate(Y, v, a, types);
    const { p, q, J, angles, pq } = state;
    const mis = [...angles.map((i) => ps[i] - p[i]), ...pq.map((i) => qs[i] - q[i])];
    const norm = Math.max(...mis.map(Math.abs));
    if (!Number.isFinite(norm)) return fail('diverged');
    const events = [];
    trace.push({
      ...state,
      v: [...v],
      a: [...a],
      types: [...types],
      mis,
      norm,
      events,
      updates,
      round,
    });
    if (norm < tolerance) {
      // 等这一轮收敛才检查无功，避免初值造成误判。机组无功 = 净注入 + 本地负荷。
      // 同轮越限者一并钳位；下一轮增加对应 Q 方程和 V 未知量，沿用上轮电压。
      if (limits)
        for (const i of angles) {
          if (types[i] !== 'PV') continue;
          const request = q[i] * base + qd[i];
          const [id, , max, min] = gen[i];
          const bound = Math.max(min, Math.min(max, request));
          if (Math.abs(request - bound) <= 1e-7) continue;
          events.push({ id, request, bound });
          types[i] = 'PQ';
          qs[i] = (bound - qd[i]) / base;
        }
      if (events.length) {
        round++;
        continue;
      }
      return {
        ok: true,
        trace,
        flows: branchFlows(Y.edges, v, a, base),
        buses: buses.map(([id], i) => ({
          id,
          type: types[i],
          vm: v[i],
          va: (a[i] * 180) / Math.PI,
          pd: pd[i],
          qd: qd[i],
          pg: p[i] * base + pd[i],
          qg: q[i] * base + qd[i],
        })),
      };
    }
    if (updates >= 40) return fail('diverged');
    let dx;
    try {
      dx = linear(J, mis);
    } catch (err) {
      if (err instanceof RangeError) return fail('singular');
      throw err;
    }
    angles.forEach((i, k) => (a[i] += dx[k]));
    pq.forEach((i, k) => (v[i] += dx[angles.length + k]));
    if (v.some((x) => !(x > 0))) return fail('diverged');
    updates++;
  }
}
