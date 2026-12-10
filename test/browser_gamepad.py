"""Exercise a controller on the built study screen with a long answer."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library, click_study_tool

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    page = browser.new_page(viewport={'width': 1180, 'height': 820}, has_touch=True)
    page.add_init_script('''(() => {
      let input = {};
      let nextPoll;
      Object.defineProperty(navigator, 'getGamepads', {value: () => {
        nextPoll?.();
        return input.disconnected ? [] : [{
          index: 0, mapping: 'standard', axes: [0, input.stick ?? 0],
          buttons: Array.from({length: 16}, (_, index) => ({pressed: index === input.button, value: Number(index === input.button)})),
        }];
      }});
      window.setPad = async state => {
        input = state;
        await new Promise(resolve => { nextPoll = resolve; });
        nextPoll = undefined;
      };
      window.pressPad = async button => {
        await setPad({button});
        await setPad({});
      };
      window.sampleScroll = async state => {
        const view = document.querySelector('#card').contentWindow;
        const start = performance.now();
        const positions = [view.scrollY];
        await setPad(state);
        await new Promise(resolve => {
          function sample(now) {
            positions.push(view.scrollY);
            if (now - start < 210) requestAnimationFrame(sample);
            else resolve();
          }
          requestAnimationFrame(sample);
        });
        await setPad({});
        return positions;
      };
    })()''')
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/exam-layout.apkg')
    start_from_library(page)
    card = page.frame_locator('#card').locator('body')
    expect(card.get_by_text('国試の合成問題 1')).to_be_visible()
    phase = 'data-apkg-face'

    def press(button):
        page.evaluate('pressPad', button)

    page.evaluate('setPad({button: 0})')
    expect(card).to_have_attribute(phase, 'answer')
    page.evaluate('setPad({disconnected: true})')
    page.evaluate('setPad({button: 0})')
    expect(card).to_have_attribute(phase, 'answer')
    page.evaluate('setPad({})')
    for input_state, direction in [({'button': 13}, 1), ({'stick': -0.8}, -1), ({'button': 12}, -1)]:
        page.evaluate('document.querySelector("#card").contentWindow.scrollTo({top: 240, behavior: "instant"})')
        page.wait_for_function('document.querySelector("#card").contentWindow.scrollY === 240')
        positions = page.evaluate('sampleScroll', input_state)
        movement = [(right - left) * direction for left, right in zip(positions, positions[1:])]
        assert 16 <= sum(movement) <= 145, positions
        assert len([step for step in movement if step > 0]) >= 3 and max(movement) <= 36, positions
        assert min(movement) >= 0, positions
        expect(card).to_have_attribute(phase, 'answer')

    press(0)
    expect(card.get_by_text('国試の合成問題 2')).to_be_visible()
    expect(page.locator('[data-kind="retry"]')).to_have_text('再出題 1')
    press(4)
    expect(card.get_by_text('国試の合成問題 1')).to_be_visible()
    expect(page.locator('[data-kind="retry"]')).to_have_text('再出題 0')
    for button, label in ((2, '難しい'), (3, '簡単')):
        press(0)
        expect(card).to_have_attribute(phase, 'answer')
        press(button)
        expect(card.get_by_text('国試の合成問題 2')).to_be_visible()
        click_study_tool(page, '学習履歴')
        history = page.locator('#history-dialog')
        expect(history.locator('#history-list').get_by_text(label, exact=True)).to_be_visible()
        history.get_by_role('button', name='閉じる').click()
        press(4)
        expect(card.get_by_text('国試の合成問題 1')).to_be_visible()

    page.get_by_role('button', name='Sprint', exact=True).click()
    page.locator('#sprint-dialog').get_by_role('button', name='開始').click()
    expect(page.locator('#sprint-dialog')).to_be_hidden()
    expect(page.get_by_role('button', name='一時停止', exact=True)).to_be_visible()
    press(9)
    expect(page.get_by_role('button', name='再開', exact=True)).to_be_visible()
    press(0)
    expect(card).to_have_attribute(phase, 'question')
    press(9)
    expect(page.get_by_role('button', name='一時停止', exact=True)).to_be_visible()

    settings = page.locator('#gamepad-settings')
    click_study_tool(page, 'ゲームパッド')
    settings.locator('[data-command="reveal"]').click()
    press(4)
    expect(settings.get_by_role('status')).to_contain_text('使用中')
    press(5)
    expect(settings.get_by_role('status')).to_have_text('ボタンを保存しました。')
    expect(settings.locator('[data-command="reveal"]')).to_have_text('6')
    expect(card).to_have_attribute(phase, 'question')
    settings.get_by_role('button', name='閉じる').click()
    page.reload()
    expect(card.get_by_text('国試の合成問題 1')).to_be_visible()
    press(0)
    expect(card).to_have_attribute(phase, 'question')
    press(5)
    expect(card).to_have_attribute(phase, 'answer')
    press(1)
    expect(card.get_by_text('国試の合成問題 2')).to_be_visible()
    expect(page.locator('[data-kind="correct"]')).to_have_text('完了 1')
    print(f'{engine}: gradual bidirectional scroll, reconnect, four-button study path, undo, Sprint and persisted remapping passed.')
    browser.close()
