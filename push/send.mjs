// Отправка напоминаний счётчика (Web Push). Запускается GitHub Actions по расписанию.
//
// Секреты репозитория:
//   VAPID_PRIVATE_KEY — закрытый ключ (пара к PUBLIC_KEY ниже);
//   PUSH_CONFIG       — JSON из приложения («История → Напоминания → Скопировать настройки»):
//                       { v, tz, subscription, reminders: [{ id, time, schedule, title, body }] }
// state.json (кэш Actions) — какие напоминания уже отправлены, чтобы не слать повторно.

import fs from 'node:fs';
import webpush from 'web-push';

const PUBLIC_KEY = 'BGj_XQfPkisIpKzj8cncCY7lawUvyhBjUTki94npmZuv2r1_utvJo7kxIQvwcDfBAxK0beb8MJOedQUMfE8SCwQ';
const SUBJECT = 'https://akiorus.github.io/ActionCounter/';
const STATE_FILE = 'state.json';
const LATE_LIMIT_MIN = 180;          // опоздали больше чем на 3 часа (GitHub не запускал) — уже не шлём

const out = (k, v) => process.env.GITHUB_OUTPUT && fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return { sent: {} }; }
}

/** Местные дата и минуты от полуночи в часовом поясе телефона. */
function localNow(tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

const utcDay = (k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const isoWeekday = (k) => ((new Date(utcDay(k)).getUTCDay() + 6) % 7) + 1;

/** То же правило, что в приложении (web/app.js → isScheduledOn). */
function scheduledOn(s, k) {
  switch (s && s.type) {
    case 'weekdays': return s.days.includes(isoWeekday(k));
    case 'interval': {
      const diff = Math.round((utcDay(k) - utcDay(s.start)) / 864e5);
      return diff >= 0 && diff % s.every === 0;
    }
    default: return true;   // daily; weekly — напоминаем каждый день, прогресс на сервере неизвестен
  }
}

async function main() {
  const raw = process.env.PUSH_CONFIG;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const state = readState();
  if (!raw || !priv) {
    console.log('Секреты PUSH_CONFIG и/или VAPID_PRIVATE_KEY не заданы — отправлять нечего.');
    return;
  }
  const cfg = JSON.parse(raw);
  webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, priv);

  const send = async (payload) => {
    try {
      await webpush.sendNotification(cfg.subscription, JSON.stringify(payload), { TTL: 3600 });
      console.log('Отправлено:', payload.title);
      return true;
    } catch (err) {
      process.exitCode = 1;
      if (err.statusCode === 404 || err.statusCode === 410) {
        console.error('Подписка телефона больше не действует. В приложении: «История → Напоминания» —',
          'включите уведомления заново и обновите секрет PUSH_CONFIG.');
      } else {
        console.error('Ошибка отправки:', err.statusCode || '', err.body || err.message);
        return false;          // временный сбой — попробуем в следующий запуск
      }
      return true;             // подписка мертва — не долбим каждые 10 минут
    }
  };

  const { day, minutes } = localNow(cfg.tz || 'UTC');
  console.log(`Сейчас у телефона: ${day} ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')} (${cfg.tz})`);

  if (process.env.TEST_PUSH === 'true') {
    await send({ title: '🔔 Проверка', body: 'Напоминания счётчика работают', tag: 'test' });
  }

  let changed = false;
  for (const r of cfg.reminders || []) {
    if (!scheduledOn(r.schedule, day)) continue;
    const [h, m] = String(r.time).split(':').map(Number);
    const at = h * 60 + m;
    const late = minutes - at;
    if (late < 0 || late > LATE_LIMIT_MIN) continue;
    const key = `${day}|${r.id}|${r.time}`;
    if (state.sent[key]) continue;
    if (await send({ title: r.title, body: r.body, tag: `rem-${r.id}`, url: './' })) {
      state.sent[key] = Date.now();
      changed = true;
    }
  }

  // Чистим журнал старше 4 дней
  const cutoff = Date.now() - 4 * 864e5;
  for (const [k, t] of Object.entries(state.sent)) if (t < cutoff) { delete state.sent[k]; changed = true; }

  if (changed) {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state));
    out('changed', 'true');
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
