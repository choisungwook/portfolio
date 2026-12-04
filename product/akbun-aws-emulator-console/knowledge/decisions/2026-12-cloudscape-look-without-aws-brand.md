---
type: Decision
title: Cloudscape look in plain CSS, no AWS branding
description: The AWS console's code is not open; Cloudscape is Apache-2.0, so its token values are used and no AWS logo or console name.
tags: [design, license]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T14:00:00Z }
sources:
  - id: cloudscape
    resource: https://cloudscape.design/about/
    title: Cloudscape Design System, open source under Apache 2.0
  - id: icons
    resource: https://aws.amazon.com/architecture/icons
    title: AWS Architecture Icons, granted for diagrams and presentations
  - id: trademark
    resource: https://aws.amazon.com/trademark-guidelines
    title: AWS Trademark Guidelines
---

## 결정

The page follows the Cloudscape design system: its colors, radii, type sizes and component shapes (top navigation, side navigation, table with actions, modal, flashbar), written as CSS custom properties in `style.css`. No Cloudscape package is bundled. There is no AWS logo, the brand reads "akbun Sandbox Console", and the home page and README call it an unofficial local console for AWS Emulator. The page renders no images: no icons or badges, services are named in text only, there is no favicon, and S3 previews only text. The page names no font and ships no font file: `system-ui` and `ui-monospace` let the operating system draw with its own fonts, so no font license travels with the app.

## 이유

- Copying the AWS Management Console's own markup, styles or images would copy code and assets that are not licensed for reuse. Cloudscape is the design system behind that console and is published under Apache-2.0[^cloudscape], so building from it is the licensed path to the same look.
- Plain CSS with Cloudscape's values keeps the no-build-step rule; the React components would need a bundler.
- AWS grants the Architecture Icons for diagrams and presentations[^icons]; an app UI is not named. The icons were first used and then removed, because the product is shown on a monetized YouTube channel and plain text carries no licensing question. Text badges (S3, DB, Q, λ) were tried next and removed too, so nothing reads as an icon. The trademark guidelines forbid uses that confuse customers about the source[^trademark], which the absent logo and the disclaimer address.
- The brand leaves out both "AWS" and "Emulator": AWS's trademark guidelines restrict putting AWS marks in another product's name, and "Emulator Console" read like the official console of AWS Emulator. AWS is named only in descriptions, as what the tool works with. The directory and release name `akbun-aws-emulator-console` still carry "aws"; renaming them is cheapest before the first release.
- No images at all, because the product appears on a monetized YouTube channel and a page without images has nothing to license.
