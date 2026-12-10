"""Check the card browser and its editing paths at tablet and phone widths."""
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
        page.locator('#reveal').click()
        page.locator('[data-grade="again"]').click()
        expect(page.frame_locator('#card').locator('body')).to_contain_text('検証問題 2')
        page.get_by_role('button', name='カードを探す', exact=True).click()
        dialog = page.locator('#card-browser')
        expect(dialog).to_be_visible()
        assert dialog.bounding_box() == {'x': 0, 'y': 0, 'width': width, 'height': height}

        title = dialog.get_by_role('heading', name='ブラウザ', exact=True).bounding_box()
        assert abs(title['x'] * 2 + title['width'] - width) <= 1
        search = dialog.get_by_role('searchbox', name='検索')
        assert abs(search.bounding_box()['x'] - 18) <= 1
        expect(dialog.locator('#card-matches')).to_have_text('3枚')

        search.fill('is:learning -is:new')
        search.press('Enter')
        expect(dialog.locator('#card-matches')).to_have_text('1枚')
        expect(dialog.locator('#card-results button')).to_contain_text('検証問題 1')
        search.fill('deck:B is:new')
        search.press('Enter')
        expect(dialog.locator('#card-matches')).to_have_text('1枚')
        expect(dialog.locator('#card-results button')).to_contain_text('検証問題 2')
        search.fill('')
        search.press('Enter')
        sort = dialog.get_by_role('combobox', name='並べ替え')
        sort.select_option('interval')
        expect(dialog.locator('#card-results button').last).to_contain_text('検証問題 1')
        sort.select_option('original')
        expect(dialog.locator('#card-results button').first).to_contain_text('検証問題 1')

        decks = dialog.locator('#browser-decks')
        decks.get_by_role('button', name='::B', exact=False).click()
        expect(dialog.locator('#card-matches')).to_have_text('1枚')
        row = dialog.get_by_role('button', name='検証問題 2', exact=True)
        row.click()
        preview = dialog.locator('#browser-preview')
        if width == 1280:
            expect(preview).to_be_visible()
            expect(dialog.frame_locator('#browser-preview-frame').locator('body')).to_contain_text('検証問題 2')
            preview.get_by_role('button', name='編集', exact=True).click()
        else:
            expect(preview).to_be_hidden()
        expect(dialog.get_by_role('heading', name='カードを編集')).to_be_visible()
        dialog.get_by_role('button', name='← ブラウザ').click()
        expect(row).to_be_visible()
        expect(dialog.locator('#card-matches')).to_have_text('1枚')
        dialog.get_by_role('button', name='カードを追加').click()
        expect(dialog.locator('#add-deck option:checked')).to_contain_text('::B')
        dialog.get_by_role('button', name='← ブラウザ').click()

        search.fill('検索に一致しない文')
        expect(row).to_be_visible()
        search.press('Enter')
        expect(dialog.locator('#card-matches')).to_have_text('0枚')
        expect(dialog.locator('#card-results')).to_contain_text('該当するカードがありません')
        assert dialog.evaluate('node => node.scrollWidth === node.clientWidth')
        dialog.get_by_role('button', name='閉じる', exact=True).click()
        expect(dialog).to_be_hidden()
        expect(page.frame_locator('#card').locator('body')).to_contain_text('検証問題 2')
        print(f'{engine}: {width}px full-screen browser, deck search and editor return passed.')
        page.close()
