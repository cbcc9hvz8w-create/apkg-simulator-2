"""Compare the study path with a fresh official Anki APKG fixture."""
from datetime import datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
fixture = Path(sys.argv[1])
engine = sys.argv[2]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    page = browser.new_page(viewport={'width': 1180, 'height': 820}, has_touch=True)
    started = fixture.stat().st_mtime
    page.clock.set_fixed_time(datetime.fromtimestamp(started))
    url = sys.argv[3] if len(sys.argv) > 3 else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    page.locator('#file').set_input_files(fixture)
    start_from_library(page)
    card = page.frame_locator('#card').locator('body')
    retry = page.locator('#counts [data-kind="retry"]')
    new = page.locator('#counts [data-kind="new"]')
    reveal = page.get_by_role('button', name='答えを表示', exact=True)
    good = page.locator('[data-grade="good"]')
    again = page.locator('[data-grade="again"]')
    hard = page.locator('[data-grade="hard"]')

    expect(card).to_have_text('期限が来た再出題')
    expect(retry).to_have_text('再出題 2')
    expect(retry).to_have_attribute('aria-current', 'true')
    reveal.click()
    expect(good).to_contain_text('5日後')
    good.click()
    expect(card).to_have_text('新規カード 1')
    expect(new).to_have_attribute('aria-current', 'true')
    reveal.click()
    expect(again).to_contain_text('30分後')
    again.click()
    expect(card).to_have_text('新規カード 2')

    page.clock.set_fixed_time(datetime.fromtimestamp(started + 30 * 60))
    reveal.click()
    good.click()
    expect(card).to_have_text('新規カード 1')
    expect(retry).to_have_attribute('aria-current', 'true')
    reveal.click()
    good.click()
    expect(card).to_have_text('新規カード 3')
    reveal.click()
    again.click()
    expect(card).to_have_text('新規カード 3')
    expect(retry).to_have_attribute('aria-current', 'true')
    page.reload()
    expect(card).to_have_text('新規カード 3')
    page.get_by_role('button', name='1つ戻す').click()
    expect(new).to_have_attribute('aria-current', 'true')
    page.clock.set_fixed_time(datetime.fromtimestamp(started + 45 * 60))
    reveal.click()
    expect(hard).to_contain_text('45分後')
    hard.click()
    expect(card).to_have_text('1時間先の習得中カード')
    expect(retry).to_have_attribute('aria-current', 'true')
    reveal.click()
    good.click()
    expect(card).to_have_text('新規カード 3')
    expect(retry).to_have_attribute('aria-current', 'true')
    expect(retry).to_have_text('再出題 1')
    print(f'{engine}: queue order, early retries, imported queues, short Hard, and undo after reloading worked.')

    fast = browser.new_page(viewport={'width': 1180, 'height': 820}, has_touch=True)
    fast.clock.set_fixed_time(datetime.fromtimestamp(started))
    fast.goto(url)
    fast.locator('#file').set_input_files(fixture)
    start_from_library(fast)
    face = fast.frame_locator('#card').locator('body')
    for label in ['期限が来た再出題', '新規カード 1', '新規カード 2', '新規カード 3']:
        expect(face).to_have_text(label)
        fast.locator('#reveal').click()
        fast.locator('[data-grade="good"]').click()
    expect(face).to_have_text('1時間先の習得中カード')
    expect(fast.locator('#counts [data-kind="retry"]')).to_have_attribute('aria-current', 'true')
    fast.reload()
    expect(face).to_have_text('1時間先の習得中カード')
    fast.locator('#reveal').click()
    expect(fast.locator('[data-grade="again"] small')).to_have_text('30分後')
    fast.locator('[data-grade="again"]').click()
    expect(face).to_have_text('1時間先の習得中カード')
    expect(fast.locator('#counts [data-kind="retry"]')).to_have_attribute('aria-current', 'true')
    fast.locator('#reveal').click()
    fast.locator('[data-grade="good"]').click()
    expect(fast.locator('#status')).to_have_text('いま出題できるカードはありません。')
    print(f'{engine}: imported same-day retry appeared immediately after the last new card and returned after another incorrect answer.')
    browser.close()
