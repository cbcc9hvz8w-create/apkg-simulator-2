"""Exercise launch, import, study, and return-to-library from a fresh browser."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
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
    context = browser.new_context(viewport={'width': 390, 'height': 820}, has_touch=True)
    page = context.new_page()
    page.set_default_timeout(10000)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    library = page.locator('#library')
    expect(library.get_by_role('heading', name='デッキ', exact=True)).to_be_visible()
    expect(page.locator('#library-empty')).to_be_visible()
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    all_decks = library.locator('button[data-scope=""]')
    expect(all_decks).to_be_visible()
    expect(all_decks).to_contain_text('3 / 新規 3')
    expect(library.get_by_text('新規 3', exact=True).last).to_be_visible()
    expect(page.locator('#deck')).to_be_hidden()
    library.get_by_text('サブデッキ（2）').click()
    expect(library.get_by_role('button', name='B 1 / 新規 1')).to_be_visible()
    all_decks.click()
    expect(library).to_be_hidden()
    card = page.frame_locator('#card').locator('body')
    expect(card).to_contain_text('検証問題 1')
    page.get_by_role('button', name='答えを表示').click()
    expect(card).to_have_attribute('data-apkg-face', 'answer')
    page.locator('[data-grade="good"]').click()
    expect(card).to_contain_text('検証問題 2')
    page.reload()
    expect(card).to_contain_text('検証問題 2')
    page.get_by_role('button', name='← 一覧', exact=True).click()
    expect(all_decks).to_contain_text('3 / 新規 2')
    expect(page.locator('#controls')).to_be_hidden()
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/legacy.apkg')
    saved = page.locator('#library-packages')
    expect(saved.locator(':scope > li')).to_have_count(2)
    expect(saved.get_by_role('button', name='legacy', exact=False).first).to_be_visible()
    modern = saved.get_by_role('button', name='modern 3 / 新規 2', exact=True)
    expect(modern).to_be_visible()
    expect(library.locator('#library-summary')).to_contain_text('2件のAPKG')
    page.evaluate('''() => new Promise((resolve, reject) => {
      const open = indexedDB.open('apkg-simulator-next-v1');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const database = open.result;
        const transaction = database.transaction('catalog', 'readwrite');
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
        const entries = transaction.objectStore('catalog').openCursor();
        entries.onsuccess = () => {
          const entry = entries.result;
          if (!entry) return;
          entry.update(entry.value.name);
          entry.continue();
        };
      };
    })''')
    page.reload()
    expect(saved.locator(':scope > li')).to_have_count(2)
    expect(modern).to_be_visible()
    modern.click()
    expect(card).to_contain_text('検証問題 2')
    page.get_by_role('button', name='← 一覧', exact=True).click()
    expect(saved.locator(':scope > li')).to_have_count(2)
    legacy_options = saved.get_by_role('button', name='legacyのデッキオプション', exact=True)
    legacy_options.click()
    expect(page.locator('#options')).to_be_visible()
    page.locator('#options').get_by_role('button', name='閉じる', exact=True).tap()
    expect(modern).to_be_visible()
    modern.click()
    expect(card).to_contain_text('検証問題 2')
    page.get_by_role('button', name='← 一覧', exact=True).click()
    expect(library).to_be_visible()
    page.reload()
    expect(library).to_be_visible()
    library.get_by_role('button', name='続きから演習', exact=True).click()
    expect(card).to_contain_text('検証問題 2')
    another = context.new_page()
    another.goto(url)
    expect(another.locator('#library')).to_be_visible()
    expect(another.locator('#library button[data-scope=""]')).to_contain_text('3 / 新規 2')
    another.get_by_role('button', name='modernのデッキオプション', exact=True).click()
    options = another.locator('#options')
    rename = another.locator('#rename-deck-dialog')

    def rename_from_options(name):
        options.get_by_role('button', name='デッキ名を変更', exact=True).click()
        rename.get_by_role('textbox', name='新しい名前').fill(name)
        rename.get_by_role('button', name='名前を保存').click()
        expect(rename).to_be_hidden()
        options.get_by_role('button', name='閉じる', exact=True).click()

    rename_from_options('直前練習')
    expect(another.locator('#library-current-package')).to_have_text('modern')
    expect(another.locator('#library-current-package')).to_be_visible()
    expect(another.get_by_role('button', name='直前練習 3 / 新規 2', exact=True)).to_be_visible()
    another.get_by_text('サブデッキ（2）').click()
    another.get_by_role('button', name='Bのデッキオプション', exact=True).click()
    rename_from_options('見直し')
    expect(another.get_by_role('button', name='見直し 1 / 新規 1', exact=True)).to_be_visible()
    expect(another.get_by_role('button', name='legacy 3 / 新規 3', exact=True)).to_be_visible()
    print(f'{engine}: launch opened the library; two APKGs, parent/subdeck renames, resume and saved counts worked.')
    browser.close()
