"""Exercise FSRS settings, grading, undo and synchronization in separate browsers."""
from datetime import datetime
import json
from pathlib import Path
import subprocess
import sys

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / 'test/fixtures/fsrs-reference-modern.apkg'
REFERENCE = json.loads((FIXTURE.parent / 'anki-fsrs-reference.json').read_text())
EASY_LABEL = str(REFERENCE['fsrs']['新規']['saved']['easy']['days']) + '日後'
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}
preview = subprocess.Popen(['node', str(ROOT / 'sync/local-preview.mjs')],
                           cwd=ROOT, stdout=subprocess.PIPE, text=True) if len(sys.argv) == 2 else None
url = preview.stdout.readline().strip() if preview else sys.argv[2]


def open_package(browser):
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
    page.clock.set_fixed_time(datetime.now().replace(hour=12, minute=0, second=0, microsecond=0))
    page.goto(url)
    page.locator('#file').set_input_files(FIXTURE)
    expect(page.locator('#library-current')).to_be_visible()
    return page


def open_settings(page):
    page.locator('#library-current button[data-deck-options]').first.click()
    expect(page.locator('#options')).to_be_visible()


def open_sync(page):
    page.locator('#library-settings').click()
    page.get_by_role('button', name='学習記録を同期', exact=True).click()
    return page.locator('#progress-sync-panel')


def close_sync(page):
    page.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()


def sync(page, expected):
    open_sync(page)
    expect(page.locator('#progress-sync-status')).to_have_text(expected, timeout=20000)
    close_sync(page)


def grade_new_easy(page, then_undo=False):
    page.locator('#library-current button[data-scope]').first.click()
    page.locator('#cards-button').click()
    query = page.locator('#card-query')
    query.fill('"新規"')
    query.press('Enter')
    page.get_by_role('button', name='検索結果を演習', exact=True).click()
    expect(page.frame_locator('#card').locator('body')).to_have_text('新規')
    page.locator('#reveal').click()
    expect(page.locator('[data-grade="easy"] small')).to_have_text(EASY_LABEL)
    page.locator('[data-grade="easy"]').click()
    expect(page.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
    if then_undo:
        page.get_by_role('button', name='1つ戻す').click()
        expect(page.frame_locator('#card').locator('body')).to_have_text('新規')
        page.locator('#reveal').click()
        expect(page.locator('[data-grade="easy"] small')).to_have_text(EASY_LABEL)
        page.locator('[data-grade="easy"]').click()
        expect(page.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
    page.get_by_role('button', name='← 一覧', exact=True).click()


def attempts(page):
    return page.evaluate("""() => new Promise((resolve, reject) => {
      const request = indexedDB.open('apkg-simulator-next-v1');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const read = db.transaction('progress').objectStore('progress').getAll();
        read.onsuccess = () => { resolve(read.result.flatMap(item => Object.values(item.answers ?? {}))); db.close(); };
      };
    })""")


try:
    with sync_playwright() as p:
        browser = getattr(p, engine).launch(**launch)
        source, target = [open_package(browser) for _ in range(2)]
        open_settings(source)
        toggle = source.locator('#options-fsrs')
        expect(toggle).not_to_be_checked()
        toggle.check()
        source.get_by_role('button', name='設定を保存', exact=True).click()
        expect(source.locator('#options')).to_be_hidden()
        source.reload()
        open_settings(source)
        expect(toggle).to_be_checked()
        source.locator('#options').get_by_role('button', name='閉じる', exact=True).click()
        grade_new_easy(source, then_undo=True)
        grades = attempts(source)
        assert len(grades) == 1 and 8 < grades[0]['fsrsMemory']['stability'] < 9, grades
        assert grades[0]['fsrsReps'] == REFERENCE['fsrs']['新規']['saved']['easy']['reps'], grades
        assert grades[0]['fsrsRecall'] == {'retention': 0.92, 'decay': 0.154}, grades
        panel = open_sync(source)
        panel.get_by_role('button', name='新しい同期IDを作る', exact=True).click()
        expect(source.locator('#progress-sync-status')).to_have_text('同期IDを保存しました。')
        key = panel.get_by_label('同期ID', exact=True).input_value()
        close_sync(source)
        panel = open_sync(target)
        panel.get_by_label('同期ID', exact=True).fill(key)
        panel.get_by_role('button', name='同期IDを保存', exact=True).click()
        expect(target.locator('#progress-sync-status')).to_have_text('同期IDを保存しました。')
        close_sync(target)
        sync(source, 'この端末の学習記録を同期しました。')
        sync(target, '別の端末の学習記録を反映しました。')
        assert attempts(target) == grades
        open_settings(target)
        expect(target.locator('#options-fsrs')).to_be_checked()
        target.locator('#options').get_by_role('button', name='閉じる', exact=True).click()
        print(f'{engine}: FSRS settings, Easy interval, undo, saved memory and synchronization passed.')
        browser.close()
finally:
    if preview:
        preview.terminate()
