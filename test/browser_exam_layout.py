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
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/exam-layout.apkg')
    start_from_library(page)
    body = page.frame_locator('#card').locator('body')
    expect(body.get_by_text('国試の合成問題 1')).to_be_visible()
    front = ['.qb-question-header', '.question-main', '.multiple-answer-options']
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
        page.get_by_role('button', name='答えを表示').click()
        expect(body.get_by_text('B 正答')).to_be_visible()
        expect(body.locator('.qb-option-rate').last).to_have_text('83%')
        expect(body.locator('.qb-option-result--correct').last).to_be_visible()
        expect(body.get_by_text('解説用の色')).to_have_css('color', 'rgb(0, 128, 80)')
        assert abs(question_width - aligned(body, back)) <= 1
        grade_bar = page.locator('#grades').bounding_box()
        assert abs(grade_bar['x'] * 2 + grade_bar['width'] - viewport[0]) <= 1, grade_bar
        if viewport == (1280, 960):
            # Reference boxes measured on the legacy v3.4.189 study screen.
            assert grade_bar == {'x': 412, 'y': 885, 'width': 456, 'height': 58}, grade_bar
            stage = page.locator('#card').bounding_box()
            assert stage == {'x': 10, 'y': 60, 'width': 1260, 'height': 815}, stage
        page.locator('[data-grade="good"]').click()
        expect(body.get_by_text('国試の合成問題 2')).to_be_visible()
        expect(body.get_by_text('B 正答')).to_be_hidden()
        aligned(body, front)
        page.get_by_role('button', name='1つ戻す').click()
        expect(body.get_by_text('国試の合成問題 1')).to_be_visible()
        print(f'{engine}: {viewport[0]}px viewport, {question_width:.0f}px centered column.', flush=True)
    browser.close()
