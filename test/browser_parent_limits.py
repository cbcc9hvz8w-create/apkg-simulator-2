"""Apply a parent's remaining daily budget in separate subdeck practice."""
from datetime import datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import show_daily_limit, click_study_tool, choose_study_option, start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
    page.clock.set_fixed_time(datetime(2026, 12, 10, 12))
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    start_from_library(page)
    scope = page.locator('#scope')
    child = scope.locator('option').filter(has_text='::B')
    parent = child.inner_text().split('::')[0]
    choose_study_option(page, scope, label=parent)
    dialog = page.locator('#options')
    checkbox = dialog.get_by_role('checkbox', name='上限をメインデッキから適用', exact=True)
    click_study_tool(page, '演習設定')
    expect(checkbox).not_to_be_checked()
    show_daily_limit(page, 'new', 'today')
    page.locator('#limit-new-today').fill('1')
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(dialog).to_be_hidden()
    body = page.frame_locator('#card').locator('body')
    expect(body).to_contain_text('検証問題 1')
    page.locator('#reveal').click()
    page.locator('[data-grade="good"]').click()
    status = page.locator('#status')
    expect(status).to_have_text('今日の上限に達しました。')

    choose_study_option(page, scope, child.get_attribute('value'))
    expect(body).to_contain_text('検証問題 2')
    click_study_tool(page, '演習設定')
    expect(page.locator('#limit-new-today')).to_have_value('')
    show_daily_limit(page, 'new')
    page.locator('#limit-new').fill('3')
    checkbox.check()
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(dialog).to_be_hidden()
    expect(status).to_have_text('今日の上限に達しました。')
    page.reload()
    expect(status).to_have_text('今日の上限に達しました。')

    page.clock.set_fixed_time(datetime(2026, 12, 11, 4, 1))
    page.reload()
    expect(body).to_contain_text('検証問題 2')
    click_study_tool(page, '演習設定')
    expect(checkbox).to_be_checked()
    expect(page.locator('#limit-new')).to_have_value('3')
    print(f'{engine}: sibling answers depleted the parent cap only when enabled; a temporary parent cap expired at 04:00.')
    browser.close()
