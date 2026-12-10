"""Check answer timer controls and behavior through the APKG study screen."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, start_from_library


ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**launch)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for width, height in [(1280, 960), (390, 820)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=True)
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        start_from_library(page)
        reveal = page.locator('#reveal')
        timer = page.locator('#answer-timer')
        grades = page.locator('#grades')
        expect(reveal).to_be_visible()
        expect(timer).to_be_hidden()
        click_study_tool(page, '演習設定')
        dialog = page.locator('#options')
        dialog.locator('#show-answer-timer').check()
        dialog.locator('#stop-timer-on-answer').check()
        dialog.locator('#maximum-answer-seconds').fill('1')
        dialog.locator('#seconds-to-show-question').fill('3')
        dialog.get_by_role('button', name='設定を保存', exact=True).click()
        expect(dialog).to_be_hidden()
        page.reload()
        expect(reveal).to_be_visible()
        page.locator('#pause-study').click()
        expect(page.locator('#pause-dialog')).to_be_visible()
        page.wait_for_timeout(3300)
        expect(grades).to_be_hidden()
        page.locator('#pause-dialog').get_by_role('button', name='演習を再開', exact=True).click()
        expect(timer).to_be_visible()
        expect(grades).to_be_visible(timeout=4500)
        elapsed = timer.text_content()
        assert elapsed in ('0:03', '0:04'), elapsed
        page.wait_for_timeout(1100)
        expect(timer).to_have_text(elapsed)
        grades.locator('[data-grade="good"]').click()
        expect(reveal).to_be_visible()
        click_study_tool(page, '学習履歴')
        expect(page.locator('#history-average-time')).to_have_text('1秒')
        page.locator('#close-history').click()
        click_study_tool(page, '演習設定')
        expect(dialog.locator('#show-answer-timer')).to_be_checked()
        expect(dialog.locator('#stop-timer-on-answer')).to_be_checked()
        expect(dialog.locator('#maximum-answer-seconds')).to_have_value('1')
        expect(dialog.locator('#seconds-to-show-question')).to_have_value('3')
        assert dialog.evaluate('el => el.scrollWidth <= el.clientWidth')
        page.close()
        print(f'{engine} {width}px: timer settings survive reload, pause suspends automatic reveal, answer stops the clock, statistics respect the cap.')
    browser.close()
