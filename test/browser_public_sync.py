"""Verify APKG and review synchronization through the single public app URL."""
import sys
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool

root = Path(__file__).resolve().parents[1]
url = sys.argv[2]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


def panel(page):
    page.locator('#library-settings').click()
    page.get_by_role('button', name='学習記録を同期', exact=True).click()
    return page.locator('#progress-sync-panel')


def close(page):
    page.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()


def start(page):
    page.locator('#library button[data-scope=""]').click()


with sync_playwright() as p:
    browser = getattr(p, engine).launch(**options)
    sender = browser.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True, ignore_https_errors=(engine == 'chromium')).new_page()
    receiver = browser.new_context(viewport={'width': 390, 'height': 820}, has_touch=True, ignore_https_errors=(engine == 'chromium')).new_page()
    for page in (sender, receiver):
        assert page.goto(url).ok
        assert page.url == url
        expect(page.locator('#library-empty')).to_be_visible()
    if len(sys.argv) > 3:
        former = browser.new_context().new_page()
        former.goto(sys.argv[3])
        expect(former).to_have_url(url)
        former.context.close()
    sender.locator('#file').set_input_files(root / 'test/fixtures/legacy.apkg')
    expect(sender.locator('#library-current')).to_be_visible()
    tool = panel(sender)
    tool.get_by_role('button', name='新しい同期IDを作る').click()
    key = tool.locator('#progress-sync-key').input_value()
    assert key.startswith('apkg-')
    close(sender)
    start(sender)
    click_study_tool(sender, '演習設定')
    sender.locator('#interval-again').fill('120')
    sender.locator('#new-review-mix').select_option('review-first')
    sender.get_by_role('button', name='設定を保存', exact=True).click()
    expect(sender.locator('#options')).to_be_hidden()
    sender.get_by_role('button', name='答えを表示').click()
    sender.locator('[data-grade="again"]').click()
    expect(sender.locator('#reveal')).to_be_visible()
    sender.get_by_role('button', name='← 一覧', exact=True).click()
    tool = panel(sender)
    expect(tool.locator('#progress-sync-status')).to_have_text('この端末の学習記録を同期しました。')
    tool.locator('#package-sync summary').click()
    tool.get_by_role('button', name='このAPKGを送る').click()
    expect(tool.locator('#package-sync-status')).to_have_text('APKGを送りました。別の端末から受け取れます。')

    tool = panel(receiver)
    tool.locator('#progress-sync-key').fill(key)
    tool.get_by_role('button', name='同期IDを保存', exact=True).click()
    tool.locator('#package-sync summary').click()
    tool.get_by_role('button', name='受け取れるAPKGを表示').click()
    tool.get_by_role('button', name='受け取る', exact=True).click()
    expect(tool.locator('#package-sync-status')).to_have_text('APKGを受け取り、別の端末の学習記録も反映しました。', timeout=30_000)

    close(receiver)
    receiver.reload()
    start(receiver)
    click_study_tool(receiver, '演習設定')
    expect(receiver.locator('#interval-again')).to_have_value('120')
    expect(receiver.locator('#new-review-mix')).to_have_value('review-first')
    receiver.locator('#options').get_by_role('button', name='閉じる', exact=True).click()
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
    print(f'{engine}: public URL worked without login in two fresh profiles. APKG, image, review history and deck options restored.')
    browser.close()
