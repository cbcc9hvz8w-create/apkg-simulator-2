"""Verify presets across independently imported APKGs through the normal UI."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}
source = Path(sys.argv[3]) if len(sys.argv) > 3 else ROOT / 'dist'


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


def open_options(page, name):
    current = page.locator('#library-current-package')
    expect(current).not_to_have_text('')
    button = (page.locator('#library-current button[data-deck-options]').first if current.text_content() == name
              else page.get_by_role('button', name=f'{name}のデッキオプション', exact=True))
    button.click()
    dialog = page.locator('#options')
    expect(dialog).to_be_visible()
    return dialog


def close_options(dialog):
    dialog.get_by_role('button', name='閉じる', exact=True).click()
    expect(dialog).to_be_hidden()


def save_options(dialog):
    dialog.get_by_role('button', name='設定を保存', exact=True).click()
    expect(dialog).to_be_hidden()


with TemporaryDirectory() as temporary, sync_playwright() as playwright:
    site = Path(temporary) / 'site'
    copytree(source, site)
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=site)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = getattr(playwright, engine).launch(**launch)
        context = browser.new_context(viewport={'width': 390, 'height': 820}, has_touch=True,
                                      ignore_https_errors=engine == 'chromium' and sys.argv[2] != '-')
        page = context.new_page()
        url = sys.argv[2] if sys.argv[2] != '-' else f'http://127.0.0.1:{server.server_port}/'
        page.goto(url)

        page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
        expect(page.locator('#library-current-package')).to_have_text('modern')
        modern = open_options(page, 'modern')
        modern.get_by_role('button', name='複製', exact=True).click()
        expect(modern.locator('#options-preset-status')).to_contain_text('複製しました')
        selected = modern.locator('#options-preset-choice').input_value()
        modern.locator('#options-name').fill('APKG共通設定')
        modern.locator('#interval-again').fill('90')
        save_options(modern)
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/mix-legacy.apkg')
        expect(page.locator('#library-current-package')).to_have_text('mix-legacy')

        if source != ROOT / 'dist':
            page.evaluate('''async () => {
              for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
            }''')
            page.close()
            copytree(ROOT / 'dist', site, dirs_exist_ok=True)
            page = context.new_page()
            page.goto(url)

        legacy = open_options(page, 'mix-legacy')
        initial = legacy.locator('#interval-again').input_value()
        legacy.locator('#options-preset-choice').select_option(selected)
        expect(legacy.locator('#interval-again')).to_have_value('90')
        legacy.locator('#interval-again').fill('120')
        save_options(legacy)

        modern = open_options(page, 'modern')
        expect(modern.locator('#interval-again')).to_have_value('120')

        second_tab = context.new_page()
        second_tab.goto(url)
        other = open_options(second_tab, 'mix-legacy')
        expect(other.locator('#interval-again')).to_have_value('120')
        other.locator('#interval-again').fill('180')
        save_options(other)
        modern.locator('#interval-again').fill('240')
        modern.get_by_role('button', name='設定を保存', exact=True).click()
        expect(modern.locator('#options-status')).to_contain_text('別の画面で変更')
        close_options(modern)
        second_tab.close()

        page.reload()
        modern = open_options(page, 'modern')
        expect(modern.locator('#interval-again')).to_have_value('180')
        close_options(modern)
        page.get_by_role('button', name='modern 3 / 新規 3', exact=True).click()
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="again"]')).to_contain_text('3時間後')
        page.get_by_role('button', name='← 一覧', exact=True).click()
        legacy = open_options(page, 'mix-legacy')
        expect(legacy.locator('#options-preset-choice')).to_have_value(selected)
        legacy.locator('#options-preset-choice').select_option('current')
        expect(legacy.locator('#interval-again')).to_have_value(initial)
        close_options(legacy)
        modern = open_options(page, 'modern')
        expect(modern.locator('#interval-again')).to_have_value('180')
        print(f'{engine}: selecting and editing one preset across two APKGs, stale tab protection, grading and unlinking passed.')
        browser.close()
