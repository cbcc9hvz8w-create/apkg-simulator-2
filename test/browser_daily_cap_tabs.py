"""Check the three daily-limit tabs and the scopes they actually change."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import choose_study_option, click_study_tool, show_daily_limit, start_from_library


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
        scope = page.locator('#scope')
        child_a = scope.locator('option').filter(has_text='::A').get_attribute('value')
        child_b = scope.locator('option').filter(has_text='::B').get_attribute('value')
        dialog = page.locator('#options')
        selector = dialog.locator('#options-preset-choice')
        save = dialog.get_by_role('button', name='設定を保存', exact=True)
        close = dialog.get_by_role('button', name='閉じる', exact=True)

        choose_study_option(page, scope, child_a)
        click_study_tool(page, '演習設定')
        dialog.get_by_role('button', name='複製', exact=True).click()
        expect(dialog.locator('#options-preset-status')).to_contain_text('複製しました')
        preset = selector.input_value()
        expect(page.locator('#limit-new-tab-preset')).to_have_attribute('aria-selected', 'true')
        page.locator('#limit-new-preset').fill('4')
        page.locator('#limit-new-preset').press('Tab')
        expect(page.locator('#daily-limit-status')).to_have_text('保存済み')
        page.locator('#limit-new-tab-preset').press('ArrowRight')
        expect(page.locator('#limit-new-tab-deck')).to_have_attribute('aria-selected', 'true')
        page.locator('#limit-new').fill('3')
        show_daily_limit(page, 'new', 'today')
        page.locator('#limit-new-today').fill('2')
        page.locator('#limit-new-today').press('Enter')
        expect(page.locator('#daily-limit-status')).to_have_text('保存済み')
        close.click()
        expect(dialog).to_be_hidden()

        choose_study_option(page, scope, child_b)
        click_study_tool(page, '演習設定')
        selector.select_option(preset)
        expect(dialog.locator('#options-preset-status')).to_contain_text('適用しました')
        expect(page.locator('#limit-new-preset')).to_have_value('4')
        show_daily_limit(page, 'new')
        expect(page.locator('#limit-new')).to_have_value('4')
        show_daily_limit(page, 'new', 'today')
        expect(page.locator('#limit-new-today')).to_have_value('')
        close.click()

        choose_study_option(page, scope, child_a)
        page.reload()
        click_study_tool(page, '演習設定')
        expect(page.locator('#limit-new-tab-today')).to_have_attribute('aria-selected', 'true')
        expect(page.locator('#limit-new-today')).to_have_value('2')
        show_daily_limit(page, 'new')
        expect(page.locator('#limit-new')).to_have_value('3')
        dialog.locator('#interval-again').fill('92')
        dialog.get_by_role('button', name='新規カードの上限を元に戻す', exact=True).click()
        expect(page.locator('#limit-new')).to_have_value('4')
        expect(page.locator('#daily-limit-status')).to_have_text('保存済み')
        expect(dialog.locator('#interval-again')).to_have_value('92')
        close.click()
        click_study_tool(page, '演習設定')
        expect(dialog.locator('#interval-again')).to_have_value('30')
        expect(page.locator('#limit-new-today')).to_have_value('2')
        expect(page.locator('#limit-new')).to_have_value('4')
        assert dialog.evaluate('el => el.scrollWidth <= el.clientWidth')
        show_daily_limit(page, 'review', 'preset')
        page.locator('#limit-review-preset').fill('-1')
        show_daily_limit(page, 'review', 'today')
        save.click()
        expect(page.locator('#limit-review-tab-preset')).to_have_attribute('aria-selected', 'true')
        assert not page.locator('#limit-review-preset').evaluate('input => input.validity.valid')
        close.click()
        print(f'{engine} at {width}px: limit edits and reset persisted independently, leaving the interval draft untouched.')
        page.close()
    browser.close()
