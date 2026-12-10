"""Check persistent browser columns and sorting against review data imported from Anki."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library


ROOT = Path(__file__).resolve().parents[1]
fixture, engine = Path(sys.argv[1]), sys.argv[2]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**launch)
    url = sys.argv[3] if len(sys.argv) > 3 else f'http://127.0.0.1:{server.server_port}/'
    for width, height in [(1280, 960), (390, 820)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=True)
        page.goto(url)
        page.locator('#file').set_input_files(fixture)
        start_from_library(page)
        page.locator('#cards-button').click()
        panel = page.locator('#browser-column-options')
        heading = page.locator('.card-result-heading')
        expect(heading).to_have_text('カード状態' if width < 760 else 'カード状態期限間隔')
        page.locator('#browser-columns').click()
        for label in ['状態', '期限', '間隔']:
            choice = panel.get_by_role('checkbox', name=label, exact=True)
            if choice.is_checked():
                choice.uncheck()
        expect(page.locator('#save-browser-columns')).to_be_disabled()
        for label in ['デッキ', 'タグ', '易しさ', '忘却']:
            panel.get_by_role('checkbox', name=label, exact=True).check()
        page.locator('#save-browser-columns').click()
        expect(heading).to_have_text('カードデッキタグ易しさ忘却')
        assert page.locator('#card-browser').evaluate('el => el.scrollWidth <= el.clientWidth')

        buttons = page.locator('#card-results button strong')
        sort = page.locator('#card-sort')
        sort.select_option('ease')
        expect(buttons).to_have_text(['同順位 C', '同順位 A', '長い間隔', '同順位 B', '短い間隔', '先の新規', '後の新規'])
        expect(page.get_by_role('button', name='同順位 C', exact=True).locator('[data-column="ease"]')).to_have_text('170%')
        sort.select_option('lapses')
        expect(buttons).to_have_text(['長い間隔', '先の新規', '後の新規', '同順位 B', '短い間隔', '同順位 A', '同順位 C'])

        page.reload()
        page.locator('#cards-button').click()
        expect(heading).to_have_text('カードデッキタグ易しさ忘却')
        search = page.locator('#card-query')
        search.fill('"同順位 B"')
        search.press('Enter')
        expect(page.locator('#card-matches')).to_have_text('1枚')
        page.locator('#study-search-results').click()
        for _ in range(2):
            page.locator('#reveal').click()
            page.locator('[data-grade="again"]').click()
        page.locator('#cards-button').click()
        row = page.get_by_role('button', name='同順位 B', exact=True)
        expect(row.locator('[data-column="lapses"]')).to_have_text('2')
        expect(row.locator('[data-column="ease"]')).to_have_text('230%')
        print(f'{engine}/{width}: saved columns, numeric sorting, and one lapse after two Again grades.')
        page.close()
    browser.close()
