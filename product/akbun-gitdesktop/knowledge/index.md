---
okf_version: "0.3"
---

# akbun-gitdesktop Knowledge

## Decisions

* [Tauri updater로 서명 검증과 다중 플랫폼 업데이트 통합](decisions/2026-08-tauri-signed-updater.md)
* [GUI 앱은 CLI의 알려진 설치 경로를 직접 탐색](decisions/2026-08-gui-app-resolves-cli-paths.md)
* [서명 없는 데스크톱 앱의 자동 업데이트는 dmg를 받아 번들을 교체한다](decisions/2026-07-unsigned-desktop-app-self-update.md) - 이 앱에서는 Tauri updater로 대체됨. Electron 앱 규칙의 배경으로만 남김
