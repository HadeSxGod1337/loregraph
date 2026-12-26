import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Entity, EntityField, ProseMirrorDoc } from "../../api/types";
import { EntityPlayerAccessPanel } from "./EntityPlayerAccessPanel";

const mutate = vi.fn();
let isPending = false;
vi.mock("../../hooks/useEntity", () => ({
  useSetEntityPlayerView: () => ({ mutate, isPending }),
  useEntityPlayerNotes: () => ({ data: [] }),
}));

const draft: ProseMirrorDoc = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "Черновик" }] }],
};
vi.mock("./RichTextField", () => ({
  RichTextField: ({ onChange }: { onChange: (doc: ProseMirrorDoc) => void }) => (
    <button onClick={() => onChange(draft)}>Edit</button>
  ),
}));
vi.mock("./RichTextView", () => ({ RichTextView: () => null }));

function field(key: string, label: string, visible = false): EntityField {
  return {
    key, label, field_type: "text", value: "", show_on_card: false,
    visible_to_players: visible,
  };
}

const entity: Entity = {
  id: "npc", project_id: "p", type: "npc", title: "NPC",
  fields: [field("first", "Имя"), field("second", "Имя"), field("bio", "История")],
  template_id: null, icon: null, pos_x: null, pos_y: null,
  revealed_to_players: false, player_text: null, created_at: "", updated_at: "",
};

const checkbox = (name: string) => screen.getByRole("checkbox", { name });
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  isPending = false;
  mutate.mockClear();
});

