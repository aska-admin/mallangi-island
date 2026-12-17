# 결함 캡쳐 기록 — 대화창 하단 디버그 바/가구 툴바 겹침 (2026-12-17 16:53 KST)

- 파일: `20261217-1653_M8_dialogue_debugbar_overlap.png`
- 발견 경위: 1차 M8 실브라우저 캡쳐 육안 검수 중 2건의 하단 UI 겹침 확인
  1. `?debug=1` 모드에서 하단 `.debug-bar`가 `.dialogue-box` 뒤쪽으로 비쳐 겹침
  2. `HouseScene` 몽이 집 구경 중 `recordTalk()`의 `gameStore` 구독 콜백이 `refreshToolbar()`를 다시 호출해 `.furniture-toolbar`가 대화창 뒤에 겹침
- 수정 조치:
  - `src/ui/overlay.ts`: 대화창이 열려 있는 동안 `.debug-bar` 자동 숨김 (`showDialogue`/`closeDialogue`/`renderDebugBar`)
  - `src/scenes/HouseScene.ts`: `refreshToolbar()`에서 `gameStore.isMongVisiting()`일 때 가구 툴바 숨김 유지
- 재검증: 수정·재빌드 후 `20261217-1656_M8_*` 재캡쳐에서 겹침 0건 확인. (이 파일은 성공 자료로 사용하지 않음)
