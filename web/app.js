'use strict';

// ===== Данные =====
// localStorage телефона: { actions: [...], events: [{a: id, t: ms}] }
// action: { id, name, emoji, color, order, createdAt,
//           schedule: {type:'daily'} | {type:'weekdays', days:[1..7]} |
//                     {type:'interval', every:N, start:'YYYY-MM-DD'} | {type:'weekly', times:N},
//           perDay: сколько раз в запланированный день (>=1),
//           monthGoal: null — цель на месяц из расписания, число — задана вручную }
const STORE_KEY = 'actioncounter.v1';
const HINT_KEY = 'actioncounter.installHintHidden';
const PALETTE = ['#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2',
                 '#ff453a', '#40c8e0', '#5e5ce6', '#66d4cf', '#ac8e68'];
const EMOJI = ['✅', '💧', '☕️', '🚶', '🏃', '💪', '📖', '🧘',
               '🍎', '🚭', '📞', '✉️', '💊', '🦷', '😴', '🎯'];
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const $ = (sel) => document.querySelector(sel);

let state = load();
let tab = 'today';
let sorting = false;                // режим «Изменить порядок» на экране «Сегодня»
const stats = { mode: 'month', action: '', monthOffset: 0 };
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

const daysBetween = (k1, k2) => Math.round((keyToDate(k2) - keyToDate(k1)) / 864e5);
const isoWeekday = (date) => ((date.getDay() + 6) % 7) + 1;      // Пн = 1 … Вс = 7

function monthKeys(y, m0) {
  const n = new Date(y, m0 + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => dayKey(new Date(y, m0, i + 1)));
}

function weekBounds(k) {
  const d = keyToDate(k);
  const start = addDays(d, -(isoWeekday(d) - 1));
  return [dayKey(start), dayKey(addDays(start, 6))];
}

const fmtTitle = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtDay = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const fmtNext = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtWeekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' });
const fmtMonth = new Intl.DateTimeFormat('ru-RU', { month: 'long' });

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const monthTitle = (y, m0) => cap(fmtMonth.format(new Date(y, m0, 1)));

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

/** Индекс: действие → (день → число отметок). Строится один раз на отрисовку. */
function buildIndex() {
  const idx = new Map();
  for (const e of state.events) {
    let m = idx.get(e.a);
    if (!m) { m = new Map(); idx.set(e.a, m); }
    const k = dayKey(e.t);
    m.set(k, (m.get(k) || 0) + qty(e));
  }
  return idx;
}

/** Количество в отметке (старые отметки без n — это 1). */
const qty = (e) => (e.n > 0 ? e.n : 1);

/** Дробные количества (км, л): храним с точностью до сотых. */
const round2 = (x) => Math.round(x * 100) / 100;
const EPS = 1e-9;
const fmtNum = (x) => round2(x).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
/** «5,5» / «5.5» / «1 000» → число. */
const parseNum = (v) => parseFloat(String(v).replace(/[\s\u00a0]/g, '').replace(',', '.'));

const UNITS = ['раз', 'шт', 'повт.', 'км', 'л', 'мин'];
const unitOf = (a) => (a.unit && String(a.unit).trim()) || 'раз';
/** Число с единицей; «раз» на плитках не пишем — и так понятно. */
const withUnit = (x, a, keepRaz) => {
  const u = unitOf(a);
  return u === 'раз' && !keepRaz ? fmtNum(x) : `${fmtNum(x)} ${u}`;
};

/** Сколько разных дней с отметками в диапазоне. */
function rangeDays(idx, id, from, to) {
  const m = idx.get(id);
  if (!m) return 0;
  let n = 0;
  for (const k of m.keys()) if (k >= from && k <= to) n++;
  return n;
}

const stepOf = (a) => (a.step > 0 ? a.step : 1);

const cnt = (idx, id, k) => (idx.get(id) && idx.get(id).get(k)) || 0;

function rangeCount(idx, id, from, to) {
  const m = idx.get(id);
  if (!m) return 0;
  let n = 0;
  for (const [k, v] of m) if (k >= from && k <= to) n += v;
  return n;
}

// ===== Расписание и цели =====
function scheduleOf(a) {
  const s = a.schedule;
  return s && s.type ? s : { type: 'daily' };
}

/** Сколько раз в запланированный день (старое поле goal — дневная цель — переносится сюда). */
const perDayOf = (a) => (a.perDay > 0 ? a.perDay : (a.goal > 0 ? a.goal : 1));

function isScheduledOn(a, k) {
  const s = scheduleOf(a);
  switch (s.type) {
    case 'weekdays': return s.days.includes(isoWeekday(keyToDate(k)));
    case 'interval': {
      const diff = daysBetween(s.start, k);
      return diff >= 0 && diff % s.every === 0;
    }
    default: return true;     // daily; weekly — гибко, любой день
  }
}

/** Цель на месяц по расписанию: запланированные дни × раз в день (недельное — N × дней/7). */
function autoMonthGoal(a, y, m0) {
  const s = scheduleOf(a);
  const keys = monthKeys(y, m0);
  if (s.type === 'weekly') return Math.round((s.times * keys.length) / 7) * perDayOf(a);
  return round2(keys.filter((k) => isScheduledOn(a, k)).length * perDayOf(a));
}

const monthGoalOf = (a, y, m0) => (a.monthGoal > 0 ? a.monthGoal : autoMonthGoal(a, y, m0));

/** Сколько должно быть по плану к дню uptoKey включительно (чтобы видеть «отстаю/опережаю»). */
function plannedUpTo(a, y, m0, uptoKey) {
  const keys = monthKeys(y, m0);
  const past = keys.filter((k) => k <= uptoKey);
  if (a.monthGoal > 0) return round2((a.monthGoal * past.length) / keys.length);
  const s = scheduleOf(a);
  if (s.type === 'weekly') return Math.round((s.times * past.length) / 7) * perDayOf(a);
  return round2(past.filter((k) => isScheduledOn(a, k)).length * perDayOf(a));
}

