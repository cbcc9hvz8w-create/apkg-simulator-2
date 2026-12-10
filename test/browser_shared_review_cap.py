"""Switch between shared and independent review limits on an Anki-exported deck."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import show_daily_limit, click_study_tool, start_from_library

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
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/mix-modern.apkg')
    start_from_library(page)
    card = page.frame_locator('#card').locator('body')
    reveal = page.locator('#reveal')
    good = page.locator('[data-grade="good"]')
    expect(card).to_have_text('期限の来た習得中')
    reveal.click()
    good.click()

    dialog = page.locator('#options')
    checkbox = dialog.get_by_role('checkbox', name='復習の上限に関係なく新規カードを出す', exact=True)
    save = dialog.get_by_role('button', name='設定を保存', exact=True)
    click_study_tool(page, '演習設定')
    expect(checkbox).to_be_checked()
    show_daily_limit(page, 'review')
    page.locator('#limit-review').fill('1')
    page.locator('#new-review-mix').select_option('new-first')
    checkbox.uncheck()
    save.click()
    expect(dialog).to_be_hidden()
    expect(card).to_have_text('復習 1')
    reveal.click()
    good.click()
    status = page.locator('#status')
    expect(status).to_have_text('今日の上限に達しました。')
    page.reload()
    expect(status).to_have_text('今日の上限に達しました。')

    click_study_tool(page, '演習設定')
    expect(checkbox).not_to_be_checked()
    checkbox.check()
    save.click()
    expect(dialog).to_be_hidden()
    for title in ('新規 1', '新規 2'):
        expect(card).to_have_text(title)
        reveal.click()
        good.click()
    expect(status).to_have_text('今日の上限に達しました。')

    click_study_tool(page, '演習設定')
    checkbox.uncheck()
    show_daily_limit(page, 'review')
    page.locator('#limit-review').fill('0')
    save.click()
    expect(dialog).to_be_hidden()
    expect(card).to_have_text('復習 2')
    reveal.click()
    good.click()
    expect(status).to_have_text('いま出題できるカードはありません。')
    print(f'{engine}: review slots reserved, new cards blocked only while sharing the limit, and zero remained unlimited.')
    browser.close()
