from pathlib import Path

import pytest

from loregraph.connectors.longstoryshort.parser import parse_character
from loregraph.schemas.entity import (
    EntityCreate,
    EntityFieldIn,
    EntityPatch,
    EntityPlayerViewUpdate,
    FieldType,
)
from loregraph.schemas.project import ProjectCreate
from loregraph.services.player_view import PlayerViewService
from loregraph.storage.sqlite.db import create_engine_for, init_db, make_session_factory
from loregraph.storage.sqlite.edge_store import SqliteEdgeStore
from loregraph.storage.sqlite.entity_store import SqliteEntityStore
from loregraph.storage.sqlite.models import EntityRow
from loregraph.storage.sqlite.player_note_store import SqlitePlayerNoteStore
from loregraph.storage.sqlite.project_store import SqliteProjectStore


@pytest.mark.asyncio
async def test_imported_skill_labels_survive_patch_and_reopen(tmp_path: Path) -> None:
    name, fields = parse_character(
        {
            "name": "Mira",
            "skills": {"stealth": {"isProf": 0}, "Stealth": {"isProf": 0}},
        },
        None,
    )
    engine = create_engine_for(tmp_path / "skills.sqlite3")
    factory = make_session_factory(engine)
    try:
        await init_db(engine)
        async with factory() as session:
            project = await SqliteProjectStore(session).create(ProjectCreate(name="P"))
            entities = SqliteEntityStore(session)
            hero = await entities.create(
                EntityCreate(type="npc", title=name, fields=fields), project.id
            )
            edit = EntityFieldIn(
                key="prof_stealth", field_type=FieldType.BOOLEAN, value=True
            )
            patched = await entities.patch(hero.id, EntityPatch(set_fields=[edit]))
            assert {f.key: (f.label, f.value) for f in patched.fields} == {
                "prof_stealth": ("Stealth", True),
                "prof_Stealth": ("Stealth", False),
            }

            # Choose the visible skill while both still have the same label.
            await entities.set_player_view(
                hero.id,
                EntityPlayerViewUpdate(
                    revealed_to_players=True, visible_field_keys=[edit.key]
                ),
            )
            renamed = edit.model_copy(update={"label": "Скрытность"})
            await entities.patch(hero.id, EntityPatch(set_fields=[renamed]))

        # Drop pooled connections so the next session reopens the SQLite file.
        await engine.dispose()
        async with factory() as session:
            entities = SqliteEntityStore(session)
            master = await entities.get(hero.id)
            assert {
                f.key: (f.label, f.value, f.visible_to_players) for f in master.fields
            } == {
                "prof_stealth": ("Скрытность", True, True),
                "prof_Stealth": ("Stealth", False, False),
            }
            service = PlayerViewService(
                entities, SqliteEdgeStore(session), SqlitePlayerNoteStore(session)
            )
            player = await service.get_revealed(project.id, hero.id)
            assert [(f.key, f.label, f.value) for f in player.fields] == [
                ("prof_stealth", "Скрытность", True)
            ]
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_old_field_json_needs_no_label_or_visibility(tmp_path: Path) -> None:
    engine = create_engine_for(tmp_path / "legacy.sqlite3")
    factory = make_session_factory(engine)
    try:
        await init_db(engine)
        async with factory() as session:
            project = await SqliteProjectStore(session).create(ProjectCreate(name="P"))
            hero = await SqliteEntityStore(session).create(
                EntityCreate(type="npc", title="Mira"), project.id
            )
            row = await session.get(EntityRow, hero.id)
            assert row is not None
            row.fields = [{"key": "hp", "field_type": "number", "value": 8}]
            await session.commit()

        async with factory() as session:
            store = SqliteEntityStore(session)
            old = (await store.get(hero.id)).fields[0]
            assert old.label is None
            assert not old.visible_to_players
            edit = EntityFieldIn(key="hp", field_type=FieldType.NUMBER, value=9)
            saved = await store.patch(hero.id, EntityPatch(set_fields=[edit]))
            assert saved.fields[0] == old.model_copy(update={"value": 9})
    finally:
        await engine.dispose()
