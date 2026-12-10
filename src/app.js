import initSqlite from '@sqlite.org/sqlite-wasm';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { readApkg } from './apkg.js';
import { showCard } from './render.js';
import { loadSession, packageId, savePackage, saveProgress } from './storage.js';
import { formatDelay, grades, nextCard, orderedCards, recordGrade } from './practice.js';
import './app.css';

const file = document.querySelector('#file');
const title = document.querySelector('#title');
const status = document.querySelector('#status');
const frame = document.querySelector('#card');
const counts = document.querySelector('#counts');
const controls = document.querySelector('#controls');
const reveal = document.querySelector('#reveal');
const grading = document.querySelector('#grades');

let sqlite;
let state;
let current;
let releaseMedia;
let answer = false;
let busy = false;

function update() {
  releaseMedia?.();
  releaseMedia = undefined;
  const cards = orderedCards(state.collection);
  current = nextCard(cards, state.progress, Date.now());
  title.textContent = state.filename;
  frame.hidden = !current;
  controls.hidden = !current;
  status.textContent = current ? '' : 'いま出題できるカードはありません。';
  if (!current) return;
  counts.textContent = `新規 ${cards.filter(card => !state.progress[card.id]).length}`;
  releaseMedia = showCard(frame, current, state.collection.media, answer);
  reveal.hidden = answer;
  grading.hidden = !answer;
}

async function run(action) {
  if (busy) return;
  busy = true;
  try { await action(); }
  catch (error) { status.textContent = error instanceof Error ? error.message : '処理を完了できませんでした。'; }
  finally { busy = false; }
}

file.addEventListener('change', () => run(async () => {
  const chosen = file.files[0];
  if (!chosen) return;
  file.value = '';
  status.textContent = 'カードを読み込んでいます。';
  sqlite ??= initSqlite({ locateFile: () => wasmUrl });
  const bytes = new Uint8Array(await chosen.arrayBuffer());
  const collection = readApkg(await sqlite, bytes);
  await savePackage(await packageId(bytes), chosen.name, collection);
  state = await loadSession();
  answer = false;
  update();
}));

reveal.addEventListener('click', () => {
  if (busy || !current || answer) return;
  answer = true;
  update();
});

for (const [grade, { label, delay }] of Object.entries(grades)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.grade = grade;
  button.textContent = label;
  const interval = document.createElement('small');
  interval.textContent = formatDelay(delay);
  button.append(interval);
  button.addEventListener('click', () => run(async () => {
    if (!answer || !current) return;
    const progress = recordGrade(state.progress, current.id, grade, Date.now());
    await saveProgress(state.id, state.revision, progress);
    state = { ...state, progress, revision: state.revision + 1 };
    answer = false;
    update();
  }));
  grading.append(button);
}

await run(async () => {
  state = await loadSession();
  if (state) update();
});