function inPlanToday(a, idx) {
  const s = scheduleOf(a);
  if (s.type === 'weekly') {
    const [f, t] = weekBounds(currentDay);
    return rangeDays(idx, a.id, f, t) < s.times || cnt(idx, a.id, currentDay) > 0;
  }
  return isScheduledOn(a, currentDay);
}

function nextScheduled(a, fromKey) {
  if (scheduleOf(a).type === 'weekly') return null;
  const from = keyToDate(fromKey);
  for (let i = 1; i <= 400; i++) {
    const k = dayKey(addDays(from, i));
    if (isScheduledOn(a, k)) return k;
  }
  return null;
}

function scheduleLabel(s) {
  switch (s.type) {
    case 'weekdays': {
      const d = [...s.days].sort((x, y) => x - y).join(',');
      if (d === '1,2,3,4,5,6,7') return 'Каждый день';
      if (d === '1,2,3,4,5') return 'По будням';
      if (d === '6,7') return 'По выходным';
      return s.days.slice().sort((x, y) => x - y).map((n) => WD[n - 1]).join(', ');
    }
    case 'interval':
      return s.every === 2 ? 'Через день' : `Раз в ${s.every} ${plural(s.every, 'день', 'дня', 'дней')}`;
    case 'weekly':
      return `${s.times} ${plural(s.times, 'раз', 'раза', 'раз')} в неделю`;
    default:
      return 'Каждый день';
  }
}

/** Серия: сколько запланированных дней (или недель) подряд план выполнен. Сегодня/эта неделя не рвут серию. */
function streakOf(a, idx) {
  const s = scheduleOf(a);
  const created = dayKey(a.createdAt || 0);
  const today = keyToDate(currentDay);
  let n = 0;
  if (s.type === 'weekly') {
    for (let i = 0; i < 260; i++) {
      const [f, t] = weekBounds(dayKey(addDays(today, -7 * i)));
      if (t < created) break;
      if (rangeDays(idx, a.id, f, t) >= s.times) n++;
      else if (i === 0) continue;
      else break;
    }
    return n;
  }
  const per = perDayOf(a);
  for (let i = 0; i < 1000; i++) {
    const k = dayKey(addDays(today, -i));
    if (k < created) break;
    if (!isScheduledOn(a, k)) continue;
    if (cnt(idx, a.id, k) + EPS >= per) n++;
    else if (i === 0) continue;
    else break;
  }
  return n;
}

