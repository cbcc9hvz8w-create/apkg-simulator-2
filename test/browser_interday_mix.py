"""Run the Anki 25.09 interday queue through APKG import and saved options."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import choose_study_option, click_study_tool, start_from_library


ROOT = Path(__file__).resolve().parents[1]
fixtures, engine = Path(sys.argv[1]), sys.argv[2]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    url = sys.argv[3] if len(sys.argv) > 3 else f'http://127.0.0.1:{server.server_port}/'
    cases = [
        ('mix', ['復習 1', '日またぎ 1', '復習 2', '日またぎ 2']),
        ('after', ['復習 1', '復習 2', '日またぎ 1', '日またぎ 2']),
        ('before', ['日またぎ 1', '日またぎ 2', '復習 1', '復習 2']),
    ]
    for fixture in ('modern', 'legacy'):
        for choice, expected in cases:
            page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
            page.goto(url)
            page.locator('#file').set_input_files(fixtures / f'interday-{fixture}.apkg')
            start_from_library(page)
            choose_study_option(page, page.locator('#scope'), label='日またぎの検証')
            click_study_tool(page, '演習設定')
            dialog = page.locator('#options')
            mix = dialog.get_by_role('combobox', name='日をまたぐ習得中カード', exact=True)
            expect(mix).to_have_value('deck')
            page.locator('#anki-preset summary').click()
            page.get_by_role('button', name='対応する値を入力欄に反映').click()
            expect(mix).to_have_value('before')
            mix.select_option(choice)
            dialog.get_by_role('button', name='設定を保存', exact=True).click()
            expect(dialog).to_be_hidden()

            card = page.frame_locator('#card').locator('body')
            for index, title in enumerate(['日内の習得', *expected, '新規']):
                expect(card).to_have_text(title)
                if index == 3:
                    page.reload()
                    expect(card).to_have_text(title)
                    click_study_tool(page, '演習設定')
                    expect(mix).to_have_value(choice)
                    dialog.get_by_role('button', name='閉じる').click()
                page.locator('#reveal').click()
                page.locator('[data-grade="easy"]').click()
            expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
            print(f'{engine}/{fixture}: {choice} matched Anki 25.09 and persisted across reloads.')
            page.close()
    browser.close()
