---
type: Decision
title: Create and edit forms open as pages; only confirmations stay dialogs
description: ui.modal() renders a form page in #page by default; `dialog: true` keeps an overlay for confirmations and one-time views.
tags: [ui]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T20:00:00Z }
---

## 결정

`ui.modal()` replaces `#page` with a form page (`.form-page`): title, breadcrumb with the previous crumb as a way back, the form, and Cancel with the primary button at the bottom. Cancel puts the previous page nodes back, so the list keeps its selection and filter. A caller passes `dialog: true` only for confirmations and one-time views: delete confirmations, Settings, update prompt, Publish new version, a private key, a new access key, an object preview. The busy-status poll in `app.js` waits while a form page is open.

## 이유

The AWS console opens create and modify screens as pages, and long forms such as Create database did not fit an overlay. Making the page the default inside `ui.modal()` changed about seventy call sites with one switch instead of rewriting each, and a new form gets the page without thinking about it. Confirmations stay overlays because leaving the page for a yes or no loses the context the user is confirming.