// ===== Действия пользователя =====
function increment(id, amount) {
  const a = actionById(id);
  if (!a) return;
  const n = Math.max(0.01, round2(amount || stepOf(a)));
  const t = Date.now();
  state.events.push(n !== 1 ? { a: id, t, n } : { a: id, t });
  save();
  lastAdded = { a: id, t };
  render();
  showToast(`+${withUnit(n, a)}  ${a.emoji} ${a.name}`);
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
  $('#addBtn').style.display = tab === 'today' && !sorting ? '' : 'none';
  const sortBtn = $('#sortBtn');
  sortBtn.style.display = tab === 'today' && (sorting || state.actions.length > 1) ? '' : 'none';
  sortBtn.textContent = sorting ? 'Готово' : '⇅';
  sortBtn.className = sorting ? 'pill-btn' : 'icon-btn';
  sortBtn.setAttribute('aria-label', sorting ? 'Готово' : 'Изменить порядок');
  for (const t of ['today', 'stats', 'history']) $('#view-' + t).hidden = t !== tab;
  document.querySelectorAll('nav.tabs button').forEach((b) =>
    b.classList.toggle('active', b.dataset.tab === tab));

  if (tab === 'today') renderToday();
  else if (tab === 'stats') renderStats();
  else { renderHistory(); updatePushCard(); }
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
        <p><b>Действий пока нет</b><br>Добавьте то, что хотите считать, и задайте расписание.</p>
        <button class="btn" data-act="add">Добавить действие</button>
      </div>`;
    return;
  }

  if (sorting) {
    el.innerHTML = `
      <p class="hint" style="margin:4px 0 10px">Перетащите действие за <b>≡</b>, чтобы изменить порядок</p>
      <div class="card sort-list" id="sortList">${actions.map((a) => `
        <div class="sort-row" data-id="${a.id}">
          <span class="emoji">${esc(a.emoji)}</span>
          <span class="grow">${esc(a.name)}<small>${esc(scheduleLabel(scheduleOf(a)))}</small></span>
          <span class="handle" aria-label="Перетащить">≡</span>
        </div>`).join('')}
      </div>
      <button class="btn wide" data-act="sortDone">Готово</button>`;
    return;
  }

  const idx = buildIndex();
  const d = keyToDate(currentDay);
  const y = d.getFullYear(), m0 = d.getMonth();
  const mKeys = monthKeys(y, m0);
  const mFrom = mKeys[0], mTo = mKeys[mKeys.length - 1];
  const mName = monthTitle(y, m0);

  const planned = [], others = [];
  for (const a of actions) (inPlanToday(a, idx) ? planned : others).push(a);

  const tile = (a, inPlan) => {
    const s = scheduleOf(a);
    const c = cnt(idx, a.id, currentDay);
    const per = perDayOf(a);
    const done = inPlan && c + EPS >= per;
    const mCount = rangeCount(idx, a.id, mFrom, mTo);
    const mGoal = monthGoalOf(a, y, m0);

    let sub;
    if (s.type === 'weekly') {
      const [f, t] = weekBounds(currentDay);
      const wd = rangeDays(idx, a.id, f, t);
      sub = inPlan ? `за неделю ${wd} из ${s.times} ${plural(s.times, 'дня', 'дней', 'дней')}` : `план недели выполнен ✓`;
    } else if (inPlan) {
      sub = s.type === 'daily' ? '' : scheduleLabel(s);
    } else {
      const next = nextScheduled(a, currentDay);
      sub = next ? `след.: ${fmtNext.format(keyToDate(next))}` : '';
    }

    if (a.reminder && a.reminder.on) sub = (sub ? sub + ' · ' : '') + '🔔 ' + a.reminder.time;

    return `
      <div class="tile${done ? ' met' : ''}${inPlan ? '' : ' off'}" style="--c:${a.color}" data-id="${a.id}">
        ${done ? '<span class="badge">✓</span>' : ''}
        <button class="more" data-more="${a.id}" aria-label="Меню">⋯</button>
        <div class="emoji">${esc(a.emoji)}</div>
        <div class="name">${esc(a.name)}</div>
        <div class="count">${fmtNum(c)}${per !== 1 ? ` <small>/ ${fmtNum(per)}</small>` : ''}${unitOf(a) !== 'раз' ? ` <small>${esc(unitOf(a))}</small>` : ''}</div>
        ${sub ? `<div class="sub">${esc(sub)}</div>` : ''}
        ${mGoal > 0 ? `
          <div class="bar"><i style="width:${Math.min(100, (mCount / mGoal) * 100)}%"></i></div>
          <div class="month">${esc(mName)}: ${fmtNum(mCount)} / ${esc(withUnit(mGoal, a))}</div>` : ''}
      </div>`;
  };

  const doneCount = planned.filter((a) => {
    const c = cnt(idx, a.id, currentDay);
    return c + EPS >= perDayOf(a);
  }).length;

  let html = installHint();
  if (planned.length) {
    html += `<div class="section-title"><span>По плану на сегодня</span><span>выполнено ${doneCount} из ${planned.length}</span></div>
      <div class="grid">${planned.map((a) => tile(a, true)).join('')}</div>`;
  } else {
    html += `<div class="plan-empty">🎉 На сегодня по плану ничего нет</div>`;
  }
  if (others.length) {
    html += `<div class="section-title"><span>Не сегодня</span><span>можно отметить сверх плана</span></div>
      <div class="grid">${others.map((a) => tile(a, false)).join('')}</div>`;
  }
  html += `<p class="hint">Тап — добавить шаг (по умолчанию +1) · «⋯» — своё количество, отменить, изменить</p>`;
  el.innerHTML = html;
}

function renderStats() {
  const el = $('#view-stats');
  const actions = sortedActions();
  if (stats.action && !actionById(stats.action)) stats.action = '';
  const idx = buildIndex();
  const sel = stats.action ? actionById(stats.action) : null;
  const shown = sel ? [sel] : actions;

  // Период
  const base = keyToDate(currentDay);
  let dayKeys, monthY, monthM0;
  if (stats.mode === 'month') {
    const md = new Date(base.getFullYear(), base.getMonth() + stats.monthOffset, 1);
    monthY = md.getFullYear();
    monthM0 = md.getMonth();
    dayKeys = monthKeys(monthY, monthM0);
  } else {
    const start = addDays(base, -(stats.mode - 1));
    dayKeys = Array.from({ length: stats.mode }, (_, i) => dayKey(addDays(start, i)));
  }
  const pastKeys = dayKeys.filter((k) => k <= currentDay);

  const per = {};
  for (const k of dayKeys) {
    per[k] = {};
    for (const a of shown) {
      const c = cnt(idx, a.id, k);
      if (c) per[k][a.id] = sel ? c : 1;     // разные единицы не складываем: для всех — «сделано / нет»
    }
  }
  const totals = dayKeys.map((k) => Object.values(per[k]).reduce((s, v) => s + v, 0));
  const total = totals.reduce((s, v) => s + v, 0);

  let bestI = -1;
  totals.forEach((v, i) => { if (v > 0 && (bestI < 0 || v >= totals[bestI])) bestI = i; });

  // Отметки запланированных дней на графике (для одного действия с расписанием)
  const plannedSet = sel && ['weekdays', 'interval'].includes(scheduleOf(sel).type)
    ? new Set(dayKeys.filter((k) => isScheduledOn(sel, k))) : null;

  const usedActions = shown.filter((a) => dayKeys.some((k) => per[k][a.id]));
  const legend = !sel && usedActions.length
    ? `<div class="legend">${usedActions.map((a) =>
        `<span><i style="background:${a.color}"></i>${esc(a.emoji)} ${esc(a.name)}</span>`).join('')}</div>`
    : '';

  // Итоги
  const rows = [];
  const avg = pastKeys.length ? (total / pastKeys.length).toLocaleString('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) : null;
  const bestDate = bestI >= 0 ? fmtShort.format(keyToDate(dayKeys[bestI])) : '';
  if (sel) {
    rows.push(['Всего', withUnit(total, sel, true)]);
    if (avg) rows.push(['В среднем за день', `${avg} ${unitOf(sel)}`]);
    if (bestI >= 0) rows.push(['Лучший день', `${withUnit(totals[bestI], sel, true)} — ${bestDate}`]);
  } else {
    if (avg) rows.push(['Действий в среднем за день', avg]);
    if (bestI >= 0) rows.push(['Больше всего действий', `${totals[bestI]} — ${bestDate}`]);
  }

  if (sel) {
    const s = scheduleOf(sel);
    rows.push(['Расписание', scheduleLabel(s) + (perDayOf(sel) !== 1 || unitOf(sel) !== 'раз' ? `, по ${withUnit(perDayOf(sel), sel, true)}` : '')]);
    if (s.type === 'weekly') {
      const weeks = new Map();
      for (const k of pastKeys) { const [f, t] = weekBounds(k); weeks.set(f, t); }
      let met = 0, considered = 0;
      for (const [f, t] of weeks) {
        const ok = rangeDays(idx, sel.id, f, t) >= s.times;
        if (ok) met++;
        if (ok || t < currentDay) considered++;
      }
      rows.push(['Недель с выполненным планом', `${met} из ${considered}`]);
      const st = streakOf(sel, idx);
      rows.push(['Серия', `${st} ${plural(st, 'неделя', 'недели', 'недель')} подряд`]);
    } else {
      const p = perDayOf(sel);
      const plannedDays = pastKeys.filter((k) => isScheduledOn(sel, k) && k >= dayKey(sel.createdAt || 0));
      const doneDays = plannedDays.filter((k) => cnt(idx, sel.id, k) + EPS >= p);
      const considered = plannedDays.filter((k) => k < currentDay || cnt(idx, sel.id, k) + EPS >= p).length;
      rows.push(['Выполнено по плану', `${doneDays.length} из ${considered} ${plural(considered, 'дня', 'дней', 'дней')}`]);
      const st = streakOf(sel, idx);
      rows.push(['Серия', `${st} ${plural(st, 'день', 'дня', 'дней')} подряд`]);
    }
  }

  // Цели на месяц
  let goalsCard = '';
  if (stats.mode === 'month') {
    const isCurrent = stats.monthOffset === 0;
    const lastKey = dayKeys[dayKeys.length - 1];
    const goalRows = shown.map((a) => {
      const g = monthGoalOf(a, monthY, monthM0);
      const c = rangeCount(idx, a.id, dayKeys[0], lastKey);
      const pct = g ? Math.round((c / g) * 100) : 0;
      let note = '';
      if (g && isCurrent) {
        const plan = plannedUpTo(a, monthY, monthM0, currentDay);
        const diff = round2(c - plan);
        note = diff >= 0
          ? `к сегодня по плану ${fmtNum(plan)} · ${diff > 0 ? `опережаете на ${withUnit(diff, a)}` : 'идёте по плану'}`
          : `к сегодня по плану ${fmtNum(plan)} · отстаёте на ${withUnit(-diff, a)}`;
      } else if (g) {
        note = c + EPS >= g ? 'цель выполнена ✓' : `не хватило ${withUnit(g - c, a)}`;
      }
      return `
        <div class="goal-row" style="--c:${a.color}">
          <div class="goal-top">
            <span>${esc(a.emoji)}</span>
            <span class="grow">${esc(a.name)}</span>
            <span class="val">${fmtNum(c)}${g ? ` / ${esc(withUnit(g, a))}` : (unitOf(a) !== 'раз' ? ` ${esc(unitOf(a))}` : '')}</span>
            ${g ? `<span class="pct">${pct}%</span>` : ''}
          </div>
          ${g ? `<div class="bar wide"><i style="width:${Math.min(100, pct)}%"></i></div>` : ''}
          ${note ? `<div class="note">${note}${a.monthGoal > 0 ? ' · цель вручную' : ''}</div>` : ''}
        </div>`;
    }).join('');
    goalsCard = `<div class="section-title"><span>Цели на месяц</span></div>
      <div class="card">${goalRows || '<p class="hint">Нет действий</p>'}</div>`;
  }

  const modes = [['month', 'Месяц'], [7, '7 дней'], [30, '30 дней'], [90, '90 дней']];
  el.innerHTML = `
    <div class="seg">${modes.map(([m, t]) =>
      `<button data-mode="${m}" class="${String(stats.mode) === String(m) ? 'active' : ''}">${t}</button>`).join('')}</div>
    ${stats.mode === 'month' ? `
      <div class="month-nav">
        <button data-mnav="-1" aria-label="Предыдущий месяц">‹</button>
        <b>${monthTitle(monthY, monthM0)} ${monthY}</b>
        <button data-mnav="1" aria-label="Следующий месяц" ${stats.monthOffset >= 0 ? 'disabled' : ''}>›</button>
      </div>` : ''}
    <select class="full" id="statsAction">
      <option value="">Все действия</option>
      ${actions.map((a) => `<option value="${a.id}" ${a.id === stats.action ? 'selected' : ''}>${esc(a.emoji)} ${esc(a.name)}</option>`).join('')}
    </select>
    ${goalsCard}
    <div class="section-title"><span>По дням</span></div>
    <div class="card chart">
      ${total || plannedSet ? chartSVG(dayKeys, per, shown, plannedSet, sel ? sel.color : null) : '<p class="hint">Нет отметок за период</p>'}
      ${total ? legend : ''}
      ${plannedSet ? '<div class="legend"><span><i class="dot" style="background:' + sel.color + '"></i>день по плану</span></div>' : ''}
    </div>
    <div class="section-title"><span>Итоги</span></div>
    <div class="card">${rows.map(([k, v]) =>
      `<div class="row"><span class="grow">${k}</span><span class="val">${esc(v)}</span></div>`).join('')}</div>`;
}

function niceStep(max) {
  const raw = max / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return Math.max(1, (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p);
}

function chartSVG(dayKeys, per, actions, plannedSet, dotColor) {
  const W = 340, H = 226, L = 28, R = 6, T = 12, B = 30;
  const pw = W - L - R, ph = H - T - B;
  const totals = dayKeys.map((k) => Object.values(per[k]).reduce((s, v) => s + v, 0));
  let maxY = Math.max(1, ...totals);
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
    if (plannedSet && plannedSet.has(k)) {
      s += `<circle cx="${(L + i * bw + bw / 2).toFixed(1)}" cy="${T + ph + 6}" r="${Math.min(2.6, bw / 3).toFixed(1)}" fill="${dotColor}"/>`;
    }
    if (k === currentDay) {
      s += `<line x1="${(L + i * bw + bw / 2).toFixed(1)}" x2="${(L + i * bw + bw / 2).toFixed(1)}" y1="${T}" y2="${T + ph}" stroke="currentColor" stroke-opacity=".18" stroke-dasharray="2 3"/>`;
    }
  });
  const every = Math.ceil(n / 6);
  dayKeys.forEach((k, i) => {
    if ((n - 1 - i) % every !== 0) return;
    const d = keyToDate(k);
    const label = n <= 7 ? cap(fmtWeekday.format(d)) : fmtShort.format(d).replace('.', '');
    s += `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${H - 4}" font-size="10" text-anchor="middle" fill="currentColor" fill-opacity=".55">${esc(label)}</text>`;
  });
  return s + '</svg>';
}

