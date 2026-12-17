import Phaser from 'phaser';
import { RuleDialogueProvider } from '../dialogue/ruleProvider';
import { gameStore } from '../store/gameStore';
import { soundEngine } from '../systems/audio';
import {
  canPlaceFurniture,
  getRotatedSize,
  HOUSE_DOOR,
  HOUSE_HEIGHT,
  HOUSE_WIDTH,
} from '../systems/furniture';
import { getFurnitureById } from '../systems/shop';
import { uiOverlay } from '../ui/overlay';

const ROOM_TILE = 24;
const HOUSE_LABEL_DEPTH = 20;
const HOUSE_LABEL_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontSize: '11px',
  fontFamily: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
  color: '#2b211c',
  backgroundColor: '#fff9ef',
  padding: { x: 3, y: 1 },
  resolution: 1,
};

export class HouseScene extends Phaser.Scene {
  private originX = 0;
  private originY = 0;
  private selectedItemId: string | null = null;
  private currentRot: 0 | 1 | 2 | 3 = 0;
  private furnitureLayer!: Phaser.GameObjects.Group;
  private previewRect!: Phaser.GameObjects.Rectangle;
  private hoverGrid: { x: number; y: number } | null = null;
  private dialogueProvider = new RuleDialogueProvider();
  private visitorSprite?: Phaser.GameObjects.Image;
  private visitorLabel?: Phaser.GameObjects.Text;

  constructor() {
    super({ key: 'HouseScene' });
  }

