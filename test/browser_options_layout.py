"""Measure the deck dialog and test independent saves at tablet and phone widths."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import math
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
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for width, height in [(1280, 960), (390, 820)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=True)
        page.goto(url)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        menu = page.locator('.library-deck-menu').first
        menu.click()
        dialog = page.locator('#options')
        expect(dialog).to_be_visible()
        box = dialog.bounding_box()
        expected_width = min(1120, width - 38)
        assert abs(box['width'] - expected_width) <= 1, box
        assert abs(box['height'] - height * .92) <= 1, box
        assert abs(box['x'] * 2 + box['width'] - width) <= 1, box
        quick = dialog.locator('#options-quick').bounding_box()
        assert math.isclose(quick['x'] - box['x'], 28, abs_tol=1), quick
        assert math.isclose(quick['y'] - box['y'], 108, abs_tol=2), quick
        again = dialog.locator('#interval-again')
        good = dialog.locator('#interval-good')
        if width == 1280:
            assert again.bounding_box()['y'] == good.bounding_box()['y']
        else:
            assert again.bounding_box()['y'] < good.bounding_box()['y']

        title = dialog.locator('#options-deck')
        title.evaluate("element => element.textContent = '長いデッキ名の確認'.repeat(30)")
        assert dialog.evaluate('node => node.scrollWidth === node.clientWidth')
        close = dialog.get_by_role('button', name='閉じる', exact=True).bounding_box()
        assert close['x'] + close['width'] < box['x'] + box['width']
        dialog.get_by_role('button', name='閉じる', exact=True).click()
        menu.click()

        limit = dialog.get_by_role('textbox', name='新規カードの上限')
        hard = dialog.locator('#interval-hard')
        limit.fill('invalid')
        hard.fill('invalid')
        again.fill('60')
        good.fill('8')
        dialog.get_by_role('button', name='間隔を保存', exact=True).click()
        expect(dialog.get_by_role('status')).to_have_text('不正解と正解の間隔を保存しました。')
        dialog.get_by_role('button', name='閉じる', exact=True).click()
        page.reload()
        menu.click()
        expect(again).to_have_value('60')
        expect(good).to_have_value('8')
        expect(hard).to_have_value('45')
        expect(limit).to_have_value('9999')
        limit.fill('22')
        dialog.get_by_role('textbox', name='プリセット名').fill('検証用オプション')
        dialog.get_by_role('button', name='設定を保存', exact=True).click()
        expect(dialog).to_be_hidden()

        menu.click()
        expect(dialog.get_by_role('textbox', name='プリセット名')).to_have_value('検証用オプション')
        expect(limit).to_have_value('22')
        dialog.get_by_role('button', name='不正解30分・正解5日・上限9999枚を適用', exact=True).click()
        expect(dialog.get_by_role('status')).to_contain_text('上限9999枚を保存しました。')
        dialog.get_by_role('button', name='閉じる', exact=True).click()
        menu.click()
        expect(limit).to_have_value('9999')
        expect(again).to_have_value('30')
        expect(good).to_have_value('5')
        print(f'{engine}: {width}px dialog matched reference bounds; overflow, independent interval save, and one-step preset passed.')
        page.close()
    browser.close()