function renderHistory() {
  const el = $('#view-history');
  const tools = pushCardHTML() + `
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
    m[e.a] = (m[e.a] || 0) + qty(e);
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
    const rows = order.filter((a) => m[a.id]).map((a) => {
      const p = perDayOf(a);
      const showPer = p !== 1;
      return `
      <div class="row">
        <span>${esc(a.emoji)}</span>
        <span class="grow">${esc(a.name)}</span>
        <span class="val" style="color:${a.color}">${fmtNum(m[a.id])}${showPer ? ` / ${fmtNum(p)}` : ''}${unitOf(a) !== 'раз' ? ` ${esc(unitOf(a))}` : ''}</span>
      </div>`;
    }).join('');
    const nAct = order.filter((a) => m[a.id]).length;
    return `<div class="section-title"><span>${esc(cap(fmtDay.format(keyToDate(k))))}</span><span>${nAct} ${plural(nAct, 'действие', 'действия', 'действий')}</span></div>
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
  const c = cnt(buildIndex(), id, currentDay);
  let last = null;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = state.events[i];
    if (e.a === id && dayKey(e.t) === currentDay) { last = e; break; }
  }
  const items = $('#menuItems');
  items.innerHTML = `
    <div class="title">${esc(a.emoji)} ${esc(a.name)} — сегодня ${c}<br>${esc(scheduleLabel(scheduleOf(a)))}</div>
    <button data-m="qty">Добавить количество…</button>
    <button data-m="undo" ${c ? '' : 'disabled'}>Отменить последнее${last ? ` (+${esc(withUnit(qty(last), a))})` : ''}</button>
    <button data-m="edit">Изменить</button>
    ${state.actions.length > 1 ? '<button data-m="sort">Изменить порядок</button>' : ''}
    <button data-m="delete" class="danger">Удалить</button>`;
  items.onclick = (ev) => {
    const b = ev.target.closest('button[data-m]');
    if (!b || b.disabled) return;
    closeMenu();
    if (b.dataset.m === 'qty') askQuantity(id);
    else if (b.dataset.m === 'undo') undoLast(id);
    else if (b.dataset.m === 'edit') openEditor(id);
    else if (b.dataset.m === 'sort') setSorting(true);
    else deleteAction(id);
  };
  $('#menu').hidden = false;
}

