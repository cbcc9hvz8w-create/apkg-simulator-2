"""Check scheduling from imported Anki history through the real study screen."""
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
fixtures = ROOT / 'test/fixtures'
reference = json.loads((fixtures / 'anki-fsrs-history.json').read_text())
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def select_card(page, title):
    page.locator('#cards-button').click()
    query = page.locator('#card-query')
    query.fill(f'"{title}"')
    query.press('Enter')
    page.get_by_role('button', name='検索結果を演習', exact=True).click()
    expect(page.frame_locator('#card').locator('body')).to_have_text(title)


def reveal_and_compare(page, history):
    page.locator('#reveal').click()
    for grade in ('again', 'hard', 'good', 'easy'):
        state = history[grade]['normal']
        label = f"{state['review']['scheduledDays']}日後" if 'review' in state else '30分後'
        expect(page.locator(f'[data-grade="{grade}"] small')).to_have_text(label)


def log_entries(page):
    return page.evaluate("""() => new Promise(resolve => {
      const open = indexedDB.open('apkg-simulator-next-v1');
      open.onsuccess = () => {
        const db = open.result;
        const read = db.transaction('reviewHistory').objectStore('reviewHistory').getAll();
        read.onsuccess = () => { resolve(read.result); db.close(); };
      };
    })""")


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for style, title in [('modern', '完全な履歴'), ('legacy', '開始日で区切った履歴')]:
        page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True, timezone_id='Asia/Tokyo')
        page.clock.set_fixed_time(datetime.fromtimestamp(reference['now'], timezone.utc))
        page.goto(url)
        file = fixtures / f'fsrs-history-{style}.apkg'
        page.locator('#file').set_input_files(file)
        page.get_by_role('button', name='採点履歴の照合のデッキオプション', exact=True).click()
        dialog = page.locator('#options')
        dialog.locator('#options-fsrs').check()
        dialog.get_by_role('button', name='設定を保存', exact=True).click()
        expect(dialog).to_be_hidden()
        page.locator('#library button[data-scope=""]').click()
        select_card(page, title)
        history = reference['cases'][title]
        reveal_and_compare(page, history)
        page.locator('[data-grade="good"]').click()
        expect(page.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
        logs = log_entries(page)
        assert len(logs) == 1 and logs[0]['grade'] == 'good', logs
        memory = history['good']['normal']['review']['memoryState']
        for key, value in memory.items():
            assert abs(logs[0]['fsrsMemory'][key] - value) < 0.001, logs
        page.reload()
        expect(page.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
        assert log_entries(page) == logs
        print(f'{engine}/{style}: Anki history reconstructed across all grade buttons and the saved result survived reopening.')
        page.close()
    browser.close()
