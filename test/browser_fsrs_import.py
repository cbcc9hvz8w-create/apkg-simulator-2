"""Check that an imported FSRS preset is visible and ordinary grading still works."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for style, viewport in [('modern', {'width': 390, 'height': 820}), ('legacy', {'width': 1280, 'height': 960})]:
        page = browser.new_page(viewport=viewport, has_touch=True)
        page.goto(url)
        filename = f'fsrs-reference-{style}'
        page.locator('#file').set_input_files(ROOT / 'test/fixtures' / f'{filename}.apkg')
        deck = page.locator('#library-current button[data-deck-options]').first
        dialog = page.locator('#options')
        for reopen in range(2):
            deck.click()
            expect(dialog).to_be_visible()
            original = dialog.locator('#anki-preset')
            original.get_by_text('Ankiの元設定').click()
            for value in ['87％', '92％', 'FSRS-6（21個）']:
                expect(original.get_by_text(value, exact=True)).to_be_visible()
            expect(original.locator('#anki-timer-note')).to_contain_text('FSRSの有効・無効が含まれていません')
            original.get_by_role('button', name='対応する値を入力欄に反映').click()
            expect(dialog.locator('#interval-again')).to_have_value('3m 30m')
            expect(dialog.locator('#interval-relearn')).to_have_value('30')
            if not reopen:
                dialog.get_by_role('button', name='設定を保存', exact=True).click()
                expect(dialog).to_be_hidden()
                page.reload()
            else:
                dialog.get_by_role('button', name='閉じる', exact=True).click()

        page.locator('#library-current button[data-scope]').first.click()
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('#grades')).to_be_visible()
        page.locator('[data-grade="good"]').click()
        expect(page.locator('#reveal')).to_be_visible()
        print(f'{engine}: {style} FSRS values were retained after reload and ordinary grading worked.')
        page.close()
    browser.close()
