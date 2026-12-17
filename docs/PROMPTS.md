# 말랑이 섬 v1 재현 프롬프트

설계서(`ai-control-center/reports/20261217_말랑이섬_게임설계서_Claude.md`) 9장에 따라, 실제로 사용한 지시문 이력과 최종 통합 재현 프롬프트를 기록한다.

## 1. 실제 사용 지시문 이력 (단계별)

### 1단계 · v1 프로토타입 통합 구현 (2026-12-17, 커밋 `443e67a`)
- 지시 task: `ai-control-center/tasks/20261217_말랑이섬_게임설계.md`
- 내용: 설계서 v1의 M0~M8 범위를 TypeScript + Vite + Phaser 4 + PWA(`vite-plugin-pwa`)로 `C:\Users\my_as\mallangi-island`에 구현. 데이터 JSON 분리(`data/`), GameStore + IndexedDB + Cloudflare Worker 명세, KST 시간대·낚시·가게·가구 배치·주민 A* 일정·규칙 대사 엔진 구현 및 단위 테스트 9건·프로덕션 빌드 검증.

### 2단계 · 1차 문서 검수 후속 P0 수정·증거 제출 & 로컬 P1 반영 (2026-12-17)
- 지시 task: `ai-control-center/tasks/20261217_말랑이섬_P0수정.md`
- 근거 검수 보고서: `ai-control-center/reports/20261217_말랑이섬_프로토타입검수_Claude.md`
- 내용:
  - P0-2: Playwright 헤드리스 실브라우저 캡쳐 묶음(타이틀·섬 걷기·낚시 성공/실패·가게·집 가구 배치·대화창) + 콘솔 오류 0건 로그
  - P0-3: KST 05:00 게임 날짜 경계(`04:59 → 전날`, `05:00 → 오늘`) 및 디버그 빨리감기 날짜 전환 검증
  - P0-4: `git ls-files`, `vitest run`, `tsc && vite build`, 주민별 대사 개수, `wrangler dev` 로컬 curl 로그(열쇠 가림), 4장 확인 항목 답변 제출
  - P1 로컬 가능분: `#key=` 해시 수신 + `history.replaceState` 즉시 제거(P1-3), 가게 일일 진열 05:00 갱신(P1-4), `migrate`·3일 대사 반복 금지·Worker 409/413/429 테스트 보강(P1-2), `DialogueProvider` 확인(P1-5), `PROMPTS.md`·`CREDITS.md` 보강(P1-7)

### 3단계 · M8 정식 대사 120항목 반영 및 이벤트 3개 연결 (2026-12-17)
- 지시 task: `ai-control-center/tasks/20261217_말랑이섬_M8반영.md`
- 근거 원고: `ai-control-center/reports/20261217_말랑이섬_M8대사원고_Claude.md`
- 내용:
  - 주민별 40항목(도토 40+팻말 2, 소라 40, 몽이 40 = 본편 120항목, 총 122노드)을 `data/dialogue/*.json`으로 반영 및 `JSON.parse` 기계검사(중복 0, 조사 오류 0)
  - 새 조건 키(`notFlag`, `dailyFlag`/`notDailyFlag`, `hour`, `furnitureCountMin`, `trigger`, `inventoryFree`, `duelResult`, `followOf`), `effect` 키(`setFlag`, `setDailyFlag`, `giveItem`, `startDuel`, `startHouseVisit`, `memory`), 한국어 조사 토큰(`{player:은/이/랑}`), 3일 반복 금지 + 가장 오래된 항목 안전장치, `$variants` 가구 감상 엔진 반영
  - 이벤트 3개(도토 첫 판매 축하, 소라 낚시 대결 v1 임시 규칙, 몽이 집 구경) 및 단짝 선물 가구 v1 임시 밸런스 연결
  - 단위 테스트 28/28 통과, 실브라우저 캡쳐 8장 + 콘솔 오류 0건 로그(결함 캡쳐 1건 `errors/` 분리)

### 4단계 · 배포 후 수정 (CORS 화이트리스트 · `#key=` 확인 · 배포본 증거 · 디버그 분리 · 오프라인 재시도 · 이름표 선명화, 2026-12-17)
- 지시 task: `ai-control-center/tasks/20261217_말랑이섬_배포후수정.md`
- 근거 검수 보고서: `ai-control-center/reports/20261217_말랑이섬_2차검수_Claude.md` 5장
- 내용:
  - P0-A: 배포본(`6906095`) `#key=` 적용 확인 + 배포 보고서 `?key=` 문구 수정 + 배포 주소 `#key=` 공유 링크·주소창 열쇠 제거 캡쳐
  - P0-B: 배포 주소(`https://mallangi-island.mallangi-island.workers.dev`) PC 크롬(Playwright) 실행 증거(타이틀·섬 캡쳐 + 콘솔 오류 0건)
  - P1-A: 세이브 Worker(`worker/src/index.ts`, `worker/wrangler.toml`) CORS를 게임 배포 주소와 `http://127.0.0.1:4173`만 허용하도록 수정·재배포, 비허용 Origin curl 로그 + 단위 테스트
  - P1-B: `?debug=1` 별도 세이브 슬롯(`mallangi_island_save_debug_v1`) + 클라우드 백업 끔 + 빨리감기 진입/해제 시 스냅샷 복원으로 실제 `shop.day`·하루 플래그 보호
  - P1-D: 오프라인 시 클라우드 백업 큐잉 및 `online` 이벤트 복귀 시 자동 재시도 구현 + SW 등록→오프라인 새로고침 플레이→온라인 백업 재시도 로그 검증
  - P2-A: 섬·실내 이름표를 격자·틴트 위 레이어(`depth 20`), 불투명 배경, 정수 배율 한글 글꼴(`11px`, `Math.round` 좌표)로 수정해 글자 깨짐 해소

