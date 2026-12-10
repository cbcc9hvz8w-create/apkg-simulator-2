"""Generate FSRS import fixtures and record scheduler states from Anki 25.09."""
from contextlib import closing
from datetime import datetime
from importlib.metadata import version
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import time

from anki.collection import Collection, DeckIdLimit
from anki.cards import FSRSMemoryState
from anki.import_export_pb2 import ExportAnkiPackageOptions
from google.protobuf.json_format import MessageToDict


os.environ['ANKI_TEST_MODE'] = '1'

assert version('anki') == '25.9'
target = Path(sys.argv[1]).resolve()
weights = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666,
           0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]

with TemporaryDirectory() as temp, closing(Collection(str(Path(temp) / 'fsrs.anki2'))) as collection:
    # Avoid converting 30-minute learning steps to day-based steps near rollover.
    collection.set_config('rollover', (datetime.now().hour + 12) % 24)
    collection.set_config('fsrs', True)
    deck_id = collection.decks.add_normal_deck_with_name('FSRS 25.09').id
    collection.decks.select(deck_id)
    preset = collection.decks.add_config('FSRS検証用')
    preset.update(desiredRetention=0.87, fsrsParams6=weights)
    preset['new']['delays'] = [3.0, 30.0]
    preset['lapse']['delays'] = [30.0]
    collection.decks.update_config(preset)
    collection.decks.set_config_id_for_deck_dict(collection.decks.get(deck_id), preset['id'])
    deck = collection._backend.get_deck(deck_id)
    deck.normal.desired_retention = 0.92
    collection._backend.update_deck(deck)
    examples = {}
    for title in ['新規', '習得中', '復習', '再習得中']:
        note = collection.new_note(collection.models.by_name('Basic'))
        note['Front'], note['Back'] = title, '合成カード'
        collection.add_note(note, deck_id)
        card = note.cards()[0]
        if title == '習得中':
            card.type, card.queue, card.left, card.due = 1, 1, 2002, int(time())
        elif title == '復習':
            card.type, card.queue, card.due, card.ivl, card.factor = 2, 2, collection.sched.today, 12, 2500
        elif title == '再習得中':
            card.type, card.queue, card.left, card.due, card.ivl, card.factor = 3, 1, 1001, int(time()), 2, 2300
        if title != '新規':
            card.memory_state = FSRSMemoryState(stability=12.3, difficulty=5.4)
            card.last_review_time = int(time()) - (12 * 86400 if title == '復習' else 1800)
            card.desired_retention = 0.92
            card.decay = 0.1542
            card.reps = 4
            collection.update_card(card)
        examples[title] = card.id

    reference = {}
    for enabled in (True, False):
        collection.set_config('fsrs', enabled)
        variant = 'fsrs' if enabled else 'sm2'
        reference[variant] = {}
        for title, card_id in examples.items():
            states = collection._backend.get_scheduling_states(card_id)
            reference[variant][title] = {
                'labels': list(collection.sched.describe_next_states(states)),
                'states': MessageToDict(states),
            }
        for style in ('modern', 'legacy') if enabled else ('modern',):
            collection.export_anki_package(
                out_path=str(target / f'{variant}-reference-{style}.apkg'),
                options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=style == 'legacy'),
                limit=DeckIdLimit(deck_id),
            )
    (target / 'anki-fsrs-reference.json').write_text(json.dumps(reference, ensure_ascii=False, indent=2) + '\n')
