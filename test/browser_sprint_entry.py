"""Start Sprint from a subdeck and exercise the study settings and fullscreen controls."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import re
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool


ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**launch)
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
    page.goto(sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    page.locator('#library summary').click()
    page.locator('#library .library-subdeck').filter(has_text=re.compile(r'^B')).get_by_role('button', name='Bを時間指定Sprintで演習').click()
    dialog = page.locator('#sprint-dialog')
    expect(dialog.locator('#sprint-deck-name')).to_have_text('再出題確認::B')
    expect(dialog.locator('#sprint-practice-controls')).to_be_hidden()
    expect(page.locator('#library')).to_be_visible()
    dialog.get_by_role('button', name='10分 短い確認').click()
    expect(page.locator('#sprint-clock')).to_have_text(re.compile(r'^(10:00|9:[45]\d)$'))
    expect(page.frame_locator('#card').locator('body')).to_contain_text('検証問題 2')
    page.locator('#flag').select_option('1')
    expect(page.locator('#flag')).to_have_attribute('data-color', '1')
    page.locator('#start-sprint').click()
    dialog.locator('#sprint-deck-options').click()
    expect(page.locator('#options')).to_be_visible()
    page.locator('#close-options').click()
    page.locator('#start-sprint').click()
    dialog.get_by_role('radio', name='要復習マーク').check()
    dialog.get_by_role('radio', name='20', exact=True).check()
    dialog.locator('#sprint-card-scale').fill('14')
    dialog.locator('#sprint-normal').click()
    expect(dialog).to_be_hidden()
    expect(page.locator('#sprint-controls')).to_be_hidden()
    expect(page.locator('#filtered-study-label')).to_have_text('演習条件で絞り込み中')
    expect(page.locator('#card-text-scale output')).to_have_text('1.4')

    page.reload()
    expect(page.frame_locator('#card').locator('body')).to_contain_text('検証問題 2')
    page.locator('#start-sprint').click()
    expect(dialog.get_by_role('radio', name='要復習マーク')).to_be_checked()
    expect(dialog.get_by_role('radio', name='20', exact=True)).to_be_checked()
    expect(dialog.locator('#sprint-card-scale')).to_have_value('14')
    dialog.locator('#sprint-minutes').fill('1440')
    dialog.locator('#sprint-minutes').press('Enter')
    expect(page.locator('#sprint-clock')).to_have_text(re.compile(r'^(1440:00|1439:[45]\d)$'))
    if engine == 'chromium':
        click_study_tool(page, '全画面')
        page.wait_for_function('Boolean(document.fullscreenElement)')
        click_study_tool(page, '全画面を終了')
        page.wait_for_function('!document.fullscreenElement')
    else:
        click_study_tool(page, '全画面')
        expect(page.locator('#study-tools-dialog')).to_be_hidden()
        if page.evaluate('Boolean(document.fullscreenElement ?? document.webkitFullscreenElement)'):
            click_study_tool(page, '全画面を終了')
            page.wait_for_function('!(document.fullscreenElement ?? document.webkitFullscreenElement)')
    print(f'{engine}: subdeck launch, timed and normal study, saved flags and scale, custom duration, and fullscreen control verified.')
    browser.close()
