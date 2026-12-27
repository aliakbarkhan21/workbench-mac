---
name: WorkBench
description: Color blocks, one per category
colors:
  sheet: "#ffffff"
  print: "#111111"
  rule: "#d6d6d6"
  quiet: "#565656"
  sheet-dark: "#171717"
  print-dark: "#f2f2f2"
  rule-dark: "#3a3a3a"
  quiet-dark: "#ababab"
  developer: "#1f49e0"
  on-developer: "#ffffff"
  developer-dark: "#13246b"
  on-developer-dark: "#b9c6ff"
  text: "#ffa24a"
  on-text: "#111111"
  text-dark: "#5a2c05"
  on-text-dark: "#ffc089"
  design: "#ff8dbb"
  on-design: "#111111"
  design-dark: "#5c1636"
  on-design-dark: "#ffb3d1"
  utilities: "#9fd9ff"
  on-utilities: "#111111"
  utilities-dark: "#123d57"
  on-utilities-dark: "#aee0ff"
  security: "#ffd42e"
  on-security: "#111111"
  security-dark: "#4a3b00"
  on-security-dark: "#ffe06a"
  images: "#22b573"
  on-images: "#111111"
  images-dark: "#0b432b"
  on-images-dark: "#7fe3b3"
  pdf: "#d42a1c"
  on-pdf: "#ffffff"
  pdf-dark: "#5c110b"
  on-pdf-dark: "#ffb4ab"
  data: "#7be0d0"
  on-data: "#111111"
  data-dark: "#0e443e"
  on-data-dark: "#9cebde"
  files: "#d9cbb4"
  on-files: "#111111"
  files-dark: "#40372a"
  on-files-dark: "#e6d8c0"
  media: "#0b5a4a"
  on-media: "#ffffff"
  media-dark: "#0a3a31"
  on-media-dark: "#8fd9c5"
  business: "#c6e84a"
  on-business: "#111111"
  business-dark: "#38430c"
  on-business-dark: "#dcf27d"
  convert: "#7a3b1d"
  on-convert: "#ffffff"
  convert-dark: "#45230f"
  on-convert-dark: "#f3bd9d"
  ink: "#111111"
  on-ink: "#ffffff"
  ink-dark: "#2b2b2b"
  on-ink-dark: "#ffffff"
typography:
  block: { fontFamily: "Archivo Variable", fontSize: "60px to 114px", fontWeight: 800, fontStretch: "75%", lineHeight: 0.92, letterSpacing: "-0.02em" }
  title: { fontFamily: "Archivo Variable", fontSize: "64px to 104px", fontWeight: 800, fontStretch: "75%", lineHeight: 0.88, letterSpacing: "-0.02em" }
  section: { fontFamily: "Archivo Variable", fontSize: "26px", fontWeight: 800, fontStretch: "75%" }
  tool: { fontFamily: "Archivo Variable", fontSize: "18px", fontWeight: 550, lineHeight: "24px" }
  ui: { fontFamily: "Archivo Variable", fontSize: "15px", fontWeight: 400, lineHeight: "22px" }
  data: { fontFamily: "IBM Plex Mono", fontSize: "15px", fontWeight: 400, lineHeight: "24px" }
rounded: { control: "3px", surface: "0" }
spacing: { gutter: "28px", gutter-narrow: "18px" }
---

# WorkBench design

## Overview

Every category owns one flat color. Home is a wall of those colors, and opening a tool fills the page with the same one, so people always know where they are.

## Colors

All colors live as variables at the top of `frontend/src/bench.css`. Never write a color anywhere else, except the black or white label on a user's own color.

- `data-tone="<category>"` sets `--tone` and `--on-tone`. Light mode is flat and bright. Dark mode is a deep shade with bright type of the same hue.
- `.tinted` turns the shared variables into those two colors. `.sheet` turns them back to neutral for the work area and dialogs.
- Text on a tone always uses `--on-tone` at full strength, never a grey. Each pair must reach 4.5:1.
- A new category needs a light and a dark pair. Without one it falls back to grey.
- No gradients, glows or shadows. Only dialogs have a shadow.

## Typography

Archivo carries everything except code and data. Headings use its condensed width at weight 800. IBM Plex Mono shows input, output and filenames. Both fonts are bundled.

Heading sizes scale to the width of their container and the longest word (`--letters`), so a name never overflows its block.

## Layout

- **Home:** blocks fill the window without gaps. `bands()` in `pages/Home.tsx` sorts categories by tool count and gives bigger ones more width. Categories with up to three tools also show descriptions. At 760px and below, blocks stack.
- **Pinned strip:** a thin row above the blocks, shown only when something is pinned. Recents never appear on Home. They have their own page in the bar.
- **Black block:** always last. It takes files and reports what a search or a dropped file matched. Blocks that cannot help turn grey and keep their place, so nothing jumps. In a narrow window they are hidden and the black block moves to the top.
- **Category, Pinned and Recents:** one row per tool with its description, formats and pin. A block heading opens its category.
- **Tool page:** title and options sit on the color. The work happens beside them on a neutral sheet that reaches the window edges. Below 1000px the order is title, work, options.
- **Bar:** WorkBench or "All blocks" on the left. Search, Pinned, Recents, Jobs and Settings on the right, shown as icons with names for screen readers at 1080px and below.

## Components

- Primary buttons, hovered rows and selected segments share `--press` and `--on-press`.
- `Chip` is a small square of a category's color with its icon. Use it wherever tools from several categories share a list, so color is never the only cue.
- Pins appear on hover and keyboard focus, stay visible once set, and always show on touchscreens.
- Transparent pictures in previews sit on `--clear` and `--clear-alt`, cut to the picture's shape. The grey checkerboard is the same in both themes, so dark ink and light artwork always show. Exports never include it.
- The expand button opens a result in a dialog that fills the window, with the same backing, Close and a link to the original.
- `Table` shows file reports and ZIP contents. It scrolls inside the sheet, keeps its header visible and adds checkboxes when rows can be picked. Blocked rows stay listed with the reason.
- `Pages` is the PDF organizer: a grid of page tiles with their original numbers. Selected tiles use `--press`. Everything that dragging does also works from the buttons above the grid.
- `Form` lists the fields of a PDF form in reading order, with the page each one is on.
- Keyboard focus is a 3px outline. The search field underlines instead.
- Blocks fade to grey in 180ms. Transitions stop when the user asks for reduced motion.

## App icon

A cartoon workbench with a hammer, pencil and wrench jumping off it, on flat Developer blue. The icon has thick black outlines. The favicon drops them and the wrench so it stays readable at 16px. Keep both on the same blue. These image files are the one place colors are written outside `bench.css`.

## Tool behavior

Job results keep Download and Save to folder together. Changing an option marks the preview out of date and offers the tool’s verb followed by “again”. Send to appears below the preview only for compatible destinations other than the current tool.

Browser tools show results as the user types. Text tools place input beside output when the work area is at least 720px wide and stack them below that. Calculators and generators have no input panel, so their options drive the output. Only generators show a primary button. Diff marks additions with the category color and removals with a neutral fill and strikethrough, always with + and − signs. Palettes fill the sheet with full-width bands that copy on click.
