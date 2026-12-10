"""Export matching modern and legacy preset fixtures with Anki 25.09."""
from contextlib import closing
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
import sys

from anki.collection import Collection, DeckIdLimit
from anki.import_export_pb2 import ExportAnkiPackageOptions


if version('anki') != '25.9':
    raise RuntimeError('Use Anki 25.09 (the Python package is named anki==25.9).')

target = Path(sys.argv[1]).resolve()
with TemporaryDirectory() as temp, closing(Collection(str(Path(temp) / 'options.anki2'))) as col:
    parent = col.decks.add_normal_deck_with_name('元設定の検証').id
    child = col.decks.add_normal_deck_with_name('元設定の検証::直前演習').id

    for deck, name, delays, relearn, graduation, new, review in (
        (parent, '複数ステップ', [3.0, 30.0], [10.0], [4, 9, 0], 123, 0),
        (child, '一段階', [60.0], [60.0], [6, 8, 0], 456, 8000),
    ):
        config = col.decks.add_config(name)
        config['new'].update(delays=delays, ints=graduation, perDay=new)
        config['lapse']['delays'] = relearn
        config['rev']['perDay'] = review
        if deck == parent:
            config.update(timer=1, stopTimerOnAnswer=True, maxTaken=2, secondsToShowQuestion=2.5)
        else:
            config.update(secondsToShowQuestion=2.0, questionAction=1)
        col.decks.update_config(config)
        deck_record = col.decks.get(deck)
        col.decks.set_config_id_for_deck_dict(deck_record, config['id'])
        note = col.new_note(col.models.current())
        note['Front'], note['Back'] = name + 'の問題', '検証用の解答'
        col.add_note(note, deck)

    child_record = col._backend.get_deck(child)
    child_record.normal.new_limit = 17
    col._backend.update_deck(child_record)
    assert col._backend.get_deck(child).normal.new_limit == 17
    for style in ('modern', 'legacy'):
        col.export_anki_package(
            out_path=str(target / f'options-{style}.apkg'),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=style == 'legacy'),
            limit=DeckIdLimit(parent),
        )
