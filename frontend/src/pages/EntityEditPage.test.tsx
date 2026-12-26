import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { entitiesApi } from "../api/entities";
import type { Entity, EntityField } from "../api/types";
import { EntityEditPage } from "./EntityEditPage";

vi.mock("../api/entities", () => ({
  entitiesApi: { get: vi.fn(), update: vi.fn(), setPlayerView: vi.fn() },
}));
vi.mock("../api/players", () => ({ playersApi: { notesForEntity: async () => [] } }));
vi.mock("../api/templates", () => ({
  templatesApi: {
    list: async () => [{
      id: "sheet", name: "Лист", field_defs: [], layout: { regions: [] },
    }],
  },
}));
vi.mock("../components/entity/IconPicker", () => ({ IconPicker: () => null }));
vi.mock("../components/entity/AttachmentUploader", () => ({ AttachmentUploader: () => null }));
vi.mock("../components/entity/RichTextField", () => ({ RichTextField: () => null }));
vi.mock("../components/edges/EdgeForm", () => ({ EdgeForm: () => null }));
vi.mock("../components/edges/EdgeList", () => ({ EdgeList: () => null }));

const role: EntityField = {
  key: "role", label: "Звание", field_type: "text", value: "Паж", show_on_card: true,
};

beforeEach(() => {
  vi.clearAllMocks();
});

