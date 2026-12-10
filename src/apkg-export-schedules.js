import { studyDayStart } from './practice.js';

const dayMilliseconds = 86_400_000;
const ratings = { again: 1, hard: 2, good: 3, easy: 4 };

function civilDay(timestamp) {
  const date = new Date(studyDayStart(timestamp));
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMilliseconds;
}

function firstLogInterval(card, previousLog) {
  if (previousLog) return previousLog.ivl;
  if (card.type === 2) return card.ivl;
  return 0;
}

function applyAttempt(card, event, config, creationDay) {
  const dayDue = studyDayStart(event.due) === event.due;
  // Anki stores sub-day deadlines in learning queues rather than its day-based review queue.
  const retry = event.learningStep !== undefined || event.earlyRetry ||
    (!event.fsrsMemory && event.grade === 'again') || !dayDue;
  const relearning = event.relearning || card.type >= 2;
  const type = retry ? relearning ? 3 : 1 : 2;
  const queue = !retry ? 2 : dayDue ? 3 : 1;
  const due = dayDue ? civilDay(event.due) - creationDay : Math.floor(event.due / 1000);
  const scheduledDays = Math.max(1, civilDay(event.due) - civilDay(event.answered));
  const seconds = Math.max(1, Math.round((event.due - event.answered) / 1000));
  const ivl = type === 1 ? 0 : type === 3 ? Math.max(1, card.ivl) : scheduledDays;
  const factor = type === 1 ? 0 : event.easeFactor ?? (card.factor || 2500);
  const steps = (type === 3 ? config?.relearningSteps : config?.learningSteps)?.length ?? 1;
  return {
    ...card, type, queue, due, ivl, factor,
    reps: event.fsrsReps ?? Math.min(0xffffffff, card.reps + 1),
    lapses: event.lapses ?? card.lapses,
    left: retry ? Math.max(1, steps - (event.learningStep ?? 0)) : 0,
    logInterval: dayDue ? scheduledDays : -seconds,
  };
}

function rawCardData(previous, event) {
  let data;
  try { data = JSON.parse(previous.data || '{}'); } catch { data = {}; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
  const { s, d, dr, decay, ...rest } = data;
  return JSON.stringify({
    ...rest,
    ...(previous.type === 0 && !rest.pos && { pos: previous.due }),
    lrt: Math.floor(event.answered / 1000),
    ...(event.fsrsMemory && { s: event.fsrsMemory.stability, d: event.fsrsMemory.difficulty }),
    ...(event.fsrsRecall && { dr: event.fsrsRecall.retention, decay: event.fsrsRecall.decay }),
  });
}

function query(db, sql, bind = []) {
  return db.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' });
}

function insertReview(db, id, cardId, values) {
  for (;;) {
    const existing = query(db, 'SELECT cid, ease, ivl, lastIvl, factor, time, type FROM revlog WHERE id=?', [id])[0];
    if (!existing) break;
    if (existing.cid === cardId && Object.values(existing).slice(1).every((value, index) => value === values[index])) return;
    id++;
  }
  db.exec({
    sql: 'INSERT INTO revlog (id,cid,usn,ease,ivl,lastIvl,factor,time,type) VALUES (?,?,-1,?,?,?,?,?,?)',
    bind: [id, cardId, ...values],
  });
}

export function writeSchedules(db, schedules, addedIds, now) {
  if (!schedules?.length) return;
  const creationDay = civilDay(query(db, 'SELECT crt FROM col')[0].crt * 1000);
  for (const { id, latest, events, config } of schedules) {
    const cardId = addedIds.get(id) ?? id;
    const original = query(db, 'SELECT type,queue,due,ivl,factor,reps,lapses,left,data FROM cards WHERE id=?', [cardId])[0];
    if (!original) throw new Error('書き出す演習記録に対応するカードが見つかりません。');
    const previousLog = query(db, 'SELECT ivl FROM revlog WHERE cid=? ORDER BY id DESC LIMIT 1', [cardId])[0];
    let logInterval = firstLogInterval(original, previousLog);
    let card = original;
    let lastEvent;
    for (const event of events) {
      const next = applyAttempt(card, event, config, creationDay);
      const logKind = card.type < 2 ? 0 : card.type === 3 ? 2 : 1;
      const loggedFactor = event.fsrsMemory ? Math.round((event.fsrsMemory.difficulty - 1) / 9 * 1000 + 100) : next.factor;
      const values = [ratings[event.grade], next.logInterval, logInterval, loggedFactor,
        Math.min(2_147_483_647, event.answerMs ?? 0), logKind];
      insertReview(db, event.answered, cardId, values);
      card = next;
      logInterval = next.logInterval;
      lastEvent = event;
    }
    if (!lastEvent || lastEvent.answered !== latest.answered || lastEvent.grade !== latest.grade || lastEvent.due !== latest.due) {
      card = applyAttempt(card, latest, config, creationDay);
    }
    db.exec({
      sql: `UPDATE cards SET did=CASE WHEN odid>0 THEN odid ELSE did END, odid=0, odue=0,
        type=?,queue=?,due=?,ivl=?,factor=?,reps=?,lapses=?,left=?,data=?,mod=?,usn=-1 WHERE id=?`,
      bind: [card.type, card.queue, card.due, card.ivl, card.factor, card.reps, card.lapses, card.left,
        rawCardData(original, latest), now, cardId],
    });
  }
}
