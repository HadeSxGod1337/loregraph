import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { EntityField } from "../../api/types";
import { FieldRow } from "./FieldRow";

it("edits and clears the caption without changing the key, value or visibility", () => {
  const field: EntityField = {
    key: "hp",
    label: "Здоровье",
    field_type: "number",
    value: 10,
    show_on_card: true,
    visible_to_players: true,
  };
  const onChange = vi.fn();
  const props = { entityId: undefined, onChange, onRemove: vi.fn() };
  const { rerender } = render(<FieldRow {...props} field={field} />);
  const label = screen.getByLabelText("Подпись поля");
  expect(label).toHaveValue("Здоровье");
  fireEvent.change(label, { target: { value: "Хиты героя" } });
  expect(onChange).toHaveBeenLastCalledWith({ ...field, label: "Хиты героя" });
  fireEvent.change(label, { target: { value: "" } });
  expect(onChange).toHaveBeenLastCalledWith({ ...field, label: null });

  rerender(<FieldRow {...props} field={{ ...field, label: null }} />);
  expect(screen.getByPlaceholderText("Хиты")).toHaveValue("");
  rerender(<FieldRow {...props} field={{ ...field, label: null }} templateLabel="Жизнь" />);
  expect(screen.getByPlaceholderText("Жизнь")).toHaveValue("");
  const key = screen.getByLabelText("Ключ поля");
  expect(key).toHaveValue("hp");
  fireEvent.change(key, { target: { value: "private_hp" } });
  expect(onChange).toHaveBeenLastCalledWith({
    ...field, key: "private_hp", label: null, visible_to_players: undefined,
  });
});
