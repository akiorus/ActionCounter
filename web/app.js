'use strict';

// ===== Данные =====
// Всё хранится в localStorage телефона: { actions: [...], events: [{a: id, t: ms}] }
const STORE_KEY = 'actioncounter.v1';
const HINT_KEY = 'actioncounter.installHintHidden';
const PALETTE = ['#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2',
                 '#ff453a', '#40c8e0', '#5e5ce6', '#66d4cf', '#ac8e68'];
const EMOJI = ['✅', '💧', '☕️', '🚶', '🏃', '💪', '📖', '🧘',
               '🍎', '🚭', '📞', '✉️', '💊', '🦷', '😴', '🎯'];

const $ = (sel) => document.querySelector(sel);

let state = load();
let tab = 'today';
const stats = { days: 7, action: '' };
let lastAdded = null;               // последняя отметка — для «Отменить» в тосте
let currentDay = dayKey(Date.now());

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.actions) && Array.isArray(s.events)) return s;
  } catch (e) { /* пусто или битое — начинаем с нуля */ }
  return { actions: [], events: [] };
}

function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// ===== Даты =====
function pad(n) {          // function, а не const: нужна до своего объявления (currentDay вверху)
  return String(n).padStart(2, '0');
}

function dayKey(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function keyToDate(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

const fmtTitle = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtDay = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const fmtWeekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' });

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function firstGrapheme(s) {
  if (window.Intl && Intl.Segmenter) {
    const it = new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(s)[Symbol.iterator]().next();
    return it.value ? it.value.segment : s;
  }
  return Array.from(s)[0];
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// ===== Модель =====
const sortedActions = () => [...state.actions].sort((a, b) => a.order - b.order);
const actionById = (id) => state.actions.find((a) => a.id === id);

function countsFor(day) {
  const m = {};
  for (const e of state.events) {
    if (dayKey(e.t) === day) m[e.a] = (m[e.a] || 0) + 1;
  }
  return m;
}

function increment(id) {
  const a = actionById(id);
  if (!a) return;
  const t = Date.now();
  state.events.push({ a: id, t });
  save();
  lastAdded = { a: id, t };
  render();
  showToast(`+1  ${a.emoji} ${a.name}`);
  if (navigator.vibrate) navigator.vibrate(10);
}

function undoLast(id) {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = state.events[i];
    if (e.a === id && dayKey(e.t) === currentDay) {
      state.events.splice(i, 1);
      save();
      render();
      return;
    }
  }
}

function deleteAction(id) {
  const a = actionById(id);
  if (!a) return;
  if (!confirm(`Удалить «${a.name}»?\nВся история по этому действию тоже удалится.`)) return;
  state.actions = state.actions.filter((x) => x.id !== id);
  state.events = state.events.filter((e) => e.a !== id);
  if (stats.action === id) stats.action = '';
  save();
  render();
}

// ===== Отрисовка =====
function render() {
  const titles = {
    today: cap(fmtTitle.format(keyToDate(currentDay))),
    stats: 'Статистика',
    history: 'История',
  };
  $('#title').textContent = titles[tab];
  $('#addBtn').style.visibility = tab === 'today' ? 'visible' : 'hidden';
  for (const t of ['today', 'stats', 'history']) $('#view-' + t).hidden = t !== tab;
  document.querySelectorAll('nav.tabs button').forEach((b) =>
    b.classList.toggle('active', b.dataset.tab === tab));

  if (tab === 'today') renderToday();
  else if (tab === 'stats') renderStats();
  else renderHistory();
}

function isStandalone() {
  return window.navigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
}

function installHint() {
  if (isStandalone() || localStorage.getItem(HINT_KEY)) return '';
  return `<div class="install">
    <div>📲 <b>Установите как приложение:</b> в Safari нажмите «Поделиться»
      <span aria-hidden="true">⬆︎</span> → «На экран „Домой“». Тогда счётчик откроется без браузера и данные будут надёжнее.</div>
    <button data-act="hideHint" aria-label="Скрыть">✕</button>
  </div>`;
}

function renderToday() {
  const el = $('#view-today');
  const actions = sortedActions();
  if (!actions.length) {
    el.innerHTML = installHint() + `
      <div class="empty">
        <div class="big">👆</div>
        <p><b>Действий пока нет</b><br>Добавьте то, что хотите считать за день.</p>
        <button class="btn" data-act="add">Добавить действие</button>
      </div>`;
    return;
  }
  const counts = countsFor(currentDay);
  const tiles = actions.map((a) => {
    const c = counts[a.id] || 0;
    const met = a.goal > 0 && c >= a.goal;
    return `
      <div class="tile${met ? ' met' : ''}" style="--c:${a.color}" data-id="${a.id}">
        ${met ? '<span class="badge">✓</span>' : ''}
        <button class="more" data-more="${a.id}" aria-label="Меню">⋯</button>
        <div class="emoji">${esc(a.emoji)}</div>
        <div class="name">${esc(a.name)}</div>
        <div class="count">${c}${a.goal > 0 ? ` <small>/ ${a.goal}</small>` : ''}</div>
        ${a.goal > 0 ? `<div class="bar"><i style="width:${Math.min(100, (c / a.goal) * 100)}%"></i></div>` : ''}
      </div>`;
  }).join('');
  el.innerHTML = installHint() + `<div class="grid">${tiles}</div>
    <p class="hint">Тап — +1 · «⋯» — отменить, изменить, удалить</p>`;
}

function renderStats() {
  const el = $('#view-stats');
  const actions = sortedActions();
  if (stats.action && !actionById(stats.action)) stats.action = '';

  const today = keyToDate(currentDay);
  const start = addDays(today, -(stats.days - 1));
  const dayKeys = [];
  for (let i = 0; i < stats.days; i++) dayKeys.push(dayKey(addDays(start, i)));
  const keySet = new Set(dayKeys);

  const per = {};
  dayKeys.forEach((k) => { per[k] = {}; });
  for (const e of state.events) {
    if (stats.action && e.a !== stats.action) continue;
    if (!actionById(e.a)) continue;
    const k = dayKey(e.t);
    if (!keySet.has(k)) continue;
    per[k][e.a] = (per[k][e.a] || 0) + 1;
  }
  const totals = dayKeys.map((k) => Object.values(per[k]).reduce((s, v) => s + v, 0));
  const total = totals.reduce((s, v) => s + v, 0);
  const sel = stats.action ? actionById(stats.action) : null;
  const goal = sel ? sel.goal || 0 : 0;

  let bestI = -1;
  totals.forEach((v, i) => { if (v > 0 && (bestI < 0 || v >= totals[bestI])) bestI = i; });
  const goalDays = goal ? totals.filter((v) => v >= goal).length : 0;
  let streak = 0;
  if (goal) {
    for (let i = totals.length - 1; i >= 0; i--) {
      if (totals[i] >= goal) streak++;
      else if (i === totals.length - 1) continue;   // сегодня ещё не выполнено — серию не рвёт
      else break;
    }
  }

  const usedActions = actions.filter((a) => dayKeys.some((k) => per[k][a.id]));
  const legend = !stats.action && usedActions.length
    ? `<div class="legend">${usedActions.map((a) =>
        `<span><i style="background:${a.color}"></i>${esc(a.emoji)} ${esc(a.name)}</span>`).join('')}</div>`
    : '';

  const rows = [
    ['Всего', String(total)],
    ['В среднем за день', (total / stats.days).toLocaleString('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 })],
  ];
  if (bestI >= 0) rows.push(['Лучший день', `${totals[bestI]} — ${fmtShort.format(keyToDate(dayKeys[bestI]))}`]);
  if (goal) {
    rows.push(['Дней с выполненной целью', `${goalDays} из ${stats.days}`]);
    rows.push(['Серия', `${streak} ${plural(streak, 'день', 'дня', 'дней')}`]);
  }

  el.innerHTML = `
    <div class="seg">${[7, 30, 90].map((d) =>
      `<button data-days="${d}" class="${stats.days === d ? 'active' : ''}">${d} дней</button>`).join('')}</div>
    <select class="full" id="statsAction">
      <option value="">Все действия</option>
      ${actions.map((a) => `<option value="${a.id}" ${a.id === stats.action ? 'selected' : ''}>${esc(a.emoji)} ${esc(a.name)}</option>`).join('')}
    </select>
    <div class="section-title"><span>По дням</span></div>
    <div class="card chart">
      ${total ? chartSVG(dayKeys, per, actions, goal) : '<p class="hint">Нет отметок за период</p>'}
      ${total ? legend : ''}
    </div>
    <div class="section-title"><span>Итоги</span></div>
    <div class="card">${rows.map(([k, v]) =>
      `<div class="row"><span class="grow">${k}</span><span class="val">${v}</span></div>`).join('')}</div>`;
}

function niceStep(max) {
  const raw = max / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return Math.max(1, (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p);
}

function chartSVG(dayKeys, per, actions, goal) {
  const W = 340, H = 220, L = 28, R = 6, T = 12, B = 22;
  const pw = W - L - R, ph = H - T - B;
  const totals = dayKeys.map((k) => Object.values(per[k]).reduce((s, v) => s + v, 0));
  let maxY = Math.max(1, goal, ...totals);
  const step = niceStep(maxY);
  maxY = Math.ceil(maxY / step) * step;
  const y = (v) => T + ph - (v / maxY) * ph;
  const n = dayKeys.length;
  const bw = pw / n;
  const barW = Math.max(1.5, bw * 0.68);

  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="График по дням">`;
  for (let v = 0; v <= maxY; v += step) {
    s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" stroke-opacity=".12"/>`;
    s += `<text x="${L - 5}" y="${y(v) + 3.5}" font-size="10" text-anchor="end" fill="currentColor" fill-opacity=".55">${v}</text>`;
  }
  dayKeys.forEach((k, i) => {
    let acc = 0;
    const x = L + i * bw + (bw - barW) / 2;
    for (const a of actions) {
      const c = per[k][a.id];
      if (!c) continue;
      const y0 = y(acc), y1 = y(acc + c);
      s += `<rect x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${(y0 - y1).toFixed(1)}" fill="${a.color}" rx="${Math.min(3, barW / 3).toFixed(1)}"/>`;
      acc += c;
    }
  });
  const every = Math.ceil(n / 6);
  dayKeys.forEach((k, i) => {
    if ((n - 1 - i) % every !== 0) return;
    const d = keyToDate(k);
    const label = n <= 7 ? cap(fmtWeekday.format(d)) : fmtShort.format(d).replace('.', '');
    s += `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${H - 6}" font-size="10" text-anchor="middle" fill="currentColor" fill-opacity=".55">${esc(label)}</text>`;
  });
  if (goal) {
    s += `<line x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}" stroke="currentColor" stroke-opacity=".6" stroke-dasharray="5 4"/>`;
    s += `<text x="${L + 4}" y="${y(goal) - 4}" font-size="10" fill="currentColor" fill-opacity=".75">цель ${goal}</text>`;
  }
  return s + '</svg>';
}

function renderHistory() {
  const el = $('#view-history');
  const tools = `
    <div class="actions-row">
      <button class="btn secondary" data-h="csv">Экспорт CSV</button>
      <button class="btn secondary" data-h="backup">Копия</button>
      <button class="btn secondary" data-h="restore">Восстановить</button>
    </div>
    <p class="hint" style="margin:4px 0 0">«Копия» — файл со всеми данными. Сохраните его в «Файлы»,
      чтобы не потерять историю при смене телефона.</p>`;

  const byDay = new Map();
  const evs = [...state.events].sort((a, b) => b.t - a.t);
  for (const e of evs) {
    if (!actionById(e.a)) continue;
    const k = dayKey(e.t);
    if (!byDay.has(k)) byDay.set(k, {});
    const m = byDay.get(k);
    m[e.a] = (m[e.a] || 0) + 1;
  }
  if (!byDay.size) {
    el.innerHTML = tools + `
      <div class="empty">
        <div class="big">🗓</div>
        <p><b>Истории пока нет</b><br>Отмечайте действия на вкладке «Сегодня».</p>
      </div>`;
    return;
  }
  const order = sortedActions();
  el.innerHTML = tools + [...byDay.entries()].map(([k, m]) => {
    const total = Object.values(m).reduce((s, v) => s + v, 0);
    const rows = order.filter((a) => m[a.id]).map((a) => `
      <div class="row">
        <span>${esc(a.emoji)}</span>
        <span class="grow">${esc(a.name)}</span>
        <span class="val" style="color:${a.color}">${m[a.id]}${a.goal ? ` / ${a.goal}` : ''}</span>
      </div>`).join('');
    return `<div class="section-title"><span>${esc(cap(fmtDay.format(keyToDate(k))))}</span><span>всего ${total}</span></div>
      <div class="card">${rows}</div>`;
  }).join('');
}

// ===== Тост =====
let toastTimer;
function showToast(text) {
  $('#toastText').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; lastAdded = null; }, 3000);
}

$('#toastUndo').addEventListener('click', () => {
  if (lastAdded) {
    const i = state.events.findIndex((e) => e.a === lastAdded.a && e.t === lastAdded.t);
    if (i >= 0) {
      state.events.splice(i, 1);
      save();
      render();
    }
    lastAdded = null;
  }
  $('#toast').hidden = true;
});

// ===== Меню действия =====
function openMenu(id) {
  const a = actionById(id);
  if (!a) return;
  const c = countsFor(currentDay)[id] || 0;
  const items = $('#menuItems');
  items.innerHTML = `
    <div class="title">${esc(a.emoji)} ${esc(a.name)} — сегодня ${c}</div>
    <button data-m="undo" ${c ? '' : 'disabled'}>Отменить последнее</button>
    <button data-m="edit">Изменить</button>
    <button data-m="delete" class="danger">Удалить</button>`;
  items.onclick = (ev) => {
    const b = ev.target.closest('button[data-m]');
    if (!b || b.disabled) return;
    closeMenu();
    if (b.dataset.m === 'undo') undoLast(id);
    else if (b.dataset.m === 'edit') openEditor(id);
    else deleteAction(id);
  };
  $('#menu').hidden = false;
}

function closeMenu() { $('#menu').hidden = true; }

$('#menu').addEventListener('click', (e) => { if (e.target.id === 'menu') closeMenu(); });
$('#menuCancel').addEventListener('click', closeMenu);

// ===== Редактор =====
let editing = null;
let edColor = PALETTE[0];

function openEditor(id) {
  editing = id ? actionById(id) : null;
  $('#edTitle').textContent = editing ? 'Изменить' : 'Новое действие';
  $('#edName').value = editing ? editing.name : '';
  $('#edEmoji').value = editing ? editing.emoji : '✅';
  $('#edGoal').value = editing ? editing.goal || 0 : 0;
  edColor = editing ? editing.color : PALETTE[state.actions.length % PALETTE.length];
  renderPickers();
  updateEditor();
  $('#editor').showModal();
}

function renderPickers() {
  const current = $('#edEmoji').value.trim();
  $('#edEmojiGrid').innerHTML = EMOJI.map((e) =>
    `<button type="button" data-emoji="${e}" class="${e === current ? 'sel' : ''}">${e}</button>`).join('');
  $('#edColors').innerHTML = PALETTE.map((c) =>
    `<button type="button" data-color="${c}" style="background:${c}" aria-label="Цвет">${c === edColor ? '✓' : ''}</button>`).join('');
}

function readGoal() {
  return Math.max(0, Math.min(999, parseInt($('#edGoal').value, 10) || 0));
}

function updateEditor() {
  $('#edSave').disabled = !$('#edName').value.trim();
  const g = readGoal();
  $('#edGoalText').textContent = g ? 'Цель' : 'Без цели';
}

$('#edName').addEventListener('input', updateEditor);
$('#edGoal').addEventListener('input', updateEditor);
$('#edEmoji').addEventListener('input', renderPickers);
$('#edGoalMinus').addEventListener('click', () => { $('#edGoal').value = Math.max(0, readGoal() - 1); updateEditor(); });
$('#edGoalPlus').addEventListener('click', () => { $('#edGoal').value = Math.min(999, readGoal() + 1); updateEditor(); });
$('#edEmojiGrid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-emoji]');
  if (!b) return;
  $('#edEmoji').value = b.dataset.emoji;
  renderPickers();
});
$('#edColors').addEventListener('click', (e) => {
  const b = e.target.closest('[data-color]');
  if (!b) return;
  edColor = b.dataset.color;
  renderPickers();
});
$('#edCancel').addEventListener('click', () => $('#editor').close());

