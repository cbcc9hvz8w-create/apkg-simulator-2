"""Apply a new-card collection order and a different display order in the real study screen."""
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
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
    page.goto(sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/new-order.apkg')
    start_from_library(page)
    choose_study_option(page, page.locator('#scope'), label='新規順の検証')
    dialog = page.locator('#options')
    click_study_tool(page, '演習設定')
    gather = dialog.locator('#new-card-gather')
    sort = dialog.locator('#new-card-sort')
    expect(gather).to_have_value('simulator')
    expect(sort).to_have_value('gather-order')
    dialog.locator('#anki-preset summary').click()
    dialog.get_by_role('button', name='対応する値を入力欄に反映').click()
    expect(gather).to_have_value('deck-random-notes')
    expect(sort).to_have_value('random-card')
    gather.select_option('lowest')
    sort.select_option('template')
    show_daily_limit(page, 'new', 'deck')
    expect(page.locator('#limit-new')).to_have_value('4')
    dialog.get_by_role('button', name='設定を保存', exact=True).click()
    expect(dialog).to_be_hidden()
    card = page.frame_locator('#card').locator('body')
    for index, text in enumerate(['表 3', '裏 1', '裏 0', '裏 2']):
        expect(card).to_have_text(text)
        if index == 1:
            page.reload()
            expect(card).to_have_text(text)
            click_study_tool(page, '演習設定')
            expect(gather).to_have_value('lowest')
            expect(sort).to_have_value('template')
            dialog.get_by_role('button', name='閉じる', exact=True).click()
        page.locator('#reveal').click()
        page.locator('[data-grade="easy"]').click()
    expect(page.locator('#status')).to_have_text('今日の上限に達しました。')
    page.locator('#back-to-library').click()
    print(f'{engine}: imported both options, collected four cards by position, sorted them by template, resumed the order after reload.')
    browser.close()
