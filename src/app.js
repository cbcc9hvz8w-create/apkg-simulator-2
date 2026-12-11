import { studyOptionKeys } from '../sync/study-options.mjs';
import { apiBase, canonicalAppUrl, isFormerSyncApp } from './sync-location.js';
import { importApkg } from './import-apkg.js';
import { exportApkg } from './export-apkg.js';
import { packageMedia } from './zip-media.js';
import { ArchiveReader } from './archive-reader.js';
import { cardMediaFaces, followCardLinks, openCardLink, showCard } from './render.js';
import { listPackages, loadReplacementMedia, loadReviewHistory, loadSession, removePackage, saveArchive, saveMediaEdits, savePackage, saveProgress, saveSyncSnapshot, selectPackage } from './storage.js';
import {
  burySiblings, cardKind, cardSchedule, fsrsReviewWorkload, formatInterval, gradePlan, grades, orderedCards,
  applyCardSuspensions, applyStudyReset, hiddenForToday, hideForToday, recordDailyAnswer, recordGrade,
  remainingNewCount, resetStudy, restoreHidden, setCardSuspensions, studyDayStart, studyQueue, undoGrade,
} from './practice.js';
import { displayDeckNames, renameDeck } from './deck-names.js';
import { deckStudyOptions, duplicateDeckStudyPreset, saveDeckLimitEdits, saveDeckStudyOptions, saveSingleDailyLimit, selectDeckStudyPreset } from './deck-study-options.js';
import { setupOriginalDeckSettings } from './original-deck-settings-dialog.js';
import { setupStudyOptionsForm } from './study-options-form.js';
import { setupImageViewer } from './image-viewer.js';
import { setupMediaManager } from './media-manager.js';
import { setupCardBrowser } from './card-browser.js';
import { setupHistoryDialog } from './history-dialog.js';
import { setupDeckLibrary, setupDeckList } from './deck-list.js';
import { deckTree } from './deck-tree.js';
import { basicCard, editedCards, editNote, editNoteTags } from './note-edits.js';
import { listenForGamepad } from './gamepad.js';
import { commandForButton } from './gamepad-bindings.js';
import { setupGamepadSettings } from './gamepad-settings.js';
import { formatRemaining, maxSprintMinutes, sprintBlocksStudy, sprintRemaining, startSprint, toggleSprint } from './sprint.js';
import { setupAppUpdate } from './app-update.js';
import { setupStudyCardInput } from './study-card-input.js';
import { progressFile, readProgressFile } from './progress-file.js';
import { hasSavedSyncId, setupProgressSync, synchronizeProgress } from './progress-sync.js';
import { setupViewportReport } from './viewport-report.js';
import { setupCardTextScale } from './card-text-scale.js';
import { setupAnswerTimer } from './answer-timer.js';
import './app.css';

const file = document.querySelector('#file');
const title = document.querySelector('#title');
const totals = document.querySelector('#deck-card-totals');
const flag = document.querySelector('#flag');
const status = document.querySelector('#status');
const frame = document.querySelector('#card');
const tapLayer = document.querySelector('#card-tap-layer');
const textScale = setupCardTextScale(frame, document.querySelector('#card-text-scale'));
const counts = document.querySelector('#counts');
const controls = document.querySelector('#controls');
const fullscreenButton = document.querySelector('#study-fullscreen');
const reveal = document.querySelector('#reveal');
const grading = document.querySelector('#grades');
const scope = document.querySelector('#scope');
const undoButton = document.querySelector('#undo');
const hideTodayButton = document.querySelector('#hide-today');
const suspendCardButton = document.querySelector('#suspend-current-card');
const restoreHiddenButton = document.querySelector('#restore-hidden');
const options = document.querySelector('#options');
const form = document.querySelector('#options-form');
const optionsStatus = document.querySelector('#options-status');
const studyOptionsForm = setupStudyOptionsForm(form, { selectPreset: switchStudyPreset, saveDailyLimit: queueDailyLimit });
const dailyLimitStatus = form.querySelector('#daily-limit-status');
const showOriginalDeckSettings = setupOriginalDeckSettings(options);
const inheritOptions = document.querySelector('#inherit-options');
const toast = document.querySelector('#toast');
const packages = document.querySelector('#packages');
const imageViewer = document.querySelector('#image-viewer');
const cardBrowser = document.querySelector('#card-browser');
const historyDialog = document.querySelector('#history-dialog');
const mediaManager = document.querySelector('#media-manager');
const openMediaManager = setupMediaManager(mediaManager);
const deckList = document.querySelector('#deck-list');
const library = document.querySelector('#library');
const studyPanel = document.querySelector('#deck');
const studyAddButton = document.querySelector('#study-add');
const studyEditButton = document.querySelector('#study-edit');
const toolsDialog = document.querySelector('#study-tools-dialog');
const librarySettings = document.querySelector('#library-settings');
const removePackageButton = document.querySelector('#remove-package');
const cloudSyncEnabled = Boolean(apiBase);
if (cloudSyncEnabled) librarySettings.disabled = false;
const resumeStudy = document.querySelector('#library-resume');
const filteredStudyBar = document.querySelector('#filtered-study-bar');
const filteredStudyLabel = document.querySelector('#filtered-study-label');
const openHistory = setupHistoryDialog(historyDialog, loadReviewHistory, clearScopeHistory);
const openImage = setupImageViewer(imageViewer);
const showImage = document.querySelector('#show-image');
const toggleMasks = document.querySelector('#toggle-masks');
const sprintDialog = document.querySelector('#sprint-dialog');
const sprintFinished = document.querySelector('#sprint-finished');
const sprintFinishedStatus = document.querySelector('#sprint-finished-status');
const pauseDialog = document.querySelector('#pause-dialog');
const pauseStudyButton = document.querySelector('#pause-study');
const sprintControls = document.querySelector('#sprint-controls');
const sprintClock = document.querySelector('#sprint-clock');
const pauseSprintButton = document.querySelector('#toggle-sprint');
const endSprintButton = document.querySelector('#end-sprint');
const gamepadDialog = document.querySelector('#gamepad-settings');
const gamepadSettings = setupGamepadSettings(gamepadDialog);
const installGuide = document.querySelector('#install-guide');
const installButton = document.querySelector('#install-app');
const standalone = matchMedia('(display-mode: standalone)');
function updateInstallButton() {
  installButton.hidden = standalone.matches || navigator.standalone === true;
}
updateInstallButton();
standalone.addEventListener('change', updateInstallButton);
installButton.addEventListener('click', () => {
  if (!dialogOpen()) installGuide.showModal();
});

function dialogOpen() {
  return options.open || imageViewer.open || sprintDialog.open || sprintFinished.open || pauseDialog.open || cardBrowser.open || historyDialog.open || mediaManager.open || deckList.open || gamepadDialog.open || installGuide.open || toolsDialog.open;
}

let media;
let state;
let cards = [];
let scopeCards = [];
let studyOptions;
let scopeLimits;
let relatedLimitDecks;
let current;
let releaseMedia;
let answer = false;
let busy = false;
let dailyLimitTimer;
let dailyLimitRun;
const pendingDailyLimits = [];
let pendingImport;
let refreshTimer;
let toastTimer;
let sprintTimer;
let availablePackages = [];
let studying = history.state?.apkgStudy === true;
const reportViewport = setupViewportReport(document.querySelector('#study-tools-dialog'));
let savedScroll;
let renderedCardDocument;
const tabPositionKey = 'apkg-tab-study-position-v1';
const answerTimer = setupAnswerTimer(document.querySelector('#answer-timer'), {
  available: () => studying && !document.hidden && !dialogOpen() && !isStudyPaused(),
  reveal: revealAnswer,
});
const studyDialogs = new MutationObserver(() => answerTimer.refresh());
for (const dialog of document.querySelectorAll('dialog')) {
  studyDialogs.observe(dialog, { attributes: true, attributeFilter: ['open'] });
}

function updateView(next) {
  const wasStudying = studying;
  studying = next;
  updateFullscreenButton();
  if (wasStudying && !next && fullscreenElement()) void leaveFullscreen().catch(() => {});
  history.replaceState({ ...history.state, apkgStudy: next, studyPaused: next && history.state?.studyPaused === true }, '');
  document.body.dataset.view = next ? 'study' : 'library';
  library.hidden = next;
  studyPanel.hidden = !next;
  controls.hidden = !next;
  if (!next) answerTimer.prepare(undefined, false, true);
  reportViewport('view');
}

function updateSprint() {
  clearTimeout(sprintTimer);
  if (!studying) return;
  const sprint = state?.settings.sprint;
  sprintControls.hidden = !sprint;
  pauseStudyButton.hidden = Boolean(sprint) || !current;
  const now = Date.now();
  const remaining = sprintRemaining(sprint, now);
  if (sprint) {
    sprintClock.textContent = remaining === 0 ? '時間終了' : formatRemaining(remaining);
    pauseSprintButton.hidden = remaining === 0;
    pauseSprintButton.textContent = sprint.endsAt === undefined ? '再開' : '一時停止';
    if (remaining === 0 && !sprintFinished.open) {
      sprintTimer = setTimeout(showSprintFinished, 150);
    } else if (remaining > 0 && sprint.endsAt !== undefined) {
      sprintTimer = setTimeout(updateSprint, Math.min(remaining, 500));
    }
  }
  answerTimer.refresh();
  const blocked = sprintBlocksStudy(sprint, now);
  reveal.disabled = blocked;
  hideTodayButton.disabled = blocked;
  suspendCardButton.disabled = blocked;
  for (const button of grading.querySelectorAll('button')) button.disabled = blocked;
}

