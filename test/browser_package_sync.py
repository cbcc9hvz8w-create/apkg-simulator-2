"""Send a multi-part APKG with media, retry it, and restore it without a local copy."""
import hashlib
import json
import os
from pathlib import Path
from shutil import copyfile
from math import ceil
from subprocess import PIPE, Popen
import sys
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_STORED

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


def open_panel(page):
    page.locator('#library-settings').click()
    page.get_by_role('button', name='学習記録を同期', exact=True).click()
    return page.locator('#progress-sync-panel')


def set_key(panel, key=None):
    field = panel.get_by_label('同期ID', exact=True)
    if key:
        field.fill(key)
        panel.get_by_role('button', name='同期IDを保存', exact=True).click()
    else:
        panel.get_by_role('button', name='新しい同期IDを作る', exact=True).click()
    expect(panel.locator('#progress-sync-status')).to_have_text('同期IDを保存しました。')
    return field.input_value()


command = ['node', str(ROOT / 'sync/local-preview.mjs'), *sys.argv[2:]]
with TemporaryDirectory() as temporary, Popen(command, stdout=PIPE, text=True,
        env={**os.environ, 'APKG_SYNC_FILE_TEST': '1'}) as server, sync_playwright() as playwright:
    try:
        fixture = Path(temporary) / '同期検証.apkg'
        copyfile(ROOT / 'test/fixtures/legacy.apkg', fixture)
        size_mib = int(os.environ.get('APKG_SYNC_TEST_MIB', '8'))
        with ZipFile(fixture, 'a', compression=ZIP_STORED) as archive, archive.open('sync-test-padding.bin', 'w') as padding:
            block = b'0' * (1024 * 1024)
            for _ in range(size_mib):
                padding.write(block)
        with fixture.open('rb') as stream:
            digest = hashlib.file_digest(stream, 'sha256').hexdigest()
        count = ceil(fixture.stat().st_size / (4 * 1024 * 1024))
        url = server.stdout.readline().strip()
        assert url.startswith('http://127.0.0.1:')
        browser = getattr(playwright, engine).launch(**launch)

        def page(width):
            context = browser.new_context(viewport={'width': width, 'height': 820}, has_touch=True)
            result = context.new_page()
            result.goto(url)
            return result

        sender = page(1180)
        sender.locator('#file').set_input_files(fixture)
        expect(sender.locator('#library-current')).to_be_visible(timeout=120_000)
        panel = open_panel(sender)
        key = set_key(panel)
        sender.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()
        start_from_library(sender)
        sender.get_by_role('button', name='答えを表示').click()
        sender.locator('[data-grade="again"]').click()
        expect(sender.locator('#reveal')).to_be_visible()
        sender.get_by_role('button', name='← 一覧', exact=True).click()
        panel = open_panel(sender)
        expect(panel.locator('#progress-sync-status')).to_have_text('この端末の学習記録を同期しました。')
        section = panel.locator('#package-sync')
        section.locator('summary').click()
        send = section.get_by_role('button', name='このAPKGを送る')
        send.click()
        expect(section.locator('#package-sync-status')).to_contain_text('もう一度お試しください。', timeout=120_000)
        send.click()
        expect(section.locator('#package-sync-status')).to_have_text('APKGを送りました。別の端末から受け取れます。', timeout=120_000)
        with urlopen(url + 'test/file-parts', timeout=2) as response:
            assert json.load(response)['PUT'] == list(range(count)), 'A saved part was sent again'

        other = page(390)
        other_panel = open_panel(other)
        assert set_key(other_panel) != key
        other_files = other_panel.locator('#package-sync')
        other_files.locator('summary').click()
        other_files.get_by_role('button', name='受け取れるAPKGを表示').click()
        expect(other_files.locator('#package-sync-status')).to_have_text('受け取れるAPKGはまだありません。')

        receiver = page(390)
        expect(receiver.locator('#library-empty')).to_be_visible()
        receive_panel = open_panel(receiver)
        set_key(receive_panel, key)
        files = receive_panel.locator('#package-sync')
        files.locator('summary').click()
        files.get_by_role('button', name='受け取れるAPKGを表示').click()
        expect(files.get_by_role('combobox', name='受け取るAPKG')).to_contain_text('同期検証.apkg')
        files.get_by_role('button', name='受け取る', exact=True).click()
        expect(files.locator('#package-sync-status')).to_contain_text('もう一度お試しください。', timeout=90_000)
        receiver.reload()
        files = open_panel(receiver).locator('#package-sync')
        files.locator('summary').click()
        files.get_by_role('button', name='受け取れるAPKGを表示').click()
        files.get_by_role('button', name='受け取る', exact=True).click()
        expect(files.locator('#package-sync-status')).to_have_text('APKGを受け取り、別の端末の学習記録も反映しました。', timeout=180_000)
        with urlopen(url + 'test/file-parts', timeout=2) as response:
            assert json.load(response)['GET'] == list(range(count)), 'A saved part was received again'
        receiver.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()
        assert receiver.evaluate('''() => new Promise((resolve, reject) => {
          const open = indexedDB.open('apkg-simulator-next-v1');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const request = open.result.transaction('settings').objectStore('settings').get('active');
            request.onsuccess = () => { open.result.close(); resolve(request.result); };
            request.onerror = () => reject(request.error);
          };
        })''') == digest
        start_from_library(receiver)
        card = receiver.frame_locator('#card').locator('body')
        receiver.locator('#study-tools').click()
        receiver.get_by_role('button', name='学習履歴', exact=True).click()
        expect(receiver.locator('#history-total')).to_have_text('1回')
        receiver.locator('#history-dialog').get_by_role('button', name='閉じる', exact=True).click()
        for _ in range(2):
            if card.get_by_role('img', name='Synthetic test image').count():
                break
            receiver.get_by_role('button', name='答えを表示').click()
            receiver.locator('[data-grade="good"]').click()
            expect(card).to_have_attribute('data-apkg-face', 'question')
        expect(card.get_by_role('img', name='Synthetic test image')).to_have_js_property('naturalWidth', 1)
        print(f'{engine}: {fixture.stat().st_size} bytes across {count} parts; resumed transfer with verified media and automatically restored progress.')
        browser.close()
    finally:
        server.terminate()
