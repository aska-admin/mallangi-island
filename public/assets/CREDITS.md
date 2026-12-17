# 에셋 출처 및 라이선스 (CREDITS)

말랑이 섬 v1 프로토타입에 포함된 모든 그래픽·오디오·데이터 에셋의 출처와 라이선스를 기록합니다. (외부 유료·저작권 제한 에셋 없음)

| 분류 | 파일 / 생성 위치 | 설명 | 출처 | 라이선스 |
|---|---|---|---|---|
| 주인공 스프라이트 (임시) | `public/assets/sprites/mallangi.png` | 16×16 말랑이 임시 도트(둥근 젤리형 + 큰 눈). **선우님 외형 결정 전 임시본**이며, 이 PNG 파일만 교체하면 코드 수정 없이 반영됨 | 프로젝트 자체 생성 (Node 픽셀 스크립트) | CC0 (Public Domain) |
| 주민·타일·장식 도트 | `src/scenes/BootScene.ts` | 잔디·모래·흙길·광장·강·바다·다리·꽃·나무·가로등·찌·주민 3명(도토·소라·몽이) 16×16 프로시저럴 도트 텍스처 | 프로젝트 자체 생성 (Phaser Graphics) | CC0 (Public Domain) |
| PWA 앱 아이콘 | `public/icons/apple-touch-icon.png` (180px), `icon-192.png` (192px), `icon-512.png` (512px) | iOS 홈 화면 및 PWA 매니페스트용 말랑이 섬 아이콘 | 프로젝트 자체 생성 | CC0 (Public Domain) |
| 효과음 (SFX) | `src/systems/audio.ts` | 걸음·찌 던지기·입질·성공·코인 5종 합성 효과음 | 프로젝트 자체 생성 (Web Audio API Oscillator) | CC0 (Public Domain) |
| 섬·집 타일맵 | `data/map/island.json`, `data/map/house.json` | 48×36 섬 지도, 8×6 실내 격자 (Tiled JSON 호환) | 프로젝트 자체 제작 | CC0 (Public Domain) |

## 교체 안내
- 향후 무료 CC0 도트 에셋이나 Gemini(Nano Banana) 등으로 생성한 도트 아트로 교체할 때 이 표에 출처 URL·작성자·라이선스를 추가합니다.
- 현재 주민 대사(`data/dialogue/*.json`)는 **M5 단계 임시 대사**이며, M8 정식 대사 원고는 별도 Claude task(`tasks/20261217_말랑이섬_M8대사원고.md`) 완료 후 반영합니다.
