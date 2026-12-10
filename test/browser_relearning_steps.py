"""Study Anki 25.09 review cards through a configured two-step relearning flow."""
from datetime import datetime, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, choose_study_option, start_from_library

ROOT = Path(__file__).resolve().parents[1]
fixtures = Path(sys.argv[1])
engine = sys.argv[2]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    url = sys.argv[3] if len(sys.argv) > 3 else f'http://127.0.0.1:{server.server_port}/'
    for style in ('modern', 'legacy'):
        page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
        page.clock.set_fixed_time((datetime.now() + timedelta(days=1)).replace(hour=12, minute=0, second=0))
        page.goto(url)
        page.locator('#file').set_input_files(fixtures / f'relearning-{style}.apkg')
        start_from_library(page)
        scope = page.locator('#scope')
        choose_study_option(page, scope, scope.locator('option').nth(1).get_attribute('value'))
        click_study_tool(page, '演習設定')
        page.get_by_text('Ankiの元設定', exact=True).click()
        page.get_by_role('button', name='対応する値を入力欄に反映').click()
        expect(page.locator('#interval-relearn')).to_have_value('2m 15m')
        page.locator('#interval-good').fill('5d')
        page.get_by_role('button', name='設定を保存', exact=True).click()
        expect(page.locator('#options')).to_be_hidden()

        card = page.frame_locator('#card').locator('body')
        reveal = page.locator('#reveal')
        again = page.locator('[data-grade="again"]')
        hard = page.locator('[data-grade="hard"]')
        good = page.locator('[data-grade="good"]')
        retry = page.locator('[data-kind="retry"]')
        correct = page.locator('[data-kind="correct"]')
        expect(card).to_have_text('再習得する復習カード')
        reveal.click()
        expect(again.locator('small')).to_have_text('2分後')
        expect(good.locator('small')).to_have_text('5日後')
        again.click()
        expect(retry).to_have_attribute('aria-current', 'true')
        reveal.click()
        expect(hard.locator('small')).to_have_text('9分後')
        expect(good.locator('small')).to_have_text('15分後')
        good.click()
        expect(card).to_have_text('再習得する復習カード')
        expect(correct).to_have_text('完了 0')
        page.reload()
        reveal.click()
        expect(hard.locator('small')).to_have_text('15分後')
        expect(good.locator('small')).to_have_text('5日後')
        again.click()
        expect(card).to_have_text('再習得する復習カード')
        reveal.click()
        expect(good.locator('small')).to_have_text('15分後')
        good.click()
        expect(card).to_have_text('再習得する復習カード')
        reveal.click()
        good.click()
        expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
        expect(correct).to_have_text('完了 1')
        print(f'{engine}: {style} due review entered relearning, returned to step one after Again, and finished at the configured interval.')
        page.close()
    browser.close()
