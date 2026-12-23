# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

FastAPI and PostgreSQL are confirmed in `PROJECT.md`. Frontend: delegated to React + Vite for reusable components across desktop and tablet. Podman is the local development runtime.

## Users

A personal pianist who uploads scores on a desktop and reads or annotates them on a Samsung tablet at the piano. Multiple users are supported through an htpasswd file; there is no registration flow.

## Product Purpose

Provide a private, organized library of piano scores and a distraction-free reading and annotation workflow. Success means a piece can be found quickly, opened at the piano, turned by tapping, annotated with a stylus, and returned to with every overlay preserved.

## Positioning

A score library built around the physical reading session rather than generic document storage: composer/collection organization, tap-to-turn PDF reading, fullscreen mode, and persistent stylus overlays in one workflow.

## Operating Context

Scores are added on a desktop computer. The primary reading and annotation session happens on a Samsung tablet at the piano, often with limited light and one hand occupied by the instrument. A stylus button should select the eraser where the device API supports it; hands remain available for pinch zoom and panning.

## Capabilities and Constraints

- Scores are grouped by composer, with an optional collection and individual pieces.
- PDF upload and metadata management for composers, collections, and pieces.
- Each user can rename, delete, and modify score metadata.
- The first run starts empty; no sample scores are shipped.
- Annotations are private to each user.
- Reader mode: tap the right half for the next page and the left half for the previous page.
- Fullscreen reading with a transparent top-zone menu for back and edit actions.
- Edit mode with pen, highlighter, and eraser tools, undo, and save.
- Annotations are stored as overlays on the original PDF in PostgreSQL.
- Stylus-only drawing while in edit mode; hands can pan and pinch zoom.
- Samsung stylus-button eraser behavior is a requested enhancement, subject to browser/device API support.
- Authentication uses an htpasswd file; users cannot register.
- The interface must be warm, soothing, music/piano-themed, minimal, and avoid the conventional squared layout with a left sidebar.

## Brand Commitments

Inferred product name: **Sostenuto**. The visual direction must remain calm and legible for music reading, with no clutter and no generic dashboard/sidebar treatment.

## Evidence on Hand

`PROJECT.md` contains the complete product brief and example library structure. No real scores, user assets, brand assets, or visual references are present.

## Product Principles

1. Organize by the musician's mental model: composer, collection, piece.
2. Make the score, not the application chrome, the focus at the piano.
3. Preserve the original document and every annotation as a separate overlay.
4. Support desktop setup and one-handed tablet reading without duplicating workflows.
5. Keep authentication private and simple through htpasswd.

## Accessibility & Inclusion

Touch targets must be comfortable for tablet use. Reader navigation must not interfere with fullscreen controls, and editing tools must have clear selected states. Text and controls need sufficient contrast in the warm reading environment.
