import Phaser from 'phaser';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload(): void {
    // 말랑이 외형 확정 시 이 파일만 교체하면 코드 수정 없이 반영됨 (현재: 임시 젤리 도트)
    this.load.image('char_mallangi', '/assets/sprites/mallangi.png');
  }

  create(): void {
    this.generateTextures();
    this.scene.start('TitleScene');
  }

  private generateTextures(): void {
    const g = this.make.graphics({ x: 0, y: 0 });

    const makeTile = (key: string, drawFn: () => void, w = 16, h = 16) => {
      g.clear();
      drawFn();
      g.generateTexture(key, w, h);
    };

    // 잔디
    makeTile('tile_grass', () => {
      g.fillStyle(0x9be09b, 1);
      g.fillRect(0, 0, 16, 16);
      g.fillStyle(0x88cf88, 1);
      g.fillRect(3, 4, 2, 2);
      g.fillRect(11, 11, 2, 2);
    });

    // 모래 해변
    makeTile('tile_sand', () => {
      g.fillStyle(0xf6e3b4, 1);
      g.fillRect(0, 0, 16, 16);
      g.fillStyle(0xe8d09a, 1);
      g.fillRect(4, 6, 2, 1);
      g.fillRect(10, 12, 2, 1);
    });

    // 흙길
    makeTile('tile_path', () => {
      g.fillStyle(0xe6c89e, 1);
      g.fillRect(0, 0, 16, 16);
      g.fillStyle(0xd5b386, 1);
      g.fillRect(2, 2, 3, 2);
      g.fillRect(10, 9, 3, 2);
    });

    // 광장 돌바닥
    makeTile('tile_plaza', () => {
      g.fillStyle(0xeee2d0, 1);
      g.fillRect(0, 0, 16, 16);
      g.lineStyle(1, 0xd8c8b0, 1);
      g.strokeRect(0, 0, 15, 15);
    });

    // 강물
    makeTile('tile_river', () => {
      g.fillStyle(0x74cbe8, 1);
      g.fillRect(0, 0, 16, 16);
      g.fillStyle(0xa8e2f5, 1);
      g.fillRect(2, 5, 5, 1);
      g.fillRect(8, 11, 6, 1);
    });

    // 바다
    makeTile('tile_sea', () => {
      g.fillStyle(0x4eaad6, 1);
      g.fillRect(0, 0, 16, 16);
      g.fillStyle(0x88d4f2, 1);
      g.fillRect(3, 4, 6, 1);
      g.fillRect(7, 12, 6, 1);
    });

    // 다리
    makeTile('tile_bridge', () => {
      g.fillStyle(0xc48a54, 1);
      g.fillRect(0, 0, 16, 16);
      g.fillStyle(0x9e693a, 1);
      g.fillRect(0, 0, 16, 2);
      g.fillRect(0, 14, 16, 2);
      g.fillRect(4, 2, 1, 12);
      g.fillRect(11, 2, 1, 12);
    });

    // 꽃
    makeTile('deco_flower', () => {
      g.fillStyle(0x6ec072, 1);
      g.fillRect(7, 9, 2, 5);
      g.fillStyle(0xf8a5c2, 1);
      g.fillRect(5, 5, 6, 5);
      g.fillStyle(0xffeaa7, 1);
      g.fillRect(7, 7, 2, 2);
    });

    // 나무
    makeTile('deco_tree', () => {
      g.fillStyle(0x8c5b3b, 1);
      g.fillRect(6, 10, 4, 6);
      g.fillStyle(0x5eb870, 1);
      g.fillCircle(8, 7, 7);
      g.fillStyle(0x78cf88, 1);
      g.fillCircle(7, 6, 4);
    });

    // 가로등
    makeTile('deco_lamp', () => {
      g.fillStyle(0x5a504a, 1);
      g.fillRect(7, 6, 2, 10);
      g.fillStyle(0xfff1a8, 1);
      g.fillRect(5, 2, 6, 4);
    });

    // 말랑이 (둥근 젤리형 + 큰 눈)
    const makeCharacter = (key: string, bodyColor: number, earColor?: number) => {
      makeTile(key, () => {
        if (earColor !== undefined) {
          g.fillStyle(earColor, 1);
          g.fillRect(3, 1, 3, 4);
          g.fillRect(10, 1, 3, 4);
        }
        g.fillStyle(0x4a3b34, 1);
        g.fillCircle(8, 9, 7);
        g.fillStyle(bodyColor, 1);
        g.fillCircle(8, 9, 6);
        // 볼터치
        g.fillStyle(0xf6b6c2, 1);
        g.fillRect(3, 9, 2, 2);
        g.fillRect(11, 9, 2, 2);
        // 큰 눈
        g.fillStyle(0x2d2420, 1);
        g.fillRect(5, 7, 2, 3);
        g.fillRect(9, 7, 2, 3);
        g.fillStyle(0xffffff, 1);
        g.fillRect(5, 7, 1, 1);
        g.fillRect(9, 7, 1, 1);
      });
    };

    if (!this.textures.exists('char_mallangi')) {
      makeCharacter('char_mallangi', 0xfff5eb);
    }
    makeCharacter('char_doto', 0xd9884e, 0xb86832);
    makeCharacter('char_sora', 0x6aa9d9, 0x4f8ab8);
    makeCharacter('char_mong', 0xf3e8f8, 0xd5b4f0);

    // 낚시 찌
    makeTile('bobber', () => {
      g.fillStyle(0xff6b6b, 1);
      g.fillCircle(4, 4, 3);
      g.fillStyle(0xffffff, 1);
      g.fillRect(2, 4, 4, 2);
    }, 8, 8);

    g.destroy();
  }
}