function isStudyPaused() {
  return sprintBlocksStudy(state?.settings.sprint, Date.now());
}

function renderCounts(queue, kind) {
  counts.replaceChildren();
  for (const [key, label, amount] of [
    ['new', '新規', queue.newCount],
    ['retry', '再出題', queue.retryCount],
    ['correct', '完了', queue.correctCount],
  ]) {
    const count = document.createElement('span');
    count.dataset.kind = key;
    count.textContent = `${label} ${amount}`;
    if (key === kind) count.setAttribute('aria-current', 'true');
    counts.append(count);
  }
}

function canUndo(entry, now) {
  return entry && cards.some(card => card.id === entry.id) &&
    (entry.type !== 'hide-today' || hiddenForToday(state.settings.hiddenToday, now).includes(entry.id));
}

function update(preferredId) {
  clearTimeout(refreshTimer);
  renderedCardDocument = undefined;
  releaseMedia?.();
  releaseMedia = undefined;
  tapLayer.hidden = true;
  if (!studying) return;

  const now = Date.now();
  const hiddenToday = state.settings.hiddenToday;
  const options = studyOptions.forDeck(state.settings.scope);
  const review = studyOptions.forReviewScope(state.settings.scope, scopeCards);
  const queue = studyQueue(cards, state.collection, state.progress, now, state.importedAt,
    { ...studyOptions.limitsForDeck(state.settings.scope, studyDayStart(now)),
      reviewMix: options.reviewMix, interdayMix: options.interdayMix, reviewOrder: review.reviewOrder,
      fsrsEnabled: review.fsrsEnabled, fsrsRetention: review.fsrsRetention,
      newGather: !state.settings.filteredStudy || state.settings.filteredPractice ? options.newGather : undefined,
      newSort: !state.settings.filteredStudy || state.settings.filteredPractice ? options.newSort : undefined,
      relatedDecks: relatedLimitDecks, newCardsIgnoreReviewLimit: state.settings.newCardsIgnoreReviewLimit },
    state.daily, scopeLimits, hiddenToday, false, scopeCards);
  const preferred = preferredId === undefined || hiddenForToday(hiddenToday, now).includes(preferredId)
    ? undefined : cards.find(card => card.id === preferredId && card.original.queue !== -1);
  const previousCard = current;
  current = preferred ?? queue.card;
  const currentOptions = current && studyOptions.forDeck(current.deckId);
  answerTimer.prepare(currentOptions, answer, !preferred || current?.id !== previousCard?.id);
  const filtered = Boolean(state.settings.filteredStudy);
  filteredStudyBar.hidden = !filtered;
  const fromSelection = filtered && state.settings.filteredFromSelection;
  const practice = state.settings.filteredPractice;
  filteredStudyLabel.textContent = practice ? '演習条件で絞り込み中'
    : fromSelection ? '選んだカードを演習中' : '検索結果を演習中';
  frame.hidden = !current;
  studyEditButton.disabled = !current;
  controls.hidden = false;
  undoButton.hidden = !canUndo(state.undo, now);
  hideTodayButton.hidden = !current;
  suspendCardButton.hidden = !current;
  restoreHiddenButton.hidden = queue.hiddenCount === 0;
  restoreHiddenButton.textContent = `非表示カードを表示（${queue.hiddenCount.toLocaleString('ja-JP')}枚）`;
  status.textContent = current ? '' : queue.capReached
    ? '今日の上限に達しました。'
    : queue.hiddenCount ? '今日だけ非表示にしたカードを出し直せます。'
      : filtered ? (practice ? '演習条件に合う出題可能なカードはありません。'
        : fromSelection ? '選んだカードにいま出題できるものはありません。' : '検索結果にいま出題できるカードはありません。')
        : 'いま出題できるカードはありません。';
  renderCounts(queue, cardKind(current, state.progress));
  totals.textContent = `${cards.length.toLocaleString('ja-JP')} / 新規 ${remainingNewCount(cards, state.progress).toLocaleString('ja-JP')}`;
  totals.hidden = false;
  flag.parentElement.hidden = !current;
  if (current) {
    flag.value = String(state.settings.flags?.[current.id] ?? current.original.flag ?? 0);
    flag.dataset.color = flag.value;
  }
  showImage.hidden = true;
  toggleMasks.hidden = true;
  toggleMasks.setAttribute('aria-pressed', 'false');
  updateSprint();

  reveal.hidden = !current || answer;
  controls.dataset.answer = String(Boolean(current && answer));
  grading.hidden = !current || !answer;
  if (!current) {
    frame.removeAttribute('srcdoc');
    if (Number.isFinite(queue.nextDue)) {
      const wait = Math.max(1, Math.min(queue.nextDue - now, 2_147_483_647));
      refreshTimer = setTimeout(() => { if (!current) update(); }, wait);
    }
    return;
  }
  releaseMedia = showCard(frame, current, media, answer);
  const loadBalance = answer && currentOptions?.fsrsEnabled && currentOptions.fsrsLoadBalance
    ? reviewWorkload(current, now) : undefined;
  for (const interval of grading.querySelectorAll('small')) {
    const grade = interval.parentElement.dataset.grade;
    interval.textContent = formatInterval(gradePlan(currentOptions, current, state.progress[current.id], grade, now, state.collection.originalDeckSettings?.get(current.deckId), loadBalance).interval);
  }
}

function allSourceCards() {
  return [...state.collection.cards, ...state.addedCards];
}

function studySourceCards() {
  return applyCardSuspensions(applyStudyReset(allSourceCards(), state.settings.resetIds), state.settings.suspensions);
}

function reviewWorkload(card, now) {
  return fsrsReviewWorkload({
    collection: state.collection, cards: studySourceCards(), current: card, now,
    progress: state.progress, settingsForDeck: studyOptions.forDeck,
  });
}

function readScope() {
  const source = studySourceCards();
  const collection = { ...state.collection, cards: editedCards(source, state.edits, state.settings.tagEdits) };
  const selected = state.settings.scope;
  studyOptions = deckStudyOptions(collection.decks, state.settings);
  scopeLimits = studyOptions.limitsInScope(selected);
  relatedLimitDecks = studyOptions.appliesParentLimits(selected) ? new Map(source.map(card => [card.id, card.deckId])) : undefined;
  scopeCards = orderedCards(collection, selected, studyOptions.forDeck(selected), studyOptions.ordersInScope(selected));
  const ids = state.settings.filteredStudy;
  if (!ids) return scopeCards;
  if (state.settings.filteredPractice) {
    const chosen = new Set(ids);
    return scopeCards.filter(card => chosen.has(card.id));
  }
  const byId = new Map(scopeCards.map(card => [card.id, card]));
  return ids.map(id => byId.get(id)).filter(Boolean);
}

function readTabPosition() {
  try {
    const position = JSON.parse(sessionStorage.getItem(tabPositionKey));
    if (position?.packageId === state.id) return position;
  } catch { /* The browser may deny or clear tab storage. */ }
}

function setScope(useSavedPosition = false, tabPosition) {
  cards = readScope();
  const hidden = hiddenForToday(state.settings.hiddenToday, Date.now());
  const position = useSavedPosition && [tabPosition, state.settings.studyPosition].find(checkpoint =>
    checkpoint?.revision === state.revision && checkpoint.scope === state.settings.scope &&
    !hidden.includes(checkpoint.cardId) && cards.some(card => card.id === checkpoint.cardId && card.original.queue !== -1));
  answer = position?.answer ?? false;
  savedScroll = position ? { cardId: position.cardId, top: position.scrollY } : undefined;
  update(position?.cardId);
  return Boolean(position);
}

function refreshScopeChoices() {
  scope.replaceChildren(new Option('すべてのデッキ', ''));
  const collator = new Intl.Collator('ja', { numeric: true });
  const choices = [...state.collection.decks].sort((a, b) => collator.compare(a[1], b[1]));
  for (const [id, name] of choices) scope.add(new Option(name, id));
  scope.value = state.settings.scope ?? '';
}

async function startSession(resumeTab = false) {
  releaseMedia?.();
  if (media) await media.close();
  const reader = state.archive?.id ? new ArchiveReader(state.archive) : state.archive;
  const packageId = state.id;
  media = packageMedia(reader, state.collection.mediaIndex, state.collection.media, name => {
    if (state?.id === packageId && state.mediaEdits.entries.get(name)?.replaced) {
      return loadReplacementMedia(packageId, name);
    }
  });
  title.textContent = state.filename;
  refreshScopeChoices();
  librarySettings.disabled = false;
  availablePackages = await listPackages(state);
  packages.replaceChildren(...availablePackages.map(item => new Option(item.name, item.id)));
  packages.value = state.id;
  document.querySelector('#packages-label').hidden = availablePackages.length < 2;
  const tabPosition = resumeTab && studying && !history.state?.studyPaused ? readTabPosition() : undefined;
  const restored = setScope(studying, tabPosition);
  if (studying && history.state?.studyPaused) {
    if (restored && !state.settings.sprint) pauseDialog.showModal();
    else setPauseMarker(false);
  }
  if (!studying) renderLibrary();
  scheduleProgressSync();
}

