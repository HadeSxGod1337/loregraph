import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { API_URL } from "../../api/client";
import type { Edge, EntityField, EntityTemplate, ProseMirrorDoc } from "../../api/types";
import { useEntities } from "../../hooks/useEntities";
import {
  useDeleteEntity,
  useEntity,
  useSetEntityPlayerView,
  useUpdateEntity,
} from "../../hooks/useEntity";
import { useCreateEdge, useDeleteEdge, useEdgesForEntity } from "../../hooks/useEdgesForEntity";
import { useTemplateById } from "../../hooks/useTemplates";
import { fieldLabelFor } from "../../lib/fieldLabels";
import {
  applyFieldValue,
  editableFields,
  fieldsForSave,
  syncTemplateFields,
} from "../sheet/applyTemplate";
import { ExternalSheetEmbed } from "../sheet/ExternalSheetEmbed";
import { LSS_EMBED } from "../sheet/externalSheet";
import { SheetModal } from "../sheet/SheetModal";
import { SheetRenderer } from "../sheet/SheetRenderer";
import { TemplateSelect } from "../sheet/TemplateSelect";
import { EdgeEditPopover } from "../graph/EdgeEditPopover";
import { EdgeList } from "../edges/EdgeList";
import { EntityPlayerAccessPanel } from "../entity/EntityPlayerAccessPanel";
import { FieldEditor } from "../entity/FieldEditor";
import { IconPicker } from "../entity/IconPicker";
import { RichTextView } from "../entity/RichTextView";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Icon } from "../ui/Icon";
import { Tooltip } from "../ui/Tooltip";

const SUGGESTED_EDGE_TYPES = ["contains", "ally_of", "family_of", "enemy_of"];

interface EntityDetailPanelProps {
  projectId: string;
  entityId: string | null;
  /** Currently active/root entity — lets the panel disable "Set as root"
   * when this entity already is it. */
  rootId: string;
  onClose: () => void;
  onNavigate: (entityId: string) => void;
  onDeleted?: (entityId: string) => void;
  /** Makes this entity the graph's root/active entity (Focused mode:
   * re-centers the BFS neighborhood; All mode: just moves the camera). */
  onSetRoot: (entityId: string) => void;
  /** Centers the camera on this entity without changing root — for looking
   * at something while browsing without abandoning the current context. */
  onFocusCamera: (entityId: string) => void;
}

