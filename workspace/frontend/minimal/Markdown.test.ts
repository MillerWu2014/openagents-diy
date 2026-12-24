import { createElement, type ReactElement, type MouseEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  href: "spec.md",
  anchor: null as unknown,
  menu: vi.fn(),
}));
vi.mock("react-markdown", () => ({
  default: ({
    components,
  }: {
    components: { a: (props: unknown) => ReactElement };
  }) => {
    const anchor = components.a({ href: state.href, children: "Document" });
    state.anchor = anchor;
    return anchor;
  },
  defaultUrlTransform: (url: string) => url,
}));
vi.mock("./FileMenu", () => ({ useFileMenu: () => state.menu }));
import { Markdown, MarkdownLinkContext } from "./Markdown";
it("prevents document clicks from navigating the app and forwards the original path", () => {
  const open = vi.fn();
  const html = renderToStaticMarkup(
    createElement(
      MarkdownLinkContext.Provider,
      { value: open },
      createElement(Markdown, { content: "[Document](spec.md)" }),
    ),
  );
  expect(html).toContain('class="file-link"');
  expect(html).not.toContain('target="_blank"');
  const anchor = state.anchor as ReactElement<{
    onClick: (event: MouseEvent) => void;
  }>;
  const preventDefault = vi.fn();
  anchor.props.onClick({ preventDefault } as unknown as MouseEvent);
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledWith("spec.md");
});
it("keeps ordinary external URLs out of the current window", () => {
  state.href = "https://example.com/docs";
  const open = vi.fn();
  const html = renderToStaticMarkup(
    createElement(
      MarkdownLinkContext.Provider,
      { value: open },
      createElement(Markdown, { content: "link" }),
    ),
  );
  expect(html).not.toContain('class="file-link"');
  expect(html).toContain('target="_blank"');
  expect(html).toContain('rel="noopener noreferrer"');
  const preventDefault = vi.fn();
  (
    state.anchor as ReactElement<{ onClick: (event: MouseEvent) => void }>
  ).props.onClick({ preventDefault } as unknown as MouseEvent);
  expect(open).not.toHaveBeenCalled();
  expect(preventDefault).not.toHaveBeenCalled();
});

it("replaces the native file-link context menu with file actions", () => {
  state.href = "sandbox:/mnt/data/spec.md";
  state.menu.mockClear();
  renderToStaticMarkup(createElement(Markdown, { content: "link" }));
  const anchor = state.anchor as ReactElement<{
    onContextMenu: (event: MouseEvent) => void;
  }>;
  const event = { preventDefault: vi.fn() } as unknown as MouseEvent;
  anchor.props.onContextMenu(event);
  expect(state.menu).toHaveBeenCalledWith(event, { href: state.href });
});
it("leaves ordinary web-link menus alone", () => {
  state.href = "https://example.com";
  state.menu.mockClear();
  renderToStaticMarkup(createElement(Markdown, { content: "link" }));
  (
    state.anchor as ReactElement<{ onContextMenu: (event: MouseEvent) => void }>
  ).props.onContextMenu({} as MouseEvent);
  expect(state.menu).not.toHaveBeenCalled();
});
