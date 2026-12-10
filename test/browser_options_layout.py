"""Measure the deck dialog and test independent saves at tablet and phone widths."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import math
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import show_daily_limit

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
        assert math.isclose(quick['y'] - box['y'], 102, abs_tol=2), quick
        assert math.isclose(quick['height'], 184 if width == 1280 else 294, abs_tol=2), quick
        save_interval = dialog.get_by_role('button', name='間隔を保存', exact=True).bounding_box()
        assert save_interval['y'] + save_interval['height'] < quick['y'] + quick['height']
        again = dialog.locator('#interval-again')
        good = dialog.locator('#interval-good')
        if width == 1280:
            assert again.bounding_box()['y'] == good.bounding_box()['y']
            assert dialog.locator('#daily-limits').bounding_box()['y'] == dialog.locator('#sibling-settings').bounding_box()['y']
        else:
            assert again.bounding_box()['y'] < good.bounding_box()['y']
            assert dialog.locator('#daily-limits').bounding_box()['y'] < dialog.locator('#sibling-settings').bounding_box()['y']
        assert dialog.locator('#new-review-mix').evaluate("el => el.closest('section').querySelector('h3').textContent") == '表示順序'

        title = dialog.locator('#options-deck')
        title.evaluate("element => element.textContent = '長いデッキ名の確認'.repeat(30)")
        assert dialog.evaluate('node => node.scrollWidth === node.clientWidth')
        close = dialog.get_by_role('button', name='閉じる', exact=True).bounding_box()
        assert close['x'] + close['width'] < box['x'] + box['width']
        dialog.get_by_role('button', name='閉じる', exact=True).tap()
        menu.click()

        limit = dialog.locator('#limit-new')
        relearn = dialog.locator('#interval-relearn')
        relearn.fill('3m 30m')
        dialog.get_by_role('button', name='設定を保存', exact=True).click()
        expect(dialog).to_be_hidden()
        menu.click()
        hard = dialog.locator('#interval-hard')
        show_daily_limit(page, 'new')
        limit.fill('invalid')
        hard.fill('invalid')
        again.fill('60')
        good.fill('8')
        dialog.get_by_role('button', name='間隔を保存', exact=True).click()
        expect(dialog.get_by_role('status')).to_have_text('不正解と正解の間隔を保存しました。')
        dialog.get_by_role('button', name='閉じる', exact=True).tap()
        page.reload()
        menu.click()
        expect(again).to_have_value('60')
        expect(good).to_have_value('8')
        expect(hard).to_have_value('45')
        expect(relearn).to_have_value('3m 30m')
        expect(limit).to_have_value('9999')
        learning = dialog.get_by_role('textbox', name='習得ステップ', exact=True)
        graduation = dialog.get_by_role('textbox', name='卒業間隔', exact=True)
        expect(learning).to_have_value('60m')
        expect(graduation).to_have_value('8')
        learning.fill('45m')
        graduation.fill('6')
        show_daily_limit(page, 'new')
        limit.fill('22')
        dialog.get_by_role('textbox', name='プリセット名').fill('検証用オプション')
        dialog.get_by_role('button', name='設定を保存', exact=True).click()
        expect(dialog).to_be_hidden()

        menu.click()
        expect(dialog.get_by_role('textbox', name='プリセット名')).to_have_value('検証用オプション')
        expect(limit).to_have_value('22')
        expect(again).to_have_value('45')
        expect(good).to_have_value('6')
        dialog.get_by_role('button', name='不正解30分・正解5日・上限9999枚を適用', exact=True).click()
        expect(dialog.get_by_role('status')).to_contain_text('上限9999枚を保存しました。')
        dialog.get_by_role('button', name='閉じる', exact=True).tap()
        menu.click()
        expect(limit).to_have_value('9999')
        expect(again).to_have_value('30')
        expect(good).to_have_value('5')
        page.set_viewport_size({'width': width, 'height': min(height, 620)})
        dialog.get_by_role('button', name='全カードを新規に戻す').scroll_into_view_if_needed()
        scroll = dialog.locator('#options-form')
        assert scroll.evaluate('node => node.scrollTop') > 0
        visible = dialog.get_by_role('button', name='閉じる', exact=True)
        expect(visible).to_be_in_viewport()
        show_daily_limit(page, 'new')
        limit.fill('invalid')
        dialog.get_by_role('button', name='設定を保存', exact=True).tap()
        assert not limit.evaluate('node => node.validity.valid')
        expect(visible).to_be_in_viewport()
        visible.tap()
        expect(dialog).to_be_hidden()
        menu.tap()
        expect(limit).to_have_value('9999')
        assert abs(scroll.evaluate('node => node.scrollTop')) <= 1
        children = dialog.locator('#options-subdecks')
        expect(children).to_be_visible()
        children.locator('summary').click()
        child = children.get_by_role('button').first
        child_name = child.inner_text()
        child.click()
        expect(dialog.locator('#options-deck')).to_contain_text(child_name)
        expect(dialog.get_by_role('button', name='閉じる', exact=True)).to_be_visible()
        print(f'{engine}: {width}px dialog matched reference bounds; sticky touch close, validation, save and preset passed.')
        page.close()
    browser.close()
