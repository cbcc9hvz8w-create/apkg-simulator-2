"""Export a due review card and verify the original Anki relearning states."""
from contextlib import closing
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
import sys

from anki.collection import Collection, DeckIdLimit
from anki.import_export_pb2 import ExportAnkiPackageOptions
from anki.scheduler_pb2 import CardAnswer


assert version('anki') == '25.9'
target = Path(sys.argv[1])
target.mkdir(parents=True, exist_ok=True)
with TemporaryDirectory() as temporary, closing(Collection(str(Path(temporary) / 'relearning.anki2'))) as col:
    deck = col.decks.get_current_id()
    config = col.decks.config_dict_for_deck_id(deck)
    config['lapse']['delays'] = [2.0, 15.0]
    col.decks.update_config(config)
    note = col.new_note(col.models.current())
    note['Front'], note['Back'] = '再習得する復習カード', '検証用の解答'
    col.add_note(note, deck)
    card = note.cards()[0]
    card.type, card.queue, card.due = 2, 2, 0
    card.ivl, card.factor, card.reps = 10, 2500, 2
    col.update_card(card)

    for style in ('modern', 'legacy'):
        col.export_anki_package(
            out_path=str(target / f'relearning-{style}.apkg'),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=style == 'legacy'),
            limit=DeckIdLimit(deck),
        )

    def grade(rating):
        current = col.get_card(card.id)
        current.start_timer()
        states = col._backend.get_scheduling_states(card.id)
        col.sched.answer_card(col.sched.build_answer(card=current, states=states, rating=rating))

    initial = col._backend.get_scheduling_states(card.id)
    assert initial.again.normal.relearning.learning.scheduled_secs == 120
    grade(CardAnswer.AGAIN)
    entered = col._backend.get_scheduling_states(card.id)
    assert entered.again.normal.relearning.learning.scheduled_secs == 120
    assert entered.hard.normal.relearning.learning.scheduled_secs == 510
    assert entered.good.normal.relearning.learning.scheduled_secs == 900
    grade(CardAnswer.GOOD)
    advanced = col._backend.get_scheduling_states(card.id)
    assert advanced.again.normal.relearning.learning.scheduled_secs == 120
    assert advanced.hard.normal.relearning.learning.scheduled_secs == 900
    assert advanced.good.normal.HasField('review')
    print('Anki 25.09: the due review steps are 120, 510 and 900 seconds, and final Good returns to review.')
