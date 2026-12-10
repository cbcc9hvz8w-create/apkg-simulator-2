"""Check the iPad installation guide and PWA files under the Pages subpath."""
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
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with TemporaryDirectory() as folder, sync_playwright() as playwright:
    copytree(ROOT / 'dist', Path(folder) / 'apkg-simulator-2')
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=folder)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = getattr(playwright, engine).launch(**options)
        device = dict(playwright.devices['iPad Pro 11 landscape'])
        device.pop('default_browser_type', None)
        url = f'http://127.0.0.1:{server.server_port}/apkg-simulator-2/'
        page = browser.new_page(**device)
        page.goto(url)

        manifest = page.request.get(url + 'manifest.webmanifest').json()
        assert manifest['display'] == 'standalone'
        assert manifest['start_url'] == manifest['scope'] == manifest['id'] == './'
        for icon in manifest['icons']:
            assert page.request.get(url + icon['src']).ok, icon
        apple_icon = page.locator('link[rel="apple-touch-icon"]').get_attribute('href')
        assert page.request.get(url + apple_icon).ok
        assert page.locator('meta[name="apple-mobile-web-app-capable"]').get_attribute('content') == 'yes'
        install = page.get_by_role('button', name='ホーム画面に追加', exact=True)
        install.click()
        dialog = page.get_by_role('dialog', name='ホーム画面に追加', exact=True)
        expect(dialog).to_be_visible()
        expect(dialog.get_by_text('Webアプリとして開く', exact=False)).to_be_visible()
        dialog.get_by_role('button', name='閉じる', exact=True).click()
        expect(dialog).to_be_hidden()

        added = browser.new_page(**device)
        added.add_init_script("Object.defineProperty(navigator, 'standalone', { value: true })")
        added.goto(url)
        expect(added.get_by_role('button', name='更新確認')).to_be_visible()
        expect(added.get_by_role('button', name='ホーム画面に追加', exact=True)).to_be_hidden()
        added.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        start_from_library(added)
        card = added.frame_locator('#card').locator('body')
        expect(card).to_contain_text('検証問題 1')
        added.get_by_role('button', name='答えを表示', exact=True).click()
        expect(card).to_contain_text('検証解答')
        added.wait_for_function('Boolean(navigator.serviceWorker.controller)')
        print(f'{engine}: the guide and icons work under the Pages path; the simulated home-screen launch can import and study.')
        browser.close()
