# 오류 기록 · 디버그 빨리감기 후 가게 진열 역행 버그 (2026-12-17 16:30 KST)

- 관련 캡쳐(결함 화면, 성공 자료 미사용): `20261217-1630_M6_shop_rollover_bug.png`
- 현상: `?debug=1` 빨리감기로 KST 05:00을 넘겨 `2026-12-18`로 진입한 뒤 빨리감기를 해제하고 가게를 열었을 때, 가게 진열 날짜가 `2026-12-17`로 되돌아가 품목이 바뀌지 않은 것처럼 표시됨.
- 원인: `src/store/gameStore.ts`의 `refreshShopIfNewDay()`가 `this.state.shop.day !== clock.dayKey` 조건을 써서, 빨리감기 해제 시 시계가 실시간(`2026-12-17`)으로 복귀하자 이미 갱신된 `2026-12-18` 진열을 과거 날짜로 덮어씀.
- 수정: `refreshShopIfNewDay()` 조건을 `!this.state.shop.day || clock.dayKey > this.state.shop.day`로 변경해 날짜가 앞으로 넘어갈 때만 갱신하도록 수정하고 재검증 완료.
