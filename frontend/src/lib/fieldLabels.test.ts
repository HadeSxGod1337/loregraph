import { describe, expect, it } from "vitest";

import type { TemplateFieldDef } from "../api/types";
import { fieldLabelFor } from "./fieldLabels";

describe("fieldLabelFor", () => {
  it("prefers the template, then the field, then built-in and readable keys", () => {
    const field = { key: "hp", label: " Здоровье " };
    const def: TemplateFieldDef = {
      key: "hp",
      label: " Жизнь ",
      field_type: "number",
      show_on_card: false,
    };
    expect(fieldLabelFor(field, new Map([["hp", def]]))).toBe("Жизнь");
    expect(fieldLabelFor(field, new Map([["hp", { ...def, label: " " }]]))).toBe("Здоровье");
    expect(fieldLabelFor({ key: "hp", label: " " })).toBe("Хиты");
    expect(fieldLabelFor({ key: "my_custom-key" })).toBe("My custom key");
  });

  it("keeps attacks distinct from weapons outside the character sheet", () => {
    expect(fieldLabelFor({ key: "attacks" })).toBe("Атаки и заклинания");
    expect(fieldLabelFor({ key: "weapons" })).toBe("Оружие");
  });

  it("does not treat inherited properties as labels", () => {
    expect(fieldLabelFor({ key: "constructor" })).toBe("Constructor");
    expect(fieldLabelFor({ key: "__proto__" })).toBe("Proto");
  });
});