$('#editorForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#edName').value.trim();
  if (!name) return;
  const raw = $('#edEmoji').value.trim();
  const emoji = raw ? firstGrapheme(raw) : '✅';
  const goal = readGoal();
  if (editing) {
    Object.assign(editing, { name, emoji, goal, color: edColor });
  } else {
    const order = state.actions.reduce((m, a) => Math.max(m, a.order), -1) + 1;
    state.actions.push({ id: uid(), name, emoji, goal, color: edColor, order, createdAt: Date.now() });
  }
  save();
  $('#editor').close();
  render();
});

// ===== Экспорт / копия =====
async function shareOrDownload(filename, mime, content) {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], filename, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;     // пользователь закрыл меню «Поделиться»
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const csvField = (s) => (/[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);

function exportCSV() {
  const lines = ['Дата;Время;Действие;Эмодзи'];
  const evs = [...state.events].sort((a, b) => a.t - b.t);
  for (const e of evs) {
    const a = actionById(e.a);
    if (!a) continue;
    const d = new Date(e.t);
    lines.push([
      `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`,
      `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
      csvField(a.name),
      csvField(a.emoji),
    ].join(';'));
  }
  // BOM + «;» — чтобы Excel сразу открыл кириллицу и разложил по колонкам.
  shareOrDownload(`История действий ${currentDay}.csv`, 'text/csv', '\uFEFF' + lines.join('\r\n'));
}

function exportBackup() {
  const data = { app: 'ActionCounter', version: 1, exportedAt: new Date().toISOString(),
                 actions: state.actions, events: state.events };
  shareOrDownload(`Счётчик-копия ${currentDay}.json`, 'application/json', JSON.stringify(data));
}

$('#importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.actions) || !Array.isArray(data.events)) throw new Error('это не файл копии счётчика');
    const actions = data.actions.filter((a) => a && typeof a.id === 'string' && typeof a.name === 'string');
    const ids = new Set(actions.map((a) => a.id));
    const events = data.events.filter((ev) => ev && ids.has(ev.a) && typeof ev.t === 'number');
    const ok = confirm(`Восстановить из копии?\n\nСейчас: ${state.actions.length} действий, ${state.events.length} отметок.\n` +
                       `В копии: ${actions.length} действий, ${events.length} отметок.\n\nТекущие данные будут заменены.`);
    if (!ok) return;
    state = { actions, events };
    save();
    render();
    alert('Данные восстановлены.');
  } catch (err) {
    alert('Не удалось прочитать файл: ' + err.message);
  }
});

// ===== События =====
$('#addBtn').addEventListener('click', () => openEditor(null));

document.querySelector('nav.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  tab = b.dataset.tab;
  render();
  window.scrollTo(0, 0);
});

$('#view-today').addEventListener('click', (e) => {
  const more = e.target.closest('[data-more]');
  if (more) { openMenu(more.dataset.more); return; }
  const act = e.target.closest('[data-act]');
  if (act) {
    if (act.dataset.act === 'add') openEditor(null);
    if (act.dataset.act === 'hideHint') { localStorage.setItem(HINT_KEY, '1'); render(); }
    return;
  }
  const tile = e.target.closest('.tile');
  if (tile) increment(tile.dataset.id);
});

$('#view-stats').addEventListener('click', (e) => {
  const b = e.target.closest('[data-days]');
  if (!b) return;
  stats.days = Number(b.dataset.days);
  renderStats();
});
$('#view-stats').addEventListener('change', (e) => {
  if (e.target.id !== 'statsAction') return;
  stats.action = e.target.value;
  renderStats();
});

$('#view-history').addEventListener('click', (e) => {
  const b = e.target.closest('[data-h]');
  if (!b) return;
  if (b.dataset.h === 'csv') exportCSV();
  else if (b.dataset.h === 'backup') exportBackup();
  else $('#importFile').click();
});

// Смена дня: проверяем раз в 30 с и при возврате в приложение.
function checkDay() {
  const k = dayKey(Date.now());
  if (k !== currentDay) { currentDay = k; render(); }
}
setInterval(checkDay, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });

// Изменения из другой вкладки браузера.
window.addEventListener('storage', (e) => {
  if (e.key === STORE_KEY) { state = load(); render(); }
});

// Попросить браузер не вытеснять данные.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// Офлайн-работа.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

render();