### 5단계 · M8 원고 보정 후속 엔진 보강(P1-C 9항목) · S-1/S-2 적용 · JSON 기계검사 (2026-12-17)
- 지시 task: `ai-control-center/tasks/20261217_말랑이섬_M8엔진보강확인.md`
- 근거 원고: `ai-control-center/reports/20261217_말랑이섬_M8대사원고_Claude.md` (9장 보정판)
- 내용:
  - 보정된 원고 JSON 블록 4개(`doto`·`sora`·`mong`·`common_give_fish`) `JSON.parse` 기계검사 완료(본편 120항목·총 122노드·중복 0·raw 조사 오류 0) 및 18개 보정 항목·S-1(`sora_e06` 우선순위 10)·S-2(`milestone:first_sale`) 게임 데이터 동기화
  - 9-3장 엔진 보강(P1-C) 9항목 전수 대조 및 미반영·부분반영 8항목 보강 구현: `SaveData` v2 스키마(`world: { flags, memory }`, `daily: { day, flags }`, `duel: { day, tries, soraFishId, ... }`), `milestone` 10개 밀어내기 보호 및 알 수 없는 기억 `type` 보존 마이그레이션, 기억 `fish` 필드, `memoryBeforeToday`, `items.json` `giftPool`(500코인·3개 상한·소진 시 `null`) + `giftAvailable`, `data/dialogue/common.json` "물고기 주기" 공용 선택지 + 피커 모달 + `afterGift` + `inventoryFishMin`, `notFlag`/`notDailyFlag` 배열 지원
  - 단위 테스트 33/33 통과, `tsc && vite build` 성공, Playwright 실브라우저 "물고기 주기 → `afterGift`" 캡쳐 3장(전수 육안 확인)·콘솔 오류 0건 로그 확보

---

## 2. 최종 통합 재현 프롬프트 (실제 결과 기준)

```text
ai-control-center/reports/20261217_말랑이섬_게임설계서_Claude.md 설계서를 그대로 따라
TypeScript + Vite + Phaser PWA 게임 "말랑이 섬" v1을 만들어라.
- 48×36 타일 섬 지도(말랑이 집, 도토네 가게, 광장, 강, 다리, 남쪽 해변, 주민 집 2채)와 8×6 실내 격자
- 말랑이 스프라이트는 `public/assets/sprites/mallangi.png` 교체만으로 외형을 바꿀 수 있게 구성(결정 전 임시 젤리 도트)
- KST(Asia/Seoul) 실시간 기준 아침·낮·저녁·밤 4단계 시간 흐름, KST 05:00 게임 날짜 경계(`04:59 → 전날`, `05:00 → 오늘`), `?debug=1` 1분=1일 빨리감기(날짜 경계 연동)
- 주민 3명(도토, 소라, 몽이) A* 길찾기 일정 이동 및 `DialogueProvider` 기반 규칙 대화 엔진(3일 반복 금지, `{player}`/`{fish}` 치환)
- 물가 낚시(가짜 입질 1~2회 → 진짜 입질 0.8초 타이밍, 성공 시 물고기 카드 팝업), 도토네 가게(07~22시, KST 05:00 가구 4종 일일 진열·장기 미접속 갱신), 집 안 가구 배치(놓기·회전·치우기, 초록/빨강 미리보기)
- IndexedDB 자동 저장 + `migrate.ts` 하위 호환 변환 + 섬 열쇠 `#key=` 해시 공유(읽은 즉시 `history.replaceState` 제거, QR 코드, 서버 미연결 시 열쇠 없는 `?share=` 스냅샷) + Cloudflare Worker 세이브 서버(`worker/src/index.ts`: GET/PUT /save, SHA-256 해시 키, If-Match 409, 64KB 413, 분당 30회 429)
- 아이폰 Safari 홈 화면 추가(PWA standalone, landscape, safe-area, 첫 터치 오디오 잠금 해제, SW 새 버전 배너) 및 PC/모바일 가상 조이스틱·행동 버튼 대응
- 데이터(지도·물고기·가구·주민·대사)는 `data/` JSON에만 두고, 세이브 서버 비밀 값과 섬 열쇠는 레포·로그·캡쳐에 남기지 마라.
- 각 단계 완료 시 `vitest run`, `tsc && vite build`, 실브라우저 캡쳐 및 콘솔 오류 0건 로그를 `docs/portfolio/`에 남겨라.
```
