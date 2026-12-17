# 말랑이 섬 v1 재현 프롬프트

## 통합 재현 프롬프트
```text
ai-control-center/reports/20261217_말랑이섬_게임설계서_Claude.md 설계서를 그대로 따라
TypeScript + Vite + Phaser PWA 게임 "말랑이 섬" v1을 만들어라.
- 48×36 타일 섬 지도(말랑이 집, 도토네 가게, 광장, 강, 다리, 남쪽 해변, 주민 집 2채)와 8×6 실내 격자
- KST(Asia/Seoul) 실시간 기준 아침·낮·저녁·밤 4단계 시간 흐름 및 `?debug=1` 1분=1일 빨리감기
- 주민 3명(도토, 소라, 몽이) A* 길찾기 일정 이동 및 규칙 기반 대화 엔진(`DialogueProvider`)
- 물가 낚시(가짜 입질 1~2회 → 진짜 입질 0.9초 타이밍), 도토네 가게 사고팔기, 집 안 가구 배치(놓기·회전·치우기)
- IndexedDB 자동 저장 + 섬 열쇠/링크 공유(`?key=`, `?share=`, QR 코드) + Cloudflare Worker 세이브 서버 명세(`worker/src/index.ts`)
- 아이폰 Safari 홈 화면 추가(PWA standalone, landscape, safe-area) 및 PC/모바일 가상 조이스틱·행동 버튼 대응
데이터(지도·물고기·가구·주민·대사)는 `data/` JSON에만 두고, 세이브 서버 비밀 값은 레포에 넣지 마라.
```