describe("EntityPlayerAccessPanel", () => {
  it("distinguishes identical labels by key and restores only the saved key on reopen", () => {
    const { unmount } = render(<EntityPlayerAccessPanel projectId="p" entity={entity} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    expect(checkbox("История")).not.toBeChecked();
    fireEvent.click(checkbox("Имя second"));
    expect(checkbox("Имя first")).not.toBeChecked();
    fireEvent.click(button("Сохранить доступ"));
    expect(mutate).toHaveBeenCalledWith({
      revealed_to_players: false, player_text: null, visible_field_keys: ["second"],
    });

    unmount();
    const fields = entity.fields.map((f) => ({ ...f, visible_to_players: f.key === "second" }));
    render(<EntityPlayerAccessPanel projectId="p" entity={{ ...entity, fields }} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    expect(checkbox("Имя first")).not.toBeChecked();
    expect(checkbox("Имя second")).toBeChecked();
    expect(button("Сохранить доступ")).toBeDisabled();
  });

  it("uses one permission per nonblank key for dirty state, select all and clear all", () => {
    const fields = [
      field("a", "Первое", true), field("a", "Второе", true),
      field("", "Пусто", true), field("  ", "Пробел", true),
    ];
    render(<EntityPlayerAccessPanel projectId="p" entity={{ ...entity, fields }} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(checkbox("Первое / Второе ×2")).toBeChecked();
    expect(button("Сохранить доступ")).toBeDisabled();
    expect(button("Выделить все")).toBeDisabled();
    fireEvent.click(button("Снять все"));
    expect(button("Снять все")).toBeDisabled();
    fireEvent.click(button("Выделить все"));
    expect(button("Сохранить доступ")).toBeDisabled();
    fireEvent.click(checkbox("Раскрыта игрокам"));
    fireEvent.click(button("Сохранить доступ"));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ visible_field_keys: ["a"] }));
  });

  it("distinguishes a group caption from an identical field label", () => {
    const fields = [field("a", "Имя"), field("a", "Имя"), field("b", "Имя ×2")];
    render(<EntityPlayerAccessPanel projectId="p" entity={{ ...entity, fields }} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    fireEvent.click(checkbox("Имя ×2 b"));
    expect(checkbox("Имя ×2 a")).not.toBeChecked();
    fireEvent.click(button("Сохранить доступ"));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ visible_field_keys: ["b"] }));
  });

  it("can revoke access to partially visible duplicates without changing other settings", () => {
    const fields = [field("a", "Имя", true), field("a", "Имя")];
    render(<EntityPlayerAccessPanel projectId="p" entity={{ ...entity, fields }} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    expect(checkbox("Имя ×2")).toHaveAttribute("aria-checked", "mixed");
    expect(button("Снять все")).toBeEnabled();
    fireEvent.click(button("Снять все"));
    expect(button("Сохранить доступ")).toBeEnabled();
    fireEvent.click(button("Сохранить доступ"));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ visible_field_keys: [] }));
  });

  it("keeps edits on field and template updates, drops removed keys and follows saved access", () => {
    const onDirtyChange = vi.fn();
    const props = { projectId: "p", onDirtyChange };
    const { rerender } = render(<EntityPlayerAccessPanel {...props} entity={entity} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    fireEvent.click(checkbox("Раскрыта игрокам"));
    fireEvent.click(button("Edit"));
    fireEvent.click(button("Выделить все"));
    const fields = [{ ...field("bio", "Биография"), value: "text" }, field("new", "")];
    const updated = { ...entity, fields };
    rerender(<EntityPlayerAccessPanel {...props} entity={updated} submittedFields={fields} />);
    expect(checkbox("Биография")).toBeChecked();
    expect(checkbox("New")).not.toBeChecked();
    const fieldDefs = [{ ...fields[1], label: "Биография" }];
    rerender(<EntityPlayerAccessPanel {...props} entity={updated} fieldDefs={fieldDefs} />);
    expect(checkbox("Биография bio")).toBeChecked();
    expect(checkbox("Биография new")).not.toBeChecked();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(button("Сохранить доступ"));
    expect(mutate).toHaveBeenCalledWith({
      revealed_to_players: true, player_text: draft, visible_field_keys: ["bio"],
    });

    const saved = {
      ...updated,
      revealed_to_players: true,
      player_text: draft,
      fields: [field("bio", "Биография", true), fields[1]],
    };
    rerender(<EntityPlayerAccessPanel {...props} entity={saved} />);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    rerender(<EntityPlayerAccessPanel {...props} entity={updated} />);
    expect(checkbox("Биография")).not.toBeChecked();
    expect(checkbox("Раскрыта игрокам")).not.toBeChecked();
    expect(button("Сохранить доступ")).toBeDisabled();

    fireEvent.click(button("Выделить все"));
    rerender(<EntityPlayerAccessPanel {...props} entity={{ ...updated, id: "other" }} />);
    expect(checkbox("Биография")).not.toBeChecked();
    expect(button("Сохранить доступ")).toBeDisabled();
  });

  it("does not extend an unsaved grant to a new duplicate of the same key", () => {
    const { rerender } = render(<EntityPlayerAccessPanel projectId="p" entity={entity} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    fireEvent.click(checkbox("История"));
    const fields = [...entity.fields, field("bio", "Секрет")];
    rerender(<EntityPlayerAccessPanel projectId="p" entity={{ ...entity, fields }} />);
    expect(checkbox("История / Секрет ×2")).not.toBeChecked();
    expect(button("Сохранить доступ")).toBeDisabled();
  });

  it("keeps a grant across an unrelated refresh while a caption save is pending", () => {
    const { rerender } = render(<EntityPlayerAccessPanel projectId="p" entity={entity} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    fireEvent.click(checkbox("История"));
    const submitted = [field("bio", "Биография")];
    const refresh = { ...entity, updated_at: "later" };
    rerender(
      <EntityPlayerAccessPanel projectId="p" entity={refresh} submittedFields={submitted} savingEntity />,
    );
    expect(checkbox("История")).toBeChecked();
    expect(checkbox("История")).toBeDisabled();
    rerender(
      <EntityPlayerAccessPanel projectId="p" entity={{ ...entity, fields: submitted }} submittedFields={submitted} />,
    );
    expect(checkbox("Биография")).toBeChecked();
    expect(button("Сохранить доступ")).toBeEnabled();
  });

  it("does not grant access to an external replacement under the same key", () => {
    const { rerender } = render(<EntityPlayerAccessPanel projectId="p" entity={entity} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    fireEvent.click(checkbox("История"));
    const updated = { ...entity, fields: [field("bio", "Секрет")] };
    rerender(<EntityPlayerAccessPanel projectId="p" entity={updated} />);
    expect(checkbox("Секрет")).not.toBeChecked();
    expect(button("Сохранить доступ")).toBeDisabled();
  });

  it("drops a pending grant if a replacement reused the key", () => {
    const { rerender } = render(<EntityPlayerAccessPanel projectId="p" entity={entity} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    fireEvent.click(checkbox("История"));
    const updated = { ...entity, fields: [field("bio", "Секрет")] };
    const submitted = [{ ...updated.fields[0], visible_to_players: undefined }];
    rerender(<EntityPlayerAccessPanel projectId="p" entity={updated} submittedFields={submitted} />);
    expect(checkbox("Секрет")).not.toBeChecked();
    expect(button("Сохранить доступ")).toBeDisabled();
  });

  it("keeps a pending revocation when a hidden duplicate is added", () => {
    const fields = [field("a", "Первое", true)];
    const { rerender } = render(<EntityPlayerAccessPanel projectId="p" entity={{ ...entity, fields }} />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    fireEvent.click(checkbox("Первое"));
    const updated = { ...entity, fields: [...fields, field("a", "Второе")] };
    rerender(<EntityPlayerAccessPanel projectId="p" entity={updated} />);
    expect(button("Сохранить доступ")).toBeEnabled();
    fireEvent.click(button("Сохранить доступ"));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ visible_field_keys: [] }));
  });

  it("prevents concurrent saves and reports pending access changes to the editor", () => {
    const props = { projectId: "p", entity, onSavingChange: vi.fn() };
    const { rerender } = render(<EntityPlayerAccessPanel {...props} savingEntity />);
    fireEvent.click(screen.getByText("Доступ игрокам"));
    fireEvent.click(checkbox("Раскрыта игрокам"));
    expect(button("Сохранить доступ")).toBeDisabled();
    rerender(<EntityPlayerAccessPanel {...props} />);
    expect(button("Сохранить доступ")).toBeEnabled();
    isPending = true;
    rerender(<EntityPlayerAccessPanel {...props} />);
    expect(props.onSavingChange).toHaveBeenLastCalledWith(true);
    expect(button("Сохранить доступ")).toBeDisabled();
    isPending = false;
    rerender(<EntityPlayerAccessPanel {...props} />);
    expect(props.onSavingChange).toHaveBeenLastCalledWith(false);
  });
});
