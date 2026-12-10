"""Export due day-learning and review cards from Anki 25.09."""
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
with TemporaryDirectory() as work, closing(Collection(str(Path(work) / 'interday.anki2'))) as collection:
    deck_id = collection.decks.add_normal_deck_with_name('日またぎの検証').id
    preset = collection.decks.add_config('日またぎの検証')
    preset['newMix'] = 1
    row = collection.decks.get(deck_id)
    collection.decks.set_config_id_for_deck_dict(row, preset['id'])
    collection.decks.select(deck_id)

    now = int(time())
    cards = [
        ('日内の習得', 1, 1, now - 60),
        ('日またぎ 1', 1, 3, -4), ('日またぎ 2', 3, 3, -2),
        ('復習 1', 2, 2, -3), ('復習 2', 2, 2, -1), ('新規', 0, 0, 1),
    ]
    for title, card_type, queue, due in cards:
        note = collection.new_note(collection.models.by_name('Basic'))
        note['Front'], note['Back'] = title, '合成カード'
        collection.add_note(note, deck_id)
        card = note.cards()[0]
        card.type, card.queue, card.due = card_type, queue, due
        card.left = 1001 if queue in (1, 3) else 0
        card.ivl, card.factor = 5, 2500
        collection.update_card(card)

    for order, expected in [
        (0, ['復習 1', '日またぎ 1', '復習 2', '日またぎ 2']),
        (1, ['復習 1', '復習 2', '日またぎ 1', '日またぎ 2']),
        (2, ['日またぎ 1', '日またぎ 2', '復習 1', '復習 2']),
    ]:
        preset['interdayLearningMix'] = order
        collection.decks.update_config(preset)
        actual = [collection.get_card(item.card.id).note()['Front']
                  for item in collection.sched.get_queued_cards(fetch_limit=len(cards)).cards]
        assert actual == ['日内の習得', *expected, '新規'], (order, actual)
        print(f'Anki 25.09 interday mix {order}: {actual}')

    for name, legacy in [('modern', False), ('legacy', True)]:
        collection.export_anki_package(
            out_path=str(target / f'interday-{name}.apkg'),
            limit=DeckIdLimit(deck_id),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=legacy),
        )