async function persist(changes, historyChange) {
  const next = { ...state, ...changes };
  const syncChanged = historyChange || next.edits !== state.edits || next.addedCards !== state.addedCards ||
    ['flags', 'hiddenToday', 'resetIds', 'suspensions', 'tagEdits', ...studyOptionKeys]
    .some(key => next.settings[key] !== state.settings[key]);
  const presets = next.settings.studyPresets;
  const sharedChanges = presets !== state.settings.studyPresets
    ? Object.entries(presets ?? {}).flatMap(([presetId, after]) => {
      if (state.settings.studyPresets?.[presetId] === after || state.sharedPresets[presetId] === after) return [];
      return [{ presetId, before: state.sharedPresets[presetId], after }];
    }) : [];
  await saveProgress(next, historyChange, sharedChanges);
  state = { ...next, revision: next.revision + 1 };
  if (sharedChanges.length) {
    state.sharedPresets = { ...next.sharedPresets, ...Object.fromEntries(sharedChanges.map(({ presetId, after }) => [presetId, after])) };
  }
  if (syncChanged) scheduleProgressSync();
}

async function run(action, errors = status) {
  if (dailyLimitRun) await dailyLimitRun;
  if (busy) return;
  busy = true;
  try {
    if (pendingDailyLimits.length) await flushDailyLimits();
    await action();
  }
  catch (error) { errors.textContent = error instanceof Error ? error.message : '処理を完了できませんでした。'; }
  finally {
    busy = false;
    drainImport();
  }
}

function queueDailyLimit(edit) {
  const scope = state.settings.scope;
  pendingDailyLimits.push({
    ...edit, scope, packageId: state.id, day: studyDayStart(Date.now()),
    presetId: studyOptions.forDeck(scope).studyPresetId,
  });
  scheduleDailyLimits();
}

function scheduleDailyLimits() {
  if (dailyLimitTimer !== undefined || !pendingDailyLimits.length) return;
  dailyLimitTimer = setTimeout(() => {
    dailyLimitTimer = undefined;
    if (busy) {
      scheduleDailyLimits();
      return;
    }
    dailyLimitRun = run(() => {}, dailyLimitStatus).finally(() => { dailyLimitRun = undefined; });
  }, 40);
}

async function flushDailyLimits() {
  const edits = pendingDailyLimits.splice(0).filter(edit => edit.packageId === state?.id);
  if (!edits.length) return;
  const settings = edits.reduce((saved, edit) => saveSingleDailyLimit(saved, edit.scope, edit), state.settings);
  try {
    await persist({ settings });
  } catch (error) {
    dailyLimitStatus.textContent = error instanceof Error ? error.message : '上限を保存できませんでした。';
    return;
  }
  cards = readScope();
  answer = false;
  update();
  if (!studying) renderLibrary();
  const scope = state.settings.scope;
  for (const edit of edits) if (edit.scope === scope) edit.accept();
  if (options.open) {
    studyOptionsForm.updateDailyLimits(
      studyOptions.forDeck(scope), studyOptions.limitSources(scope), studyOptions.todayForDeck(scope), studyDayStart(Date.now()),
    );
    dailyLimitStatus.textContent = '保存済み';
  }
}

async function importFile(chosen, expectedId, download) {
  status.textContent = 'カードを読み込んでいます。';
  const { id, collection } = await importApkg(chosen, expectedId);
  status.textContent = 'カードを端末に保存しています。';
  let archive;
  if (download) archive = { id, size: chosen.size, account: download.account };
  else {
    archive = await saveArchive(id, chosen, (saved, total) => {
      status.textContent = `端末に保存しています（${Math.floor(saved / total * 100)}％）`;
    });
  }
  await savePackage(id, chosen.name, collection, archive, chosen.size);
  state = await loadSession();
  await startSession();
}

function drainImport() {
  if (busy || !pendingImport) return;
  const chosen = pendingImport;
  pendingImport = undefined;
  void run(() => importFile(chosen));
}

file.addEventListener('change', () => {
  const chosen = file.files[0];
  if (!chosen) return;
  file.value = '';
  pendingImport = chosen;
  drainImport();
});

function revealAnswer() {
  if (busy || !studying || !current || answer || dialogOpen() || isStudyPaused() || frame.hasAttribute('data-preparing')) return;
  answer = true;
  update(current.id);
  return true;
}

async function gradeCard(grade) {
  await run(async () => {
    if (!answer || !current || dialogOpen() || isStudyPaused() || frame.hasAttribute('data-preparing')) return;
    const previous = state.progress[current.id];
    const options = studyOptions.forDeck(current.deckId);
    const now = Date.now();
    const learning = Boolean(cardKind(current, state.progress));
    const loadBalance = options.fsrsEnabled && options.fsrsLoadBalance ? reviewWorkload(current, now) : undefined;
    const plan = gradePlan(options, current, previous, grade, now,
      state.collection.originalDeckSettings?.get(current.deckId), loadBalance);
    const initialEase = state.collection.originalDeckSettings?.get(current.deckId)?.initialEase;
    const marked = recordGrade({ progress: state.progress, id: current.id, grade, now, learning, card: current, initialEase, ...plan });
    const interdayMix = studyOptions.forDeck(state.settings.scope).interdayMix ?? 'deck';
    const daily = recordDailyAnswer(state.daily, current, previous, now, {
      sharedReviewLimit: state.settings.newCardsIgnoreReviewLimit === false,
      trackInterday: interdayMix !== 'deck',
    });
    const reviewId = state.revision + 1;
    const event = { reviewId, cardId: current.id, ...marked.progress[current.id], answerMs: answerTimer.measuredMilliseconds() };
    const buried = Object.values(options.burySiblings ?? {}).some(Boolean) ? burySiblings({
      cards: studySourceCards(), current, progress: state.progress,
      hiddenToday: state.settings.hiddenToday, now, importedAt: state.importedAt, options: options.burySiblings,
    }) : [];
    let settings = state.settings;
    if (buried.length) {
      const hiddenToday = buried.reduce((hidden, id) => hideForToday(hidden, id, now), settings.hiddenToday);
      settings = { ...settings, hiddenToday };
    }
    await persist(
      { ...marked, daily, settings, undo: { ...marked.undo, daily: state.daily, reviewId, ...(buried.length ? { buried } : {}) } },
      { add: event },
    );
    answer = false;
    update();
  });
}

reveal.addEventListener('click', revealAnswer);
for (const [grade, { label }] of Object.entries(grades)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.grade = grade;
  button.textContent = label;
  button.append(document.createElement('small'));
  button.addEventListener('click', () => gradeCard(grade));
  grading.append(button);
}

function showStudyToast(message, duration = 1000) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, duration);
}

function hideCurrentForToday() {
  return run(async () => {
    if (!studying || !current || dialogOpen() || isStudyPaused() || frame.hasAttribute('data-preparing')) return;
    const id = current.id;
    const hiddenToday = hideForToday(state.settings.hiddenToday, id, Date.now());
    await persist({ settings: { ...state.settings, hiddenToday }, undo: { type: 'hide-today', id } });
    answer = false;
    update();
    showStudyToast('今日だけ非表示にしました。');
  });
}

function restoreHiddenInScope() {
  return run(async () => {
    if (!studying || dialogOpen()) return;
    const hiddenToday = state.settings.hiddenToday;
    const hiddenIds = new Set(hiddenForToday(hiddenToday, Date.now()));
    const selected = new Set(cards.filter(card => hiddenIds.has(card.id)).map(card => card.id));
    if (!selected.size) return;
    const undo = state.undo?.type === 'hide-today' && selected.has(state.undo.id) ? undefined : state.undo;
    await persist({ settings: { ...state.settings, hiddenToday: restoreHidden(hiddenToday, selected) }, undo });
    update(current?.id);
  });
}

async function changeSuspension(ids, suspended, undo = state.undo) {
  const source = applyStudyReset(allSourceCards(), state.settings.resetIds);
  const suspensions = setCardSuspensions(state.settings.suspensions, source, ids, suspended);
  await persist({ settings: { ...state.settings, suspensions }, undo });
  cards = readScope();
}

function suspendCurrentCard() {
  return run(async () => {
    if (!studying || !current || dialogOpen() || isStudyPaused()) return;
    const id = current.id;
    await changeSuspension(new Set([id]), true, { type: 'suspend-card', id });
    answer = false;
    update();
    showStudyToast('このカードを一時停止しました。');
  });
}

function undo() {
  return run(async () => {
    const entry = state?.undo;
    if (!studying || !canUndo(entry, Date.now()) || dialogOpen()) return;
    if (entry.type === 'suspend-card') {
      await changeSuspension(new Set([entry.id]), false, null);
    } else if (entry.type === 'hide-today') {
      const hiddenToday = restoreHidden(state.settings.hiddenToday, new Set([entry.id]));
      await persist({ settings: { ...state.settings, hiddenToday }, undo: undefined });
    } else {
      const settings = entry.buried?.length
        ? { ...state.settings, hiddenToday: restoreHidden(state.settings.hiddenToday, new Set(entry.buried)) }
        : state.settings;
      await persist(
        { progress: undoGrade(state.progress, entry), daily: entry.daily, settings, undo: undefined },
        { undo: entry.reviewId },
      );
    }
    answer = false;
    update(entry.id);
    showStudyToast('直前の操作を取り消しました。');
  });
}

undoButton.addEventListener('click', undo);
hideTodayButton.addEventListener('click', hideCurrentForToday);
suspendCardButton.addEventListener('click', suspendCurrentCard);
restoreHiddenButton.addEventListener('click', restoreHiddenInScope);
async function selectScope(id, preserveFilter = false) {
  if (id !== state.settings.scope || (!preserveFilter && state.settings.filteredStudy)) {
    await persist({ settings: { ...state.settings, scope: id, filteredStudy: undefined, filteredFromSelection: undefined, filteredPractice: undefined } });
    setScope();
  }
  scope.value = state.settings.scope ?? '';
}

