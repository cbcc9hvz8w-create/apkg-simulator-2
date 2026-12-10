"""Remove one imported APKG with history and media from an isolated browser."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def package_of_chunk(key):
    return key[2] if key[0] == 'syncDownload' else key[0]


def records(page):
    return page.evaluate("""() => new Promise((resolve, reject) => {
      const open = indexedDB.open('apkg-simulator-next-v1');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const stores = ['archiveChunks', 'reviewHistory', 'catalog'];
        const transaction = db.transaction(stores);
        const requests = stores.map(name => transaction.objectStore(name).getAllKeys());
        transaction.oncomplete = () => { resolve(requests.map(request => request.result)); db.close(); };
        transaction.onerror = () => reject(transaction.error);
      };
    })""")


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    context = browser.new_context(viewport={'width': 390, 'height': 820}, has_touch=True)
    tab = context.new_page()
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    tab.goto(url)
    fixture = ROOT / 'test/fixtures'
    tab.locator('#file').set_input_files(fixture / 'legacy.apkg')
    current = tab.locator('#library-current')
    expect(current).to_be_visible()
    removed = current.get_attribute('data-package')
    start_from_library(tab)
    tab.locator('#reveal').click()
    tab.locator('[data-grade="good"]').click()
    expect(tab.locator('#reveal')).to_be_visible()
    tab.get_by_role('button', name='← 一覧', exact=True).click()
    expect(current).to_be_visible()

    stale = context.new_page()
    stale.goto(url)
    start_from_library(stale)
    stale.locator('#reveal').click()
    expect(stale.locator('[data-grade="good"]')).to_be_visible()

    tab.locator('#file').set_input_files(fixture / 'modern-media.apkg')
    expect(current).not_to_have_attribute('data-package', removed)
    kept = current.get_attribute('data-package')
    tab.evaluate("""ids => new Promise((resolve, reject) => {
      const open = indexedDB.open('apkg-simulator-next-v1');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const transaction = db.transaction('archiveChunks', 'readwrite');
        const chunks = transaction.objectStore('archiveChunks');
        for (const id of ids) chunks.put(new Uint8Array([1]), ['syncDownload', 'test-account', id, 0]);
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    })""", [removed, kept])
    initial_chunks, initial_reviews, initial_packages = records(tab)
    assert set(initial_packages) == {removed, kept}
    assert any(key[0] == removed for key in initial_reviews)
    assert {package_of_chunk(key) for key in initial_chunks} == {removed, kept}

    legacy_row = tab.get_by_role('button', name='legacyのデッキオプション', exact=True)
    legacy_row.click()
    remove = tab.get_by_role('button', name='このAPKGを端末から削除', exact=True)
    expect(remove).to_be_visible()
    tab.once('dialog', lambda dialog: dialog.dismiss())
    remove.click()
    assert records(tab) == [initial_chunks, initial_reviews, initial_packages]

    def accept_selected(dialog):
        assert 'legacy.apkg' in dialog.message
        dialog.accept()

    tab.once('dialog', accept_selected)
    remove.click()
    expect(tab.get_by_text('この端末からAPKGを削除しました。', exact=True)).to_be_visible()
    expect(current).to_have_attribute('data-package', kept)
    chunks, reviews, packages = records(tab)
    assert packages == [kept]
    assert chunks == [key for key in initial_chunks if package_of_chunk(key) == kept]
    assert all(key[0] != removed for key in reviews)

    stale.locator('[data-grade="good"]').click()
    expect(stale.locator('#status')).to_contain_text('別の画面で演習が進みました')
    assert records(tab) == [chunks, reviews, packages]
    tab.reload()
    expect(current).to_have_attribute('data-package', kept)
    start_from_library(tab)
    expect(tab.frame_locator('#card').get_by_text('同梱CSS')).to_have_css('color', 'rgb(24, 81, 163)')
    tab.get_by_role('button', name='← 一覧', exact=True).click()

    tab.locator('#file').set_input_files(fixture / 'legacy.apkg')
    expect(current).to_have_attribute('data-package', removed)
    assert all(key[0] != removed for key in records(tab)[1])
    tab.locator('.library-deck-menu[data-deck-options]').first.click()
    tab.once('dialog', accept_selected)
    remove.click()
    expect(current).to_have_attribute('data-package', kept)
    tab.locator('.library-deck-menu[data-deck-options]').first.click()
    tab.once('dialog', lambda dialog: dialog.accept())
    remove.click()
    expect(tab.locator('#library-empty')).to_be_visible()
    expect(tab.locator('#library-summary')).to_be_hidden()
    tab.reload()
    expect(tab.locator('#library-empty')).to_be_visible()
    assert records(tab) == [[], [], []]
    print(f'{engine}: cancel, isolated deletion of cards, media and history, stale tab rejection, re-import and the empty library passed.')
    browser.close()
