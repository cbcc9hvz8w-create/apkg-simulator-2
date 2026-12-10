"""Read Anki preset settings, copy compatible fields and apply them in study."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library, click_study_tool, choose_study_option

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    for style in ('modern', 'legacy'):
        page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
        page.goto(sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/')
        page.locator('#file').set_input_files(ROOT / 'test/fixtures' / f'options-{style}.apkg')
        start_from_library(page)
        card = page.frame_locator('#card').locator('body')
        expect(card).to_have_text('複数ステップの問題')
        scope = page.locator('#scope')
        choose_study_option(page, scope, label='元設定の検証')
        click_study_tool(page, '演習設定')
        original = page.locator('#anki-preset')
        original.get_by_text('Ankiの元設定').click()
        expect(original).to_contain_text('3分、30分')
        expect(original).to_contain_text('0枚')
        copy = original.get_by_role('button', name='対応する値を入力欄に反映')
        copy.click()
        expect(page.locator('#interval-again')).to_have_value('30')
        expect(page.locator('#limit-new')).to_have_value('123')
        expect(page.locator('#limit-review')).to_have_value('9999')
        page.locator('#options').get_by_role('button', name='閉じる').click()

        choose_study_option(page, scope, label='元設定の検証::直前演習')
        expect(card).to_have_text('一段階の問題')
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="again"] small')).to_have_text('30分後')
        click_study_tool(page, '演習設定')
        original.get_by_text('Ankiの元設定').click()
        expect(original.get_by_text('17枚', exact=True)).to_be_visible()
        copy.click()
        expect(page.locator('#interval-again')).to_have_value('60')
        expect(page.locator('#interval-good')).to_have_value('6')
        expect(page.locator('#limit-new')).to_have_value('17')
        expect(page.locator('#limit-review')).to_have_value('8000')
        page.get_by_role('button', name='設定を保存').click()
        expect(page.locator('#options')).to_be_hidden()
        page.reload()
        expect(card).to_have_text('一段階の問題')
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="again"] small')).to_have_text('1時間後')
        expect(page.locator('[data-grade="good"] small')).to_have_text('6日後')
        expect(page.locator('[data-grade="easy"] small')).to_have_text('8日後')
        page.locator('#file').set_input_files(ROOT / 'test/fixtures' / f'options-{style}.apkg')
        expect(page.locator('[data-grade="again"]')).to_be_hidden()
        expect(card).to_have_text('一段階の問題')
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="good"] small')).to_have_text('6日後')
        print(f'{engine}: {style} Anki APKG preset and deck limits matched and applied after saving.')
        page.close()
    browser.close()