export function EntityDetailPanel({
  projectId,
  entityId,
  rootId,
  onClose,
  onNavigate,
  onDeleted,
  onSetRoot,
  onFocusCamera,
}: EntityDetailPanelProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: entity } = useEntity(projectId, entityId ?? undefined);
  const { data: edges } = useEdgesForEntity(projectId, entityId ?? undefined);
  const { data: entities } = useEntities(projectId);
  const updateEntity = useUpdateEntity(projectId, entityId ?? "");
  const setPlayerView = useSetEntityPlayerView(projectId, entityId ?? "");
  const deleteEntity = useDeleteEntity(projectId);
  const deleteEdge = useDeleteEdge(projectId);
  const createEdge = useCreateEdge(projectId);

  const [showSheet, setShowSheet] = useState(false);

  const [mode, setMode] = useState<"view" | "edit">("view");
  const [title, setTitle] = useState("");
  const [type, setType] = useState("");
  const [fields, setFields] = useState<EntityField[]>([]);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [templateAddedKeys, setTemplateAddedKeys] = useState<string[]>([]);
  const [editingEdge, setEditingEdge] = useState<Edge | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [expandedReasons, setExpandedReasons] = useState<Set<string>>(new Set());
  const [addingEdge, setAddingEdge] = useState(false);
  const [newTargetId, setNewTargetId] = useState("");
  const [newEdgeType, setNewEdgeType] = useState("");
  const [newEdgeLabel, setNewEdgeLabel] = useState("");

  // Bound template (opt-in via entity.template_id) — drives the sheet view.
  const template = useTemplateById(projectId, templateId);

  useEffect(() => {
    if (entity) {
      setTitle(entity.title);
      setType(entity.type);
      setFields(editableFields(entity.fields));
      setTemplateId(entity.template_id);
      setTemplateAddedKeys([]);
    }
  }, [entity]);

  function handleSelectTemplate(next: EntityTemplate | null) {
    const sync = syncTemplateFields(fields, templateAddedKeys, next);
    setFields(sync.fields);
    setTemplateAddedKeys(sync.addedKeys);
    setTemplateId(next?.id ?? null);
  }

  const otherEntities = useMemo(
    () => (entities ?? []).filter((e) => e.id !== entityId),
    [entities, entityId],
  );

  if (!entityId || !entity) return null;

  const titleFor = (id: string) => entities?.find((e) => e.id === id)?.title ?? id;

  function handleSave() {
    updateEntity.mutate(
      { type, title, fields: fieldsForSave(fields), template_id: templateId },
      { onSuccess: () => setMode("view") },
    );
  }

  function quickToggleReveal() {
    if (!entity) return;
    // One-click reveal/hide from the board — the most frequent action at the
    // table. A shared key must not expose a hidden duplicate.
    const hidden = new Set(entity.fields.filter((f) => !f.visible_to_players).map((f) => f.key));
    setPlayerView.mutate({
      revealed_to_players: !entity.revealed_to_players,
      player_text: entity.player_text,
      visible_field_keys: entity.fields
        .filter((f) => f.key.trim() && !hidden.has(f.key))
        .map((f) => f.key),
    });
  }

  function toggleReason(edgeId: string) {
    setExpandedReasons((prev) => {
      const next = new Set(prev);
      if (next.has(edgeId)) next.delete(edgeId);
      else next.add(edgeId);
      return next;
    });
  }

  function handleAddEdge() {
    if (!newTargetId || !newEdgeType || !entityId) return;
    createEdge.mutate(
      {
        source_entity_id: entityId,
        target_entity_id: newTargetId,
        type: newEdgeType,
        label: newEdgeLabel || null,
      },
      {
        onSuccess: () => {
          setAddingEdge(false);
          setNewTargetId("");
          setNewEdgeType("");
          setNewEdgeLabel("");
        },
      },
    );
  }

  function renderFieldPreview(field: EntityField): string {
    switch (field.field_type) {
      case "tag":
        return (field.value as string[]).join(", ") || t("entityDetail.emptyValue");
      case "attachment":
        return t("entityDetail.attachmentPreview");
      case "rich_text":
        return "";
      case "boolean":
        return field.value ? "✓" : "—";
      default:
        return String(field.value);
    }
  }

  // Names the action, not the current state — the state is what the eye icon
  // and its accent styling say, plus aria-pressed for screen readers.
  const revealLabel = entity.revealed_to_players
    ? t("playerAccess.hideFromPlayers")
    : t("playerAccess.revealToPlayers");

  return (
      <div className="panel open">
        <div className="panel-head">
          <button className="panel-close" onClick={onClose}>
            <Icon name="x" size={15} />
          </button>
          <span className="entity-type-badge">{entity.type}</span>
          <h2>{entity.title}</h2>
          {/* Icon-only, with the label in a hover/focus tooltip: three
              written-out labels never fit one line in a ~350px drawer, in any
              language, and letting them wrap left the row ragged. */}
          <div className="panel-head-nav">
            <Tooltip label={t("entityDetail.setAsRoot")} placement="top-start">
              <button
                type="button"
                className="icon-button"
                onClick={() => onSetRoot(entityId)}
                disabled={entityId === rootId}
                aria-label={t("entityDetail.setAsRoot")}
              >
                <Icon name="target" size={15} />
              </button>
            </Tooltip>
            <Tooltip label={t("entityDetail.focusCamera")} placement="top-start">
              <button
                type="button"
                className="icon-button"
                onClick={() => onFocusCamera(entityId)}
                aria-label={t("entityDetail.focusCamera")}
              >
                <Icon name="expand" size={15} />
              </button>
            </Tooltip>
            <Tooltip label={revealLabel} placement="top-start">
              <button
                type="button"
                className={
                  "icon-button" + (entity.revealed_to_players ? " revealed" : "")
                }
                onClick={quickToggleReveal}
                disabled={setPlayerView.isPending || updateEntity.isPending}
                aria-label={revealLabel}
                aria-pressed={entity.revealed_to_players}
              >
                <Icon name={entity.revealed_to_players ? "eye" : "eye-off"} size={15} />
              </button>
            </Tooltip>
          </div>
        </div>

        <div className="panel-body" inert={updateEntity.isPending}>
          {entity.icon && (
            <div className="panel-section">
              <img className="portrait" src={API_URL + entity.icon.url} alt="" />
            </div>
          )}

          {mode === "view" ? (
            <>
              {template ? (
                <div className="panel-section">
                  <div className="rel-section-head">
                    <h3>{t("sheet.sheetTitle")}</h3>
                    <button
                      type="button"
                      className="button-sm"
                      onClick={() => setShowSheet(true)}
                      title={t("sheet.openSheet")}
                    >
                      <Icon name="expand" size={13} />
                      {t("sheet.openSheet")}
                    </button>
                  </div>
                  <SheetRenderer
                    entity={entity}
                    layout={template.layout}
                    fieldDefs={template.field_defs}
                    mode="compact"
                  />
                </div>
              ) : (
                <div className="panel-section">
                  <h3>{t("entityDetail.fields")}</h3>
                  {fields.length === 0 && (
                    <p className="field-line">{t("entityDetail.noFields")}</p>
                  )}
                  {fields.map((f, i) => (
                    <div className="field-line" key={`${f.key}:${i}`}>
                      <span className="k">{fieldLabelFor(f)}</span>
                      {f.field_type === "rich_text" ? (
                        <div className="v v-rich-text">
                          <RichTextView value={f.value as ProseMirrorDoc} />
                        </div>
                      ) : (
                        <span className="v">{renderFieldPreview(f)}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <ExternalSheetEmbed
                fields={fields}
                embed={template?.external_embed ?? LSS_EMBED}
              />

              <div className="panel-section">
                <div className="rel-section-head">
                  <h3>{t("entityDetail.relationships")}</h3>
                  <button
                    type="button"
                    className="icon-button icon-button-accent"
                    onClick={() => setAddingEdge(true)}
                    title={t("entityDetail.addRelationship")}
                  >
                    <Icon name="plus" size={14} />
                  </button>
                </div>

                {addingEdge && (
                  <div className="rel-add-form">
                    <select value={newTargetId} onChange={(e) => setNewTargetId(e.target.value)}>
                      <option value="">{t("entityDetail.selectEntity")}</option>
                      {otherEntities.map((e) => (
                        <option key={e.id} value={e.id}>{e.title}</option>
                      ))}
                    </select>
                    <input
                      list="rel-add-type-suggestions"
                      placeholder={t("edges.edgeTypePlaceholder")}
                      value={newEdgeType}
                      onChange={(e) => setNewEdgeType(e.target.value)}
                    />
                    <datalist id="rel-add-type-suggestions">
                      {SUGGESTED_EDGE_TYPES.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                    <textarea
                      placeholder={t("edges.reasonPlaceholder")}
                      value={newEdgeLabel}
                      onChange={(e) => setNewEdgeLabel(e.target.value)}
                      rows={2}
                    />
                    <div className="rel-add-actions">
                      <button
                        type="button"
                        className="button-primary button-sm"
                        onClick={handleAddEdge}
                        disabled={!newTargetId || !newEdgeType || createEdge.isPending}
                      >
                        {t("common.create")}
                      </button>
                      <button
                        type="button"
                        className="button-ghost button-sm"
                        onClick={() => {
                          setAddingEdge(false);
                          setNewTargetId("");
                          setNewEdgeType("");
                          setNewEdgeLabel("");
                        }}
                      >
                        {t("common.cancel")}
                      </button>
                    </div>
                  </div>
                )}

                {edges?.length === 0 && !addingEdge && (
                  <p className="field-line">{t("entityDetail.noRelationships")}</p>
                )}
                {edges?.map((edge) => {
                  const isOutgoing = edge.source_entity_id === entityId;
                  const otherId = isOutgoing ? edge.target_entity_id : edge.source_entity_id;
                  const isExpanded = expandedReasons.has(edge.id);
                  return (
                    <div
                      key={edge.id}
                      className="rel-row"
                    >
                      <span className="rel-main">
                        <span className="rel-arrow">{isOutgoing ? "→" : "←"}</span>
                        <span className="rel-type">{edge.type}</span>
                        <span
                          className="rel-title"
                          onClick={() => onNavigate(otherId)}
                          style={{ cursor: "pointer" }}
                        >
                          {titleFor(otherId)}
                        </span>
                      </span>
                      <span className="rel-actions">
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => setEditingEdge(edge)}
                          title={t("common.edit")}
                        >
                          <Icon name="settings" size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-button icon-button-danger"
                          onClick={() => deleteEdge.mutate(edge.id)}
                          title={t("common.remove")}
                        >
                          <Icon name="trash" size={13} />
                        </button>
                      </span>
                      {edge.label && (
                        <span
                          className={`rel-reason${isExpanded ? " rel-reason-expanded" : ""}`}
                          onClick={() => toggleReason(edge.id)}
                          title={isExpanded ? undefined : edge.label}
                        >
                          {edge.label}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {editingEdge && (
                <div className="popover-backdrop" onClick={() => setEditingEdge(null)}>
                  <div onClick={(e) => e.stopPropagation()}>
                    <EdgeEditPopover
                      projectId={projectId}
                      edge={editingEdge}
                      onDone={() => setEditingEdge(null)}
                    />
                  </div>
                </div>
              )}

              <div className="panel-section">
                <EntityPlayerAccessPanel
                  projectId={projectId}
                  entity={entity}
                  fieldDefs={template?.field_defs}
                />
              </div>
            </>
          ) : (
            <>
              <div className="panel-section">
                <h3>{t("entityDetail.icon")}</h3>
                <IconPicker projectId={projectId} entityId={entityId} icon={entity.icon} />
              </div>
              <div className="panel-section">
                <h3>{t("entityDetail.titleAndType")}</h3>
                <input value={title} onChange={(e) => setTitle(e.target.value)} />
                <input value={type} onChange={(e) => setType(e.target.value)} />
              </div>
              <div className="panel-section">
                <TemplateSelect
                  projectId={projectId}
                  value={templateId}
                  onSelect={handleSelectTemplate}
                />
              </div>
              {template ? (
                <div className="panel-section entity-sheet-wrap">
                  <SheetRenderer
                    entity={{ ...entity, type, title, fields, template_id: templateId }}
                    layout={template.layout}
                    fieldDefs={template.field_defs}
                    mode="fill"
                    onExtraFieldsChange={setFields}
                    onFieldChange={(key, value, fieldType) =>
                      setFields((prev) => applyFieldValue(prev, key, value, fieldType))
                    }
                  />
                </div>
              ) : (
                <div className="panel-section">
                  <h3>{t("entityDetail.fields")}</h3>
                  <FieldEditor
                    fields={fields}
                    savedFields={entity.fields}
                    entityId={entityId}
                    onChange={setFields}
                  />
                </div>
              )}
              <div className="panel-section">
                <EdgeList projectId={projectId} entityId={entityId} />
              </div>
            </>
          )}
        </div>

        <div className="panel-actions">
          {mode === "view" ? (
            <button type="button" onClick={() => setMode("edit")}>
              {t("common.edit")}
            </button>
          ) : (
            <button
              type="button"
              className="button-primary"
              onClick={handleSave}
              disabled={!title || updateEntity.isPending || setPlayerView.isPending}
            >
              {t("common.save")}
            </button>
          )}
          <button
            type="button"
            className="button-sm button-ghost"
            onClick={() => navigate(`/projects/${projectId}/entities/${entityId}`)}
          >
            <Icon name="external-link" size={13} />
            {t("entityDetail.openFullEditor")}
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="icon-button icon-button-danger"
            onClick={() => setConfirmingDelete(true)}
            title={t("common.delete")}
          >
            <Icon name="trash" size={15} />
          </button>
        </div>

        {confirmingDelete && (
          <ConfirmDialog
            title={t("entityDetail.deleteConfirmTitle")}
            body={t("entityDetail.deleteConfirmBody", { title: entity.title })}
            confirmLabel={t("common.delete")}
            busy={deleteEntity.isPending}
            onConfirm={() => {
              deleteEntity.mutate(entityId, {
                onSuccess: () => {
                  onDeleted?.(entityId);
                  onClose();
                },
              });
            }}
            onCancel={() => setConfirmingDelete(false)}
          />
        )}

        {showSheet && template && (
          <SheetModal
            entity={entity}
            template={template}
            onClose={() => setShowSheet(false)}
          />
        )}
      </div>
  );
}
