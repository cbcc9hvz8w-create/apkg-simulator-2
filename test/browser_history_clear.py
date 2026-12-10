"""Delete history for one imported subdeck while retaining schedules and the other subdeck."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import choose_study_option, click_study_tool, start_from_library


ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def persisted_study(page):
    return page.evaluate("""() => new Promise((resolve, reject) => {
      const request = indexedDB.open('apkg-simulator-next-v1');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction(['settings', 'progress']);
        transaction.onerror = () => reject(transaction.error);
        const active = transaction.objectStore('settings').get('active');
        active.onsuccess = () => {
          const record = transaction.objectStore('progress').get(active.result);
          record.onsuccess = () => {
            const { answers, daily, undo } = record.result;
            resolve({ answers, daily, undo });
          };
        };
        transaction.oncomplete = () => db.close();
      };
    })""")


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**launch)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    start_from_library(page)
    click_study_tool(page, '演習設定')
    page.locator('#interval-good').fill('21')
    page.get_by_role('button', name='間隔を保存', exact=True).click()
    expect(page.locator('#options-status')).to_contain_text('保存しました')
    page.locator('#close-options').click()
    card = page.frame_locator('#card').locator('body')
    for number, grade in [(1, 'good'), (2, 'easy'), (3, 'easy')]:
        expect(card).to_contain_text(f'検証問題 {number}')
        page.locator('#reveal').click()
        if number == 1:
            expect(page.locator('[data-grade="good"] small')).to_have_text('21日後')
        page.locator(f'[data-grade="{grade}"]').click()

    scope = page.locator('#scope')
    choose_study_option(page, scope, label='再出題確認::A')
    click_study_tool(page, '学習履歴')
    dialog = page.locator('#history-dialog')
    expect(dialog.locator('#history-total')).to_have_text('2回')
    expect(dialog.locator('#history-young')).to_have_text('1')
    expect(dialog.locator('#history-mature')).to_have_text('1')
    expect(dialog.locator('#history-due')).to_have_text('0')
    before = persisted_study(page)
    assert len(before['answers']) == 3
    dialog.locator('#prepare-clear-history').click()
    expect(dialog.locator('#clear-history-target')).to_contain_text('「再出題確認::A」の回答履歴2件')
    dialog.locator('#cancel-clear-history').click()
    expect(dialog.locator('#history-total')).to_have_text('2回')
    dialog.locator('#prepare-clear-history').click()
    dialog.locator('#clear-history').click()
    expect(dialog.locator('#clear-history-status')).to_have_text('回答履歴を削除しました。')
    expect(dialog.locator('#history-total')).to_have_text('0回')
    expect(dialog.locator('#history-list li')).to_have_count(0)
    assert persisted_study(page) == before
    expect(dialog.locator('#history-mature')).to_have_text('1')

    dialog.locator('#close-history').click()
    choose_study_option(page, scope, label='再出題確認::B')
    page.reload()
    click_study_tool(page, '学習履歴')
    expect(dialog.locator('#history-total')).to_have_text('1回')
    expect(dialog.locator('#history-list li')).to_contain_text('検証問題 2')
    dialog.locator('#close-history').click()
    choose_study_option(page, scope, label='再出題確認::A')
    click_study_tool(page, '学習履歴')
    expect(dialog.locator('#history-total')).to_have_text('0回')
    expect(dialog.locator('#history-young')).to_have_text('1')
    expect(dialog.locator('#history-mature')).to_have_text('1')
    print(f'{engine}: 21-day threshold, cancellation, scoped history deletion and unchanged answer records verified.')
    browser.close()
