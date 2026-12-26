import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { Entity, SheetBlock, SheetLayout, TemplateFieldDef } from "../../api/types";
import { SheetRenderer } from "./SheetRenderer";

const entity: Entity = {
  id: "npc",
  project_id: "world",
  type: "npc",
  title: "Ada",
  template_id: "sheet",
  icon: null,
  pos_x: null,
  pos_y: null,
  revealed_to_players: true,
  player_text: null,
  created_at: "",
  updated_at: "",
  fields: [
    { key: "hp", label: "Жизнь", field_type: "number", value: 9, show_on_card: false },
    { key: "level", label: "Ранг", field_type: "number", value: 2, show_on_card: false },
    { key: "my_tags", label: "Метки", field_type: "text", value: "a", show_on_card: false },
  ],
};

function block(field_key: string, label?: string): SheetBlock {
  return { widget: "plain", field_key, label, colspan: 1, config: {} };
}

const layout: SheetLayout = {
  regions: [{
    name: "",
    kind: "band",
    containers: [],
    blocks: [
      block("hp"),
      block("level"),
      block("ac", ""),
      block("speed", "Темп"),
      block("max_hp"),
      { ...block("hp"), widget: "heading" },
    ],
  }],
};
const fieldDefs: TemplateFieldDef[] = [
  { key: "hp", label: " ", field_type: "number", show_on_card: false },
  { key: "level", label: "Ступень", field_type: "number", show_on_card: false },
  { key: "ac", label: "Защита", field_type: "number", show_on_card: false },
  { key: "speed", label: "Скорость", field_type: "number", show_on_card: false },
  { key: "max_hp", field_type: "number", show_on_card: false },
];

it("resolves sheet and extra captions while keeping explicit block labels, including empty ones", () => {
  render(<SheetRenderer entity={entity} layout={layout} fieldDefs={fieldDefs} mode="compact" />);
  expect(screen.getByText("Жизнь")).toBeInTheDocument();
  expect(screen.getByText("Ступень")).toBeInTheDocument();
  expect(screen.getByText("Метки")).toBeInTheDocument();
  expect(screen.getByText("Темп")).toBeInTheDocument();
  expect(screen.getByText("Макс. хиты")).toBeInTheDocument();
  expect(screen.queryByText("Защита")).not.toBeInTheDocument();
});

it("uses the same captions for editable fields", () => {
  render(
    <SheetRenderer
      entity={entity}
      layout={layout}
      fieldDefs={fieldDefs}
      mode="fill"
      onFieldChange={vi.fn()}
    />,
  );
  expect(screen.getByLabelText("Жизнь")).toHaveValue(9);
  expect(screen.getByLabelText("Метки")).toHaveValue("a");
});

it("keeps labels and edits separate for additional skills with a shared key", () => {
  const first = {
    key: "prof_a_b", label: "A b", field_type: "boolean" as const, value: true, show_on_card: false,
  };
  const last = { ...first, label: "A_b", value: false };
  const fields = [entity.fields[0], first, last];
  const change = vi.fn();
  render(
    <SheetRenderer
      entity={{ ...entity, fields }}
      layout={layout}
      fieldDefs={fieldDefs}
      mode="fill"
      onFieldChange={vi.fn()}
      onExtraFieldsChange={change}
    />,
  );
  expect(screen.getByLabelText("A b")).toBeChecked();
  const second = screen.getByLabelText("A_b");
  expect(second).not.toBeChecked();
  fireEvent.click(screen.getByLabelText("A b"));
  expect(change).toHaveBeenCalledWith([fields[0], { ...first, value: false }, last]);
  fireEvent.change(screen.getByDisplayValue("A_b"), { target: { value: "Ловкость" } });
  expect(change).toHaveBeenLastCalledWith([fields[0], first, { ...last, label: "Ловкость" }]);
});
