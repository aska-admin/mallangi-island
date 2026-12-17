import Phaser from 'phaser';
import { saveManager } from '../save/saveManager';
import { gameStore } from '../store/gameStore';
import { soundEngine } from '../systems/audio';
import { uiOverlay } from '../ui/overlay';

export class TitleScene extends Phaser.Scene {
  private ready = false;

  constructor() {
    super({ key: 'TitleScene' });
  }

  async create(): Promise<void> {
    uiOverlay.setGameplayVisible(false);

    const w = this.scale.width;
    const h = this.scale.height;

    this.add.rectangle(w / 2, h / 2, w, h, 0x8fd3e8);
    this.add.rectangle(w / 2, h * 0.78, w, h * 0.44, 0x86d8c0);
    this.add.circle(w * 0.82, h * 0.22, 24, 0xffeaa7);

    const mallangi = this.add.image(w / 2, h * 0.46, 'char_mallangi').setScale(3);
    this.tweens.add({
      targets: mallangi,
      y: mallangi.y - 6,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    this.add
      .text(w / 2, h * 0.22, '말랑이 섬', {
        fontSize: '28px',
        fontFamily: 'sans-serif',
        fontStyle: 'bold',
        color: '#3c2f27',
        stroke: '#fff9ef',
        strokeThickness: 5,
      })
      .setOrigin(0.5);

    const promptText = this.add
      .text(w / 2, h * 0.68, '불러오는 중…', {
        fontSize: '13px',
        fontFamily: 'sans-serif',
        fontStyle: 'bold',
        color: '#3c2f27',
        backgroundColor: '#fff9ef',
        padding: { x: 12, y: 6 },
      })
      .setOrigin(0.5);

    this.add
      .text(w - 8, h - 8, 'v1.0.0', {
        fontSize: '10px',
        color: '#3c2f27',
      })
      .setOrigin(1, 1);

    const initRes = await saveManager.init();
    gameStore.setIslandKey(initRes.islandKey);
    gameStore.replaceState(initRes.save);
    soundEngine.setEnabled(initRes.save.settings.sound);
    if (initRes.fromShareLink) {
      uiOverlay.showToast('공유된 섬 데이터를 불러왔어요!');
    }

    this.ready = true;
    promptText.setText('화면을 탭하거나 Space를 눌러 시작!');

    const startGame = () => {
      if (!this.ready) return;
      this.ready = false;
      soundEngine.unlock();
      soundEngine.playSuccess();
      const targetScene = gameStore.getState().player.scene === 'house' ? 'HouseScene' : 'IslandScene';
      this.scene.start(targetScene);
    };

    this.input.once('pointerdown', startGame);
    this.input.keyboard?.once('keydown-SPACE', startGame);
    this.input.keyboard?.once('keydown-ENTER', startGame);
  }
}
