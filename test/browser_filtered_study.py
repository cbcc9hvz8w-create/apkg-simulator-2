"""Start a filtered study from the card browser, resume it, and return to the original deck."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**launch)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for width, height in [(1280, 960), (390, 820)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=True)
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        start_from_library(page)
        page.locator('#cards-button').click()
        dialog = page.locator('#card-browser')
        start = dialog.get_by_role('button', name='検索結果を演習')
        search = dialog.get_by_role('searchbox', name='検索')
        search.fill('-"検証問題 1"')
        expect(start).to_be_disabled()
        search.press('Enter')
        expect(dialog.locator('#card-matches')).to_have_text('2枚')
        start.click()
        expect(dialog).to_be_hidden()
        filtered = page.locator('#filtered-study-bar')
        expect(filtered).to_be_visible()
        card = page.frame_locator('#card').locator('body')
        expect(card).to_contain_text('検証問題 2')
        page.locator('#reveal').click()
        page.locator('[data-grade="again"]').click()
        expect(card).to_contain_text('検証問題 3')
        page.locator('#reveal').click()
        expect(card).to_contain_text('検証解答')
        page.locator('#back-to-library').click()
        expect(page.locator('#library')).to_be_visible()
        page.reload()
        page.locator('#library-resume').click()
        expect(filtered).to_be_visible()
        expect(card).to_contain_text('検証問題 3')
        expect(card).to_contain_text('検証解答')
        page.locator('[data-grade="good"]').click()
        expect(card).to_contain_text('検証問題 2')
        expect(page.locator('[data-kind="retry"]')).to_have_attribute('aria-current', 'true')
        filtered.get_by_role('button', name='通常演習に戻る').click()
        expect(filtered).to_be_hidden()
        expect(card).to_contain_text('検証問題 1')

        page.locator('#cards-button').click()
        search.fill('is:review')
        search.press('Enter')
        expect(dialog.locator('#card-matches')).to_have_text('1枚')
        expect(dialog.locator('#card-results button')).to_contain_text('検証問題 3')
        start.click()
        expect(page.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
        page.locator('#back-to-library').click()
        start_from_library(page)
        expect(filtered).to_be_hidden()
        expect(card).to_contain_text('検証問題 1')
        print(f'{engine}: {width}px search-result review, retry, resume, and normal-study return passed.')
        page.close()
