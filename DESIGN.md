---
name: Sostenuto
description: A warm, quiet score library and piano reading workspace.
colors:
  spruce: "#173F35"
  ivory: "#F7F3EA"
  paper: "#FFFDF8"
  maple: "#B07A4F"
  brass: "#C49A5A"
  ink: "#1E2421"
  muted: "#5E6761"
  line: "#D8D0C2"
  danger: "#9B3D36"
typography:
  display:
    fontFamily: "Source Sans 3, Avenir Next, Segoe UI, sans-serif"
    fontSize: "48px"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-1.8px"
  title:
    fontFamily: "Source Sans 3, Avenir Next, Segoe UI, sans-serif"
    fontSize: "28px"
    fontWeight: 700
  body:
    fontFamily: "Source Sans 3, Avenir Next, Segoe UI, sans-serif"
    fontSize: "16px"
    fontWeight: 400
  label:
    fontFamily: "Source Sans 3, Avenir Next, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 600
rounded:
  sm: "6px"
  md: "7px"
  lg: "12px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "32px"
components:
  button-primary:
    backgroundColor: "{colors.maple}"
    textColor: "#FFFFFF"
    rounded: "{rounded.md}"
    padding: "13px 20px"
  button-primary-hover:
    backgroundColor: "#966341"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "12px 14px"
---

# Design System: Sostenuto

## Overview
**Creative North Star: "The Piano Bench"**

Sostenuto is a warm sheet of music paper rather than a dashboard. Deep spruce ink, ivory grounds, maple actions, and brass markers echo the materials of a piano bench while keeping the score and the next action clear.

The reading workspace removes application chrome until it is needed. The library uses open space and musical staves as structure; it does not use a sidebar, decorative cards, or a generic document-manager treatment.

**Key Characteristics:**
- Warm paper and ink with restrained brass accents.
- Musical staves and a page marker provide the signature motif.
- Quiet typography, generous space, and direct actions.

## Colors
The palette is warm, low-glare, and legible on a desktop or at the piano.

### Primary
- **Spruce** (#173F35): top bar, windowed reader field, and primary dark surfaces.
- **Stage Black** (#000000): fullscreen reading canvas so OLED tablets emit zero background glare around the score; fullscreen HUD overlays use neutral charcoal (`rgba(16, 16, 16, .92)`).
- **Maple** (#B07A4F): primary actions and the library position marker.
- **Brass** (#C49A5A): upload accent, focus rings, and selected reader tools.

### Neutral
- **Ivory** (#F7F3EA): page ground.
- **Paper** (#FFFDF8): score sheets and input fields.
- **Ink** (#1E2421): primary text and drawn strokes.
- **Muted** (#5E6761): secondary copy.
- **Line** (#D8D0C2): separators and quiet borders.
- **Danger** (#9B3D36): destructive actions and errors.

## Typography
**Display / Body / Label Fonts:** Source Sans 3, self-hosted from `assets/fonts/`, with Avenir Next and Segoe UI as fallbacks. The humanist sans keeps musical metadata readable without a decorative music font.

### Hierarchy
- **Display:** 48px, 700 weight, 1.08 line-height, -1.8px tracking; empty-library and login headlines.
- **Headline:** 36–38px, 700 weight; library and login headlines at their respective breakpoints.
- **Title:** 25–28px, 700 weight; dialog and upload-sheet headings.
- **Body:** 16–18px, 400 weight; explanatory copy and score metadata.
- **Label:** 13–14px, 600 weight; controls, tools, and compact metadata.

## Layout
The library top bar is 88px high on desktop. The staff ribbon is 112px high and keeps its five lines and position marker visible in the first viewport. The empty library is a two-column grid (`1.1fr 1fr`, 80px gap) with the upload sheet as the focal action.

The populated library uses a 1200px maximum content width. Layouts reflow at 900px and compact again at 560px; the mobile upload action remains inside the first viewport. Reader mode is a full-viewport surface with a bottom page ribbon and a transparent top-zone menu.

## Elevation & Depth
Depth comes from paper-like tonal layers and soft shadows, not hard offset shadows.

**Shadow Vocabulary:**
- `0 18px 45px rgba(23, 63, 53, .07)`: upload sheet.
- `0 18px 45px rgba(23, 63, 53, .08)`: login panel.
- `0 24px 70px rgba(23, 63, 53, .24)`: modal dialog.
- `0 18px 50px rgba(0, 0, 0, .28)`: rendered PDF page.

## Shapes
Buttons and inputs use 7px corners; dialogs use 12px corners. The upload sheet has a full border and a quiet inset paper frame. Circles are reserved for the staff marker and the upload plus symbol; icons use one consistent authored SVG stroke.

## Components
**Buttons:** Maple primary actions with white text, 13px × 20px padding, and 7px corners. Hover darkens to `#966341`; disabled controls reduce opacity. Secondary actions use a full line border and transparent ground. Focus-visible uses a 3px brass outline.

**Inputs:** Paper fields with a full line border, 7px corners, and 12px × 14px padding. Focus moves the border to maple and the focus ring to brass. File selection uses a dashed maple dropzone.

**Navigation:** The spruce top bar holds the wordmark, search, upload action, account, and sign-out control. The reader HUD is a single-row overlay with library back, annotate, and fullscreen/exit actions, revealed via a subtle top-center ghost handle or top-zone tap.

**Upload sheet:** A paper card with an inset frame, authored plus icon, direct PDF action, and faint staff lines. It is the first-run focal point rather than a grid of generic cards.

**Reader tools:** Annotate mode replaces the top HUD with a compact floating bottom/top pill containing pen (with on-demand color swatch & nib popover), highlighter, eraser, page controls, undo, dock flip, and Done. Annotations auto-save in the background; touching the score with a stylus auto-enters Annotate mode.

## Do's and Don'ts
### Do:
- **Do** use the staff ribbon and page marker to connect library position with reader position.
- **Do** keep Source Sans 3 self-hosted and use the warm paper/ink palette.
- **Do** use authored SVG icons and preserve comfortable touch targets.

### Don't:
- **Don't** add a sidebar, kickers, section numbers, gradient text, decorative glass, or hard offset shadows.
- **Don't** replace the PDF with a gradient, SVG imitation, or decorative placeholder.
- **Don't** use system display faces or Unicode glyphs as icons.
