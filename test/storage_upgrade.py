"""Verify that the old stored-media format still works after updating the app."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
old_build = Path(sys.argv[1])
engine = sys.argv[2]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


with TemporaryDirectory() as temp, sync_playwright() as playwright:
    site = Path(temp) / 'site'
    copytree(old_build, site)
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=site)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = getattr(playwright, engine).launch(**options)
        context = browser.new_context()
        page = context.new_page()
        url = f'http://127.0.0.1:{server.server_port}/'
        page.goto(url)
        fixture = ROOT / 'test/fixtures/legacy.apkg'
        page.locator('#file').set_input_files(fixture)
        start_from_library(page)
        initial = page.frame_locator('#card').locator('body')
        expect(initial.get_by_role('img', name='Synthetic test image')).to_have_js_property('naturalWidth', 1)
        page.get_by_role('button', name='答えを表示').click()
        page.locator('[data-grade="again"]').click()
        expect(initial).to_contain_text('A [...] and second omission')
        page.evaluate('''async () => {
          for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
        }''')
        page.close()

        copytree(ROOT / 'dist', site, dirs_exist_ok=True)
        page = context.new_page()
        page.goto(url)
        start_from_library(page)
        card = page.frame_locator('#card').locator('body')
        expect(card).to_contain_text('A [...] and second omission')
        history_button = page.get_by_role('button', name='学習履歴', exact=True)
        history = page.locator('#history-dialog')
        history_button.click()
        expect(history.locator('#history-total')).to_have_text('0回')
        history.get_by_role('button', name='閉じる', exact=True).click()
        page.get_by_role('button', name='1つ戻す').click()
        expect(card.get_by_role('img', name='Synthetic test image')).to_have_js_property('naturalWidth', 1)
        page.get_by_role('button', name='答えを表示').click()
        page.locator('[data-grade="good"]').click()
        expect(card).to_contain_text('A [...] and second omission')
        page.locator('#file').set_input_files(fixture)
        expect(page.locator('#status')).to_have_text('')
        expect(card).to_contain_text('A [...] and second omission')
        history_button.click()
        expect(history.locator('#history-total')).to_have_text('1回')
        expect(history.locator('#history-accuracy')).to_have_text('100%')
        print(f'{engine}: old images, saved progress and undo survived the database upgrade and re-import.')
        browser.close()
