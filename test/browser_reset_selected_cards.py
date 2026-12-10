"""Reset a selected browser card and keep past answers and other schedules."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, start_from_library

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
    for width in (390, 1280):
        page = browser.new_page(viewport={'width': width, 'height': 820}, has_touch=True)
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        start_from_library(page)
        card = page.frame_locator('#card').locator('body')
        for number, grade in [(1, 'good'), (2, 'again')]:
            expect(card).to_contain_text(f'検証問題 {number}')
            page.locator('#reveal').click()
            page.locator(f'[data-grade="{grade}"]').click()
        expect(card).to_contain_text('検証問題 3')

        page.locator('#cards-button').click()
        dialog = page.locator('#card-browser')
        first = dialog.get_by_role('button', name='検証問題 1', exact=True)
        second = dialog.get_by_role('button', name='検証問題 2', exact=True)
        reset = dialog.get_by_role('button', name='選んだカードを新規に戻す', exact=True)
        expect(reset).to_be_hidden()
        dialog.get_by_role('button', name='カードを選択', exact=True).click()
        expect(reset).to_be_disabled()
        dialog.get_by_role('checkbox', name='検証問題 1を選択', exact=True).check()
        expect(reset).to_be_enabled()
        expect(first).to_contain_text('復習')
        expect(second).to_contain_text('習得中')

        page.once('dialog', lambda confirm: confirm.dismiss())
        reset.click()
        expect(first).to_contain_text('復習')

        def accept(confirm):
            assert '1枚' in confirm.message
            confirm.accept()

        page.once('dialog', accept)
        reset.click()
        expect(dialog.locator('#browser-study-status')).to_have_text('1枚を新規に戻しました。')
        expect(first).to_contain_text('新規')
        expect(second).to_contain_text('習得中')
        expect(reset).to_be_disabled()
        dialog.get_by_role('button', name='閉じる', exact=True).click()
        expect(card).to_contain_text('検証問題 3')
        page.reload()
        click_study_tool(page, '学習履歴')
        history = page.locator('#history-dialog')
        expect(history.locator('#history-total')).to_have_text('2回')
        expect(history.locator('#history-list').get_by_text('正解', exact=True)).to_be_visible()
        expect(history.locator('#history-list').get_by_text('不正解', exact=True)).to_be_visible()
        history.get_by_role('button', name='閉じる', exact=True).click()

        page.locator('#cards-button').click()
        expect(first).to_contain_text('新規')
        expect(second).to_contain_text('習得中')
        dialog.get_by_role('button', name='カードを選択', exact=True).click()
        dialog.get_by_role('checkbox', name='検証問題 1を選択', exact=True).check()
        dialog.get_by_role('button', name='選んだカードを演習（1枚）', exact=True).click()
        expect(card).to_contain_text('検証問題 1')
        expect(page.locator('[data-kind="new"]')).to_have_attribute('aria-current', 'true')
        print(f'{engine}: {width}px, cancel and selective reset checked; other schedules and both past answers preserved.')
        page.close()
    browser.close()