  create(): void {
    uiOverlay.setGameplayVisible(true);
    uiOverlay.setActionLabel('🚪', '나가기');
    uiOverlay.onAction(() => this.exitToIsland());

    const w = this.scale.width;
    const h = this.scale.height;
    this.originX = Math.floor((w - HOUSE_WIDTH * ROOM_TILE) / 2);
    this.originY = Math.floor((h - HOUSE_HEIGHT * ROOM_TILE) / 2) - 10;

    this.add.rectangle(w / 2, h / 2, w, h, 0x3c2f27);

    // 방 바닥 격자
    for (let y = 0; y < HOUSE_HEIGHT; y++) {
      for (let x = 0; x < HOUSE_WIDTH; x++) {
        const px = this.originX + x * ROOM_TILE + ROOM_TILE / 2;
        const py = this.originY + y * ROOM_TILE + ROOM_TILE / 2;
        const isDoor = x === HOUSE_DOOR.x && y === HOUSE_DOOR.y;
        const color = isDoor ? 0xd9884e : (x + y) % 2 === 0 ? 0xf7e7ce : 0xf0dcc0;
        this.add
          .rectangle(px, py, ROOM_TILE - 1, ROOM_TILE - 1, color)
          .setStrokeStyle(1, 0xd9c3a3);
      }
    }

    this.add
      .text(
        Math.round(this.originX + HOUSE_DOOR.x * ROOM_TILE + ROOM_TILE / 2),
        Math.round(this.originY + HOUSE_DOOR.y * ROOM_TILE + ROOM_TILE / 2),
        '문',
        {
          fontSize: '11px',
          fontFamily: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
          color: '#fff9ef',
          fontStyle: 'bold',
          resolution: 1,
        }
      )
      .setOrigin(0.5)
      .setScale(1)
      .setDepth(HOUSE_LABEL_DEPTH);

    this.furnitureLayer = this.add.group();
    this.previewRect = this.add.rectangle(0, 0, ROOM_TILE, ROOM_TILE, 0x66bb6a, 0.45).setVisible(false).setDepth(10);

    this.renderFurniture();
    this.refreshToolbar();

    if (gameStore.isMongVisiting()) {
      uiOverlay.setFurnitureToolbar(false);
      this.spawnVisitingMong();
      this.time.delayedCall(250, () => {
        void this.runMongHouseVisit();
      });
    }

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const gx = Math.floor((p.x - this.originX) / ROOM_TILE);
      const gy = Math.floor((p.y - this.originY) / ROOM_TILE);
      if (gx >= 0 && gy >= 0 && gx < HOUSE_WIDTH && gy < HOUSE_HEIGHT) {
        this.hoverGrid = { x: gx, y: gy };
      } else {
        this.hoverGrid = null;
      }
      this.updatePreview();
    });

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (uiOverlay.isModalOpen()) return;
      const gx = Math.floor((p.x - this.originX) / ROOM_TILE);
      const gy = Math.floor((p.y - this.originY) / ROOM_TILE);
      if (gx < 0 || gy < 0 || gx >= HOUSE_WIDTH || gy >= HOUSE_HEIGHT) return;

      if (gx === HOUSE_DOOR.x && gy === HOUSE_DOOR.y && !this.selectedItemId) {
        this.exitToIsland();
        return;
      }

      if (this.selectedItemId) {
        const ok = gameStore.placeFurniture(this.selectedItemId, gx, gy, this.currentRot);
        if (ok) {
          soundEngine.playSuccess();
          this.renderFurniture();
          this.refreshToolbar();
          this.updatePreview();
        } else {
          uiOverlay.showToast('여기에는 놓을 수 없어요!');
        }
        return;
      }

      // 배치된 가구 클릭 시 치우기
      const furnList = gameStore.getState().house.furniture;
      const hitIdx = furnList.findIndex((f) => {
        const def = getFurnitureById(f.itemId);
        if (!def) return false;
        const size = getRotatedSize(def, f.rot);
        return gx >= f.x && gx < f.x + size.w && gy >= f.y && gy < f.y + size.h;
      });
      if (hitIdx !== -1) {
        const removed = gameStore.removeFurnitureAt(hitIdx);
        if (removed) {
          uiOverlay.showToast('가구를 가방으로 치웠어요.');
          this.renderFurniture();
          this.refreshToolbar();
        }
      }
    });

    this.input.keyboard?.on('keydown-R', () => {
      this.rotateSelection();
    });

    const unsub = gameStore.subscribe(() => {
      this.renderFurniture();
      this.refreshToolbar();
    });

    this.events.once('shutdown', () => {
      unsub();
      uiOverlay.setFurnitureToolbar(false);
    });
  }

  private spawnVisitingMong(): void {
    const px = this.originX + 4 * ROOM_TILE + ROOM_TILE / 2;
    const py = this.originY + 4 * ROOM_TILE + ROOM_TILE / 2;
    this.visitorSprite = this.add.image(px, py, 'char_mong').setScale(1.4).setDepth(7);
    this.visitorLabel = this.add
      .text(Math.round(px), Math.round(py - 18), '몽이', HOUSE_LABEL_STYLE)
      .setOrigin(0.5)
      .setScale(1)
      .setDepth(HOUSE_LABEL_DEPTH + 1);
  }

  private async runMongHouseVisit(): Promise<void> {
    const runStep = async (followOf?: string): Promise<string | null> => {
      const ctx = gameStore.buildDialogueContext('mong', {
        trigger: 'enterHouse',
        followOf,
      });
      const res = await this.dialogueProvider.getDialogue('mong', ctx);
      if (!res) return null;

      if (res.effect) {
        gameStore.applyDialogueEffect('mong', res.effect);
      }
      gameStore.recordTalk('mong', res.nodeId, false);

      return new Promise<string | null>((resolve) => {
        uiOverlay.showDialogue('몽이', res.lines, res.choices, (choice) => {
          if (choice?.effect) {
            gameStore.applyDialogueEffect('mong', choice.effect);
          }
          resolve(res.nodeId);
        });
      });
    };

    const step1 = await runStep();
    if (!step1) return;
    const step2 = await runStep(step1);
    if (step2) {
      await runStep(step2);
    }

    gameStore.finishHouseVisit();
    this.visitorSprite?.destroy();
    this.visitorSprite = undefined;
    this.visitorLabel?.destroy();
    this.visitorLabel = undefined;
    this.refreshToolbar();
    uiOverlay.renderHud();
    uiOverlay.showToast('🐑 몽이가 집 구경을 마치고 돌아갔어요! (호감도 +5)');
  }

  private rotateSelection(): void {
    this.currentRot = ((this.currentRot + 1) % 4) as 0 | 1 | 2 | 3;
    this.refreshToolbar();
    this.updatePreview();
  }

  private refreshToolbar(): void {
    if (gameStore.isMongVisiting()) {
      uiOverlay.setFurnitureToolbar(false);
      return;
    }
    const state = gameStore.getState();
    if (
      this.selectedItemId &&
      !state.inventory.some((i) => i.itemId === this.selectedItemId && i.count > 0)
    ) {
      this.selectedItemId = null;
    }

    uiOverlay.setFurnitureToolbar(true, {
      selectedItemId: this.selectedItemId,
      rot: this.currentRot,
      onSelectItem: (itemId) => {
        this.selectedItemId = itemId;
        this.refreshToolbar();
        this.updatePreview();
      },
      onRotate: () => this.rotateSelection(),
      onExitHouse: () => this.exitToIsland(),
    });
  }

  private updatePreview(): void {
    if (!this.selectedItemId || !this.hoverGrid) {
      this.previewRect.setVisible(false);
      return;
    }
    const def = getFurnitureById(this.selectedItemId);
    if (!def) {
      this.previewRect.setVisible(false);
      return;
    }
    const { w, h } = getRotatedSize(def, this.currentRot);
    const ok = canPlaceFurniture(
      gameStore.getState().house.furniture,
      this.selectedItemId,
      this.hoverGrid.x,
      this.hoverGrid.y,
      this.currentRot
    );
    this.previewRect
      .setVisible(true)
      .setSize(w * ROOM_TILE - 2, h * ROOM_TILE - 2)
      .setPosition(
        this.originX + this.hoverGrid.x * ROOM_TILE + (w * ROOM_TILE) / 2,
        this.originY + this.hoverGrid.y * ROOM_TILE + (h * ROOM_TILE) / 2
      )
      .setFillStyle(ok ? 0x66bb6a : 0xef5350, 0.5);
  }

  private renderFurniture(): void {
    this.furnitureLayer.clear(true, true);
    const list = gameStore.getState().house.furniture;

    for (const f of list) {
      const def = getFurnitureById(f.itemId);
      if (!def) continue;
      const { w, h } = getRotatedSize(def, f.rot);
      const px = this.originX + f.x * ROOM_TILE + (w * ROOM_TILE) / 2;
      const py = this.originY + f.y * ROOM_TILE + (h * ROOM_TILE) / 2;
      const colorNum = parseInt(def.color.replace('#', ''), 16);

      const rect = this.add
        .rectangle(px, py, w * ROOM_TILE - 4, h * ROOM_TILE - 4, colorNum)
        .setStrokeStyle(2, 0x3c2f27)
        .setDepth(4);
      const label = this.add
        .text(Math.round(px), Math.round(py), def.name, HOUSE_LABEL_STYLE)
        .setOrigin(0.5)
        .setScale(1)
        .setDepth(HOUSE_LABEL_DEPTH);
      this.furnitureLayer.addMultiple([rect, label]);
    }
  }

  private exitToIsland(): void {
    gameStore.updatePlayerPosition(10, 11, 'island', true);
    this.scene.start('IslandScene');
  }
}
