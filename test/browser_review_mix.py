"""Compare the three new/review orders against the Anki 25.09 fixture."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import choose_study_option, click_study_tool, start_from_library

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
    cases = [
        ('review-first', ['復習 1', '復習 2', '新規 1', '新規 2']),
        ('new-first', ['新規 1', '新規 2', '復習 1', '復習 2']),
        ('mix', ['復習 1', '新規 1', '復習 2', '新規 2']),
    ]
    for mode, expected in cases:
        page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/mix-modern.apkg')
        start_from_library(page)
        card = page.frame_locator('#card').locator('body')
        expect(card).to_have_text('期限の来た習得中')
        choose_study_option(page, page.locator('#scope'), label='表示順の検証')
        click_study_tool(page, '演習設定')
        display_order = page.get_by_role('combobox', name='新規カード表示のタイミング', exact=True)
        expect(display_order).to_have_value('deck')
        page.locator('#anki-preset summary').click()
        page.get_by_role('button', name='対応する値を入力欄に反映').click()
        expect(display_order).to_have_value('review-first')
        display_order.select_option(mode)
        # Finish each graded card in one answer so the check isolates display order.
        page.locator('#interval-good').fill('1d')
        page.get_by_role('button', name='設定を保存', exact=True).click()
        expect(page.locator('#options')).to_be_hidden()
        reveal = page.get_by_role('button', name='答えを表示', exact=True)
        good = page.locator('[data-grade="good"]')
        for index, title in enumerate(['期限の来た習得中', *expected]):
            expect(card).to_have_text(title)
            if index == 2:
                page.reload()
                expect(card).to_have_text(title)
                click_study_tool(page, '演習設定')
                expect(display_order).to_have_value(mode)
                page.locator('#options').get_by_role('button', name='閉じる').click()
            reveal.click()
            good.click()
        expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
        print(f'{engine}: {mode} matched the five-card Anki 25.09 order, including after reload.')
        page.close()
    browser.close()
