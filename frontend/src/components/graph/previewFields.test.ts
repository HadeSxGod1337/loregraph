import { expect, it } from "vitest";

import type { Entity } from "../../api/types";
import { getPlayPreviewFields } from "../../play/playPreviewFields";
import { getPreviewFields } from "./previewFields";

it("keeps the original keys and resolves captions on DM and player cards", () => {
  const entity: Entity = {
    id: "npc",
    project_id: "world",
    type: "npc",
    title: "Ada",
    template_id: null,
    icon: null,
    pos_x: null,
    pos_y: null,
    revealed_to_players: true,
    player_text: null,
    created_at: "",
    updated_at: "",
    fields: [
      { key: "ac", field_type: "number", value: 8, show_on_card: false },
      { key: "hp", label: "Жизнь", field_type: "number", value: 9, show_on_card: true },
      { key: "level", field_type: "number", value: 2, show_on_card: true },
      { key: "my_tags", field_type: "tag", value: ["a", "b"], show_on_card: true },
      { key: "speed", field_type: "number", value: 30, show_on_card: true },
    ],
  };
  const expected = [
    { key: "hp", label: "Жизнь", value: "9" },
    { key: "level", label: "Уровень", value: "2" },
    { key: "my_tags", label: "My tags", value: "a, b" },
  ];
  expect(getPreviewFields(entity)).toEqual(expected);
  expect(getPlayPreviewFields(entity)).toEqual(expected);
});
