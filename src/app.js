import { cases } from './cases.js';
import { solve } from './solver.js';
import { network, chart, matrix } from './draw.js';

const $ = (s) => document.querySelector(s);
const all = (s) => [...document.querySelectorAll(s)];
const paths = {
  nodes:
    'M10 6a3 3 0 1 0 0-.1 M20 6a3 3 0 1 0 0-.1 M15 18a3 3 0 1 0 0-.1 M10 6h4 M8 9l3 6 M16 9l-3 6',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  book: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  reset: 'M4 10a8 8 0 1 1 2 8 M4 4v6h6',
  bolt: 'M14 2 4 14h7l-1 8 10-13h-7Z',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  play: 'M6 4v16l13-8Z',
  pause: 'M7 5v14M17 5v14',
  close: 'M5 5l14 14M19 5 5 19',
};
const icon = (k) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[k] +
  '"/></svg>';
all('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
const digits = (x, n = 3) => (Math.abs(x) < 0.5 * 10 ** -n ? (0).toFixed(n) : x.toFixed(n));
let grid,
  result,
  outage,
  index,
  clock = 0,
  last = 0,
  timer,
  tab = 'bus',
  moving = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let hitboxes = [],
  hover = '',
  closest,
  structure;

function drawMap() {
  hitboxes = network($('#network'), grid, result, outage, clock, hover);
}
function animate(now) {
  if (moving && result.ok && now - last >= 31) {
    clock += Math.min(now - last, 80);
    last = now;
    drawMap();
  }
  requestAnimationFrame(animate);
}
function motion() {
  $('#motion').innerHTML = moving ? icon('pause') + '暂停动画' : icon('play') + '启动动画';
}
$('#motion').onclick = () => {
  moving = !moving;
  motion();
};
function clearTip() {
  $('#tooltip').hidden = true;
  hover = '';
}
$('#network').onpointerleave = clearTip;
$('#network').onpointermove = $('#network').onpointerdown = (e) => {
  const x = e.offsetX,
    y = e.offsetY,
    tip = $('#tooltip');
  const target = hitboxes.find((t) => t.hit(x, y));
  if (!target || !result.ok) return clearTip();
  hover = target.key;
  const k = +hover.slice(1);
  if (hover[0] === 'b') {
    const b = result.buses[k];
    tip.textContent =
      '节点 ' +
      b.id +
      ' · ' +
      b.type +
      '\n' +
      digits(b.vm, 5) +
      ' pu　' +
      digits(b.va, 2) +
      '°\n负荷 ' +
      digits(b.pd, 1) +
      ' MW　' +
      digits(b.qd, 1) +
      ' Mvar\n发电 ' +
      digits(b.pg, 2) +
      ' MW　' +
      digits(b.qg, 2) +
      ' Mvar';
  } else {
    const l = result.flows[k];
    tip.textContent =
      '支路 ' +
      l.f +
      ' – ' +
      l.t +
      (l.open
        ? ' · 已断开'
        : '\n首端 ' +
          digits(l.pf, 2) +
          ' MW　' +
          digits(l.qf, 2) +
          ' Mvar\n末端 ' +
          digits(l.pt, 2) +
          ' MW　' +
          digits(l.qt, 2) +
          ' Mvar');
  }
  tip.hidden = false;
  tip.style.left = Math.max(4, Math.min(x + 14, e.target.clientWidth - tip.offsetWidth - 6)) + 'px';
  tip.style.top =
    (y + tip.offsetHeight + 18 > e.target.clientHeight ? y - tip.offsetHeight - 10 : y + 14) + 'px';
};

function showStep(k) {
  index = k;
  const { trace } = result;
  const s = trace[k];
  $('#empty').hidden = !!s;
  $('#chartBody').hidden = !s;
  $('#step').textContent = s ? k + ' / ' + (trace.length - 1) : '—';
  $('#prev').disabled = !s || !k;
  $('#next').disabled = !s || k === trace.length - 1;
  $('#replay').disabled = !s;
  if (!s) return;
  $('#norm').textContent = s.norm.toExponential(2);
  closest = chart($('#chart'), trace, k);
  const worst = s.mis.findIndex((x) => Math.abs(x) === s.norm);
  const label =
    worst < s.angles.length
      ? 'ΔP' + (s.angles[worst] + 1)
      : 'ΔQ' + (s.pq[worst - s.angles.length] + 1);
  $('#note').textContent =
    '第 ' + (s.round + 1) + ' 轮 · ' + s.updates + ' 次修正 · 最大项 ' + label;
  structure = matrix($('#jac'), s);
  const n = s.J.length;
  $('#size').textContent = n + ' × ' + n + ' · ' + structure.nnz + ' 非零元';
  $('#cell').textContent = '点按色块查看偏导\n浅灰表示零元素';
  const events = $('#events');
  const changes = trace.flatMap((t, i) => (t.events.length ? [i] : []));
  events.classList.toggle('active', !!changes.length);
  events.textContent = changes.length
    ? 'PV → PQ　'
    : $('#limits').checked
      ? '无 PV 越限。点击“越限示例”观察节点切换。'
      : '限值已关闭，PV 节点保持给定电压。';
  for (const i of changes) {
    const b = document.createElement('button');
    b.textContent = '第 ' + i + ' 步 · 节点 ' + trace[i].events.map((e) => e.id).join('、');
    b.onclick = () => {
      stop();
      showStep(i);
    };
    events.append(b);
  }
  if (s.events.length) {
    const detail = document.createElement('div');
    detail.textContent =
      s.events.map((e) => 'Q' + e.id + ' ' + e.request.toFixed(1) + ' → ' + e.bound).join('，') +
      ' Mvar。下一步增加 ' +
      s.events.length +
      ' 个方程。';
    events.append(detail);
  }
  if (tab === 'trace') table();
}
function stop() {
  clearInterval(timer);
  timer = null;
  $('#replay').innerHTML = icon('play') + '回放';
}
$('#prev').onclick = () => {
  stop();
  showStep(index - 1);
};
$('#next').onclick = () => {
  stop();
  showStep(index + 1);
};
$('#chart').onclick = (e) => {
  stop();
  showStep(closest(e.offsetX));
};
$('#jac').onpointermove = $('#jac').onpointerdown = (e) => {
  $('#cell').textContent = structure.describe(e.offsetX, e.offsetY);
};
$('#replay').onclick = () => {
  if (timer) return stop();
  if (index === result.trace.length - 1) showStep(0);
  $('#replay').innerHTML = icon('pause') + '暂停';
  timer = setInterval(() => {
    showStep(index + 1);
    if (index === result.trace.length - 1) stop();
  }, 750);
};

function table() {
  all('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  let head, rows;
  if (tab === 'bus') {
    head = [
      '节点',
      '类型',
      '电压 / pu',
      '相角 / °',
      '发电 / MW',
      '发电 / Mvar',
      '负荷 / MW',
      '负荷 / Mvar',
    ];
    rows = result.buses?.map((b) => [
      b.id,
      b.type,
      digits(b.vm, 6),
      digits(b.va, 5),
      ...[b.pg, b.qg, b.pd, b.qd].map((x) => digits(x)),
    ]);
  } else if (tab === 'line') {
    head = ['支路', '首端 / MW', '首端 / Mvar', '末端 / MW', '末端 / Mvar', '损耗 / MW', '变比'];
    rows = result.flows?.map((l, i) => [
      l.f + ' – ' + l.t + (l.open ? ' · 断开' : ''),
      ...[l.pf, l.qf, l.pt, l.qt, l.pf + l.pt].map((x) => digits(x, 4)),
      grid.branches[i][5] || 1,
    ]);
  } else {
    head = ['步', '轮次', '累计修正', '最大失配 / pu', '阶数', 'PV → PQ（需求 → 限值 / Mvar）'];
    rows = result.trace.map((s, k) => [
      k,
      s.round + 1,
      s.updates,
      s.norm.toExponential(7),
      s.J.length,
      s.events
        .map((e) => '节点 ' + e.id + '　' + digits(e.request, 2) + ' → ' + e.bound)
        .join('，') || '—',
    ]);
  }
  $('table').innerHTML =
    '<thead><tr>' +
    head.map((t) => '<th>' + t + '</th>').join('') +
    '</tr></thead><tbody>' +
    (rows?.length
      ? rows
          .map(
            (row, k) =>
              '<tr class="' +
              (tab === 'trace' && index === k ? 'selected' : '') +
              '">' +
              row.map((t) => '<td>' + t + '</td>').join('') +
              '</tr>',
          )
          .join('')
      : '<tr><td colspan="' + head.length + '">当前工况无有效结果</td></tr>') +
    '</tbody>';
}
all('[data-tab]').forEach(
  (b) =>
    (b.onclick = () => {
      tab = b.dataset.tab;
      table();
    }),
);

function update() {
  stop();
  clearTip();
  const load = +$('#load').value / 100;
  $('#percent').textContent = $('#load').value + '%';
  $('#load').style.setProperty('--p', ((load - 0.5) / 1.1) * 100 + '%');
  outage = +$('#cut').value;
  result = solve(grid, { load, outage, limits: $('#limits').checked });
  const { ok, reason, trace } = result;
  $('#status').className = ok ? '' : 'bad';
  $('#status').textContent = ok
    ? '已收敛 · ' + trace.at(-1).updates + ' 次修正'
    : reason === 'island'
      ? '孤岛'
      : '未收敛';
  $('#warning').hidden = ok;
  $('#warning').textContent =
    reason === 'island'
      ? '断线形成孤岛，请恢复支路或换一条线路。'
      : '当前工况未收敛，请降低负荷或恢复支路。';
  $('#mw').innerHTML =
    (grid.buses.reduce((s, b) => s + b[2], 0) * load).toFixed(1) + '<small>MW</small>';
  $('#loss').innerHTML = ok
    ? digits(
        result.flows.reduce((s, l) => s + l.pf + l.pt, 0),
        2,
      ) + '<small>MW</small>'
    : '—';
  $('#minV').innerHTML = ok
    ? digits(Math.min(...result.buses.map((b) => b.vm)), 4) + '<small>pu</small>'
    : '—';
  showStep(trace.length - 1);
  drawMap();
  table();
}
function scenario(n, percent = 100) {
  grid = cases[n];
  all('[data-case]').forEach((b) => {
    b.classList.toggle('on', +b.dataset.case === n);
    b.setAttribute('aria-pressed', +b.dataset.case === n);
  });
  $('#load').value = percent;
  $('#cut').replaceChildren(
    new Option('全部投运', -1),
    ...grid.branches.map(([f, t], i) => new Option(f + ' – ' + t, i)),
  );
  $('#limits').checked = true;
  update();
}
all('[data-case]').forEach((b) => (b.onclick = () => scenario(+b.dataset.case)));
$('#reset').onclick = () => {
  tab = 'bus';
  scenario(grid.buses.length);
};
$('#demo').onclick = () => scenario(14, 130);
$('#cut').onchange = $('#limits').onchange = $('#load').oninput = update;
$('#guide').onclick = () => $('dialog').showModal();
$('#close').onclick = () => $('dialog').close();
scenario(14);
motion();
requestAnimationFrame(animate);
const observer = new ResizeObserver(() => {
  drawMap();
  showStep(index);
});
['#network', '#chart', '#jac'].forEach((id) => observer.observe($(id)));
