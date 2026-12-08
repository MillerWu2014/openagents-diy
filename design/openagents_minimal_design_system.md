---
name: "OpenAgents Minimal"
description: "A monochrome, chat-first minimalist design system for the OpenAgents local desktop AI agent workspace."
---

## Overview

OpenAgents Minimal strips away dual-shell navigation chrome and redundant onboarding cards to put the **project workspace and multi-agent conversation** front and center. Designed for developers and power users running local CLI agents (`Claude Code`, `Codex`, `OpenCode`) alongside cloud models on macOS and desktop, the interface feels quiet, tactile, and razor-sharp—like a precision instrument rather than a crowded web portal.

The aesthetic is **Monochrome Minimalism**: pure white and warm-neutral paper surfaces, crisp 1px hairline boundaries, generous negative space, and restrained semantic color reserved strictly for live agent status and actionable feedback.

## Colors

The palette is anchored in a deep neutral charcoal (`#18181B`) paired with clean white and warm off-white tonal surfaces. Color is never decorative; emerald green and amber appear only to communicate live daemon/agent connectivity and task states.

- **Primary (`#000000` / `#C8C5CA`):** Used exclusively for primary actions (Send, New Project, Active Toggles) and high-emphasis ink.
- **Surface Hierarchy:** `surface-container-low` (`#F7F3F2`) defines the quiet left sidebar and secondary panes; `surface-container-lowest` (`#FFFFFF`) elevates the central chat canvas and modal sheets.
- **Semantic Status:** `success` (`#16A34A`) indicates an online `Agent Connector` or running CLI agent; `warning` (`#D97706`) indicates pending setup or paused state.

```yaml
colors:
  success: "#16A34A"
  on-success: "#272727"
  success-container: "#DCFCE7"
  on-success-container: "#14532D"
  warning: "#D97706"
  on-warning: "#2A2A2A"
  warning-container: "#FEF3C7"
  on-warning-container: "#78350F"
  light:
    primary: "#000000"
    on-primary: "#FFFFFF"
    primary-container: "#1B1B1E"
    on-primary-container: "#858387"
    secondary: "#5F5E5F"
    on-secondary: "#FFFFFF"
    secondary-container: "#E5E1E3"
    on-secondary-container: "#656465"
    tertiary: "#000000"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#1D1B16"
    on-tertiary-container: "#88837C"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FDF8F8"
    on-background: "#1C1B1C"
    surface: "#FDF8F8"
    surface-dim: "#DDD9D9"
    surface-bright: "#FDF8F8"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F7F3F2"
    surface-container: "#F1EDED"
    surface-container-high: "#EBE7E7"
    surface-container-highest: "#E5E2E1"
    on-surface: "#1C1B1C"
    surface-variant: "#E4E1E7"
    on-surface-variant: "#47464B"
    outline: "#77767B"
    outline-variant: "#C8C5CB"
    inverse-surface: "#313030"
    inverse-on-surface: "#F4F0EF"
    inverse-primary: "#C8C5CA"
    shadow: "#000000"
    scrim: "#000000"
  dark:
    primary: "#C8C5CA"
    on-primary: "#303033"
    primary-container: "#18181B"
    on-primary-container: "#828184"
    secondary: "#C9C6C7"
    on-secondary: "#313031"
    secondary-container: "#474648"
    on-secondary-container: "#B7B4B6"
    tertiary: "#CBC6BD"
    on-tertiary: "#33302A"
    tertiary-container: "#1A1813"
    on-tertiary-container: "#85817A"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#141313"
    on-background: "#E5E2E1"
    surface: "#141313"
    surface-dim: "#141313"
    surface-bright: "#3A3939"
    surface-container-lowest: "#0E0E0E"
    surface-container-low: "#1C1B1C"
    surface-container: "#201F20"
    surface-container-high: "#2B2A2A"
    surface-container-highest: "#353435"
    on-surface: "#E5E2E1"
    surface-variant: "#47464B"
    on-surface-variant: "#C8C5CB"
    outline: "#919095"
    outline-variant: "#47464B"
    inverse-surface: "#E5E2E1"
    inverse-on-surface: "#313030"
    inverse-primary: "#5F5E61"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

A disciplined three-role type system balances technical precision with effortless reading in long agent conversations. **Alata** gives titles and modal headers geometric clarity; **Instrument Sans** handles all UI chrome, navigation, and conversation prose; **Spline Sans Mono** renders file paths, `@Agent` command tokens, LaTeX/code blocks, and LAN invite codes with `tabular-nums`.

```yaml
typography:
  display-md:
    fontFamily: "Alata"
    fontSize: 36px
    fontWeight: 400
    lineHeight: 42px
    letterSpacing: -0.5px
  display-md-mobile:
    fontFamily: "Alata"
    fontSize: 28px
    fontWeight: 400
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Alata"
    fontSize: 24px
    fontWeight: 400
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Alata"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  title-sm:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 11px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The application uses a **single unified desktop window shell** (`min-h-screen`, 1280px+ target) built on a strict 4px/8px spatial grid:
- **Left Navigation Rail (240px):** Houses the Project Switcher at top, primary Sessions list in the middle, compact tool links (`文件`, `定时任务`, `技能`), and a single bottom status pill for `此电脑 / 本机智能体` + `设置`.
- **Central Conversation Stage (`flex-1`, `max-w-3xl` centered stream):** Holds 80% of user attention with generous breathing room (`24px`–`32px` gutters) and a docked composer at the bottom.
- **Contextual Right Inspector (340px–380px, optional):** Slides open only when inspecting a file, artifact, or drawer.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Depth is achieved through **tonal surface stepping and 1px hairline borders** (`border-light-outline-variant/50`), never heavy drop shadows or glassmorphism blur.
- **Flat Workspace Panes:** The sidebar sits on `surface-container-low` while the main chat stage sits on `surface-container-lowest`, separated by a crisp 1px vertical divider.
- **Floating Surfaces:** Modals (`新建项目`), slide-over drawers (`智能体与设备`), and popovers use `surface-container-lowest` with a 1px border and a restrained ambient shadow over a subtle `scrim/25` backdrop.

## Shapes

Corner radii are tight, architectural, and consistent across every control. Outer containers step down cleanly to nested chips and buttons.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 10px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, mechanical, and restrained. Hover and active states respond immediately; drawers and modals enter with a fast decelerating curve.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 140ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Language:** Simplified Chinese (`zh-CN`), matching the local desktop app's primary locale, with technical identifiers (`Claude Code`, `Codex`, `@Agent`, `openagents://join/...`, local paths) preserved in English/monospace.
- **Tone:** Direct, quiet, and utilitarian. Never use marketing fluff or placeholder account copy (`local@localhost` is completely removed).
- **Action Labels:** Concise verb-noun phrases (`新建项目`, `连接智能体`, `生成邀请码`, `开启连接器`).
- **Empty States:** Zero multi-card onboarding walls—when a local CLI agent is installed, surface a single one-click toggle or direct `@Agent` prompt suggestion.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Toggle** → `@components/toggle.html` — `toggle-standard`, `toggle-label`, `toggle-description`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
