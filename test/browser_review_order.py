"""Verify the actual review queue through APKG import and deck options."""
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


def omit_cached_modification_times(page):
    page.evaluate("""() => new Promise((resolve, reject) => {
      const open = indexedDB.open('apkg-simulator-next-v1');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const write = db.transaction('packages', 'readwrite');
        write.onerror = () => reject(write.error);
        write.oncomplete = () => { db.close(); resolve(); };
        const cursor = write.objectStore('packages').openCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result;
          const cached = entry.value;
          for (const card of cached.collection.cards) delete card.original.modifiedAt;
          entry.update(cached);
        };
      };
    })""")


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    url = sys.argv[3] if len(sys.argv) > 3 else f'http://127.0.0.1:{server.server_port}/'
    ties = ['同順位 B', '同順位 A', '同順位 C']
    cases = [
        ('due', [*ties, '長い間隔', '短い間隔']),
        ('short-interval', ['短い間隔', *ties, '長い間隔']),
        ('long-interval', ['長い間隔', *ties, '短い間隔']),
        ('random', ['同順位 B', '短い間隔', '同順位 A', '長い間隔', '同順位 C']),
        ('due-then-deck', ['同順位 B', '同順位 C', '同順位 A', '長い間隔', '短い間隔']),
        ('deck-then-due', ['同順位 B', '同順位 C', '短い間隔', '同順位 A', '長い間隔']),
        ('ease-low', ['同順位 C', '同順位 A', '長い間隔', '同順位 B', '短い間隔']),
        ('ease-high', ['短い間隔', '同順位 B', '長い間隔', '同順位 A', '同順位 C']),
        ('recall-low', [*ties, '短い間隔', '長い間隔']),
        ('recall-high', ['長い間隔', '短い間隔', *ties]),
        ('added', ['長い間隔', '短い間隔', '同順位 C', '同順位 B', '同順位 A']),
        ('reverse-added', ['同順位 A', '同順位 B', '同順位 C', '短い間隔', '長い間隔']),
    ]
    for fixture in ('modern', 'legacy'):
        for choice, expected in cases:
            page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
            page.goto(url)
            page.locator('#file').set_input_files(fixtures / f'review-order-{fixture}.apkg')
            start_from_library(page)
            choose_study_option(page, page.locator('#scope'), label='復習順の検証')
            click_study_tool(page, '演習設定')
            dialog = page.locator('#options')
            order = dialog.get_by_role('combobox', name='復習カードを並べる順序', exact=True)
            expect(order).to_have_value('deck')
            page.locator('#anki-preset summary').click()
            page.get_by_role('button', name='対応する値を入力欄に反映').click()
            expect(order).to_have_value('deck-then-due')
            if choice != 'deck-then-due':
                order.select_option(choice)
            dialog.get_by_role('button', name='設定を保存', exact=True).click()
            expect(dialog).to_be_hidden()

            card = page.frame_locator('#card').locator('body')
            for index, title in enumerate([*expected, '先の新規', '後の新規']):
                expect(card).to_have_text(title)
                if index == 1:
                    page.reload()
                    expect(card).to_have_text(title)
                    click_study_tool(page, '演習設定')
                    expect(order).to_have_value(choice)
                    dialog.get_by_role('button', name='閉じる').click()
                page.locator('#reveal').click()
                page.locator('[data-grade="easy"]').click()
                if fixture == 'modern' and choice == 'due' and index == 0:
                    expect(card).to_have_text(expected[1])
                    page.locator('#back-to-library').click()
                    omit_cached_modification_times(page)
                    page.reload()
                    start = page.locator('#library button[data-scope=""]')
                    start.evaluate("button => button.setAttribute('data-before-reimport', '')")
                    page.locator('#file').set_input_files(fixtures / 'review-order-modern.apkg')
                    expect(page.locator('[data-before-reimport]')).to_have_count(0, timeout=15000)
                    page.locator('#library-resume').click()
                    expect(card).to_have_text(expected[1])
            expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
            print(f'{engine}/{fixture}: {choice} matched Anki 25.09 across reloads and preserved new-card order.')
            page.close()
    browser.close()
