"""Create synthetic due/new queues and compare them against Anki 25.09."""
from contextlib import closing
from importlib.metadata import version
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import time

from anki.collection import Collection, DeckIdLimit
from anki.import_export_pb2 import ExportAnkiPackageOptions

assert version('anki') == '25.9'
target = Path(sys.argv[1]).resolve()
with TemporaryDirectory() as work, closing(Collection(str(Path(work) / 'mix.anki2'))) as collection:
    deck = collection.decks.add_normal_deck_with_name('表示順の検証').id
    preset = collection.decks.add_config('表示順の検証')
    preset['newMix'] = 1
    preset['reviewOrder'] = 1
    collection.decks.update_config(preset)
    row = collection.decks.get(deck)
    collection.decks.set_config_id_for_deck_dict(row, preset['id'])
    collection.decks.select(deck)

    now = int(time())
    for title, card_type, queue, due in (
        ('新規 1', 0, 0, 1), ('新規 2', 0, 0, 2),
        ('復習 1', 2, 2, -2), ('復習 2', 2, 2, -1),
        ('期限の来た習得中', 1, 1, now - 60),
    ):
        note = collection.new_note(collection.models.by_name('Basic'))
        note['Front'], note['Back'] = title, '合成カード'
        collection.add_note(note, deck)
        card = note.cards()[0]
        card.type, card.queue, card.due = card_type, queue, due
        if queue == 1:
            card.left = 1001
        if queue == 2:
            card.ivl, card.factor = 5, 2500
        collection.update_card(card)

    for style in ('modern', 'legacy'):
        collection.export_anki_package(
            out_path=str(target / f'mix-{style}.apkg'), limit=DeckIdLimit(deck),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=style == 'legacy'),
        )

    for mix, expected in (
        (1, ['復習 1', '復習 2', '新規 1', '新規 2']),
        (2, ['新規 1', '新規 2', '復習 1', '復習 2']),
        (0, ['復習 1', '新規 1', '復習 2', '新規 2']),
    ):
        preset['newMix'] = mix
        collection.decks.update_config(preset)
        queue = collection.sched.get_queued_cards(fetch_limit=5).cards
        observed = [collection.get_card(item.card.id).note()['Front'] for item in queue]
        assert observed == ['期限の来た習得中', *expected], (mix, observed)
        print(f'Anki 25.09 mode {mix}: {observed}')