function askQuantity(id) {
  const a = actionById(id);
  if (!a) return;
  const answer = prompt(`${a.emoji} ${a.name}\nСколько добавить (${unitOf(a)})?`, fmtNum(stepOf(a)));
  if (answer == null) return;
  const n = round2(parseNum(answer));
  if (!Number.isFinite(n) || n <= 0) { alert('Нужно число больше нуля, например 25 или 5,5.'); return; }
  increment(id, Math.min(n, 1000000));
}

function closeMenu() { $('#menu').hidden = true; }

$('#menu').addEventListener('click', (e) => { if (e.target.id === 'menu') closeMenu(); });
$('#menuCancel').addEventListener('click', closeMenu);

// ===== Редактор =====
let editing = null;
const ed = {
  color: PALETTE[0],
  type: 'daily',
  days: new Set([1, 3, 5]),
  every: 2,
  start: '',
  times: 1,
  perDay: 1,
  step: 1,
  unit: 'раз',
  remOn: false,
  remTime: '20:00',
  monthManual: null,     // null — цель из расписания
};

function openEditor(id) {
  editing = id ? actionById(id) : null;
  const s = editing ? scheduleOf(editing) : { type: 'daily' };
  $('#edTitle').textContent = editing ? 'Изменить' : 'Новое действие';
  $('#edName').value = editing ? editing.name : '';
  $('#edEmoji').value = editing ? editing.emoji : '✅';
  ed.color = editing ? editing.color : PALETTE[state.actions.length % PALETTE.length];
  ed.type = s.type;
  ed.days = new Set(s.type === 'weekdays' ? s.days : [1, 3, 5]);
  ed.every = s.type === 'interval' ? s.every : 2;
  ed.start = s.type === 'interval' ? s.start : currentDay;
  ed.times = s.type === 'weekly' ? s.times : 1;
  ed.perDay = editing ? perDayOf(editing) : 1;
  ed.step = editing ? stepOf(editing) : 1;
  ed.unit = editing ? unitOf(editing) : 'раз';
  ed.remOn = !!(editing && editing.reminder && editing.reminder.on);
  ed.remTime = (editing && editing.reminder && editing.reminder.time) || '20:00';
  $('#edUnitCustom').value = UNITS.includes(ed.unit) ? '' : ed.unit;
  ed.monthManual = editing && editing.monthGoal > 0 ? editing.monthGoal : null;
  renderPickers();
  updateEditor();
  $('#editor').showModal();
  $('.sheet-body').scrollTop = 0;
}

function editorSchedule() {
  switch (ed.type) {
    case 'weekdays': return { type: 'weekdays', days: [...ed.days].sort((x, y) => x - y) };
    case 'interval': return { type: 'interval', every: ed.every, start: ed.start || currentDay };
    case 'weekly': return { type: 'weekly', times: ed.times };
    default: return { type: 'daily' };
  }
}

function renderPickers() {
  const current = $('#edEmoji').value.trim();
  $('#edEmojiGrid').innerHTML = EMOJI.map((e) =>
    `<button type="button" data-emoji="${e}" class="${e === current ? 'sel' : ''}">${e}</button>`).join('');
  $('#edColors').innerHTML = PALETTE.map((c) =>
    `<button type="button" data-color="${c}" style="background:${c}" aria-label="Цвет">${c === ed.color ? '✓' : ''}</button>`).join('');
}

