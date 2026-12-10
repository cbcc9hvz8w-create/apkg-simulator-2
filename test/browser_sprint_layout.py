"""Check Sprint presets, expiration and restoration through the browser."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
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
        page.clock.install()
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        start_from_library(page)
        page.locator('#pause-study').click()
        pause = page.locator('#pause-dialog')
        expect(pause).to_be_visible()
        pause_box = pause.bounding_box()
        expected_width = min(width - 38, 620)
        assert abs(pause_box['width'] - expected_width) <= 1
        assert abs(pause_box['x'] * 2 + pause_box['width'] - width) <= 1
        assert abs(pause.locator('#pause-title').bounding_box()['x'] - pause_box['x'] - 28) <= 1
        assert pause.locator('#pause-exit').bounding_box()['y'] == pause.locator('#pause-resume').bounding_box()['y']
        pause.get_by_role('button', name='演習を再開').click()
        page.locator('#start-sprint').click()
        dialog = page.locator('#sprint-dialog')
        expect(dialog).to_be_visible()
        assert dialog.evaluate('node => node.scrollWidth === node.clientWidth')
        choices = [choice.bounding_box() for choice in dialog.locator('[data-sprint-minutes]').all()]
        assert len(choices) == 3 and len({choice['y'] for choice in choices}) == 1
        dialog.locator('#sprint-minutes').fill('0')
        dialog.get_by_role('button', name='30分 標準Sprint').click()
        expect(page.locator('#sprint-clock')).to_have_text(re.compile(r'^(30:00|29:[45]\d)$'))
        page.locator('#end-sprint').click()
        page.locator('#reveal').click()
        card = page.frame_locator('#card').locator('body')
        expect(card).to_contain_text('検証解答')
        page.locator('#start-sprint').click()
        dialog = page.locator('#sprint-dialog')
        dialog.locator('#sprint-minutes').fill('1')
        dialog.locator('#sprint-minutes').press('Enter')
        expect(dialog).to_be_hidden()
        page.clock.fast_forward(61_000)
        finished = page.locator('#sprint-finished')
        expect(finished).to_be_visible()
        expect(finished.get_by_role('status')).to_have_text('回答と現在位置を保存しました。')
        expect(page.locator('[data-grade="good"]')).to_be_disabled()
        page.reload()
        expect(finished).to_be_visible()
        expect(finished.get_by_role('status')).to_have_text('回答と現在位置を保存しました。')
        expect(card).to_contain_text('検証解答')
        if width == 390:
            finished.get_by_role('button', name='デッキ一覧へ').click()
            expect(page.locator('#library')).to_be_visible()
            page.locator('#library-resume').click()
        else:
            finished.get_by_role('button', name='制限なしで続ける').click()
        expect(page.locator('#sprint-controls')).to_be_hidden()
        expect(finished).to_be_hidden()
        expect(card).to_contain_text('検証解答')
        expect(page.locator('[data-grade="good"]')).to_be_enabled()
        print(f'{engine}: {width}px Sprint presets, timeout, restored answer, and normal study passed.')
        page.close()
