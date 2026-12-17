import Phaser from 'phaser';
import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { saveManager } from './save/saveManager';
import { BootScene } from './scenes/BootScene';
import { HouseScene } from './scenes/HouseScene';
import { IslandScene } from './scenes/IslandScene';
import { TitleScene } from './scenes/TitleScene';
import { gameStore } from './store/gameStore';
import { uiOverlay } from './ui/overlay';

saveManager.setConflictHandler((local, remote) => {
  uiOverlay.openConflictModal(local, remote);
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void saveManager.saveImmediate(gameStore.getState(), true);
    }
  });
}

// PWA 서비스 워커 새 버전 알림
const updateSW = registerSW({
  onNeedRefresh() {
    uiOverlay.showUpdateBanner(() => {
      void updateSW(true);
    });
  },
});

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-root',
  width: 480,
  height: 270,
  pixelArt: true,
  roundPixels: true,
  backgroundColor: '#8fd3e8',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [BootScene, TitleScene, IslandScene, HouseScene],
};

new Phaser.Game(config);