scope.addEventListener('change', () => run(async () => {
  try {
    await selectScope(scope.value ? Number(scope.value) : undefined);
  } finally {
    scope.value = state.settings.scope ?? '';
  }
}));

const openDeckList = setupDeckList(deckList, selectScope);
function deckListState() {
  return {
    id: state.id, collection: state.collection, progress: state.progress, selected: state.settings.scope,
    cards: studySourceCards(),
  };
}

function resumeFromLibrary(useSavedPosition = false) {
  updateView(true);
  setScope(useSavedPosition);
}

const libraryRows = setupDeckLibrary(library, selected => run(async () => {
  await selectScope(selected);
  resumeFromLibrary();
}, library.querySelector('[data-deck-status]')), async id => {
  if (busy && !dailyLimitRun) return;
  let selected = false;
  await run(async () => {
    await selectScope(id, true);
    selected = true;
  }, library.querySelector('[data-deck-status]'));
  if (selected) openOptions();
}, id => openSprint(id, true));
const libraryPackages = document.querySelector('#library-packages');
const libraryCurrent = document.querySelector('#library-current');
const packageHeading = document.querySelector('#library-current-package');
const packageName = name => name.replace(/\.apkg$/i, '');
const libraryNumber = value => value.toLocaleString('ja-JP');
const packageSort = new Intl.Collator('ja', { numeric: true });

function packageRow(item) {
  const row = document.createElement('li');
  row.className = 'library-deck library-other-package';
  const launch = document.createElement('button');
  launch.type = 'button';
  launch.dataset.packageId = item.id;
  launch.className = 'deck-list-row';
  const name = document.createElement('strong');
  name.textContent = packageName(item.name);
  const count = document.createElement('span');
  count.textContent = Number.isSafeInteger(item.total) && Number.isSafeInteger(item.fresh)
    ? `${libraryNumber(item.total)} / 新規 ${libraryNumber(item.fresh)}` : '';
  launch.append(name, count);
  const options = document.createElement('button');
  options.type = 'button';
  options.dataset.packageId = item.id;
  options.dataset.packageOptions = '';
  options.className = 'library-deck-menu';
  options.setAttribute('aria-label', `${name.textContent}のデッキオプション`);
  options.textContent = '•••';
  const sprint = document.createElement('button');
  sprint.type = 'button';
  sprint.dataset.packageId = item.id;
  sprint.dataset.packageSprint = '';
  sprint.className = 'library-deck-sprint';
  sprint.setAttribute('aria-label', `${name.textContent}を時間指定Sprintで演習`);
  sprint.textContent = 'Sprint';
  row.append(launch, options, sprint);
  return row;
}

function renderLibrary() {
  status.textContent = '';
  document.querySelector('#library-empty').hidden = Boolean(state);
  libraryCurrent.hidden = !state;
  const summary = document.querySelector('#library-summary');
  summary.hidden = !state;
  if (!state) {
    libraryPackages.replaceChildren(libraryCurrent);
    return;
  }

  const title = packageName(state.filename);
  libraryCurrent.dataset.package = state.id;
  resumeStudy.hidden = !Object.keys(state.progress).length && !state.settings.scope && !state.settings.studyPosition && !state.settings.filteredStudy;
  const entry = deckListState();
  const collection = { ...entry.collection, cards: entry.cards };
  const now = Date.now();
  const allLimitDecks = state.settings.applyParentLimits ? new Map(entry.cards.map(card => [card.id, card.deckId])) : undefined;
  const renamedRoot = availablePackages.length > 1 && [...state.collection.decks.keys()].some(id =>
    state.settings.deckNames?.[id] && !state.originalDecks.get(id).includes('::'));
  const totals = libraryRows({ ...entry, title: availablePackages.length > 1 && !renamedRoot ? title : undefined, today: id => {
    const options = studyOptions.forDeck(id);
    const candidates = orderedCards(collection, id, options, studyOptions.ordersInScope(id));
    const relatedDecks = studyOptions.appliesParentLimits(id) ? allLimitDecks : undefined;
    return studyQueue(candidates, collection, state.progress, now, state.importedAt,
      { ...studyOptions.limitsForDeck(id, studyDayStart(now)), reviewOrder: options.reviewOrder, interdayMix: options.interdayMix,
        fsrsEnabled: options.fsrsEnabled, fsrsRetention: options.fsrsRetention,
        newGather: options.newGather, newSort: options.newSort,
        relatedDecks, newCardsIgnoreReviewLimit: state.settings.newCardsIgnoreReviewLimit },
      state.daily, studyOptions.limitsInScope(id), state.settings.hiddenToday, true).available;
  } });

  packageHeading.textContent = title;
  packageHeading.hidden = availablePackages.length < 2 || (totals.decks === 1 && !renamedRoot);
  const ordered = [...availablePackages].sort((a, b) => packageSort.compare(a.name, b.name));
  libraryPackages.replaceChildren(...ordered.map(item => item.id === state.id ? libraryCurrent : packageRow(item)));
  const total = ordered.reduce((sum, item) => sum + (item.id === state.id ? totals.cards : item.total ?? 0), 0);
  summary.textContent = ordered.length > 1 ? `${libraryNumber(ordered.length)}件のAPKG · 全${libraryNumber(total)}枚`
    : `${libraryNumber(totals.decks)}デッキ · 全${libraryNumber(total)}枚`;
}

libraryPackages.addEventListener('click', async event => {
  const button = event.target.closest('button[data-package-id]');
  if (!button || busy) return;
  const options = button.hasAttribute('data-package-options');
  const sprint = button.hasAttribute('data-package-sprint');
  const id = button.dataset.packageId;
  let opened = false;
  await run(async () => {
    await openPackage(id);
    if (options) {
      const tree = deckTree(state.collection.decks, studySourceCards(), state.progress);
      const roots = [...tree.children.values()].filter(deck => deck.total);
      await selectScope(roots.length === 1 ? roots[0].id : undefined, true);
    } else if (!sprint) {
      await selectScope(undefined);
      resumeFromLibrary();
    }
    opened = true;
  }, library.querySelector('[data-deck-status]'));
  if (opened && options) openOptions();
  if (opened && sprint) openSprint(undefined, true);
});
resumeStudy.addEventListener('click', () => { if (state && !busy) resumeFromLibrary(true); });
document.querySelector('#clear-filtered-study').addEventListener('click', () => run(async () => {
  if (studying && !dialogOpen()) await selectScope(state.settings.scope);
}));
document.querySelector('#back-to-library').addEventListener('click', leaveStudy);
document.querySelector('#study-home').addEventListener('click', leaveStudy);
document.querySelector('#pause-exit').addEventListener('click', leaveStudy);
document.querySelector('#pause-resume').addEventListener('click', () => pauseDialog.close());
pauseDialog.addEventListener('close', () => setPauseMarker(false));
pauseStudyButton.addEventListener('click', pauseStudy);

function setPauseMarker(paused) {
  history.replaceState({ ...history.state, studyPaused: paused }, '');
}

function studyPosition(revision, scope) {
  return { scope, cardId: current.id, answer, scrollY: frame.contentWindow?.scrollY ?? 0, revision };
}

function saveTabPosition() {
  if (!studying || !current || !renderedCardDocument || renderedCardDocument !== frame.contentDocument) return;
  try {
    sessionStorage.setItem(tabPositionKey, JSON.stringify({
      ...studyPosition(state.revision, state.settings.scope), packageId: state.id,
    }));
  } catch { /* Explicit pause still saves through IndexedDB. */ }
}

async function saveStudyPosition(settings = state.settings) {
  await persist({ settings: { ...settings, studyPosition: studyPosition(state.revision + 1, settings.scope) } });
}

function pauseStudy() {
  return run(async () => {
    if (!studying || !current || state.settings.sprint || dialogOpen() || frame.hasAttribute('data-preparing')) return;
    await saveStudyPosition();
    setPauseMarker(true);
    pauseDialog.showModal();
  });
}

function leaveStudy() {
  return run(async () => {
    if (!studying || (dialogOpen() && !pauseDialog.open)) return;
    if (!pauseDialog.open && current) await saveStudyPosition();
    if (pauseDialog.open) pauseDialog.close();
    updateView(false);
    update();
    renderLibrary();
    scheduleProgressSync();
  });
}
document.querySelector('#decks-button').addEventListener('click', () => {
  if (busy || !state || dialogOpen()) return;
  openDeckList(deckListState());
});

function currentScopeTitle() {
  const { decks } = state.collection;
  const selected = decks.get(state.settings.scope);
  if (selected) return selected;
  const roots = new Set(scopeCards.map(card => decks.get(card.deckId)?.split('::')[0]).filter(Boolean));
  return roots.size === 1 ? roots.values().next().value : 'すべてのデッキ（共通設定）';
}

const renameDialog = document.querySelector('#rename-deck-dialog');
const renameButton = document.querySelector('#rename-deck');
const renameInput = document.querySelector('#rename-deck-name');
const renameStatus = document.querySelector('#rename-deck-status');
const optionsSubdecks = document.querySelector('#options-subdecks');
const optionsSubdeckList = optionsSubdecks.querySelector('ul');
const presetStatus = document.querySelector('#options-preset-status');

