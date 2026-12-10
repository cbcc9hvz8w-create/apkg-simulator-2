"""Create synthetic sibling cards using the official Anki 25.09 backend."""
from contextlib import closing
from importlib.metadata import version
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from anki.collection import Collection, DeckIdLimit
from anki.import_export_pb2 import ExportAnkiPackageOptions

assert version('anki') == '25.9'
target = Path(sys.argv[1]).resolve()
with TemporaryDirectory() as work, closing(Collection(str(Path(work) / 'siblings.anki2'))) as collection:
    deck = collection.decks.add_normal_deck_with_name('兄弟カード検証').id
    preset = collection.decks.add_config('兄弟カード検証')
    preset['new']['bury'] = True
    preset['rev']['bury'] = True
    preset['buryInterdayLearning'] = True
    collection.decks.update_config(preset)
    deck_record = collection.decks.get(deck)
    collection.decks.set_config_id_for_deck_dict(deck_record, preset['id'])
    collection.decks.select(deck)

    siblings = collection.new_note(collection.models.by_name('Cloze'))
    siblings['Text'] = '兄弟の問題 {{c1::甲}} と {{c2::乙}}'
    siblings['Back Extra'] = '合成カード'
    collection.add_note(siblings, deck)
    another = collection.new_note(collection.models.by_name('Basic'))
    another['Front'], another['Back'] = '別のノート', '合成カード'
    collection.add_note(another, deck)

    for style in ('modern', 'legacy'):
        collection.export_anki_package(
            out_path=str(target / f'bury-{style}.apkg'), limit=DeckIdLimit(deck),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=style == 'legacy'),
        )
    first, second = siblings.cards()
    first.start_timer()
    collection.sched.answerCard(first, 3)
    assert collection.get_card(second.id).queue == -2
    print('Anki 25.09 hid the second new sibling after the first was graded Good.')
