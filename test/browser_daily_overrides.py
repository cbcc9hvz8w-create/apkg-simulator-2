"""Apply temporary caps under a parent deck and check that they expire at 04:00."""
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


def grade(page, number):
    expect(page.frame_locator('#card').locator('body')).to_contain_text(f'検証問題 {number}')
    page.locator('#reveal').click()
    page.locator('[data-grade="good"]').click()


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
    child_id = child.get_attribute('value')
    parent_label = child.inner_text().split('::')[0]
    choose_study_option(page, scope, child_id)
    dialog = page.locator('#options')
    editor = page.locator('#card-edit')
    for number in [4, 5]:
        page.locator('#study-add').click()
        editor.get_by_role('textbox', name='問題', exact=True).fill(f'検証問題 {number}')
        editor.get_by_role('textbox', name='解答', exact=True).fill('追加解答')
        editor.get_by_role('button', name='カードを保存', exact=True).click()
        expect(editor).to_be_hidden()

    click_study_tool(page, '演習設定')
    show_daily_limit(page, 'new')
    page.locator('#limit-new').fill('3')
    show_daily_limit(page, 'new', 'today')
    page.locator('#limit-new-today').fill('1')
    page.locator('#interval-good').fill('1d')
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(dialog).to_be_hidden()
    grade(page, 2)
    status = page.locator('#status')
    expect(status).to_have_text('今日の上限に達しました。')
    page.reload()
    expect(status).to_have_text('今日の上限に達しました。')
    choose_study_option(page, scope, label=parent_label)
    grade(page, 1)
    grade(page, 3)
    expect(status).to_have_text('今日の上限に達しました。')

    page.clock.set_fixed_time(datetime(2026, 12, 11, 4, 1))
    page.reload()
    choose_study_option(page, scope, child_id)
    click_study_tool(page, '演習設定')
    expect(page.locator('#limit-new')).to_have_value('3')
    expect(page.locator('#limit-new-today')).to_have_value('')
    dialog.get_by_role('button', name='閉じる', exact=True).click()
    for number in [2, 4, 5]:
        grade(page, number)
    expect(status).to_have_text('いま出題できるカードはありません。')

    page.clock.set_fixed_time(datetime(2026, 12, 12, 4, 1))
    page.reload()
    click_study_tool(page, '演習設定')
    show_daily_limit(page, 'review')
    page.locator('#limit-review').fill('2')
    show_daily_limit(page, 'review', 'today')
    page.locator('#limit-review-today').fill('1')
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(dialog).to_be_hidden()
    grade(page, 2)
    expect(status).to_have_text('今日の上限に達しました。')
    click_study_tool(page, '演習設定')
    show_daily_limit(page, 'review', 'today')
    page.locator('#limit-review-today').fill('0')
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(dialog).to_be_hidden()
    grade(page, 4)
    grade(page, 5)
    expect(status).to_have_text('いま出題できるカードはありません。')
    print(f'{engine}: child new cap, parent aggregation, 04:00 expiry, and zero-as-unlimited review cap verified.')
    browser.close()
