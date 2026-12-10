"""Check statistics in the deck options with records spanning more than one week."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, start_from_library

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
        page.clock.install(time='2026-12-01T03:00:00Z')
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        start_from_library(page)
        card = page.frame_locator('#card').locator('body')
        page.locator('#reveal').click()
        page.locator('[data-grade="again"]').click()
        expect(card).to_contain_text('検証問題 2')
        page.clock.fast_forward(8 * 86_400_000)
        page.locator('#reveal').click()
        page.locator('[data-grade="good"]').click()
        expect(page.locator('#reveal')).to_be_visible()
        page.reload()

        click_study_tool(page, '演習設定')
        options = page.locator('#options')
        expect(options).to_be_visible()
        options.locator('#interval-again').fill('123')
        options.get_by_role('button', name='統計', exact=True).click()
        dialog = page.locator('#history-dialog')
        expect(dialog).to_be_visible()
        box = dialog.bounding_box()
        assert abs(box['width'] - min(1120, width - 38)) <= 1
        assert abs(box['height'] - height * .92) <= 1
        assert abs(box['x'] * 2 + box['width'] - width) <= 1
        assert dialog.evaluate('node => node.scrollWidth === node.clientWidth')
        expect(dialog.locator('#history-total')).to_have_text('2回')
        expect(dialog.locator('#history-recent')).to_have_text('2回')
        expect(dialog.locator('#history-accuracy')).to_have_text('50%')
        expect(dialog.locator('#history-card-count')).to_have_text('3')
        expect(dialog.locator('#history-days li')).to_have_count(30)
        expect(dialog.locator('#history-hours li[title="12時 2回"]')).to_have_count(1)
        expect(dialog.locator('#history-list li')).to_have_count(2)

        week = dialog.get_by_role('button', name='7日', exact=True)
        week.click()
        expect(week).to_have_attribute('aria-pressed', 'true')
        expect(dialog.locator('#history-recent')).to_have_text('1回')
        expect(dialog.locator('#history-accuracy')).to_have_text('100%')
        expect(dialog.locator('#history-days li')).to_have_count(7)
        expect(dialog.locator('#history-ratings [data-result="again"] dd')).to_have_text('0')
        expect(dialog.locator('#history-list li')).to_have_count(2)
        dialog.get_by_role('button', name='90日', exact=True).click()
        expect(dialog.locator('#history-days li')).to_have_count(90)
        dialog.get_by_role('button', name='閉じる', exact=True).click()
        expect(options.locator('#interval-again')).to_have_value('123')
        print(f'{engine}: {width}px deck statistics, period totals, JST chart and option return passed.')
        page.close()
