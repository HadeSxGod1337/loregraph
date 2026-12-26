import type { EntityField, FieldType, FieldValue, TemplateFieldDef } from "../../api/types";
import { savedFieldFor } from "../sheet/applyTemplate";
import { FieldRow } from "./FieldRow";
import { FieldTypePicker } from "./FieldTypePicker";

const DEFAULT_VALUES: Record<FieldType, FieldValue> = {
  text: "",
  rich_text: { type: "doc", content: [{ type: "paragraph" }] },
  number: 0,
  boolean: false,
  tag: [],
  attachment: { attachment_id: "", url: "" },
};

interface FieldEditorProps {
  fields: EntityField[];
  savedFields?: EntityField[];
  fieldDefs?: TemplateFieldDef[];
  entityId: string | undefined;
  onChange: (fields: EntityField[]) => void;
}

export function FieldEditor({ fields, savedFields, fieldDefs, entityId, onChange }: FieldEditorProps) {
  const defsByKey = new Map(fieldDefs?.map((def) => [def.key, def]));

  function addField(fieldType: FieldType) {
    onChange([
      ...fields,
      { key: "", field_type: fieldType, value: DEFAULT_VALUES[fieldType], show_on_card: false },
    ]);
  }

  function updateField(index: number, next: EntityField) {
    const original = savedFieldFor(fields[index], savedFields);
    if (original && next.key === original.key) {
      // Undoing a rename restores this row's latest saved permission.
      next = { ...next, visible_to_players: original.visible_to_players ?? false };
    }
    onChange(fields.map((f, i) => (i === index ? next : f)));
  }

  function removeField(index: number) {
    onChange(fields.filter((_, i) => i !== index));
  }

  return (
    <div className="field-editor">
      {fields.map((field, i) => (
        <FieldRow
          // A field key is editable and may repeat. Keep the controlled
          // inputs mounted while typing, and key the rich-text editor itself.
          key={i}
          field={field}
          templateLabel={defsByKey.get(field.key)?.label}
          entityId={entityId}
          onChange={(next) => updateField(i, next)}
          onRemove={() => removeField(i)}
        />
      ))}
      <FieldTypePicker onAdd={addField} />
    </div>
  );
}
