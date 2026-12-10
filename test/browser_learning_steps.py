"""Apply the multistep preset exported by Anki and verify actual study state."""
from datetime import datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, choose_study_option, start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for style in ('modern', 'legacy'):
        page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
        page.clock.set_fixed_time(datetime(2026, 12, 10, 12))
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures' / f'options-{style}.apkg')
        start_from_library(page)
        choose_study_option(page, page.locator('#scope'), label='元設定の検証')
        click_study_tool(page, '演習設定')
        page.get_by_text('Ankiの元設定', exact=True).click()
        page.get_by_role('button', name='対応する値を入力欄に反映').click()
        expect(page.locator('#interval-again')).to_have_value('3m 30m')
        page.get_by_role('button', name='設定を保存', exact=True).click()
        expect(page.locator('#options')).to_be_hidden()

        page.get_by_role('button', name='カードを探す', exact=True).click()
        search = page.locator('#card-query')
        search.fill('"複数ステップの問題"')
        search.press('Enter')
        page.get_by_role('button', name='検索結果を演習', exact=True).click()
        card = page.frame_locator('#card').locator('body')
        expect(card).to_have_text('複数ステップの問題')
        again = page.locator('[data-grade="again"]')
        hard = page.locator('[data-grade="hard"]')
        good = page.locator('[data-grade="good"]')
        easy = page.locator('[data-grade="easy"]')
        reveal = page.locator('#reveal')
        reveal.click()
        expect(again.locator('small')).to_have_text('3分後')
        expect(hard.locator('small')).to_have_text('17分後')
        expect(good.locator('small')).to_have_text('30分後')
        expect(easy.locator('small')).to_have_text('9日後')
        good.click()
        expect(card).to_have_text('複数ステップの問題')
        expect(page.locator('[data-kind="retry"]')).to_have_attribute('aria-current', 'true')
        expect(page.locator('[data-kind="correct"]')).to_have_text('完了 0')
        page.reload()
        reveal.click()
        expect(hard.locator('small')).to_have_text('30分後')
        expect(good.locator('small')).to_have_text('4日後')

        again.click()
        expect(card).to_have_text('複数ステップの問題')
        reveal.click()
        expect(good.locator('small')).to_have_text('30分後')
        good.click()
        expect(card).to_have_text('複数ステップの問題')
        reveal.click()
        expect(good.locator('small')).to_have_text('4日後')
        good.click()
        expect(page.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
        expect(page.locator('[data-kind="correct"]')).to_have_text('完了 1')
        print(f'{engine}: {style} APKG, next step, reload, Again reset and graduation verified.')
        page.close()
    browser.close()
