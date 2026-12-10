"""Exercise named presets through importing, duplicating, sharing and grading."""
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


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**launch)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for width, height in [(1280, 960), (390, 820)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=True)
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        start_from_library(page)
        dialog = page.locator('#options')
        selector = dialog.locator('#options-preset-choice')
        title = dialog.locator('#options-name')
        save = dialog.get_by_role('button', name='設定を保存', exact=True)
        close = dialog.get_by_role('button', name='閉じる', exact=True)
        status = dialog.locator('#options-preset-status')
        again = dialog.locator('#interval-again')
        scope = page.locator('#scope')
        child_a = scope.locator('option').filter(has_text='::A').get_attribute('value')
        child_b = scope.locator('option').filter(has_text='::B').get_attribute('value')

        choose_study_option(page, scope, child_a)
        click_study_tool(page, '演習設定')
        again.fill('90')
        save.click()
        expect(dialog).to_be_hidden()
        click_study_tool(page, '演習設定')
        dialog.get_by_role('button', name='複製', exact=True).tap()
        expect(status).to_contain_text('複製しました')
        expect(again).to_have_value('90')
        assert selector.input_value().startswith('preset:')
        first = selector.input_value()
        title.fill('直前共有')
        save.click()
        expect(dialog).to_be_hidden()

        choose_study_option(page, scope, child_b)
        click_study_tool(page, '演習設定')
        expect(again).to_have_value('30')
        selector.select_option(first)
        expect(status).to_have_text('プリセットを適用しました。')
        expect(again).to_have_value('90')
        again.fill('120')
        save.click()
        expect(dialog).to_be_hidden()
        page.reload()
        click_study_tool(page, '演習設定')
        expect(selector).to_have_value(first)
        expect(again).to_have_value('120')
        close.click()

        choose_study_option(page, scope, child_a)
        click_study_tool(page, '演習設定')
        expect(again).to_have_value('120')
        dialog.get_by_role('button', name='複製', exact=True).tap()
        expect(title).to_have_value('直前共有のコピー')
        assert selector.input_value() != first
        again.fill('180')
        save.click()
        expect(dialog).to_be_hidden()
        page.locator('#reveal').click()
        expect(page.locator('[data-grade="again"]')).to_contain_text('3時間後')

        choose_study_option(page, scope, child_b)
        click_study_tool(page, '演習設定')
        expect(again).to_have_value('120')
        selector.select_option('current')
        expect(again).to_have_value('30')
        close.click()
        print(f'{engine} at {width}px: copied, shared, edited, independently copied and unlinked presets.')
        page.close()
    browser.close()