function updateEditor() {
  // Тип расписания
  document.querySelectorAll('#edSchedType button').forEach((b) =>
    b.classList.toggle('active', b.dataset.st === ed.type));
  $('#edPanelWeekdays').hidden = ed.type !== 'weekdays';
  $('#edPanelInterval').hidden = ed.type !== 'interval';
  $('#edPanelWeekly').hidden = ed.type !== 'weekly';

  document.querySelectorAll('#edDays button').forEach((b) =>
    b.classList.toggle('active', ed.days.has(Number(b.dataset.d))));
  $('#edEvery').value = ed.every;
  $('#edEveryText').textContent = ed.every === 2 ? 'Через день' : `Раз в ${ed.every} ${plural(ed.every, 'день', 'дня', 'дней')}`;
  $('#edStart').value = ed.start || currentDay;
  $('#edTimes').value = ed.times;
  $('#edTimesText').textContent = `${ed.times} ${plural(ed.times, 'раз', 'раза', 'раз')} в неделю`;
  $('#edPerDay').value = fmtNum(ed.perDay);
  $('#edStep').value = fmtNum(ed.step);
  const custom = !UNITS.includes(ed.unit);
  document.querySelectorAll('#edUnits button').forEach((b) =>
    b.classList.toggle('active', b.dataset.unit === (custom ? '*' : ed.unit)));
  $('#edUnitCustom').hidden = !custom;
  $('#edRemOn').checked = ed.remOn;
  $('#edRemTime').value = ed.remTime;
  $('#edRemTimeRow').hidden = !ed.remOn;
  document.querySelectorAll('.unit-label').forEach((el) => { el.textContent = ed.unit; });

  // Ближайшие даты
  const tmp = { schedule: editorSchedule(), perDay: ed.perDay };
  let hint = '';
  if (ed.type === 'weekly') {
    hint = 'В любые дни недели. Пока план недели не выполнен — действие в списке «По плану».';
  } else if (ed.type !== 'daily') {
    const list = [];
    for (let i = 0; i < 120 && list.length < 4; i++) {
      const k = dayKey(addDays(keyToDate(currentDay), i));
      if (isScheduledOn(tmp, k)) list.push(i === 0 ? 'сегодня' : fmtNext.format(keyToDate(k)));
    }
    hint = list.length ? 'Ближайшие: ' + list.join(', ') : 'Нет ближайших дат';
  }
  $('#edSchedHint').textContent = hint;
  $('#edSchedHint').hidden = !hint;

  // Цель на месяц
  const d = keyToDate(currentDay);
  const auto = autoMonthGoal(tmp, d.getFullYear(), d.getMonth());
  const mName = monthTitle(d.getFullYear(), d.getMonth()).toLowerCase();
  $('#edMonth').value = fmtNum(ed.monthManual != null ? ed.monthManual : auto);
  $('#edMonthNote').innerHTML = ed.monthManual != null
    ? `Задана вручную. По расписанию на ${mName} было бы ${esc(endDot(`${fmtNum(auto)} ${ed.unit}`))} <button type="button" class="link" id="edMonthReset">Вернуть расчёт</button>`
    : `Считается по расписанию: на ${mName} — ${esc(endDot(`${fmtNum(auto)} ${ed.unit}`))} Можно поправить.`;

  // Готово
  const nameOk = !!$('#edName').value.trim();
  const daysOk = ed.type !== 'weekdays' || ed.days.size > 0;
  $('#edSave').disabled = !(nameOk && daysOk);
}

/** Точка в конце фразы, но без «повт..». */
const endDot = (str) => (str.endsWith('.') ? str : str + '.');

function clampInt(v, min, max, dflt) {
  const n = parseInt(v, 10);
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : dflt));
}

$('#edName').addEventListener('input', updateEditor);
$('#edEmoji').addEventListener('input', renderPickers);

$('#edSchedType').addEventListener('click', (e) => {
  const b = e.target.closest('[data-st]');
  if (!b) return;
  ed.type = b.dataset.st;
  updateEditor();
});
$('#edDays').addEventListener('click', (e) => {
  const b = e.target.closest('[data-d]');
  if (!b) return;
  const n = Number(b.dataset.d);
  if (ed.days.has(n)) ed.days.delete(n); else ed.days.add(n);
  updateEditor();
});
$('#edDayPresets').addEventListener('click', (e) => {
  const b = e.target.closest('[data-preset]');
  if (!b) return;
  ed.days = new Set({ work: [1, 2, 3, 4, 5], weekend: [6, 7], all: [1, 2, 3, 4, 5, 6, 7] }[b.dataset.preset]);
  updateEditor();
});

// Степперы: [поле, свойство ed, min, max]
const STEPPERS = {
  Every: ['every', 2, 60],
  Times: ['times', 1, 7],
  PerDay: ['perDay', 0.01, 100000],
  Step: ['step', 0.01, 10000],
};
for (const [name, [prop, min, max]] of Object.entries(STEPPERS)) {
  const isInt = Number.isInteger(min);
  const norm = (x) => Math.max(min, Math.min(max, isInt ? Math.round(x) : round2(x)));
  $('#ed' + name).addEventListener('change', (e) => {
    const v = parseNum(e.target.value);
    ed[prop] = norm(Number.isFinite(v) ? v : min);
    updateEditor();
  });
  // ±1, но из дробного (0,25) «−» ведёт к минимуму, а не в ноль
  $('#ed' + name + 'Minus').addEventListener('click', () => { ed[prop] = norm(ed[prop] > 1 ? ed[prop] - 1 : min); updateEditor(); });
  $('#ed' + name + 'Plus').addEventListener('click', () => { ed[prop] = norm(ed[prop] < 1 && !isInt ? 1 : ed[prop] + 1); updateEditor(); });
}
$('#edUnits').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unit]');
  if (!b) return;
  if (b.dataset.unit === '*') {
    ed.unit = $('#edUnitCustom').value.trim() || 'ед.';
    updateEditor();
    $('#edUnitCustom').focus();
    return;
  }
  ed.unit = b.dataset.unit;
  updateEditor();
});
$('#edUnitCustom').addEventListener('input', (e) => {
  ed.unit = e.target.value.trim() || 'ед.';
  if (UNITS.includes(ed.unit)) ed.unit += ' ';   // не «перепрыгивать» на кнопку, пока человек печатает
  document.querySelectorAll('.unit-label').forEach((el) => { el.textContent = ed.unit; });
});
$('#edRemOn').addEventListener('change', (e) => { ed.remOn = e.target.checked; updateEditor(); });
$('#edRemTime').addEventListener('change', (e) => { ed.remTime = e.target.value || '20:00'; });
$('#edStart').addEventListener('change', (e) => { ed.start = e.target.value || currentDay; updateEditor(); });

