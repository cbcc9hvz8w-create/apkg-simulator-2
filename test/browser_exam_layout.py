"""Measure a synthetic national-exam card through the built study interface."""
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


def aligned(body, selectors):
    data = body.evaluate('''(body, selectors) => {
      const doc = body.ownerDocument;
      return {
        viewport: doc.documentElement.clientWidth,
        scroll: doc.documentElement.scrollWidth,
        blocks: selectors.map(selector => {
          const el = body.querySelector(selector);
          const {left, right} = el.getBoundingClientRect();
          return {selector, left, right};
        }),
      };
    }''', selectors)
    reference = data['blocks'][0]
    assert data['scroll'] <= data['viewport'] + 1, data
    assert abs(reference['left'] - (data['viewport'] - reference['right'])) <= 1, data
    width = reference['right'] - reference['left']
    assert 0 < width <= 881, data
    for block in data['blocks'][1:]:
        assert abs(block['left'] - reference['left']) <= 1, data
        assert abs(block['right'] - reference['right']) <= 1, data
    return width


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    page = browser.new_page(viewport={'width': 1280, 'height': 960}, has_touch=True)
    url = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != 'local' else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    fixture = Path(sys.argv[3]) if len(sys.argv) > 3 else ROOT / 'test/fixtures/exam-layout-wide-table.apkg'
    page.locator('#file').set_input_files(fixture)
    start_from_library(page)
    body = page.frame_locator('#card').locator('body')
    expect(body.get_by_text('国試の合成問題 1')).to_be_visible()
    front = ['.qb-question-header', '.question-main', '.question-content', '.multiple-answer-options']
    back = front + ['.qb-link-row', ':scope > .answer_wrapper', ':scope > .correct_rate_info',
                    '.selection_rates_info', '.desc', '.basic']
    for viewport in [(1280, 960), (960, 820), (560, 820), (390, 820)]:
        page.set_viewport_size({'width': viewport[0], 'height': viewport[1]})
        nav = page.locator('#study-nav')
        expect(nav.get_by_role('button')).to_have_count(5)
        expect(nav.get_by_role('button', name='追加', exact=True)).to_be_visible()
        expect(nav.get_by_role('button', name='編集', exact=True)).to_be_visible()
        assert (nav.bounding_box()['y'] <= 12), nav.bounding_box()
        expect(page.locator('#library-toolbar')).to_be_hidden()
        expect(body.locator('.local-color')).to_have_css('color', 'rgb(24, 81, 163)')
        expect(body.locator('.local-color')).to_have_css('background-color', 'rgb(253, 228, 135)')
        expect(body.get_by_text('表に入った正答', exact=True)).to_be_hidden()
        expect(body.get_by_text('表に入った正答率')).to_be_hidden()
        expect(body.locator('.qb-option-rate')).to_have_count(0)
        expect(body.locator('.qb-option-result--correct')).to_have_count(0)
        question_width = aligned(body, front)
        if viewport == (1280, 960):
            body.locator('#stem-exam-table').locator('..').press('Enter')
            cell = body.get_by_text('問題の表', exact=True).bounding_box()
            page.touchscreen.tap(cell['x'] + cell['width'] / 2, cell['y'] + cell['height'] / 2)
            expect(body).to_have_attribute('data-apkg-face', 'question')
            stem = body.get_by_text('国試の合成問題 1', exact=True).bounding_box()
            page.touchscreen.tap(stem['x'] + stem['width'] / 2, stem['y'] + stem['height'] / 2)
        else:
            page.get_by_role('button', name='答えを表示').click()
        expect(body.get_by_text('B 正答')).to_be_visible()
        expect(body.locator('.qb-option-rate').last).to_have_text('83%')
        expect(body.locator('.qb-option-result--correct').last).to_be_visible()
        expect(body.get_by_text('解説用の色')).to_have_css('color', 'rgb(0, 128, 80)')
        assert abs(question_width - aligned(body, back)) <= 1
        table = body.locator('#wide-exam-table')
        expect(table).to_be_visible()
        scroll_area = table.locator('..')
        assert scroll_area.evaluate('el => el.scrollWidth > el.clientWidth'), 'A wide table must scroll within the card'
        assert abs(scroll_area.bounding_box()['width'] - question_width) <= 1
        scroll_area.evaluate('el => { el.scrollLeft = 60; }')
        assert scroll_area.evaluate('el => el.scrollLeft') > 0
        grade_bar = page.locator('#grades').bounding_box()
        assert abs(grade_bar['x'] * 2 + grade_bar['width'] - viewport[0]) <= 1, grade_bar
        if viewport == (1280, 960):
            # Reference boxes measured on the legacy v3.4.189 study screen.
            assert grade_bar == {'x': 412, 'y': 885, 'width': 456, 'height': 58}, grade_bar
            stage = page.locator('#card').bounding_box()
            assert stage == {'x': 10, 'y': 60, 'width': 1260, 'height': 815}, stage
            link = body.get_by_role('link', name='問題リンク', exact=True)
            original_url = page.url
            link.evaluate("link => link.ownerDocument.defaultView.scrollTo(0, 0)")
            box = link.bounding_box()
            page.touchscreen.tap(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
            expect(body).to_have_attribute('data-apkg-face', 'answer')
            page.wait_for_function("document.querySelector('#card').contentWindow.scrollY > 0")
            assert page.url == original_url

            scroll_area.scroll_into_view_if_needed()
            box = scroll_area.bounding_box()
            scroll_area.evaluate('el => { el.scrollLeft = 0; }')
            mouse_x, mouse_y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
            page.mouse.move(mouse_x, mouse_y)
            page.mouse.down()
            page.mouse.move(mouse_x - 120, mouse_y + 2, steps=8)
            page.mouse.up()
            assert scroll_area.evaluate('el => el.scrollLeft') > 80

            page.set_viewport_size({'width': 960, 'height': 820})
            insets = page.add_style_tag(content='body[data-view="study"] { --study-side-inset: max(10px, 48px, 12px); }')
            expect(body).to_have_attribute('data-apkg-face', 'answer')
            assert aligned(body, back) < question_width
            stage = page.locator('#card').bounding_box()
            grade_bar = page.locator('#grades').bounding_box()
            assert stage['x'] == 48 and stage['width'] == 864, stage
            assert abs(grade_bar['x'] * 2 + grade_bar['width'] - 960) <= 1, grade_bar
            insets.evaluate('element => element.remove()')
            page.set_viewport_size({'width': 1280, 'height': 960})
            assert abs(question_width - aligned(body, back)) <= 1
        page.locator('[data-grade="good"]').click()
        expect(body.get_by_text('国試の合成問題 2')).to_be_visible()
        expect(body.get_by_text('B 正答')).to_be_hidden()
        aligned(body, front)
        page.get_by_role('button', name='1つ戻す').click()
        expect(body.get_by_text('国試の合成問題 1')).to_be_visible()
        print(f'{engine}: {viewport[0]}px viewport, {question_width:.0f}px centered column.', flush=True)
    browser.close()
