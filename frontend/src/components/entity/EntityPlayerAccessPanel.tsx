import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { Entity, ProseMirrorDoc, TemplateFieldDef } from "../../api/types";
import { fieldLabelFor } from "../../lib/fieldLabels";
import { useEntityPlayerNotes, useSetEntityPlayerView } from "../../hooks/useEntity";
import { Checkbox } from "../ui/Checkbox";
import { Icon } from "../ui/Icon";
import { RichTextField } from "./RichTextField";
import { RichTextView } from "./RichTextView";

const EMPTY_DOC: ProseMirrorDoc = { type: "doc", content: [{ type: "paragraph" }] };

function isBlankDoc(doc: ProseMirrorDoc | null): boolean {
  return doc === null || JSON.stringify(doc) === JSON.stringify(EMPTY_DOC);
}

function groupFields(fields: Entity["fields"]) {
  const groups = new Map<string, Entity["fields"]>();
  for (const field of fields) {
    if (!field.key.trim()) continue;
    const group = groups.get(field.key);
    if (group) group.push(field);
    else groups.set(field.key, [field]);
  }
  return groups;
}

// Saving a key grants access to every occurrence, including legacy duplicates.
function savedVisibility(group: Entity["fields"]): boolean | null {
  if (group.every((f) => f.visible_to_players)) return true;
  return group.some((f) => f.visible_to_players) ? null : false;
}

function sameContent(left: Entity["fields"] | undefined, right: Entity["fields"]) {
  return left?.length === right.length && left.every((field, i) =>
    field.field_type === right[i].field_type &&
    (field.label ?? null) === (right[i].label ?? null) &&
    JSON.stringify(field.value) === JSON.stringify(right[i].value),
  );
}

/** DM controls for limited player access, in one place used by both the entity
 * editor and the graph detail panel. Works with or without a sheet template —
 * the field whitelist is its own list of keys, so the sheet renderer and the
 * template designer are never touched. */