optionsSubdeckList.addEventListener('click', async event => {
  const button = event.target.closest('button[data-deck-id]');
  if (!button || (busy && !dailyLimitRun)) return;
  let switched = false;
  await run(async () => {
    await selectScope(Number(button.dataset.deckId), true);
    switched = true;
  }, optionsStatus);
  if (switched && options.open) {
    options.close();
    openOptions();
  }
});

function showOptionsSubdecks(selected) {
  const decks = state.collection.decks;
  const parent = decks.get(selected);
  const inScope = new Set(scopeCards.map(card => card.deckId));
  const children = [...decks].filter(([id, name]) =>
    inScope.has(id) && (parent ? name.startsWith(parent + '::') : name.includes('::')));
  children.sort((a, b) => packageSort.compare(a[1], b[1]));
  optionsSubdecks.hidden = !children.length;
  optionsSubdecks.open = false;
  optionsSubdeckList.replaceChildren(...children.map(([id, name]) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.deckId = id;
    button.textContent = parent ? name.slice(parent.length + 2) : name;
    row.append(button);
    return row;
  }));
}

renameButton.addEventListener('click', () => {
  const name = state.collection.decks.get(state.settings.scope);
  if (!name || busy) return;
  renameInput.value = name.split('::').at(-1);
  renameStatus.textContent = '';
  renameDialog.showModal();
  renameInput.select();
});
renameDialog.querySelector('#cancel-deck-rename').addEventListener('click', () => {
  if (!busy) renameDialog.close();
});
renameDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
renameDialog.querySelector('form').addEventListener('submit', event => {
  event.preventDefault();
  void run(async () => {
    const { scope, studyPosition, deckNames } = state.settings;
    const settings = { ...state.settings, deckNames: renameDeck(state.originalDecks, deckNames, scope, renameInput.value) };
    if (studyPosition?.revision === state.revision) settings.studyPosition = { ...studyPosition, revision: state.revision + 1 };
    await persist({ settings });
    state = { ...state, collection: {
      ...state.collection, decks: displayDeckNames(state.originalDecks, settings.deckNames),
    } };
    cards = readScope();
    refreshScopeChoices();
    const title = currentScopeTitle();
    document.querySelector('#options-deck').textContent = title;
    studyOptionsForm.updateTitle(title);
    if (!studying) renderLibrary();
    renameDialog.close();
  }, renameStatus);
});

function refreshStudyOptionsForm() {
  const selected = state.settings.scope;
  const active = studyOptions.forDeck(selected);
  const title = currentScopeTitle();
  const presetId = studyOptions.presetIdFor(selected);
  studyOptionsForm.show({
    active: { ...active, dailyLimitsToday: studyOptions.todayForDeck(selected) },
    inherited: { ...studyOptions.inherited(selected), dailyLimitsToday: undefined },
    title, scoped: selected !== undefined, day: studyDayStart(Date.now()),
    presets: state.sharedPresets, selectedPreset: presetId,
    dailySources: studyOptions.limitSources(selected),
  });
  inheritOptions.hidden = !studyOptions.hasOverride(selected);
  presetStatus.textContent = presetId ? '保存すると、別のAPKGも含め、このプリセットを使うデッキに反映されます。' : '';
}

async function applyStudyPreset(settings, message, keepCard = false) {
  await persist({ settings });
  cards = readScope();
  if (!keepCard) answer = false;
  update(keepCard ? current?.id : undefined);
  refreshStudyOptionsForm();
  presetStatus.textContent = message;
  if (!studying) renderLibrary();
}

function switchStudyPreset(id) {
  return run(async () => {
    const scope = state.settings.scope;
    const shared = id === undefined ? undefined : state.sharedPresets[id];
    if (id !== undefined && !shared) return;
    const base = shared ? { ...state.settings, studyPresets: { ...state.settings.studyPresets, [id]: shared } } : state.settings;
    const settings = selectDeckStudyPreset(base, scope, id);
    await applyStudyPreset(settings, id ? 'プリセットを適用しました。' : '個別設定に戻しました。');
  }, optionsStatus);
}

form.querySelector('#duplicate-study-preset').addEventListener('click', () => run(async () => {
  const scope = state.settings.scope;
  const settings = duplicateDeckStudyPreset(
    state.settings, scope, crypto.randomUUID(), studyOptions.forDeck(scope), currentScopeTitle(), state.sharedPresets,
  );
  await applyStudyPreset(settings, 'プリセットを複製しました。保存すると、別のAPKGも含め、このプリセットを使うデッキに反映されます。', true);
}, optionsStatus));

async function openOptions() {
  if (dailyLimitRun) await dailyLimitRun;
  if (busy || !state || dialogOpen()) return;
  optionsStatus.textContent = '';
  const selected = state.settings.scope;
  const title = currentScopeTitle();
  document.querySelector('#options-deck').textContent = title;
  renameButton.hidden = !state.collection.decks.has(selected);
  removePackageButton.hidden = studying || (state.collection.decks.get(selected)?.includes('::') ?? false);
  const size = state.byteSize ?? state.archive?.size;
  const sizeLabel = size >= 1024 ** 2 ? `${Math.round(size / 1024 ** 2)} MB` : size ? `${Math.round(size / 1024)} KB` : '';
  document.querySelector('#options-meta').textContent = [`${scopeCards.length.toLocaleString('ja-JP')}枚`, sizeLabel, state.collection.format].filter(Boolean).join(' · ');
  showOriginalDeckSettings(state.collection.originalDeckSettings?.get(selected));
  showOptionsSubdecks(selected);
  refreshStudyOptionsForm();
  options.showModal();
  form.scrollTop = 0;
}

document.querySelector('#close-options').addEventListener('click', () => options.close());

const openCardBrowser = setupCardBrowser(cardBrowser, {
  getCards: () => scopeCards,
  getSchedule: () => {
    const now = Date.now();
    const { collection, importedAt, progress, settings } = state;
    const hidden = new Set(hiddenForToday(settings.hiddenToday, now));
    return card => {
      const schedule = cardSchedule(card, collection, progress[card.id], importedAt, now, hidden.has(card.id));
      const isDue = !schedule.newCard && !schedule.suspended && !schedule.buried && schedule.due <= now;
      return { ...schedule, isDue, flag: settings.flags?.[card.id] ?? card.original.flag ?? 0 };
    };
  },
  renderPreview: (preview, card) => showCard(preview, card, media, false),
  getDecks: () => ({
    decks: [...state.collection.decks],
    selectedId: state.settings.scope ?? current?.deckId ?? cards[0]?.deckId,
    exportName: state.collection.decks.get(state.settings.scope) ?? packageName(state.filename),
  }),
  getSavedSearches: () => state.settings.savedSearches?.[state.settings.scope ?? 'all'] ?? [],
  async saveSearches(entries) {
    if (busy) throw new Error('処理が完了してからもう一度お試しください。');
    busy = true;
    try {
      const { scope, savedSearches, studyPosition } = state.settings;
      const settings = { ...state.settings, savedSearches: { ...savedSearches, [scope ?? 'all']: entries } };
      if (studyPosition?.revision === state.revision) {
        settings.studyPosition = { ...studyPosition, revision: state.revision + 1 };
      }
      await persist({ settings });
    } finally {
      busy = false;
      drainImport();
    }
  },
  async onStudy(ids, fromSelection) {
    if (busy) throw new Error('処理が完了してからもう一度お試しください。');
    busy = true;
    try {
      await persist({ settings: { ...state.settings, filteredStudy: ids, filteredFromSelection: fromSelection, filteredPractice: undefined, studyPosition: undefined } });
      cardBrowser.close();
      setScope();
    } finally {
      busy = false;
      drainImport();
    }
  },
  async onReset(ids) {
    if (busy) throw new Error('処理が完了してからもう一度お試しください。');
    const selected = new Set(ids);
    const target = scopeCards.filter(card => selected.has(card.id));
    if (target.length !== selected.size) throw new Error('対象のカードが変わりました。選び直してください。');
    busy = true;
    try {
      await persist(resetStudy(state, target));
      const currentId = current?.id;
      if (selected.has(currentId)) answer = false;
      else if (currentId !== undefined) savedScroll = { cardId: currentId, top: frame.contentWindow?.scrollY ?? 0 };
      cards = readScope();
      update(currentId);
    } finally {
      busy = false;
      drainImport();
    }
  },
  async onSuspend(ids, suspended) {
    if (busy) throw new Error('処理が完了してからもう一度お試しください。');
    const selected = new Set(ids);
    busy = true;
    try {
      const previous = state.undo;
      const undo = previous?.type === 'suspend-card' && selected.has(previous.id) ? null : previous;
      await changeSuspension(selected, suspended, undo);
      const currentId = current?.id;
      if (suspended && selected.has(currentId)) {
        answer = false;
        update();
      } else update(currentId);
    } finally {
      busy = false;
      drainImport();
    }
  },
  async onTags(ids, tags, removing) {
    if (busy) throw new Error('処理が完了してからもう一度お試しください。');
    busy = true;
    try {
      const changes = editNoteTags(allSourceCards(), state.settings.tagEdits, ids, tags, removing);
      if (!changes.changed) return '変更するタグはありません。';
      await persist({ settings: { ...state.settings, tagEdits: changes.tags } });
      cards = readScope();
      return `${changes.notes.toLocaleString('ja-JP')}件のノートのタグを${removing ? '削除' : '追加'}しました。`;
    } finally {
      busy = false;
      drainImport();
    }
  },
  async onAdd(deckId, fields) {
    if (!state.collection.decks.has(deckId)) throw new Error('追加先のデッキを選んでください。');
    const card = basicCard(applyStudyReset(allSourceCards(), state.settings.resetIds), deckId, fields);
    await persist({ addedCards: [...state.addedCards, card] });
    cards = readScope();
    update(current?.id);
  },
  async onSave(cardId, fields) {
    const allCards = editedCards(allSourceCards(), state.edits);
    const edits = editNote(allCards, state.edits, cardId, fields);
    await persist({ edits });
    cards = readScope();
    update(current?.id);
  },
});
studyAddButton.addEventListener('click', () => {
  if (!busy && state && !dialogOpen()) openCardBrowser('add');
});
studyEditButton.addEventListener('click', () => {
  if (!busy && current && !dialogOpen()) openCardBrowser('edit', current);
});
const progressFileTools = document.querySelector('#progress-file-tools');
const progressFileStatus = document.querySelector('#progress-file-status');
const progressFileInput = document.querySelector('#progress-file-load');
const progressFileDownload = document.querySelector('#progress-file-download');
const apkgExportTools = document.querySelector('#apkg-export-tools');
const apkgExportStatus = document.querySelector('#apkg-export-status');
const apkgExportDownload = document.querySelector('#download-apkg-export');
const apkgExportPrepare = document.querySelector('#prepare-apkg-export');
const apkgExportSchedule = document.querySelector('#include-apkg-schedule');
const apkgExportSettings = document.querySelector('#include-apkg-settings');

