// 绘图坐标只表达连接关系，不代表地理位置或线路长度。
const layouts = {
  14: [
    [65, 225],
    [182, 345],
    [350, 395],
    [350, 260],
    [182, 126],
    [350, 86],
    [498, 353],
    [666, 395],
    [591, 260],
    [542, 165],
    [430, 165],
    [520, 58],
    [676, 92],
    [737, 241],
  ],
  9: [
    [65, 222],
    [732, 373],
    [732, 74],
    [213, 222],
    [317, 74],
    [505, 74],
    [607, 222],
    [505, 373],
    [317, 373],
  ],
};
const mono = 'Consolas, "Liberation Mono", monospace';
const colors = ['#3368eb', '#0baea1', '#8965e5', '#ed9341'];
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const mix = (a, b, t) => a + (b - a) * t;
function heat(v) {
  const stops = [
    [0.94, [237, 137, 64]],
    [1, [16, 181, 154]],
    [1.05, [33, 158, 218]],
    [1.1, [85, 76, 227]],
  ];
  v = clamp(v, 0.94, 1.1);
  const i = stops.findIndex(([x], i) => i > 0 && x >= v);
  const [lo, c] = stops[i - 1],
    [hi, d] = stops[i];
  return 'rgb(' + c.map((x, k) => Math.round(mix(x, d[k], (v - lo) / (hi - lo)))).join(',') + ')';
}

// 以 CSS 像素定位，在高分屏上放大画布的物理像素数。
function setup(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}
function dot(c, x, y, r, color) {
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fillStyle = color;
  c.fill();
}
function path(c, x, y, u, v, color, width = 1) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(u, v);
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}

export function network(canvas, grid, result, outage, time, hover) {
  const { ctx: c, w, h } = setup(canvas);
  const pts = layouts[grid.buses.length].map(([x, y]) => [(x * w) / 800, (y * h) / 460]);
  const r = clamp(Math.min(w / 44, h / 25), 11, 20);
  const hits = [];
  // 用 (Pf−Pt)/2 剔除平均分摊的有功损耗，避免把近零传输画成大潮流。
  grid.branches.forEach(([f, t], k) => {
    const [x, y] = pts[f - 1],
      [u, v] = pts[t - 1],
      dx = u - x,
      dy = v - y;
    const len = Math.hypot(dx, dy),
      open = k === outage;
    const flow = result.flows?.[k];
    const power = flow ? (flow.pf - flow.pt) / 2 : 0;
    const width = 1.6 + Math.min(Math.sqrt(Math.abs(power)) * 0.32, 5);
    const tone = open
      ? '#d46a5e'
      : !result.ok
        ? '#b7c3d3'
        : hover === 'l' + k
          ? '#1838d4'
          : '#58749f';
    c.save();
    c.translate(x, y);
    c.rotate(Math.atan2(dy, dx));
    if (open) c.setLineDash([6, 5]);
    path(c, 0, 0, len, 0, tone, open ? 2 : width);
    c.setLineDash([]);
    if (open) {
      dot(c, len / 2, 0, 10, 'white');
      for (const d of [-5, 5]) path(c, len / 2 - 5, d, len / 2 + 5, -d, tone, 2);
    } else if (Math.abs(power) > 0.001) {
      if (power < 0) {
        c.translate(len, 0);
        c.rotate(Math.PI);
      }
      const pitch = clamp(len / 3, 36, 66);
      for (let s = (time * 0.041) % pitch; s < len - r; s += pitch) {
        if (s < r) continue;
        dot(c, s, 0, width * 0.55 + 1, '#375ef0');
        dot(c, s, 0, width * 0.37, '#c6f6ff');
      }
      c.translate(len * 0.52, 0);
      c.scale(clamp(w / 710, 0.6, 1), clamp(w / 710, 0.6, 1));
      c.beginPath();
      c.moveTo(8, 0);
      c.lineTo(-6, -6);
      c.lineTo(-4, 0);
      c.lineTo(-6, 6);
      c.closePath();
      c.fillStyle = '#284fbd';
      c.fill();
    }
    c.restore();
    hits.push({
      key: 'l' + k,
      hit: (a, b) => {
        const s = clamp(((a - x) * dx + (b - y) * dy) / (len * len), 0, 1);
        return Math.hypot(a - x - s * dx, b - y - s * dy) < 9;
      },
    });
  });
  pts.forEach(([x, y], i) => {
    const b = result.buses?.[i],
      type = b?.type ?? ['', 'PQ', 'PV', 'REF'][grid.buses[i][1]];
    const switched = type === 'PQ' && grid.buses[i][1] === 2;
    const color = b ? heat(b.vm) : '#a3b1c8';
    c.save();
    c.translate(x, y);
    function shape(radius) {
      c.beginPath();
      if (type === 'REF') c.roundRect(-radius, -radius, radius * 2, radius * 2, 6);
      else c.arc(0, 0, radius, 0, Math.PI * 2);
    }
    shape(r + 6);
    c.fillStyle = color;
    c.globalAlpha = hover === 'b' + i ? 0.32 : 0.12;
    c.fill();
    c.globalAlpha = 1;
    shape(r + 1);
    c.fillStyle = 'white';
    c.fill();
    shape(r - 1);
    c.fillStyle = color;
    c.fill();
    if (type === 'PV' || switched) {
      shape(r + 2);
      c.lineWidth = 2;
      c.strokeStyle = switched ? '#eb8427' : color;
      c.stroke();
    }
    c.fillStyle = 'white';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold ' + Math.max(12, r * 0.91) + 'px system-ui';
    c.fillText(i + 1, 0, 0);
    if (b) {
      const font = clamp(w / 56, 10, 14);
      c.font = '600 ' + font + 'px ' + mono;
      const label = b.vm.toFixed(w < 450 ? 2 : 3);
      c.lineJoin = 'round';
      c.lineWidth = 4;
      c.strokeStyle = '#f8faff';
      // 中部和上沿若干节点的下方有出线，将标签移到上方。
      const above = pts.length === 14 ? [4, 5, 6, 10, 12].includes(i + 1) : [5, 6].includes(i + 1);
      const labelY = above ? -r - font : r + font;
      c.strokeText(label, 0, labelY);
      c.fillStyle = '#2b425f';
      c.fillText(label, 0, labelY);
    }
    c.restore();
    hits.unshift({ key: 'b' + i, hit: (a, b) => Math.hypot(x - a, y - b) < r + 6 });
  });
  return hits;
}

