"""Check Anki 25.09 FSRS review order through the real settings and study screens."""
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
reference = json.loads((fixtures / 'anki-fsrs-order.json').read_text())
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    cases = [('modern', 'ease-low', '難易度が高い順（FSRS）'),
             ('legacy', 'ease-high', '難易度が低い順（FSRS）'),
             ('modern', 'recall-low', '目標保持率に比べて思い出しにくい順'),
             ('legacy', 'recall-high', '目標保持率に比べて思い出しやすい順')]
    for style, choice, label in cases:
        page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True, timezone_id='Asia/Tokyo')
        page.clock.set_fixed_time(datetime.fromtimestamp(reference['now'], timezone.utc))
        page.goto(url)
        page.locator('#file').set_input_files(fixtures / f'fsrs-order-{style}.apkg')
        page.locator('#library-current button[data-deck-options]').first.click()
        dialog = page.locator('#options')
        expect(dialog).to_be_visible()
        select = dialog.locator('#review-order')
        expect(select.locator('option[value="ease-low"]')).to_have_text('容易さが低い順（SM-2）')
        dialog.locator('#options-fsrs').check()
        expect(select.locator(f'option[value="{choice}"]')).to_have_text(label)
        select.select_option(label=label)
        dialog.get_by_role('button', name='設定を保存', exact=True).click()
        expect(dialog).to_be_hidden()
        page.locator('#library-current button[data-scope]').first.click()
        card = page.frame_locator('#card').locator('body')
        for index, title in enumerate(reference['orders'][choice]):
            expect(card).to_have_text(title)
            if index == 1:
                page.reload()
                expect(card).to_have_text(title)
            page.locator('#reveal').click()
            page.locator('[data-grade="easy"]').click()
        expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
        print(f'{engine}/{style}: {choice} matched Anki for the complete review queue, including after reload.')
        page.close()
    browser.close()
