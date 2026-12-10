"""Persist, recall, update and delete card search presets through the browser."""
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
        saved = dialog.get_by_role('combobox', name='保存済みフィルター')
        search = dialog.get_by_role('searchbox', name='検索')
        status = dialog.locator('#saved-card-search-status')
        matches = dialog.locator('#card-matches')
        search.fill('is:new')
        dialog.get_by_role('button', name='条件を保存', exact=True).click()
        name = dialog.get_by_role('textbox', name='検索条件名')
        name.fill('新規カード')
        name.press('Enter')
        expect(status).to_have_text('検索条件を保存しました。')
        expect(saved.locator('option:checked')).to_have_text('新規カード')
        expect(matches).to_have_text('3枚')
        dialog.get_by_role('button', name='閉じる', exact=True).click()
        page.locator('#reveal').click()
        page.locator('[data-grade="good"]').click()
        expect(page.frame_locator('#card').locator('body')).to_contain_text('検証問題 2')
        page.reload()
        page.locator('#cards-button').click()
        saved.select_option(label='新規カード')
        expect(search).to_have_value('is:new')
        expect(matches).to_have_text('2枚')

        sort = dialog.get_by_role('combobox', name='並べ替え')
        sort.select_option('interval')
        search.fill('deck:B is:new')
        dialog.get_by_role('button', name='更新', exact=True).click()
        expect(status).to_have_text('検索条件を更新しました。')
        expect(matches).to_have_text('1枚')
        page.reload()
        page.locator('#cards-button').click()
        saved.select_option(label='新規カード')
        expect(search).to_have_value('deck:B is:new')
        expect(sort).to_have_value('interval')
        expect(matches).to_have_text('1枚')
        expect(dialog.locator('#card-results button')).to_contain_text('検証問題 2')
        assert dialog.evaluate('node => node.scrollWidth === node.clientWidth')
        page.once('dialog', lambda native: native.accept())
        dialog.get_by_role('button', name='削除', exact=True).click()
        expect(status).to_have_text('検索条件を削除しました。')
        page.reload()
        page.locator('#cards-button').click()
        expect(saved.locator('option')).to_have_count(1)
        print(f'{engine}: {width}px saved searches persisted, updated against latest cards, and deleted.')
        page.close()