function openEditor(fields: EntityField[], client = new QueryClient()) {
  let saved: Entity = {
    id: "e", project_id: "p", type: "npc", title: "Мира", fields,
    template_id: null, icon: null, player_text: null, revealed_to_players: true,
    pos_x: null, pos_y: null, created_at: "", updated_at: "",
  };
  vi.mocked(entitiesApi.get).mockImplementation(async () => saved);
  vi.mocked(entitiesApi.setPlayerView).mockImplementation(async (_, __, view) => {
    saved = {
      ...saved,
      revealed_to_players: view.revealed_to_players,
      fields: saved.fields.map((field) => ({
        ...field, visible_to_players: view.visible_field_keys.includes(field.key),
      })),
    };
    return saved;
  });
  vi.mocked(entitiesApi.update).mockImplementation(async (_, __, data) => {
    saved = { ...saved, ...data };
    return saved;
  });
  const router = createMemoryRouter(
    [{ path: "/projects/:projectId/entities/:id", element: <EntityEditPage /> }],
    { initialEntries: ["/projects/p/entities/e"] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return () => saved.fields;
}

it("keeps keyboard focus while entering a key shared by two rows", async () => {
  openEditor([role, { ...role, key: "" }]);
  await screen.findByDisplayValue("role");
  const input = screen.getAllByLabelText("Ключ поля")[1];
  input.focus();
  for (const value of ["r", "ro", "rol", "role"]) {
    fireEvent.change(input, { target: { value } });
    expect(input).toHaveFocus();
  }
  expect(screen.getAllByDisplayValue("role")).toHaveLength(2);
});

it.each([true, false])("restores the original key without losing an access change (revoke: %s)", async (revoke) => {
  const getFields = openEditor([{ ...role, visible_to_players: true }]);
  const key = await screen.findByDisplayValue("role");
  fireEvent.change(key, { target: { value: "roles" } });
  fireEvent.change(screen.getByLabelText("Подпись поля"), { target: { value: "Чин" } });
  if (revoke) {
    fireEvent.click(screen.getByText("Доступ игрокам", { selector: "summary" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Звание" }));
    fireEvent.click(screen.getByRole("button", { name: "Сохранить доступ" }));
    await waitFor(() => expect(entitiesApi.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Сохранить" })).toBeEnabled());
  }
  fireEvent.change(key, { target: { value: "role" } });
  fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(getFields()).toEqual([
    { ...role, label: "Чин", visible_to_players: !revoke },
  ]));
});

it("remembers a renamed row across a temporary template selection", async () => {
  const getFields = openEditor([{ ...role, visible_to_players: true }]);
  fireEvent.change(await screen.findByDisplayValue("role"), { target: { value: "roles" } });
  const template = (await screen.findByRole("option", { name: "Лист" })).closest("select")!;
  fireEvent.change(template, { target: { value: "sheet" } });
  expect(screen.queryByLabelText("Ключ поля")).not.toBeInTheDocument();
  fireEvent.change(screen.getByDisplayValue("Звание"), { target: { value: "Чин" } });
  fireEvent.change(template, { target: { value: "" } });
  fireEvent.change(screen.getByDisplayValue("roles"), { target: { value: "role" } });
  fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(getFields()).toEqual([
    { ...role, label: "Чин", visible_to_players: true },
  ]));
});

it.each([0, 1])("keeps the surviving mixed permission after deleting duplicate %s and refreshing", async (remove) => {
  const client = new QueryClient();
  const fields = [
    { ...role, visible_to_players: true },
    { ...role, value: "Лорд", visible_to_players: false },
  ];
  const getFields = openEditor(fields, client);
  await screen.findByDisplayValue("Паж");
  fireEvent.click(screen.getAllByTitle("Удалить это поле")[remove]);
  fireEvent.click(screen.getByText("Доступ игрокам", { selector: "summary" }));
  client.setQueryData<Entity>(["entities", "detail", "p", "e"], (current) =>
    current && { ...current, revealed_to_players: false },
  );
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Раскрыта игрокам" }))
    .not.toBeChecked());
  fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(getFields()).toEqual([fields[1 - remove]]));
});

it("keeps a refreshed duplicate hidden when saving a pending caption", async () => {
  const client = new QueryClient();
  const first = { ...role, visible_to_players: true };
  const second = { ...first, value: "Лорд" };
  const getFields = openEditor([first, second], client);
  await screen.findByDisplayValue("Паж");
  fireEvent.change(screen.getAllByLabelText("Подпись поля")[0], { target: { value: "Чин" } });
  fireEvent.click(screen.getByText("Доступ игрокам", { selector: "summary" }));

  // Another editor revoked only the second occurrence without changing its value.
  client.setQueryData<Entity>(["entities", "detail", "p", "e"], (current) =>
    current && { ...current, fields: [first, { ...second, visible_to_players: false }] },
  );
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Звание ×2" }))
    .toHaveAttribute("aria-checked", "mixed"));
  fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(getFields()).toEqual([
    { ...first, label: "Чин" },
    { ...second, visible_to_players: false },
  ]));
});

it("keeps a field draft across an access save and sends the new visibility on PUT", async () => {
  const getFields = openEditor([role]);
  fireEvent.change(await screen.findByDisplayValue("Паж"), { target: { value: "Рыцарь" } });
  fireEvent.click(screen.getByText("Доступ игрокам", { selector: "summary" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Звание" }));
  const saveAccess = screen.getByRole("button", { name: "Сохранить доступ" });
  fireEvent.click(saveAccess);
  await waitFor(() => expect(entitiesApi.get).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(saveAccess).toBeDisabled());

  const save = screen.getByRole("button", { name: "Сохранить" });
  await waitFor(() => expect(save).toBeEnabled());
  expect(screen.getByDisplayValue("Рыцарь")).toBeInTheDocument();
  fireEvent.click(save);
  await waitFor(() => expect(getFields()).toEqual([
    { ...role, value: "Рыцарь", visible_to_players: true },
  ]));
  await waitFor(() => expect(save).toBeDisabled());

  // Reverse the order: save the caption before applying a pending revocation.
  fireEvent.click(screen.getByRole("checkbox", { name: "Звание" }));
  fireEvent.change(screen.getByLabelText("Подпись поля"), { target: { value: "Чин" } });
  fireEvent.click(save);
  expect(await screen.findByRole("checkbox", { name: "Чин" })).not.toBeChecked();
  await waitFor(() => expect(saveAccess).toBeEnabled());
  fireEvent.click(saveAccess);
  await waitFor(() => expect(getFields()).toEqual([
    { ...role, label: "Чин", value: "Рыцарь", visible_to_players: false },
  ]));
});

it.each([true, false])("keeps the surviving duplicate's grant (save access first: %s)", async (accessFirst) => {
  const getFields = openEditor([role, { ...role, value: "Лорд" }]);
  await screen.findByDisplayValue("Паж");
  fireEvent.click(screen.getAllByTitle("Удалить это поле")[1]);
  fireEvent.click(screen.getByText("Доступ игрокам", { selector: "summary" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Звание ×2" }));
  const main = screen.getByRole("button", { name: "Сохранить" });
  const access = screen.getByRole("button", { name: "Сохранить доступ" });
  fireEvent.click(accessFirst ? access : main);
  await waitFor(() => expect(entitiesApi.get).toHaveBeenCalledTimes(2));
  const next = accessFirst ? main : access;
  await waitFor(() => expect(next).toBeEnabled());
  fireEvent.click(next);
  await waitFor(() => expect(entitiesApi.get).toHaveBeenCalledTimes(3));
  expect(getFields()).toEqual([{ ...role, visible_to_players: true }]);
});

it.each([true, false])("drops a grant for a replaced row (same contents: %s)", async (same) => {
  const other = same ? role : { ...role, label: "Тайна", value: "Секрет" };
  openEditor([role, { ...other, key: "secret" }]);
  await screen.findByDisplayValue("secret");
  fireEvent.click(screen.getByText("Доступ игрокам", { selector: "summary" }));
  fireEvent.click(screen.getByRole("checkbox", { name: same ? "Звание role" : "Звание" }));
  fireEvent.click(screen.getAllByTitle("Удалить это поле")[0]);
  fireEvent.change(screen.getByDisplayValue("secret"), { target: { value: "role" } });
  fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(entitiesApi.get).toHaveBeenCalledTimes(2));
  const name = same ? "Звание" : "Тайна";
  expect(await screen.findByRole("checkbox", { name })).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Сохранить доступ" })).toBeDisabled();
});

it.each([true, false])("never grants an old permission to a reused key (remove first: %s)", async (remove) => {
  const secret = { ...role, key: "secret", value: "Секрет", label: "Тайна", visible_to_players: false };
  const getFields = openEditor([secret, { ...role, visible_to_players: true }]);
  await screen.findByDisplayValue("Паж");
  if (remove) fireEvent.click(screen.getAllByTitle("Удалить это поле")[1]);
  fireEvent.change(screen.getByDisplayValue("secret"), { target: { value: "role" } });
  fireEvent.click(screen.getByText("Доступ игрокам", { selector: "summary" }));
  fireEvent.click(screen.getByRole("checkbox", { name: remove ? "Раскрыта игрокам" : "Звание" }));
  fireEvent.click(screen.getByRole("button", { name: "Сохранить доступ" }));
  await waitFor(() => expect(entitiesApi.get).toHaveBeenCalledTimes(2));
  const save = screen.getByRole("button", { name: "Сохранить" });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(entitiesApi.update).toHaveBeenCalledOnce());
  expect(getFields().some((field) => field.visible_to_players)).toBe(false);
});