function resetApkgExportDownload() {
  const previousUrl = apkgExportDownload.getAttribute('href');
  if (previousUrl) URL.revokeObjectURL(previousUrl);
  apkgExportDownload.removeAttribute('href');
  apkgExportDownload.hidden = true;
}

apkgExportPrepare.addEventListener('click', () => run(async () => {
  if (!state || studying) return;
  resetApkgExportDownload();
  apkgExportPrepare.disabled = true;
  apkgExportSchedule.disabled = true;
  apkgExportSettings.disabled = true;
  apkgExportStatus.textContent = 'APKGを書き出しています。';
  try {
    const blob = await exportApkg(state, {
      includeSchedule: apkgExportSchedule.checked, includeSettings: apkgExportSettings.checked,
    }, percent => {
      apkgExportStatus.textContent = `APKGを書き出しています（${percent}％）。`;
    });
    if (!toolsDialog.open) return;
    apkgExportDownload.href = URL.createObjectURL(blob);
    apkgExportDownload.download = state.filename.replace(/\.apkg$/i, '') + ' - 書き出し.apkg';
    apkgExportDownload.hidden = false;
    apkgExportStatus.textContent = 'APKGを保存できます。';
  } finally {
    apkgExportPrepare.disabled = false;
    apkgExportSchedule.disabled = false;
    apkgExportSettings.disabled = false;
  }
}, apkgExportStatus));
apkgExportTools.addEventListener('change', () => {
  resetApkgExportDownload();
  apkgExportStatus.textContent = '';
});

function resetProgressFileDownload() {
  const previousUrl = progressFileDownload.getAttribute('href');
  if (previousUrl) URL.revokeObjectURL(previousUrl);
  progressFileDownload.removeAttribute('href');
  progressFileDownload.hidden = true;
}

document.querySelector('#progress-file-save').addEventListener('click', () => run(async () => {
  if (!state || studying) return;
  resetProgressFileDownload();
  const blob = await progressFile(state);
  if (!toolsDialog.open) return;
  progressFileDownload.href = URL.createObjectURL(blob);
  progressFileDownload.download = state.filename.replace(/\.apkg$/i, '') + ' - 学習記録.json';
  progressFileDownload.hidden = false;
  progressFileStatus.textContent = '学習記録を保存できます。';
}, progressFileStatus));

progressFileInput.addEventListener('change', () => {
  const chosen = progressFileInput.files[0];
  progressFileInput.value = '';
  if (!chosen) return;
  void run(async () => {
    if (!state || studying) return;
    const snapshot = await readProgressFile(chosen, state);
    await saveSyncSnapshot(state.id, state.revision, null, snapshot);
    state = await loadSession();
    setScope();
    renderLibrary();
    progressFileStatus.textContent = '学習記録を読み込みました。';
  }, progressFileStatus);
});

toolsDialog.addEventListener('close', resetProgressFileDownload);
toolsDialog.addEventListener('close', resetApkgExportDownload);

function openTools(title) {
  if (busy || dialogOpen()) return;
  document.querySelector('#deck-tools').hidden = !state;
  document.querySelector('#settings-study').hidden = !state;
  document.querySelector('#settings-transfer').hidden = !state || studying;
  document.querySelector('#sync-tools').hidden = !cloudSyncEnabled && !isFormerSyncApp;
  progressFileTools.hidden = !state || studying;
  apkgExportTools.hidden = !state || studying;
  apkgExportTools.open = false;
  apkgExportStatus.textContent = '';
  suspendCardButton.hidden = !studying || !current;
  progressFileTools.open = false;
  progressFileStatus.textContent = '';
  toolsDialog.querySelector('#study-tools-title').textContent = title;
  toolsDialog.showModal();
  toolsDialog.querySelector('.settings-content').scrollTop = 0;
}

function fullscreenElement() {
  return document.fullscreenElement ?? document.webkitFullscreenElement;
}

function updateFullscreenButton() {
  fullscreenButton.hidden = !studying;
  fullscreenButton.textContent = fullscreenElement() ? '全画面を終了' : '全画面';
}

async function leaveFullscreen() {
  const exit = document.exitFullscreen ?? document.webkitExitFullscreen;
  if (exit) await exit.call(document);
}

fullscreenButton.addEventListener('click', async () => {
  if (!studying) return;
  if (standalone.matches || navigator.standalone === true) {
    showStudyToast('ホーム画面から起動した演習は全画面表示です。', 3200);
    return;
  }
  const root = document.documentElement;
  const enter = root.requestFullscreen ?? root.webkitRequestFullscreen;
  try {
    if (fullscreenElement()) await leaveFullscreen();
    else if (enter) await enter.call(root);
    else showStudyToast('ホーム画面から起動すると全画面で演習できます。', 3600);
  } catch {
    showStudyToast('全画面へ切り替えられませんでした。', 3200);
  }
});
for (const event of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(event, () => {
    updateFullscreenButton();
    reportViewport('fullscreen');
  });
}

document.querySelector('#study-tools').addEventListener('click', () => openTools('その他の操作'));
librarySettings.addEventListener('click', () => openTools('設定'));
document.querySelector('#close-study-tools').addEventListener('click', () => toolsDialog.close());
toolsDialog.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button && ['decks-button', 'toggle-masks', 'show-image', 'history-button', 'settings', 'study-fullscreen', 'gamepad-button', 'study-update', 'suspend-current-card'].includes(button.id)) {
    toolsDialog.close();
  }
}, { capture: true });
document.querySelector('#cards-button').addEventListener('click', () => {
  if (!busy && state && !dialogOpen()) openCardBrowser();
});
async function clearScopeHistory(id, revision, cardIds) {
  if (busy) throw new Error('処理が完了してからもう一度お試しください。');
  if (state?.id !== id || state.revision !== revision) throw new Error('学習記録が更新されました。統計を開き直してください。');
  busy = true;
  try {
    const position = state.settings.studyPosition;
    const settings = position?.revision === revision
      ? { ...state.settings, studyPosition: { ...position, revision: revision + 1 } } : state.settings;
    await persist({ settings }, { reset: cardIds });
  } finally {
    busy = false;
    drainImport();
  }
}

function openScopeHistory() {
  if (busy || !state) return;
  const { id, revision, collection, importedAt, progress, settings } = state;
  openHistory({
    id, revision, collection, importedAt, progress, hiddenToday: settings.hiddenToday,
    cards: scopeCards, title: currentScopeTitle(),
  });
}
document.querySelector('#history-button').addEventListener('click', () => {
  if (!dialogOpen()) openScopeHistory();
});
document.querySelector('#options-statistics').addEventListener('click', openScopeHistory);
document.querySelector('#open-media-manager').addEventListener('click', () => {
  if (busy || !state || !media) return;
  const { id, filename, collection, edits, revision, mediaEdits } = state;
  const stored = state.archive ? collection.mediaIndex : collection.media;
  void openMediaManager({
    filename, cards: editedCards(allSourceCards(), edits), names: new Set(stored?.keys()), media, faces: cardMediaFaces,
    changes: mediaEdits,
    async save(expectedVersion, updates) {
      if (busy || state?.id !== id || state.revision !== revision) {
        throw new Error('カードや設定が更新されました。メディア管理を開き直してください。');
      }
      busy = true;
      try {
        const saved = await saveMediaEdits(id, revision, expectedVersion, updates);
        state = { ...state, mediaEdits: saved };
        if (studying && current) {
          savedScroll = { cardId: current.id, top: frame.contentWindow?.scrollY ?? 0 };
          update(current.id);
        }
        return saved;
      } finally {
        busy = false;
        drainImport();
      }
    },
  });
});
document.querySelector('#settings').addEventListener('click', openOptions);
inheritOptions.addEventListener('click', () => run(async () => {
  const deckStudy = { ...state.settings.deckStudy };
  delete deckStudy[state.settings.scope];
  await persist({ settings: { ...state.settings, deckStudy } });
  options.close();
  setScope();
  if (!studying) renderLibrary();
}, optionsStatus));
flag.addEventListener('change', () => run(async () => {
  if (!current) return;
  const value = Number(flag.value);
  const flags = { ...state.settings.flags };
  if (value === (current.original.flag ?? 0)) delete flags[current.id];
  else flags[current.id] = value;
  try {
    await persist({ settings: { ...state.settings, flags } });
  } finally {
    flag.value = String(state.settings.flags?.[current.id] ?? current.original.flag ?? 0);
    flag.dataset.color = flag.value;
  }
}));
document.querySelector('#reset-study').addEventListener('click', () => run(async () => {
  if (!scopeCards.length) return;
  if (!window.confirm(`選択中のデッキの${scopeCards.length}枚を新規に戻しますか？ この範囲の採点と出題予定が消えます。`)) return;
  await persist(resetStudy(state, scopeCards), { reset: new Set(scopeCards.map(card => card.id)) });
  options.close();
  setScope();
  if (!studying) renderLibrary();
}, optionsStatus));

