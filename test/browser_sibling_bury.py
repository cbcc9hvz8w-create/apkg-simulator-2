"""Verify Anki sibling options, hiding, undo and the next study day."""
from datetime import datetime, timedelta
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
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
    now = datetime.now().replace(hour=12, minute=0, second=0, microsecond=0)
    page.clock.set_fixed_time(now)
    page.goto(sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/bury-modern.apkg')
    start_from_library(page)
    card = page.frame_locator('#card').locator('body')
    expect(card).to_contain_text('兄弟の問題')
    expect(card.locator('.cloze-question')).to_be_visible()
    choose_study_option(page, page.locator('#scope'), label='兄弟カード検証')
    click_study_tool(page, '演習設定')
    settings = page.locator('#sibling-settings')
    expect(settings.locator('#bury-new')).not_to_be_checked()
    page.locator('#anki-preset summary').click()
    page.get_by_role('button', name='対応する値を入力欄に反映').click()
    for checkbox in settings.get_by_role('checkbox').all():
        expect(checkbox).to_be_checked()
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(page.locator('#options')).to_be_hidden()

    def grade_good():
        page.get_by_role('button', name='答えを表示', exact=True).click()
        page.locator('[data-grade="good"]').click()

    hidden = page.locator('#restore-hidden')
    grade_good()
    expect(card).to_contain_text('別のノート')
    expect(hidden).to_have_text('非表示カードを表示（1枚）')
    page.reload()
    expect(card).to_contain_text('別のノート')
    expect(hidden).to_have_text('非表示カードを表示（1枚）')
    page.get_by_role('button', name='1つ戻す').click()
    expect(card).to_contain_text('兄弟の問題')
    expect(hidden).to_be_hidden()
    grade_good()
    expect(card).to_contain_text('別のノート')
    page.clock.set_fixed_time(now + timedelta(days=1))
    page.reload()
    expect(card).to_contain_text('兄弟の問題')
    expect(hidden).to_be_hidden()
    print(f'{engine}: imported sibling switches, same-day hiding, undo after reload, and next-day return verified.')
    browser.close()
