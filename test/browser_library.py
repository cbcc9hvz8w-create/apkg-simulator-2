"""Exercise launch, import, study, and return-to-library from a fresh browser."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    context = browser.new_context(viewport={'width': 390, 'height': 820}, has_touch=True)
    page = context.new_page()
    page.set_default_timeout(10000)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    library = page.locator('#library')
    expect(library.get_by_role('heading', name='デッキ', exact=True)).to_be_visible()
    expect(page.locator('#library-empty')).to_be_visible()
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    all_decks = library.locator('button[data-scope=""]')
    expect(all_decks).to_be_visible()
    expect(all_decks).to_contain_text('3 / 新規 3')
    expect(library.get_by_text('新規 3', exact=True).last).to_be_visible()
    expect(page.locator('#deck')).to_be_hidden()
    library.get_by_text('サブデッキ（2）').click()
    expect(library.get_by_role('button', name='B 1 / 新規 1')).to_be_visible()
    all_decks.click()
    expect(library).to_be_hidden()
    card = page.frame_locator('#card').locator('body')
    expect(card).to_contain_text('検証問題 1')
    page.get_by_role('button', name='答えを表示').click()
    expect(card).to_have_attribute('data-apkg-face', 'answer')
    page.locator('[data-grade="good"]').click()
    expect(card).to_contain_text('検証問題 2')
    page.reload()
    expect(card).to_contain_text('検証問題 2')
    page.get_by_role('button', name='← 一覧', exact=True).click()
    expect(all_decks).to_contain_text('3 / 新規 2')
    expect(page.locator('#controls')).to_be_hidden()
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/legacy.apkg')
    expect(page.locator('#library-package-title')).to_have_text('legacy.apkg')
    saved = page.locator('#library-packages')
    saved.get_by_role('button', name='modern.apkg', exact=True).click()
    expect(page.locator('#library-package-title')).to_have_text('modern.apkg')
    page.reload()
    expect(library).to_be_visible()
    library.get_by_role('button', name='続きから演習', exact=True).click()
    expect(card).to_contain_text('検証問題 2')
    another = context.new_page()
    another.goto(url)
    expect(another.locator('#library')).to_be_visible()
    expect(another.locator('#library button[data-scope=""]')).to_contain_text('3 / 新規 2')
    print(f'{engine}: launch opened the library; two APKGs, subdecks, resume and saved counts worked.')
    browser.close()