const currentMonthValue = () => {
  const v = parseNum($('#edMonth').value);
  return Number.isFinite(v) ? Math.max(0, Math.min(10000000, round2(v))) : 0;
};
$('#edMonth').addEventListener('change', () => { ed.monthManual = currentMonthValue(); updateEditor(); });
$('#edMonthMinus').addEventListener('click', () => { ed.monthManual = Math.max(0, currentMonthValue() - 1); updateEditor(); });
$('#edMonthPlus').addEventListener('click', () => { ed.monthManual = Math.min(10000000, currentMonthValue() + 1); updateEditor(); });
$('#edMonthNote').addEventListener('click', (e) => {
  if (e.target.id === 'edMonthReset') { ed.monthManual = null; updateEditor(); }
});

$('#edEmojiGrid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-emoji]');
  if (!b) return;
  $('#edEmoji').value = b.dataset.emoji;
  renderPickers();
});
$('#edColors').addEventListener('click', (e) => {
  const b = e.target.closest('[data-color]');
  if (!b) return;
  ed.color = b.dataset.color;
  renderPickers();
});
$('#edCancel').addEventListener('click', () => $('#editor').close());

$('#editorForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('#edSave').disabled) return;
  const name = $('#edName').value.trim();
  const raw = $('#edEmoji').value.trim();
  const fields = {
    name,
    emoji: raw ? firstGrapheme(raw) : '✅',
    color: ed.color,
    schedule: editorSchedule(),
    perDay: ed.perDay,
    step: ed.step,
    unit: ed.unit.trim() || 'раз',
    reminder: { on: ed.remOn, time: ed.remTime },
    monthGoal: ed.monthManual != null ? ed.monthManual : null,
  };
  if (editing) {
    Object.assign(editing, fields);
    delete editing.goal;            // старое поле «цель на день» больше не используется
  } else {
    const order = state.actions.reduce((m, a) => Math.max(m, a.order), -1) + 1;
    state.actions.push({ id: uid(), order, createdAt: Date.now(), ...fields });
  }
  save();
  $('#editor').close();
  render();
});

// ===== Напоминания (Web Push через GitHub Actions) =====
const PUSH_PUBLIC_KEY = 'BGj_XQfPkisIpKzj8cncCY7lawUvyhBjUTki94npmZuv2r1_utvJo7kxIQvwcDfBAxK0beb8MJOedQUMfE8SCwQ';
const PUSH_COPIED_KEY = 'actioncounter.pushConfigCopied';
const SECRETS_URL = 'https://github.com/akiorus/ActionCounter/settings/secrets/actions';
let pushSub = null;          // подписка этого телефона (JSON), если уведомления включены

function b64uToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

const remindersOn = () => sortedActions().filter((a) => a.reminder && a.reminder.on);

function buildPushConfig(sub) {
  return {
    v: 1,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    subscription: sub,
    reminders: remindersOn().map((a) => {
      const s = scheduleOf(a);
      return {
        id: a.id,
        time: a.reminder.time || '20:00',
        schedule: s,
        title: `${a.emoji} ${a.name}`,
        body: s.type === 'weekly'
          ? `План: ${scheduleLabel(s)}, по ${withUnit(perDayOf(a), a, true)}`
          : `По плану сегодня: ${withUnit(perDayOf(a), a, true)}`,
      };
    }),
  };
}

function pushCardHTML() {
  const n = remindersOn().length;
  return `
    <div class="section-title" style="margin-top:4px"><span>🔔 Напоминания</span>
      <span>${n ? `${n} ${plural(n, 'действие', 'действия', 'действий')}` : 'не заданы'}</span></div>
    <div class="card push-card">
      <div class="push-status" id="pushStatus">Проверяю…</div>
      <div class="actions-row" id="pushBtns"></div>
      <div class="push-help" id="pushHelp"></div>
    </div>
    <div class="section-title"><span>Данные</span></div>`;
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
}

async function updatePushCard() {
  const st = $('#pushStatus');
  if (!st) return;
  const btns = $('#pushBtns'), help = $('#pushHelp');
  const set = (status, buttons, helpHtml) => { st.innerHTML = status; btns.innerHTML = buttons; help.innerHTML = helpHtml || ''; };

  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) {
    set(isStandalone()
      ? 'Это устройство не поддерживает push-уведомления (нужен iOS 16.4 или новее).'
      : 'Откройте счётчик <b>с экрана «Домой»</b> — в Safari уведомления недоступны.', '');
    return;
  }
  if (Notification.permission === 'denied') {
    set('Уведомления запрещены. Разрешите: <b>Настройки → Уведомления → Счётчик</b>.', '');
    return;
  }
  const reg = await withTimeout(navigator.serviceWorker.ready, 3000);
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  pushSub = sub ? sub.toJSON() : null;
  if (!pushSub || Notification.permission !== 'granted') {
    set('Уведомления на этом iPhone не включены.',
      '<button class="btn" data-h="push-enable">Включить уведомления</button>');
    return;
  }

  const n = remindersOn().length;
  const cfg = JSON.stringify(buildPushConfig(pushSub));
  const copied = localStorage.getItem(PUSH_COPIED_KEY);
  let status = 'Уведомления на этом iPhone включены ✓';
  if (!n) status += '<br><span class="warn">Напоминаний нет: «⋯» → «Изменить» → «Напоминание».</span>';
  else if (!copied) status += '<br><span class="warn">Настройки ещё не переданы на GitHub.</span>';
  else if (copied !== cfg) status += '<br><span class="warn">Напоминания изменились — скопируйте и обновите секрет.</span>';
  else status += '<br><span class="ok">Настройки на GitHub актуальны.</span>';

  set(status,
    '<button class="btn" data-h="push-copy">Скопировать настройки для GitHub</button>',
    `<ol>
      <li>Нажмите «Скопировать настройки для GitHub».</li>
      <li>Откройте <a href="${SECRETS_URL}" target="_blank" rel="noopener">секреты репозитория</a>
        → <b>New repository secret</b> (или карандаш у <b>PUSH_CONFIG</b>, если он уже есть).</li>
      <li>Name: <b>PUSH_CONFIG</b>, в Secret вставьте скопированное → <b>Add secret</b>.</li>
    </ol>
    <p>Изменили время или расписание — повторите. Напоминание может опоздать на 5–30 минут.</p>
    <textarea id="pushCfgText" readonly hidden></textarea>`);
}

