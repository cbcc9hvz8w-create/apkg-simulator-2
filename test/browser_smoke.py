"""Exercise the built browser entry point with Anki-generated APKG files."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


engine = sys.argv[1]
options = {"executable_path": "/usr/bin/chromium", "args": ["--no-sandbox"]} if engine == "chromium" else {}
with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    page = browser.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True).new_page()
    page.on('pageerror', lambda error: print(error, flush=True))
    page.add_init_script("""(() => {
      window.testButtons = Array.from({length: 16}, () => ({pressed: false, value: 0}));
      Object.defineProperty(navigator, 'getGamepads', {value: () => [
        {mapping: 'standard', index: 0, buttons: window.testButtons, axes: [0, 0]},
      ]});
    })()""")
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    start_from_library(page)
    card = page.frame_locator('#card').locator('body')
    expect(card).to_contain_text('検証問題 1')
    expect(card).not_to_contain_text('検証解答')
    scope = page.locator('#scope')
    page.get_by_role('button', name='デッキ一覧', exact=True).click()
    decks = page.locator('#deck-list')
    expect(decks.get_by_role('button', name='すべてのデッキ 3 / 新規 3', exact=True)).to_be_visible()
    child_row = decks.get_by_role('button', name='B 1 / 新規 1', exact=True)
    expect(child_row).to_be_hidden()
    decks.get_by_text('サブデッキ（2）', exact=True).click()
    expect(child_row).to_be_visible()
    decks.get_by_role('button', name='閉じる', exact=True).click()
    page.get_by_role('button', name='デッキ一覧', exact=True).click()
    expect(child_row).to_be_visible()
    child_row.click()
    expect(decks).to_be_hidden()
    expect(card).to_contain_text('検証問題 2')
    child = scope.locator('option').filter(has_text='::B')
    page.reload()
    expect(scope.locator('option:checked')).to_contain_text('::B')
    scope.select_option('')
    expect(card).to_contain_text('検証問題 1')
    page.get_by_role('button', name='演習設定').click()
    page.locator('#interval-again').fill('180')
    page.locator('#interval-good').fill('270')
    page.locator('#unit-good').select_option('minute')
    page.get_by_role('button', name='設定を保存').click()
    expect(page.locator('#options')).to_be_hidden()
    page.reload()
    expect(card).to_contain_text('検証問題 1')
    page.get_by_role('button', name='Sprint', exact=True).click()
    page.locator('#sprint-minutes').fill('1')
    page.locator('#sprint-form').get_by_role('button', name='開始').click()
    page.get_by_role('button', name='一時停止').click()
    expect(page.get_by_role('button', name='答えを表示')).to_be_disabled()
    page.reload()
    expect(page.get_by_role('button', name='答えを表示')).to_be_disabled()
    page.get_by_role('button', name='再開', exact=True).click()
    expect(page.get_by_role('button', name='答えを表示')).to_be_enabled()
    page.get_by_role('button', name='制限なしで続ける').click()
    expect(page.locator('#sprint-controls')).to_be_hidden()
    stale = page.context.new_page()
    stale.goto(f'http://127.0.0.1:{server.server_port}/')
    start_from_library(stale)
    expect(stale.frame_locator('#card').locator('body')).to_contain_text('検証問題 1')
    stale.get_by_role('button', name='答えを表示').click()
    page.bring_to_front()
    page.evaluate("testButtons[0].pressed = true")
    expect(card).to_contain_text('検証解答')
    page.wait_for_timeout(180)
    expect(card).to_contain_text('検証解答')
    page.evaluate("testButtons[0].pressed = false")
    expect(page.locator('[data-grade="again"] small')).to_have_text('3時間後')
    expect(page.locator('[data-grade="good"] small')).to_have_text('4.5時間後')
    page.get_by_role('button', name='カードを探す').click()
    browser_dialog = page.locator('#card-browser')
    browser_dialog.get_by_role('searchbox', name='検索').fill('検証問題 1')
    expect(browser_dialog.locator('#card-matches')).to_have_text('1枚')
    browser_dialog.get_by_role('button', name='検証問題 1', exact=True).click()
    browser_dialog.get_by_role('textbox', name='Back', exact=True).fill('検証解答（追記）')
    browser_dialog.get_by_role('button', name='カードを保存').click()
    expect(browser_dialog).to_be_hidden()
    expect(card).to_contain_text('検証解答（追記）')
    expect(page.locator('[data-grade="again"]')).to_be_visible()
    page.locator('[data-grade="again"]').click()
    expect(card).to_contain_text('検証問題 2')
    stale.locator('[data-grade="easy"]').click()
    expect(stale.locator('#status')).to_contain_text('別の画面で演習が進みました')
    stale.close()
    page.reload()
    expect(card).to_contain_text('検証問題 2')
    page.get_by_role('button', name='学習履歴', exact=True).click()
    history = page.locator('#history-dialog')
    expect(history.locator('#history-total')).to_have_text('1回')
    expect(history.locator('#history-accuracy')).to_have_text('0%')
    expect(history.locator('li')).to_contain_text('不正解')
    history.get_by_role('button', name='閉じる', exact=True).click()
    page.get_by_role('button', name='1つ戻す').click()
    expect(page.locator('#toast')).to_have_text('直前の操作を取り消しました。')
    expect(card).to_contain_text('検証問題 1')
    page.get_by_role('button', name='学習履歴', exact=True).click()
    expect(history.locator('#history-total')).to_have_text('0回')
    expect(history.locator('li')).to_have_count(0)
    history.get_by_role('button', name='閉じる', exact=True).click()
    page.get_by_role('button', name='答えを表示').click()
    page.locator('[data-grade="again"]').click()
    expect(card).to_contain_text('検証問題 2')

    for expected in ('検証問題 3', '検証問題 1'):
        page.get_by_role('button', name='答えを表示').click()
        page.locator('[data-grade="good"]').click()
        expect(card).to_contain_text(expected)
    expect(page.locator('[data-kind="retry"]')).to_have_attribute('aria-current', 'true')
    page.get_by_role('button', name='答えを表示').click()
    expect(card).to_contain_text('検証解答（追記）')
    page.locator('[data-grade="good"]').click()
    expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
    page.get_by_role('button', name='学習履歴', exact=True).click()
    expect(history.locator('#history-total')).to_have_text('4回')
    expect(history.locator('#history-accuracy')).to_have_text('75%')
    expect(history.locator('#history-recent')).to_have_text('4回')
    expect(history.locator('li')).to_have_count(4)
    expect(history.locator('li').first).to_contain_text('正解')
    history.get_by_role('button', name='閉じる', exact=True).click()
    scope.select_option(child.get_attribute('value'))
    page.get_by_role('button', name='学習履歴', exact=True).click()
    expect(history.locator('#history-total')).to_have_text('1回')
    expect(history.locator('#history-accuracy')).to_have_text('100%')
    history.get_by_role('button', name='閉じる', exact=True).click()
    scope.select_option('')

    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern-media.apkg')
    expect(page.locator('#title')).to_have_text('modern-media.apkg')
    expect(page.locator('#card')).to_be_visible()
    expect(card.get_by_text('同梱CSS')).to_have_css('color', 'rgb(24, 81, 163)')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/legacy.apkg')
    image = card.get_by_role('img', name='Synthetic test image')
    expect(image).to_be_visible()
    assert image.evaluate('(image) => image.naturalWidth') > 0
    # The generated fixture stores a single pixel. Give it a touch-sized box.
    image.evaluate("(image) => Object.assign(image.style, {width: '160px', height: '100px'})")
    image_button = page.get_by_role('button', name='画像を拡大')
    expect(image_button).to_be_visible()
    if engine == 'chromium':
        image.tap()
    else:
        image_button.click()
    viewer = page.locator('#image-viewer')
    expect(viewer).to_be_visible()
    viewer.get_by_role('button', name='画像を閉じる').click()
    expect(viewer).to_be_hidden()
    image_button.click()
    expect(viewer).to_be_visible()
    viewer.locator('.viewer-toolbar').click(position={'x': 5, 'y': 5})
    expect(viewer).to_be_hidden()
    page.get_by_role('button', name='答えを表示').click()
    page.locator('[data-grade="good"]').click()
    expect(card).to_contain_text('A [...] and second omission')
    packages = page.get_by_role('combobox', name='読み込んだAPKG')
    packages.select_option(label='modern.apkg')
    expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
    page.wait_for_function('Boolean(navigator.serviceWorker.controller)')
    if engine == 'chromium':
        page.context.set_offline(True)
        page.reload()
        expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
        page.get_by_role('combobox', name='読み込んだAPKG').select_option(label='legacy.apkg')
        expect(card).to_contain_text('A [...] and second omission')
        page.locator('#file').set_input_files(ROOT / 'test/fixtures/legacy.apkg')
        expect(page.locator('#status')).to_have_text('')
        expect(card).to_contain_text('A [...] and second omission')
    capped = browser.new_page(viewport={'width': 390, 'height': 720})
    capped.goto(f'http://127.0.0.1:{server.server_port}/')
    capped.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    start_from_library(capped)
    capped.get_by_role('button', name='演習設定').click()
    limit = capped.get_by_role('textbox', name='新規カードの上限')
    expect(limit).to_have_value('9999')
    limit.fill('1')
    capped.get_by_role('button', name='設定を保存').click()
    capped.get_by_role('button', name='答えを表示').click()
    capped.locator('[data-grade="good"]').click()
    expect(capped.locator('#status')).to_have_text('今日の上限に達しました。')
    expect(capped.locator('[data-kind="new"]')).to_have_text('新規 2')
    capped.get_by_role('button', name='1つ戻す').click()
    expect(capped.locator('[data-kind="new"]')).to_have_text('新規 3')
    expect(capped.get_by_role('button', name='答えを表示')).to_be_visible()
    flag = capped.get_by_role('combobox', name='フラグ', exact=True)
    flag.select_option('1')
    expect(flag).to_have_attribute('data-color', '1')
    capped.get_by_role('button', name='答えを表示').click()
    capped.locator('[data-grade="good"]').click()
    expect(capped.locator('#status')).to_have_text('今日の上限に達しました。')
    capped.get_by_role('button', name='演習設定').click()
    capped.once('dialog', lambda dialog: dialog.dismiss())
    capped.get_by_role('button', name='全カードを新規に戻す').click()
    expect(capped.locator('#options')).to_be_visible()
    capped.once('dialog', lambda dialog: dialog.accept())
    capped.get_by_role('button', name='全カードを新規に戻す').click()
    expect(capped.locator('#options')).to_be_hidden()
    expect(capped.locator('#deck-card-totals')).to_have_text('3 / 新規 3')
    expect(flag).to_have_value('1')
    capped.get_by_role('button', name='学習履歴', exact=True).click()
    capped_history = capped.locator('#history-dialog')
    expect(capped_history.locator('#history-total')).to_have_text('0回')
    capped_history.get_by_role('button', name='閉じる', exact=True).click()

    capped.get_by_role('button', name='カードを探す').click()
    capped.get_by_role('button', name='カードを追加').click()
    capped.get_by_role('textbox', name='問題', exact=True).fill('追加した問題')
    capped.get_by_role('textbox', name='解答', exact=True).fill('追加した解答')
    capped.get_by_role('button', name='カードを保存').click()
    expect(capped.locator('#deck-card-totals')).to_have_text('4 / 新規 4')
    capped.reload()
    expect(capped.locator('#deck-card-totals')).to_have_text('4 / 新規 4')
    expect(flag).to_have_value('1')
    capped.get_by_role('button', name='カードを探す').click()
    capped.get_by_role('searchbox', name='検索').fill('追加した解答')
    expect(capped.get_by_role('button', name='追加した問題', exact=True)).to_be_visible()
    occlusion = browser.new_page(viewport={'width': 1180, 'height': 820}, has_touch=True)
    occlusion.goto(f'http://127.0.0.1:{server.server_port}/')
    occlusion.locator('#file').set_input_files(ROOT / 'test/fixtures/occlusion.apkg')
    start_from_library(occlusion)
    masked = occlusion.frame_locator('#card').locator('#image-occlusion-container img')
    toggle = occlusion.get_by_role('button', name='マスクを表示／非表示')

    def pixels(image):
        image.evaluate('image => image.decode()')
        return image.evaluate('''image => {
          const canvas = image.ownerDocument.createElement('canvas');
          canvas.width = canvas.height = 1;
          const context = canvas.getContext('2d');
          return [[36,25],[168,116],[270,151]].map(([x,y]) => {
            context.drawImage(image,x,y,1,1,0,0,1,1);
            return Array.from(context.getImageData(0,0,1,1).data);
          });
        }''')

    active, inactive, empty = [255, 142, 142, 255], [255, 235, 162, 255], [255, 255, 255, 255]
    seen = set()
    for _ in range(2):
        expect(masked).to_have_js_property('naturalWidth', 300)
        expect(toggle).to_be_hidden()
        front = pixels(masked)
        rectangle_active = front[0] == active
        assert front == ([active, inactive, active] if rectangle_active else [inactive, active, active]), front
        seen.add(rectangle_active)
        occlusion.get_by_role('button', name='画像を拡大').click()
        assert pixels(occlusion.locator('#viewer-image')) == front
        occlusion.get_by_role('button', name='画像を閉じる').click()
        occlusion.set_viewport_size({'width': 390, 'height': 720})
        assert pixels(masked) == front
        occlusion.get_by_role('button', name='答えを表示').click()
        expect(toggle).to_be_visible()
        expected = [empty, inactive, active] if rectangle_active else [inactive, empty, active]
        assert pixels(masked) == expected
        toggle.click()
        assert pixels(masked) == [empty, empty, empty]
        toggle.click()
        assert pixels(masked) == expected
        occlusion.locator('[data-grade="good"]').click()
    assert seen == {True, False}
    occlusion.get_by_role('button', name='カードを探す').click()
    browser_dialog = occlusion.locator('#card-browser')
    browser_dialog.get_by_role('button', name='Image Occlusion', exact=True).first.click()
    field = browser_dialog.get_by_role('textbox', name='Occlusion', exact=True)
    field.fill(field.input_value().replace('image-occlusion:rect:', 'image-occlusion:unknown:'))
    browser_dialog.get_by_role('button', name='カードを保存').click()
    expect(browser_dialog).to_be_hidden()
    occlusion.get_by_role('button', name='演習設定').click()
    occlusion.once('dialog', lambda dialog: dialog.accept())
    occlusion.get_by_role('button', name='全カードを新規に戻す').click()
    panel = occlusion.frame_locator('#card').locator('#image-occlusion-container')
    expect(panel).to_have_text('画像穴埋めを表示できませんでした。')
    expect(masked).to_have_count(0)
    print(f'{engine}: practice path, edits, reset, flags, and pixel-verified image occlusion passed.')

    browser.close()