export function chart(canvas, trace, index) {
  const { ctx: c, w, h } = setup(canvas);
  const left = 47,
    right = w - 14,
    bottom = h - 24,
    top = 10;
  const logs = trace.map((s) => Math.log10(Math.max(s.norm, 1e-16)));
  const hi = Math.max(0, Math.ceil(Math.max(...logs) / 4) * 4);
  const lo = Math.min(-12, Math.floor(Math.min(...logs) / 4) * 4);
  const x = (i) => mix(left, right, i / Math.max(1, trace.length - 1));
  const y = (m) => mix(top, bottom, (hi - m) / (hi - lo));
  c.font = '11px ' + mono;
  c.textBaseline = 'middle';
  c.textAlign = 'right';
  for (let m = lo; m <= hi; m += hi - lo > 24 ? 8 : 4) {
    c.fillStyle = '#71839d';
    c.fillText('1e' + m, left - 8, y(m));
    path(c, left, y(m), right, y(m), '#e5eaf3');
  }
  const gradient = c.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, '#386df32b');
  gradient.addColorStop(1, '#386df303');
  c.setLineDash([5, 4]);
  path(c, left, y(-10), right, y(-10), '#97a5bc', 1.4);
  c.setLineDash([]);
  c.beginPath();
  c.moveTo(left, bottom);
  logs.forEach((m, i) => c.lineTo(x(i), y(m)));
  c.lineTo(x(logs.length - 1), bottom);
  c.fillStyle = gradient;
  c.fill();
  for (let i = 1; i < trace.length; i++) {
    const change = trace[i - 1].events.length;
    if (change) c.setLineDash([4, 3]);
    path(c, x(i - 1), y(logs[i - 1]), x(i), y(logs[i]), change ? '#e88921' : '#3062eb', 2.4);
    c.setLineDash([]);
  }
  c.textAlign = 'center';
  logs.forEach((m, i) => {
    const color = trace[i].events.length ? '#e88921' : '#295bea',
      r = trace.length > 20 ? 2.6 : 4.1;
    if (i === index) dot(c, x(i), y(m), r + 5, color + '30');
    dot(c, x(i), y(m), r + 1, 'white');
    dot(c, x(i), y(m), r, color);
    if (i !== index) dot(c, x(i), y(m), r * 0.54, 'white');
    c.fillStyle = i === index ? color : '#60728b';
    if (i % Math.ceil((trace.length * 22) / (right - left)) === 0) c.fillText(i, x(i), h - 8);
  });
  return (px) =>
    clamp(Math.round(((px - left) / (right - left)) * (trace.length - 1)), 0, trace.length - 1);
}

export function matrix(canvas, { J, angles, pq }) {
  const { ctx: c, w } = setup(canvas);
  const n = J.length,
    step = w / n,
    a = angles.length;
  let nnz = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const nz = Math.abs(J[i][j]) > 1e-12;
      if (nz) nnz++;
      c.fillStyle = nz ? colors[(i >= a ? 2 : 0) + (j >= a ? 1 : 0)] : '#ecf1f8';
      c.fillRect(j * step + 0.6, i * step + 0.6, step - 1.2, step - 1.2);
    }
  path(c, a * step, 0, a * step, w, 'white', 2.5);
  path(c, 0, a * step, w, a * step, 'white', 2.5);
  const bus = (k) => (k < a ? angles[k] : pq[k - a]) + 1;
  return {
    nnz,
    describe(x, y) {
      const i = clamp(Math.floor(y / step), 0, n - 1),
        j = clamp(Math.floor(x / step), 0, n - 1);
      return (
        '∂' +
        (i < a ? 'P' : 'Q') +
        bus(i) +
        ' / ∂' +
        (j < a ? 'θ' : 'V') +
        bus(j) +
        '\n' +
        J[i][j].toPrecision(6)
      );
    },
  };
}
