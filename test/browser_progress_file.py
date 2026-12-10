"""Move learning records between separate application URLs, without an account."""
from contextlib import ExitStack
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def record_panel(page):
    page.locator('#library-settings').click()
    tools = page.locator('#progress-file-tools')
    tools.locator('summary').click()
    return tools


def install(page, origin, fixture):
    page.goto(origin)
    page.locator('#file').set_input_files(ROOT / f'test/fixtures/{fixture}.apkg')
    expect(page.locator('#library-current-package')).to_have_text(fixture)


with ExitStack() as stack:
    temporary = Path(stack.enter_context(TemporaryDirectory()))
    urls = []
    for _ in range(2):
        handler = partial(QuietServer, directory=ROOT / 'dist')
        server = stack.enter_context(ThreadingHTTPServer(('127.0.0.1', 0), handler))
        Thread(target=server.serve_forever, daemon=True).start()
        stack.callback(server.shutdown)
        urls.append(f'http://127.0.0.1:{server.server_port}/')

    playwright = stack.enter_context(sync_playwright())
    browser = getattr(playwright, engine).launch(**options)
    context = browser.new_context(viewport={'width': 390, 'height': 820}, has_touch=True, accept_downloads=True)
    sender, receiver = context.new_page(), context.new_page()
    install(sender, urls[0], 'modern')
    start_from_library(sender)
    sender.get_by_role('button', name='答えを表示').click()
    sender.locator('[data-grade="good"]').click()
    sender.get_by_role('button', name='← 一覧', exact=True).click()
    panel = record_panel(sender)
    panel.get_by_role('button', name='保存を準備').click()
    with sender.expect_download() as event:
        panel.get_by_role('link', name='学習記録を保存').click()
    saved = event.value
    assert saved.suggested_filename == 'modern - 学習記録.json', saved.suggested_filename
    path = temporary / saved.suggested_filename
    saved.save_as(path)
    envelope = json.loads(path.read_text())
    assert set(envelope) == {'format', 'packageId', 'snapshot'}
    assert len(envelope['snapshot']['reviews']) == 1

    def restore(page, tools, file, message):
        tools.locator('#progress-file-load').set_input_files(file)
        expect(page.locator('#progress-file-status')).to_have_text(message)

    install(receiver, urls[1], 'legacy')
    tools = record_panel(receiver)
    restore(receiver, tools, path, '学習記録とAPKGが一致しません。元と同じAPKGを選んでください。')
    receiver.locator('#study-tools-dialog').get_by_role('button', name='閉じる').click()
    install(receiver, urls[1], 'modern')
    tools = record_panel(receiver)
    bad = temporary / 'invalid.json'
    bad.write_text('this is not a progress file')
    restore(receiver, tools, bad, '学習記録のファイルを確認できませんでした。')
    restore(receiver, tools, path, '学習記録を読み込みました。')
    restore(receiver, tools, path, 'このAPKGには学習記録や編集があります。上書きはできません。')
    receiver.reload()
    expect(receiver.locator('#library-current button[data-scope=""]')).to_contain_text('新規 2')
    start_from_library(receiver)
    expect(receiver.frame_locator('#card').locator('body')).to_contain_text('検証問題 2')
    receiver.locator('#study-tools').click()
    receiver.get_by_role('button', name='学習履歴', exact=True).click()
    expect(receiver.locator('#history-total')).to_have_text('1回')
    print(f'{engine}: restored the same APKG at another URL, persisted one grade, and rejected wrong, invalid, and duplicate imports.')
    browser.close()