removePackageButton.addEventListener('click', () => run(async () => {
  if (studying || !state || removePackageButton.hidden) return;
  const { id, filename, revision } = state;
  if (!window.confirm(`「${filename}」のデッキ・画像・学習記録をこの端末から削除しますか？`)) return;
  await removePackage(id, revision);
  options.close();
  state = await loadSession();
  if (state) await startSession();
  else {
    await media?.close();
    media = undefined;
    librarySettings.disabled = !cloudSyncEnabled;
    renderLibrary();
  }
  library.querySelector('[data-deck-status]').textContent = 'この端末からAPKGを削除しました。';
}, optionsStatus));

const sprintForm = document.querySelector('#sprint-form');
const sprintStatus = document.querySelector('#sprint-status');
const practiceControls = document.querySelector('#sprint-practice-controls');
const sprintScale = document.querySelector('#sprint-card-scale');
const sprintScaleValue = document.querySelector('#sprint-scale-value');
const sprintMinutes = document.querySelector('#sprint-minutes');
const sprintNormal = document.querySelector('#sprint-normal');
let sprintTarget;

function openSprint(id, fromLibrary = false) {
  if (busy || !state || dialogOpen()) return;
  sprintTarget = { packageId: state.id, scope: id, fromLibrary };
  const practice = fromLibrary ? undefined : state.settings.filteredPractice;
  sprintForm.elements['practice-filter'].value = practice?.filter ?? 'all';
  sprintForm.elements['practice-limit'].value = String(practice?.limit ?? 0);
  practiceControls.hidden = fromLibrary;
  sprintNormal.hidden = fromLibrary;
  sprintScale.value = textScale.getLevel();
  sprintScaleValue.textContent = `${(sprintScale.valueAsNumber / 10).toFixed(1)}倍`;
  document.querySelector('#sprint-deck-name').textContent = state.collection.decks.get(id) ?? 'すべてのデッキ';
  sprintStatus.textContent = '';
  sprintDialog.showModal();
}

function practiceCardIds(selectedScope, filter, limit, now) {
  const collection = { ...state.collection, cards: studySourceCards() };
  const options = deckStudyOptions(collection.decks, state.settings);
  const deck = options.forDeck(selectedScope);
  const all = orderedCards(collection, selectedScope, deck, options.ordersInScope(selectedScope));
  const { progress, importedAt, settings } = state;
  const hidden = new Set(hiddenForToday(settings.hiddenToday, now));
  let candidates = all.filter(card => {
    const attempt = progress[card.id];
    const schedule = cardSchedule(card, collection, attempt, importedAt, now, hidden.has(card.id));
    if (schedule.suspended) return false;
    if (filter === 'flagged') return (settings.flags?.[card.id] ?? card.original.flag ?? 0) > 0;
    if (filter === 'missed') return attempt ? ['again', 'hard'].includes(attempt.grade) : card.original.lapses > 0;
    if (filter === 'unseen') return schedule.newCard || (!schedule.buried && schedule.due <= now);
    return true;
  });
  if (!limit) return candidates.map(card => card.id);
  const limits = options.limitsInScope(selectedScope);
  const relatedDecks = options.appliesParentLimits(selectedScope) ? new Map(collection.cards.map(card => [card.id, card.deckId])) : undefined;
  const review = options.forReviewScope(selectedScope, all);
  const queueOptions = {
    ...options.limitsForDeck(selectedScope, studyDayStart(now)), relatedDecks,
    newCardsIgnoreReviewLimit: settings.newCardsIgnoreReviewLimit,
    reviewMix: deck.reviewMix, interdayMix: deck.interdayMix, reviewOrder: review.reviewOrder,
    fsrsEnabled: review.fsrsEnabled, fsrsRetention: review.fsrsRetention,
    newGather: deck.newGather, newSort: deck.newSort,
  };
  const picked = [];
  let daily = state.daily;
  for (let index = 0; index < limit && candidates.length; index++) {
    const { card } = studyQueue(candidates, collection, progress, now, importedAt, queueOptions,
      daily, limits, settings.hiddenToday, false, all);
    if (!card) break;
    picked.push(card.id);
    daily = recordDailyAnswer(daily, card, progress[card.id], now, {
      sharedReviewLimit: settings.newCardsIgnoreReviewLimit === false,
      trackInterday: Boolean(deck.interdayMix && deck.interdayMix !== 'deck'),
    });
    candidates = candidates.filter(candidate => candidate.id !== card.id);
  }
  return picked;
}

function beginSprint(minutes) {
  if (!sprintDialog.open || sprintTarget?.packageId !== state?.id) return;
  const { scope: selectedScope, fromLibrary } = sprintTarget;
  const filter = sprintForm.elements['practice-filter'].value;
  const limit = Number(sprintForm.elements['practice-limit'].value);
  return run(async () => {
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > maxSprintMinutes || (!minutes && fromLibrary)) return;
    const now = Date.now();
    const sprint = minutes ? startSprint(minutes, now) : undefined;
    const practice = filter !== 'all' || limit > 0 ? { filter, limit } : undefined;
    const keepBrowserFilter = !fromLibrary && !practice && !state.settings.filteredPractice && state.settings.filteredStudy;
    const filteredStudy = practice ? practiceCardIds(selectedScope, filter, limit, now) : keepBrowserFilter || undefined;
    const selectionChanged = fromLibrary || Boolean(practice || state.settings.filteredPractice);
    const settings = {
      ...state.settings, scope: selectedScope, sprint, filteredStudy, filteredPractice: practice,
      filteredFromSelection: keepBrowserFilter ? state.settings.filteredFromSelection : undefined,
      studyPosition: selectionChanged ? undefined : state.settings.studyPosition,
    };
    await persist({ settings });
    if (!fromLibrary) textScale.setLevel(sprintScale.valueAsNumber);
    sprintDialog.close();
    if (selectionChanged) {
      updateView(true);
      scope.value = selectedScope ?? '';
      setScope();
    } else updateSprint();
  }, sprintStatus);
}

document.querySelector('#start-sprint').addEventListener('click', () => openSprint(state?.settings.scope));
document.querySelector('#close-sprint').addEventListener('click', () => sprintDialog.close());
document.querySelector('#sprint-deck-options').addEventListener('click', () => {
  sprintDialog.close();
  void openOptions();
});
sprintNormal.addEventListener('click', () => beginSprint(0));
sprintScale.addEventListener('input', () => {
  sprintScaleValue.textContent = `${(sprintScale.valueAsNumber / 10).toFixed(1)}倍`;
});
sprintForm.addEventListener('submit', event => {
  event.preventDefault();
  beginSprint(sprintMinutes.valueAsNumber);
});
sprintForm.querySelectorAll('[data-sprint-minutes]').forEach(button => {
  button.addEventListener('click', () => beginSprint(Number(button.dataset.sprintMinutes)));
});

function showSprintFinished() {
  if (!studying || sprintRemaining(state?.settings.sprint, Date.now()) !== 0 || sprintFinished.open) return;
  if (busy || dialogOpen() || (current && frame.hasAttribute('data-preparing'))) {
    sprintTimer = setTimeout(showSprintFinished, 200);
    return;
  }
  sprintFinishedStatus.textContent = '回答は保存されています。';
  sprintFinished.showModal();
  if (!current) return;
  run(async () => {
    const saved = state.settings.studyPosition;
    if (saved?.revision !== state.revision || saved.cardId !== current.id) await saveStudyPosition();
    sprintFinishedStatus.textContent = '回答と現在位置を保存しました。';
  }, sprintFinishedStatus);
}

function finishSprint(exit = false) {
  return run(async () => {
    const settings = { ...state.settings, sprint: undefined };
    if (sprintFinished.open && current) await saveStudyPosition(settings);
    else await persist({ settings });
    if (sprintFinished.open) sprintFinished.close();
    if (exit) {
      updateView(false);
      update();
      renderLibrary();
    }
    updateSprint();
  }, sprintFinished.open ? sprintFinishedStatus : status);
}

sprintFinished.addEventListener('cancel', event => event.preventDefault());
document.querySelector('#sprint-exit').addEventListener('click', () => finishSprint(true));
document.querySelector('#sprint-continue').addEventListener('click', () => finishSprint());
pauseSprintButton.addEventListener('click', () => run(async () => {
  const sprint = toggleSprint(state.settings.sprint, Date.now());
  await persist({ settings: { ...state.settings, sprint } });
  updateSprint();
}));
endSprintButton.addEventListener('click', () => finishSprint());