export function EntityPlayerAccessPanel({
  projectId,
  entity,
  fieldDefs,
  onDirtyChange,
  savingEntity,
  submittedFields,
  onSavingChange,
}: {
  projectId: string;
  entity: Entity;
  /** field_defs шаблона — тот же источник подписей, что использует
   * SheetRenderer наверху листа. Необязателен: сущность без шаблона
   * падает на словарь из lib/fieldLabels.ts. */
  fieldDefs?: TemplateFieldDef[];
  /** This panel saves through its own button, on its own schedule — a host
   * page that wants to warn before navigating away with pending edits here
   * (see EntityEditPage's leave-guards) reads that state through this. */
  onDirtyChange?: (dirty: boolean) => void;
  savingEntity?: boolean;
  submittedFields?: Entity["fields"];
  onSavingChange?: (saving: boolean) => void;
}) {
  const { t } = useTranslation();
  const setPlayerView = useSetEntityPlayerView(projectId, entity.id);
  const notes = useEntityPlayerNotes(projectId, entity.id);
  const defsByKey = useMemo(() => {
    const map = new Map<string, TemplateFieldDef>();
    for (const def of fieldDefs ?? []) map.set(def.key, def);
    return map;
  }, [fieldDefs]);

  const [revealed, setRevealed] = useState(entity.revealed_to_players);
  const [playerText, setPlayerText] = useState<ProseMirrorDoc>(
    entity.player_text ?? EMPTY_DOC,
  );
  const groups = useMemo(() => groupFields(entity.fields), [entity.fields]);
  const [selection, setSelection] = useState(
    () => new Map([...groups].map(([key, group]) => [key, savedVisibility(group)])),
  );

  // The entity and its player view save independently. Carry edits across
  // field changes, but follow server updates to untouched permissions.
  const [previous, setPrevious] = useState(entity);
  if (previous !== entity) {
    setPrevious(entity);
    const switched = previous.id !== entity.id || previous.project_id !== entity.project_id;
    if (switched || previous.revealed_to_players !== entity.revealed_to_players) {
      setRevealed(entity.revealed_to_players);
    }
    if (switched || JSON.stringify(previous.player_text) !== JSON.stringify(entity.player_text)) {
      setPlayerText(entity.player_text ?? EMPTY_DOC);
    }
    const before = groupFields(switched ? [] : previous.fields);
    const submitted = submittedFields && groupFields(submittedFields);
    const next = new Map<string, boolean | null>();
    for (const [key, group] of groups) {
      const old = before.get(key);
      // A grant can follow our own edit, but must never transfer to a
      // replacement row or an unfamiliar field from another editor.
      const choice = selection.get(key);
      const sent = submitted?.get(key);
      const replaced = sent?.some((field) => field.visible_to_players === undefined);
      const keepEdit = old && savedVisibility(old) !== choice && (
        choice === false ||
        (!replaced && old.length >= group.length &&
          (sameContent(old, group) || sameContent(sent, group)))
      );
      next.set(key, keepEdit && choice !== undefined ? choice : savedVisibility(group));
    }
    setSelection(next);
  }

  const isDirty =
    revealed !== entity.revealed_to_players ||
    JSON.stringify(playerText) !== JSON.stringify(entity.player_text ?? EMPTY_DOC) ||
    [...groups].some(([key, group]) => selection.get(key) !== savedVisibility(group));

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    onSavingChange?.(setPlayerView.isPending);
  }, [onSavingChange, setPlayerView.isPending]);

  function toggleKey(key: string) {
    setSelection((prev) => new Map(prev).set(key, !prev.get(key)));
  }

  function selectAll(visible: boolean) {
    setSelection(new Map([...groups.keys()].map((key) => [key, visible])));
  }

  function handleSave() {
    setPlayerView.mutate({
      revealed_to_players: revealed,
      player_text: isBlankDoc(playerText) ? null : playerText,
      visible_field_keys: [...groups.keys()].filter((key) => selection.get(key)),
    });
  }

  const fieldsWithLabels = useMemo(() => {
    const counts = new Map<string, number>();
    const rows = [...groups].map(([key, group]) => {
      const labels = [...new Set(group.map((f) => fieldLabelFor(f, defsByKey)))];
      const label = labels.join(" / ") + (group.length > 1 ? ` ×${group.length}` : "");
      const captions = new Set([...labels, label]);
      for (const text of captions) counts.set(text, (counts.get(text) ?? 0) + 1);
      return { key, label, captions };
    });
    return rows.map(({ key, label, captions }) => ({
      key,
      label,
      hint: [...captions].some((text) => counts.get(text)! > 1) ? key : undefined,
    }));
  }, [groups, defsByKey]);

  return (
    <details className="player-access-panel">
      <summary>
        <Icon name={revealed ? "eye" : "eye-off"} size={14} />
        {t("playerAccess.title")}
        {revealed && <span className="player-access-badge">{t("playerAccess.on")}</span>}
      </summary>

      {/* The shared Checkbox, not a bare <input>: both hosts of this panel
          blanket-style their form controls (`.panel-section input` in the
          graph drawer, `.entity-edit-page label` in the editor), which
          stretched the box across the row and shoved the label to the far
          side. Checkbox hides the native input and draws its own box. */}
      <div className="player-access-toggle">
        <Checkbox
          label={t("playerAccess.revealed")}
          checked={revealed}
          onChange={(e) => setRevealed(e.target.checked)}
        />
      </div>

      <div className="player-access-section">
        <span className="player-access-label">{t("playerAccess.playerText")}</span>
        <RichTextField
          value={playerText}
          onChange={setPlayerText}
          entityId={entity.id}
        />
      </div>

      {groups.size > 0 && (
        <div className="player-access-section">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              marginBottom: 4,
            }}
          >
            <span className="player-access-label">
              {t("playerAccess.visibleFields")}
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                className="button-ghost button-sm"
                onClick={() => selectAll(true)}
                disabled={savingEntity || [...selection.values()].every((value) => value === true)}
              >
                {t("playerAccess.selectAll")}
              </button>
              <button
                type="button"
                className="button-ghost button-sm"
                onClick={() => selectAll(false)}
                disabled={savingEntity || [...selection.values()].every((value) => value === false)}
              >
                {t("playerAccess.clearAll")}
              </button>
            </div>
          </div>
          <ul className="player-access-fields">
            {fieldsWithLabels.map(({ key, label, hint }) => (
              <li key={key}>
                <Checkbox
                  label={label}
                  hint={selection.get(key) === null ? t("playerAccess.partial", { key }) : hint}
                  aria-label={hint ? `${label} ${hint}` : label}
                  aria-checked={selection.get(key) === null ? "mixed" : undefined}
                  checked={selection.get(key) === true}
                  disabled={savingEntity}
                  onChange={() => toggleKey(key)}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="player-access-section">
        <span className="player-access-label">
          {t("playerAccess.playerNotes")}
        </span>
        {notes.data && notes.data.length > 0 ? (
          <ul className="player-access-notes">
            {notes.data.map((note) => (
              <li key={note.id}>
                <span className="note-meta">
                  {note.author_name}
                  <span
                    className={
                      "note-visibility " + (note.is_public ? "is-public" : "is-private")
                    }
                  >
                    {note.is_public
                      ? t("playerAccess.public")
                      : t("playerAccess.private")}
                  </span>
                </span>
                <RichTextView value={note.body} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="player-access-empty">{t("playerAccess.noNotes")}</p>
        )}
      </div>

      <div className="player-access-foot">
        <button
          type="button"
          className="button-primary button-sm"
          onClick={handleSave}
          disabled={!isDirty || savingEntity || setPlayerView.isPending}
        >
          {t("playerAccess.save")}
        </button>
        {isDirty && <span className="dirty-hint">{t("entityEdit.unsavedChanges")}</span>}
      </div>
    </details>
  );
}
