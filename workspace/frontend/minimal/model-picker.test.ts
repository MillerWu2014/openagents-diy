import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { I18nProvider } from "./i18n";
import { ModelPicker } from "./ConnectAgents";

function renderPicker(autoLoad: boolean, required: boolean) {
  const picker = createElement(ModelPicker, {
    field: { name: "CODEX_MODEL" },
    value: "saved-model",
    required,
    disabled: false,
    installed: true,
    autoLoad,
    load: async () => [],
    onChange: () => {},
  });
  return renderToStaticMarkup(
    createElement(I18nProvider, { children: picker }),
  );
}

it("renders the selected model in a real dropdown while the CLI catalog loads", () => {
  const html = renderPicker(true, false);
  expect(html).toContain("<select");
  expect(html).toMatch(/<option[^>]*selected=""[^>]*>saved-model/);
  expect(html).toContain('value="custom"');
  expect(html).not.toContain("<input");
  expect(html).toMatch(/<button[^>]*disabled/);
});

it("keeps model selection required and allows explicit loading for key-based access", () => {
  const html = renderPicker(false, true);
  expect(html).toMatch(/<select[^>]*required/);
  expect(html).not.toMatch(/<button[^>]*disabled/);
});