form.addEventListener('submit', event => {
  event.preventDefault();
  const action = event.submitter?.value ?? 'all';
  run(async () => {
    const selected = state.settings.scope;
    const previous = { ...studyOptions.forDeck(selected), dailyLimitsToday: studyOptions.todayForDeck(selected) };
    const day = studyDayStart(Date.now());
    const draft = studyOptionsForm.read(previous, action, day);
    if (!draft) return;
    const { dailyChanges, ...next } = draft;
    const orderChanged = (previous.order ?? 'original') !== next.order;
    const mixChanged = (previous.reviewMix ?? 'deck') !== next.reviewMix;
    const interdayChanged = (previous.interdayMix ?? 'deck') !== (next.interdayMix ?? 'deck');
    const reviewOrderChanged = (previous.reviewOrder ?? 'deck') !== (next.reviewOrder ?? 'deck') ||
      Boolean(previous.fsrsEnabled) !== Boolean(next.fsrsEnabled) || previous.fsrsRetention !== next.fsrsRetention;
    const newOrderChanged = (previous.newGather ?? 'simulator') !== (next.newGather ?? 'simulator')
      || (previous.newSort ?? 'gather-order') !== (next.newSort ?? 'gather-order');
    const capChanged = previous.applyParentLimits !== next.applyParentLimits ||
      previous.newCardsIgnoreReviewLimit !== next.newCardsIgnoreReviewLimit ||
      JSON.stringify(previous.dailyLimitsToday) !== JSON.stringify(next.dailyLimitsToday) ||
      Boolean(dailyChanges && (Object.keys(dailyChanges.preset).length || Object.keys(dailyChanges.deck).length));
    if (orderChanged && next.order === 'shuffle') {
      next.orderSeed = crypto.getRandomValues(new Uint32Array(1))[0];
    }
    const detachPreset = action === 'exam' && studyOptions.presetIdFor(selected);
    const base = detachPreset ? selectDeckStudyPreset(state.settings, selected, undefined) : state.settings;
    const saved = saveDeckStudyOptions(base, selected, next, studyOptions.inherited(selected), true);
    const settings = dailyChanges ? saveDeckLimitEdits(saved, selected, previous.studyPresetId, dailyChanges) : saved;
    await persist({ settings });
    cards = readScope();
    if (action === 'all') options.close();
    else {
      if (action === 'exam') refreshStudyOptionsForm();
      else studyOptionsForm.updateSaved(studyOptions.forDeck(selected), studyOptions.todayForDeck(selected), day);
      optionsStatus.textContent = action === 'exam'
        ? '不正解30分・正解5日・上限9999枚を保存しました。' : '不正解と正解の間隔を保存しました。';
    }
    const queueChanged = capChanged || orderChanged || mixChanged || interdayChanged || reviewOrderChanged || newOrderChanged;
    if (queueChanged) answer = false;
    update(queueChanged ? undefined : current?.id);
    if (!studying) renderLibrary();
  }, optionsStatus);
});

function handleStudyKeys(event) {
  if (!studying || dialogOpen() || event.defaultPrevented || event.repeat ||
      event.target.closest?.('a[href],input,button,select,textarea,[contenteditable]')) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    if (undoButton.hidden) return;
    event.preventDefault();
    undo();
    return;
  }
  if (event.metaKey || event.ctrlKey || !current) return;
  const grade = Object.keys(grades)[Number(event.key) - 1];
  if (answer && grade) {
    event.preventDefault();
    gradeCard(grade);
  } else if (event.key === ' ' || event.key === 'Enter') {
    if (event.target.closest?.('.qb-table-scroll')) return;
    event.preventDefault();
    if (answer) gradeCard('good');
    else revealAnswer();
  }
}

document.addEventListener('keydown', handleStudyKeys);
followCardLinks(frame);
followCardLinks(document.querySelector('#browser-preview-frame'));
const updateTapLayer = setupStudyCardInput(tapLayer, frame, {
  reveal: revealAnswer,
  openImage,
  openLink: openCardLink,
  enabled: () => studying && current && !busy && !dialogOpen() && !frame.hasAttribute('data-preparing'),
});
frame.addEventListener('load', () => {
  const document = frame.contentDocument;
  if (studying && current) {
    updateTapLayer(answer);
    requestAnimationFrame(() => {
      textScale.apply();
      reportViewport('card');
      if (document !== frame.contentDocument || frame.hidden || !current || !document?.body?.dataset.apkgFace) return;
      if (savedScroll?.cardId === current.id) {
        frame.contentWindow?.scrollTo({ top: savedScroll.top, behavior: 'instant' });
        savedScroll = undefined;
      }
      renderedCardDocument = document;
      answerTimer.shown();
    });
  }
  document?.addEventListener('keydown', handleStudyKeys);
  const images = document?.querySelectorAll('img[src]') ?? [];
  showImage.hidden = images.length === 0;
  toggleMasks.hidden = !(answer && document?.querySelector('img[data-apkg-unmasked-image]'));
  for (const image of images) {
    image.style.cursor = 'zoom-in';
    image.addEventListener('click', event => {
      if (busy) return;
      event.preventDefault();
      openImage(image);
    });
  }
});
toggleMasks.addEventListener('click', () => {
  const image = frame.contentDocument?.querySelector('img[data-apkg-unmasked-image]');
  if (!answer || !image || busy) return;
  const unmasked = toggleMasks.getAttribute('aria-pressed') === 'true';
  image.src = unmasked ? image.dataset.apkgMaskedImage : image.dataset.apkgUnmaskedImage;
  toggleMasks.setAttribute('aria-pressed', String(!unmasked));
});
showImage.addEventListener('click', () => {
  const image = frame.contentDocument?.querySelector('img[src]');
  if (!busy && image) openImage(image);
});
async function openPackage(id) {
  await selectPackage(id);
  state = await loadSession();
  await startSession();
}
packages.addEventListener('change', () => run(() => openPackage(packages.value)));
const gamepadButton = document.querySelector('#gamepad-button');
gamepadButton.hidden = !navigator.getGamepads;
gamepadButton.addEventListener('click', () => {
  if (!busy && !dialogOpen()) gamepadSettings.open();
});
listenForGamepad({
  onPress(button, standard) {
    if (gamepadDialog.open) {
      gamepadSettings.capture(button);
      return;
    }
    if (busy || !state || !studying) return;
    const command = commandForButton(button, answer ? 'answer' : 'question', gamepadSettings.bindings, standard);
    if (pauseDialog.open) {
      if (command === 'sprint') pauseDialog.close();
      return;
    }
    if (sprintFinished.open) {
      if (command === 'sprint') finishSprint();
      return;
    }
    if (dialogOpen()) return;
    if (command === 'undo') undo();
    else if (command === 'hideToday') {
      if (current) hideCurrentForToday();
      else restoreHiddenInScope();
    }
    else if (command === 'sprint') {
      if (sprintControls.hidden) pauseStudy();
      else if (pauseSprintButton.hidden) endSprintButton.click();
      else pauseSprintButton.click();
    } else if (command === 'reveal') revealAnswer();
    else if (command && Object.hasOwn(grades, command)) gradeCard(command);
  },
  onScroll(distance) {
    if (current && studying && !dialogOpen()) frame.contentWindow?.scrollBy({ top: distance, behavior: 'instant' });
  },
});
document.addEventListener('visibilitychange', () => {
  answerTimer.refresh();
  if (document.hidden) saveTabPosition();
  else if (state && !current) update();
});
window.addEventListener('pagehide', saveTabPosition);

async function syncCurrentProgress(key, background, receivedId) {
  if (busy) return undefined;
  if (!state) return 'no-deck';
  const id = state.id;
  if (receivedId && receivedId !== id) return 'download-pending';
  return synchronizeProgress(state, key, async (revision, checkpoint, snapshot) => {
    if (busy || state?.id !== id || (background && (studying || dialogOpen() || document.hidden))) return false;
    busy = true;
    try {
      await saveSyncSnapshot(id, revision, checkpoint, snapshot);
      state = await loadSession();
      setScope();
      if (!studying) renderLibrary();
      return true;
    } finally {
      busy = false;
      drainImport();
    }
  }, { downloadOnly: Boolean(receivedId) });
}

const scheduleProgressSync = setupProgressSync(toolsDialog, syncCurrentProgress,
    () => Boolean(state && !busy && !dialogOpen()), {
  packageInUse: () => state,
  async importPackage(download, id) {
    if (busy) throw new Error('処理が完了してからもう一度お試しください。');
    busy = true;
    try {
      await importFile(download.file, id, download);
    } finally {
      busy = false;
      drainImport();
    }
  },
  restoreProgress: (id, key) => syncCurrentProgress(key, false, id),
});


await run(async () => {
  state = await loadSession();
  if (isFormerSyncApp) {
    if (!state && !hasSavedSyncId() && !(await listPackages()).length) {
      location.replace(canonicalAppUrl);
      return;
    }
    document.querySelector('#migration-link').href = canonicalAppUrl;
    document.querySelector('#migration-notice-link').href = canonicalAppUrl;
    document.querySelector('#origin-migration').hidden = false;
    document.body.dataset.migrating = 'true';
    document.querySelector('#migration-notice').hidden = false;
  }
  updateView(Boolean(state && studying));
  if (state) await startSession(true);
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const updateStatus = document.querySelector('#update-status');
  const updateApp = document.querySelector('#update-app');
  const studyUpdate = document.querySelector('#study-update');
  studyUpdate.hidden = false;
  studyUpdate.addEventListener('click', () => updateApp.click());
  setupAppUpdate({
    button: updateApp,
    status: updateStatus,
    runUpdate(action) {
      file.disabled = true;
      return run(action, updateStatus).finally(() => { file.disabled = false; });
    },
    isBusy: () => busy,
  });
}
