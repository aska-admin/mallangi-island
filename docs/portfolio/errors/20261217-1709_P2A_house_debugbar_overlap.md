# 결함 캡쳐 기록 — 실내 가구 툴바와 `?debug=1` 디버그 바 하단 겹침

- 시각: 2026-12-17 17:09 KST
- 파일: `20261217-1709_P2A_house_debugbar_overlap.png` (성공 자료 미사용)
- 발견 경위: 배포본 `?debug=1` 실내 이름표(P2-A) 1차 캡쳐 육안 검수 중, 하단 `.debug-bar`가 `.furniture-toolbar` 위로 겹쳐 버튼을 가리는 UI 결함 발견.
- 조치: `src/style.css`에 `.furniture-toolbar.with-debug { bottom: calc(56px + var(--safe-bottom)); }` 추가 및 `src/ui/overlay.ts`에서 `?debug=1` 시 클래스 적용 후 재빌드·재캡쳐.
