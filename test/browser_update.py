"""Exercise the update button across two production builds, with tabs kept open."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library, click_study_tool

ROOT = Path(__file__).resolve().parents[1]
version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
new_build = Path(sys.argv[1])
engine = sys.argv[2]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class CachedServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'max-age=3600')
        super().end_headers()


with TemporaryDirectory() as temp, sync_playwright() as playwright:
    root = Path(temp)
    site = root / 'apkg-simulator-2'
    copytree(ROOT / 'dist', site)
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(CachedServer, directory=root)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = getattr(playwright, engine).launch(**options)
        context = browser.new_context(viewport={'width': 390, 'height': 720})
        page = context.new_page()
        url = f'http://127.0.0.1:{server.server_port}/apkg-simulator-2/'
        page.goto(url)
        update = page.get_by_role('button', name='更新確認', exact=True)
        message = page.locator('#update-status')
        page.wait_for_function('Boolean(navigator.serviceWorker.controller)')
        update.click()
        expect(message).to_have_text(f'最新の v{version} を使用しています。')
        if engine == 'chromium':
            context.set_offline(True)
            update.click()
            expect(message).to_have_text('更新の確認にはインターネット接続が必要です。')
            context.set_offline(False)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        start_from_library(page)
        page.get_by_role('button', name='答えを表示').click()
        page.locator('[data-grade="again"]').click()
        card = page.frame_locator('#card').locator('body')
        expect(card).to_contain_text('検証問題 2')
        other = context.new_page()
        other.goto(url)
        start_from_library(other)
        other.wait_for_function('Boolean(navigator.serviceWorker.controller)')

        copytree(new_build, site, dirs_exist_ok=True)
        with page.expect_event('load'):
            click_study_tool(page, '更新確認')
        expect(page).to_have_title('APKG Simulator 更新試験')
        expect(card).to_contain_text('検証問題 2')
        click_study_tool(page, '学習履歴')
        expect(page.locator('#history-total')).to_have_text('1回')
        expect(page.locator('#history-accuracy')).to_have_text('0%')
        expect(other).to_have_title('APKG Simulator 新版')
        with other.expect_event('load'):
            click_study_tool(other, '更新確認')
        expect(other).to_have_title('APKG Simulator 更新試験')
        other.get_by_role('button', name='1つ戻す').click()
        expect(other.frame_locator('#card').locator('body')).to_contain_text('検証問題 1')
        print(f'{engine}: checked and applied a new build; saved grades and undo survived; second tab reloaded on request.')
        browser.close()