async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      alert('Без разрешения уведомления приходить не будут.');
      updatePushCard();
      return;
    }
    const reg = await withTimeout(navigator.serviceWorker.ready, 5000);
    if (!reg) throw new Error('служба приложения не запустилась — перезапустите счётчик');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(PUSH_PUBLIC_KEY) });
    }
    await updatePushCard();
  } catch (err) {
    alert('Не удалось включить уведомления: ' + err.message);
  }
}

function copyPushConfig() {
  if (!pushSub) return;
  const cfg = JSON.stringify(buildPushConfig(pushSub));
  const done = () => {
    localStorage.setItem(PUSH_COPIED_KEY, cfg);
    showToast('Скопировано. Вставьте в секрет PUSH_CONFIG');
    updatePushCard();
  };
  const manual = () => {
    // Буфер обмена недоступен — показываем текст, чтобы скопировать вручную
    const ta = $('#pushCfgText');
    ta.value = cfg;
    ta.hidden = false;
    ta.focus();
    ta.select();
    alert('Не удалось скопировать автоматически. Текст выделен ниже — скопируйте его вручную.');
    localStorage.setItem(PUSH_COPIED_KEY, cfg);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(cfg).then(done, manual);
  } else {
    manual();
  }
}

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
  const lines = ['Дата;Время;Действие;Эмодзи;Количество;Единица'];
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
      String(round2(qty(e))).replace('.', ','),
      csvField(unitOf(a)),
    ].join(';'));
  }
  // BOM + «;» — чтобы Excel сразу открыл кириллицу и разложил по колонкам.
  shareOrDownload(`История действий ${currentDay}.csv`, 'text/csv', '\uFEFF' + lines.join('\r\n'));
}

function exportBackup() {
  const data = { app: 'ActionCounter', version: 2, exportedAt: new Date().toISOString(),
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
$('#sortBtn').addEventListener('click', () => setSorting(!sorting));

function setSorting(on) {
  sorting = on;
  render();
  window.scrollTo(0, 0);
}

// ===== Перетаскивание в режиме сортировки =====
// Тянем за ≡ (у него touch-action: none — iOS не начинает прокрутку). Строка едет за пальцем,
// а в DOM переставляется на место, над серединой которого палец. Порядок сохраняем при отпускании.
let drag = null;

function placeDragged(clientY) {
  const row = drag.row;
  row.style.transform = '';
  const naturalTop = row.getBoundingClientRect().top;
  row.style.transform = `translateY(${clientY - drag.grabOffset - naturalTop}px)`;
}

$('#view-today').addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('.handle');
  if (!handle || drag) return;
  const row = handle.closest('.sort-row');
  e.preventDefault();
  try { handle.setPointerCapture(e.pointerId); } catch (err) { /* без захвата тоже работает: события всплывают */ }
  drag = { row, pointerId: e.pointerId, grabOffset: e.clientY - row.getBoundingClientRect().top };
  row.classList.add('dragging');
  if (navigator.vibrate) navigator.vibrate(8);
});

$('#view-today').addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  e.preventDefault();
  const list = drag.row.parentElement;
  const y = e.clientY;
  let before = null;
  for (const r of list.querySelectorAll('.sort-row:not(.dragging)')) {
    const b = r.getBoundingClientRect();
    if (y < b.top + b.height / 2) { before = r; break; }
  }
  if (before !== drag.row.nextElementSibling) list.insertBefore(drag.row, before);
  // Автопрокрутка у краёв экрана
  if (y < 90) window.scrollBy(0, -10);
  else if (y > window.innerHeight - 130) window.scrollBy(0, 10);
  placeDragged(y);
});

function endDrag(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const list = drag.row.parentElement;
  drag.row.classList.remove('dragging');
  drag.row.style.transform = '';
  drag = null;
  [...list.querySelectorAll('.sort-row')].forEach((r, i) => {
    const a = actionById(r.dataset.id);
    if (a) a.order = i;
  });
  save();
}
$('#view-today').addEventListener('pointerup', endDrag);
$('#view-today').addEventListener('pointercancel', endDrag);

document.querySelector('nav.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  tab = b.dataset.tab;
  sorting = false;
  render();
  window.scrollTo(0, 0);
});

$('#view-today').addEventListener('click', (e) => {
  const more = e.target.closest('[data-more]');
  if (more) { openMenu(more.dataset.more); return; }
  const act = e.target.closest('[data-act]');
  if (act) {
    if (act.dataset.act === 'add') openEditor(null);
    if (act.dataset.act === 'sortDone') setSorting(false);
    if (act.dataset.act === 'hideHint') { localStorage.setItem(HINT_KEY, '1'); render(); }
    return;
  }
  const tileEl = e.target.closest('.tile');
  if (tileEl) increment(tileEl.dataset.id);
});

$('#view-stats').addEventListener('click', (e) => {
  const m = e.target.closest('[data-mode]');
  if (m) {
    stats.mode = m.dataset.mode === 'month' ? 'month' : Number(m.dataset.mode);
    renderStats();
    return;
  }
  const nav = e.target.closest('[data-mnav]');
  if (nav && !nav.disabled) {
    stats.monthOffset = Math.min(0, stats.monthOffset + Number(nav.dataset.mnav));
    renderStats();
  }
});
$('#view-stats').addEventListener('change', (e) => {
  if (e.target.id !== 'statsAction') return;
  stats.action = e.target.value;
  renderStats();
});

$('#view-history').addEventListener('click', (e) => {
  const b = e.target.closest('[data-h]');
  if (!b) return;
  if (b.dataset.h === 'push-enable') enablePush();
  else if (b.dataset.h === 'push-copy') copyPushConfig();
  else if (b.dataset.h === 'csv') exportCSV();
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
