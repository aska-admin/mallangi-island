import Phaser from 'phaser';
import islandMap from '../../data/map/island.json';
import type { DialogueResponse } from '../dialogue/provider';
import { RuleDialogueProvider } from '../dialogue/ruleProvider';
import { gameStore } from '../store/gameStore';
import type { DuelResultType, ResidentDef, TimeOfDay } from '../store/types';
import { soundEngine } from '../systems/audio';
import { rollFish } from '../systems/fishing';
import { findPathAStar, getAllResidentDefs, type GridPoint } from '../systems/schedule';
import { getCurrentGameClock, getTimeTintColor } from '../systems/time';
import { VirtualJoystick } from '../ui/joystick';
import { uiOverlay } from '../ui/overlay';

const TILE = 16;
const MAP_W = islandMap.width;
const MAP_H = islandMap.height;
const NAMEPLATE_DEPTH = 20;
const NAMEPLATE_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontSize: '11px',
  fontFamily: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
  color: '#2b211c',
  backgroundColor: '#fff9ef',
  padding: { x: 3, y: 1 },
  resolution: 1,
};

interface ResidentActor {
  def: ResidentDef;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  gridX: number;
  gridY: number;
  path: GridPoint[];
  nextMoveAt: number;
  lastScheduleTod: TimeOfDay | null;
}

type FishingState = 'idle' | 'waiting' | 'fake_bite' | 'real_bite';

export class IslandScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Image;
  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys?: Record<string, Phaser.Input.Keyboard.Key>;
  private joystick?: VirtualJoystick;

  private groundData: number[] = [];
  private waterData: number[] = [];
  private collisionData: number[] = [];
  private objects: { name: string; type: string; x: number; y: number; width: number; height: number; label: string }[] = [];

  private residents: ResidentActor[] = [];
  private dialogueProvider = new RuleDialogueProvider();

  private tintOverlay!: Phaser.GameObjects.Rectangle;
  private lampGlows: Phaser.GameObjects.Arc[] = [];
  private lastTod: TimeOfDay | null = null;
  private lastDayKey: string | null = null;

  private fishingState: FishingState = 'idle';
  private fishingTargetWater: { x: number; y: number; kind: 'river' | 'sea' } | null = null;
  private bobber?: Phaser.GameObjects.Image;
  private biteLabel?: Phaser.GameObjects.Text;
  private fishingTimers: Phaser.Time.TimerEvent[] = [];

  private facing = { x: 0, y: 1 };
  private stepCooldown = 0;
  private savePosTimer = 0;

  constructor() {
    super({ key: 'IslandScene' });
  }

  create(): void {
    uiOverlay.setGameplayVisible(true);
    this.joystick = new VirtualJoystick(document.getElementById('ui-overlay') as HTMLElement);
    this.joystick.setVisible(true);

    this.parseMapData();
    this.renderMap();
    this.createBuildings();
    this.createPlayer();
    this.createResidents();
    this.createTintAndLamps();
    this.setupInput();

    this.cameras.main.setBounds(0, 0, MAP_W * TILE, MAP_H * TILE);
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);

    this.events.once('shutdown', () => {
      this.joystick?.setVisible(false);
      this.clearFishingTimers();
    });
  }

  private parseMapData(): void {
    const getLayer = (name: string) => islandMap.layers.find((l) => l.name === name);
    this.groundData = (getLayer('ground')?.data as number[]) ?? [];
    this.waterData = (getLayer('water')?.data as number[]) ?? [];
    this.collisionData = (getLayer('collision')?.data as number[]) ?? [];
    this.objects =
      (getLayer('objects')?.objects as typeof this.objects) ?? [];
  }

  private isBlocked(gx: number, gy: number): boolean {
    if (gx < 0 || gy < 0 || gx >= MAP_W || gy >= MAP_H) return true;
    return this.collisionData[gy * MAP_W + gx] === 1;
  }

  private renderMap(): void {
    const decoData =
      (islandMap.layers.find((l) => l.name === 'deco')?.data as number[]) ?? [];

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const idx = y * MAP_W + x;
        const px = x * TILE + TILE / 2;
        const py = y * TILE + TILE / 2;

        const w = this.waterData[idx];
        if (w === 10) {
          this.add.image(px, py, 'tile_river');
        } else if (w === 11) {
          this.add.image(px, py, 'tile_sea');
        } else {
          const g = this.groundData[idx];
          const tex =
            g === 2 ? 'tile_sand' : g === 3 ? 'tile_path' : g === 4 ? 'tile_plaza' : 'tile_grass';
          this.add.image(px, py, tex);
        }

        const d = decoData[idx];
        if (d === 23) this.add.image(px, py, 'tile_bridge');
        else if (d === 20) this.add.image(px, py, 'deco_flower');
        else if (d === 21) this.add.image(px, py, 'deco_tree').setDepth(2);
        else if (d === 22) this.add.image(px, py, 'deco_lamp').setDepth(2);
      }
    }
  }

  private createBuildings(): void {
    const drawHouse = (
      x: number,
      y: number,
      w: number,
      h: number,
      roofColor: number,
      wallColor: number,
      title: string
    ) => {
      const px = x * TILE;
      const py = y * TILE;
      const pw = w * TILE;
      const ph = h * TILE;
      this.add.rectangle(px + pw / 2, py + ph * 0.65, pw - 2, ph * 0.7, wallColor).setDepth(2);
      this.add.rectangle(px + pw / 2, py + ph * 0.28, pw + 2, ph * 0.5, roofColor).setDepth(3);
      // 문
      this.add.rectangle(px + pw / 2, py + ph - 6, 10, 12, 0x7c4d2b).setDepth(3);
      this.add
        .text(Math.round(px + pw / 2), Math.round(py - 8), title, NAMEPLATE_STYLE)
        .setOrigin(0.5)
        .setScale(1)
        .setDepth(NAMEPLATE_DEPTH);
    };

    drawHouse(9, 7, 4, 3, 0xf28b82, 0xfff5eb, '말랑이 집');
    drawHouse(8, 12, 4, 3, 0x6aa9d9, 0xf0f8ff, '소라 집');
    drawHouse(31, 9, 5, 4, 0xf4c95d, 0xfff0d4, '도토네 가게');
    drawHouse(36, 20, 4, 3, 0xc9a8e8, 0xfbf5ff, '몽이 집');
  }

  private createPlayer(): void {
    const p = gameStore.getState().player;
    const startX = p.x >= 3 && p.x < MAP_W - 3 ? p.x : 10;
    const startY = p.y >= 2 && p.y < MAP_H - 2 ? p.y : 11;
    this.player = this.add
      .image(startX * TILE + TILE / 2, startY * TILE + TILE / 2, 'char_mallangi')
      .setDepth(5);
  }

  private createResidents(): void {
    const tod = getCurrentGameClock().timeOfDay;
    for (const def of getAllResidentDefs()) {
      const target = def.schedule[tod];
      const tex = `char_${def.id}`;
      const sprite = this.add
        .image(target.x * TILE + TILE / 2, target.y * TILE + TILE / 2, tex)
        .setDepth(4);
      const label = this.add
        .text(Math.round(sprite.x), Math.round(sprite.y - 15), def.name, NAMEPLATE_STYLE)
        .setOrigin(0.5)
        .setScale(1)
        .setDepth(NAMEPLATE_DEPTH);

      this.residents.push({
        def,
        sprite,
        label,
        gridX: target.x,
        gridY: target.y,
        path: [],
        nextMoveAt: 0,
        lastScheduleTod: tod,
      });
    }
  }

  private createTintAndLamps(): void {
    this.tintOverlay = this.add
      .rectangle(
        (MAP_W * TILE) / 2,
        (MAP_H * TILE) / 2,
        MAP_W * TILE,
        MAP_H * TILE,
        0xffffff,
        0
      )
      .setDepth(15);

    const decoData =
      (islandMap.layers.find((l) => l.name === 'deco')?.data as number[]) ?? [];
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        if (decoData[y * MAP_W + x] === 22) {
          const glow = this.add
            .circle(x * TILE + 8, y * TILE + 4, 28, 0xffe082, 0)
            .setDepth(16);
          this.lampGlows.push(glow);
        }
      }
    }
  }

  private setupInput(): void {
    this.cursors = this.input.keyboard?.createCursorKeys();
    this.keys = this.input.keyboard?.addKeys('W,A,S,D,E,SPACE,TAB,I') as Record<
      string,
      Phaser.Input.Keyboard.Key
    >;

    const triggerAction = () => {
      if (uiOverlay.isModalOpen()) return;
      soundEngine.unlock();
      this.handleAction();
    };

    uiOverlay.onAction(triggerAction);
    this.input.keyboard?.on('keydown-SPACE', triggerAction);
    this.input.keyboard?.on('keydown-E', triggerAction);
    this.input.keyboard?.on('keydown-I', () => {
      if (!uiOverlay.isModalOpen()) uiOverlay.openInventoryModal();
      else uiOverlay.closeModal();
    });
    this.input.keyboard?.on('keydown-TAB', (ev: KeyboardEvent) => {
      ev.preventDefault();
      if (!uiOverlay.isModalOpen()) uiOverlay.openInventoryModal();
      else uiOverlay.closeModal();
    });
  }

  update(_time: number, delta: number): void {
    const clock = getCurrentGameClock();
    if (clock.timeOfDay !== this.lastTod) {
      this.lastTod = clock.timeOfDay;
      const tint = getTimeTintColor(clock.timeOfDay);
      this.tintOverlay.setFillStyle(tint.color, tint.alpha);
      const lampAlpha = clock.timeOfDay === 'night' ? 0.25 : 0;
      for (const g of this.lampGlows) g.setAlpha(lampAlpha);
    }
    if (clock.dayKey !== this.lastDayKey) {
      this.lastDayKey = clock.dayKey;
      gameStore.refreshShopIfNewDay(true);
    }

    if (!uiOverlay.isModalOpen() && this.fishingState === 'idle') {
      this.updatePlayerMovement(delta);
    }

    this.updateResidents(delta, clock.timeOfDay);
    this.updateActionHint();
  }

  private updatePlayerMovement(delta: number): void {
    let vx = 0;
    let vy = 0;

    if (this.cursors?.left.isDown || this.keys?.A.isDown) vx -= 1;
    if (this.cursors?.right.isDown || this.keys?.D.isDown) vx += 1;
    if (this.cursors?.up.isDown || this.keys?.W.isDown) vy -= 1;
    if (this.cursors?.down.isDown || this.keys?.S.isDown) vy += 1;

    if (this.joystick?.vector.active) {
      vx = this.joystick.vector.x;
      vy = this.joystick.vector.y;
    }

    if (Math.hypot(vx, vy) < 0.15) return;

    const len = Math.hypot(vx, vy);
    const nx = vx / len;
    const ny = vy / len;

    if (Math.abs(nx) > Math.abs(ny)) {
      this.facing = { x: Math.sign(nx), y: 0 };
    } else {
      this.facing = { x: 0, y: Math.sign(ny) };
    }

    const speed = 72; // px/sec
    const stepX = nx * speed * (delta / 1000);
    const stepY = ny * speed * (delta / 1000);

    const canWalk = (px: number, py: number) => {
      const margin = 5;
      const points = [
        [px - margin, py - margin],
        [px + margin, py - margin],
        [px - margin, py + margin],
        [px + margin, py + margin],
      ];
      return points.every(([cx, cy]) => {
        const gx = Math.floor(cx / TILE);
        const gy = Math.floor(cy / TILE);
        return !this.isBlocked(gx, gy);
      });
    };

    if (canWalk(this.player.x + stepX, this.player.y)) {
      this.player.x += stepX;
    }
    if (canWalk(this.player.x, this.player.y + stepY)) {
      this.player.y += stepY;
    }

    this.stepCooldown -= delta;
    if (this.stepCooldown <= 0) {
      soundEngine.playStep();
      this.stepCooldown = 280;
    }

    this.savePosTimer += delta;
    if (this.savePosTimer >= 1200) {
      this.savePosTimer = 0;
      gameStore.updatePlayerPosition(
        Math.floor(this.player.x / TILE),
        Math.floor(this.player.y / TILE),
        'island',
        true
      );
    }
  }

  private updateResidents(delta: number, tod: TimeOfDay): void {
    const pgx = Math.floor(this.player.x / TILE);
    const pgy = Math.floor(this.player.y / TILE);
    const mongVisiting = gameStore.isMongVisiting();

    for (const r of this.residents) {
      const isFollowingPlayer = r.def.id === 'mong' && mongVisiting;

      if (isFollowingPlayer) {
        const distToPlayer = Math.hypot(pgx - r.gridX, pgy - r.gridY);
        const lastWp = r.path[r.path.length - 1];
        if (
          distToPlayer > 2.2 &&
          (!lastWp || Math.hypot(lastWp.x - pgx, lastWp.y - pgy) > 2)
        ) {
          r.path = findPathAStar(
            { x: r.gridX, y: r.gridY },
            { x: pgx, y: pgy },
            MAP_W,
            MAP_H,
            (x, y) => this.isBlocked(x, y)
          );
        }
        if (distToPlayer <= 1.8) {
          r.path = [];
          r.sprite.setFlipX(this.player.x < r.sprite.x);
        } else {
          r.nextMoveAt -= delta;
          if (r.nextMoveAt <= 0 && r.path.length > 0) {
            const next = r.path.shift()!;
            r.gridX = next.x;
            r.gridY = next.y;
            r.nextMoveAt = 220;
          }
        }
        const targetPx = r.gridX * TILE + TILE / 2;
        const targetPy = r.gridY * TILE + TILE / 2;
        r.sprite.x = Phaser.Math.Linear(r.sprite.x, targetPx, 0.16);
        r.sprite.y = Phaser.Math.Linear(r.sprite.y, targetPy, 0.16);
        r.label.setPosition(Math.round(r.sprite.x), Math.round(r.sprite.y - 15));
        continue;
      }

      if (r.lastScheduleTod !== tod) {
        r.lastScheduleTod = tod;
        const goal = r.def.schedule[tod];
        r.path = findPathAStar(
          { x: r.gridX, y: r.gridY },
          { x: goal.x, y: goal.y },
          MAP_W,
          MAP_H,
          (x, y) => this.isBlocked(x, y)
        );
      }

      // 말랑이가 2칸 안에 오면 멈춤
      const distToPlayer = Math.hypot(pgx - r.gridX, pgy - r.gridY);
      if (distToPlayer <= 2.2) {
        r.sprite.setFlipX(this.player.x < r.sprite.x);
        continue;
      }

      r.nextMoveAt -= delta;
      if (r.nextMoveAt <= 0) {
        if (r.path.length > 0) {
          const next = r.path.shift()!;
          r.gridX = next.x;
          r.gridY = next.y;
          r.nextMoveAt = 320;
        } else {
          // 목표 주변 천천히 배회 (3~6초마다 1칸)
          r.nextMoveAt = 3000 + Math.random() * 3000;
          const dirs = [
            { x: 1, y: 0 },
            { x: -1, y: 0 },
            { x: 0, y: 1 },
            { x: 0, y: -1 },
          ];
          const d = dirs[Math.floor(Math.random() * dirs.length)];
          const goal = r.def.schedule[tod];
          const nx = r.gridX + d.x;
          const ny = r.gridY + d.y;
          if (!this.isBlocked(nx, ny) && Math.hypot(nx - goal.x, ny - goal.y) <= 2.5) {
            r.gridX = nx;
            r.gridY = ny;
          }
        }
      }

      const targetPx = r.gridX * TILE + TILE / 2;
      const targetPy = r.gridY * TILE + TILE / 2;
      r.sprite.x = Phaser.Math.Linear(r.sprite.x, targetPx, 0.12);
      r.sprite.y = Phaser.Math.Linear(r.sprite.y, targetPy, 0.12);
      r.label.setPosition(Math.round(r.sprite.x), Math.round(r.sprite.y - 15));
    }
  }

  private getNearestInteraction():
    | { kind: 'resident'; actor: ResidentActor }
    | { kind: 'door'; name: string }
    | { kind: 'water'; x: number; y: number; waterKind: 'river' | 'sea' }
    | null {
    const pgx = Math.floor(this.player.x / TILE);
    const pgy = Math.floor(this.player.y / TILE);

    // 0. 문/가게 바로 앞 타일에 서 있으면 주민(따라오는 몽이·가게 앞 도토)보다 출입 우선
    for (const obj of this.objects) {
      if (obj.type === 'door' || obj.type === 'shop') {
        const d = Math.hypot(pgx - obj.x, pgy - obj.y);
        if (d <= 0.6) {
          return { kind: 'door', name: obj.name };
        }
      }
    }

    // 1. 주민 (28px 이내)
    let bestResident: ResidentActor | null = null;
    let bestDist = 28;
    for (const r of this.residents) {
      const d = Phaser.Math.Distance.Between(this.player.x, this.player.y, r.sprite.x, r.sprite.y);
      if (d < bestDist) {
        bestDist = d;
        bestResident = r;
      }
    }
    if (bestResident) return { kind: 'resident', actor: bestResident };

    // 2. 문 / 가게 (인접 1.6칸 이내)
    for (const obj of this.objects) {
      if (obj.type === 'door' || obj.type === 'shop') {
        const d = Math.hypot(pgx - obj.x, pgy - obj.y);
        if (d <= 1.6) {
          return { kind: 'door', name: obj.name };
        }
      }
    }

    // 3. 물가 (바라보는 방향 앞 1~2칸 또는 인접 1칸)
    const checkOffsets = [
      { x: this.facing.x, y: this.facing.y },
      { x: this.facing.x * 2, y: this.facing.y * 2 },
      { x: 0, y: 1 },
      { x: 0, y: -1 },
      { x: 1, y: 0 },
      { x: -1, y: 0 },
    ];
    for (const off of checkOffsets) {
      const tx = pgx + off.x;
      const ty = pgy + off.y;
      if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) continue;
      const w = this.waterData[ty * MAP_W + tx];
      if (w === 10 || w === 11) {
        return { kind: 'water', x: tx, y: ty, waterKind: w === 10 ? 'river' : 'sea' };
      }
    }

    return null;
  }

  private updateActionHint(): void {
    if (this.fishingState === 'real_bite') {
      uiOverlay.setActionLabel('❗', '지금 당겨!');
      return;
    }
    if (this.fishingState !== 'idle') {
      uiOverlay.setActionLabel('🎣', '당기기!');
      return;
    }
    const target = this.getNearestInteraction();
    if (!target) {
      uiOverlay.setActionLabel('✨', '행동');
    } else if (target.kind === 'resident') {
      uiOverlay.setActionLabel('💬', target.actor.def.name);
    } else if (target.kind === 'door') {
      uiOverlay.setActionLabel('🚪', target.name === 'doto_shop_door' ? '가게' : '집으로');
    } else {
      uiOverlay.setActionLabel('🎣', '낚시');
    }
  }

  private handleAction(): void {
    if (this.fishingState !== 'idle') {
      this.pullFishingRod();
      return;
    }

    const target = this.getNearestInteraction();
    if (!target) return;

    if (target.kind === 'resident') {
      void this.talkToResident(target.actor);
    } else if (target.kind === 'door') {
      if (target.name === 'mallangi_house_door') {
        gameStore.updatePlayerPosition(3, 4, 'house', true);
        this.scene.start('HouseScene');
      } else if (target.name === 'doto_shop_door') {
        this.openDotoShop();
      }
    } else if (target.kind === 'water') {
      this.startFishing(target.x, target.y, target.waterKind);
    }
  }

  private openDotoShop(): void {
    uiOverlay.openShopModal({
      onClosedShop: () => {
        void this.triggerSpecialDialogue('doto', '도토네 가게 팻말', {
          trigger: 'signClosed',
        });
      },
      onAfterSell: (fishName) => {
        void this.triggerSpecialDialogue('doto', '도토', {
          trigger: 'afterSell',
          fishName,
        });
      },
      onAfterBuy: (furnitureName) => {
        void this.triggerSpecialDialogue('doto', '도토', {
          trigger: 'afterBuy',
          furnitureName,
        });
      },
    });
  }

  private async triggerSpecialDialogue(
    residentId: string,
    speaker: string,
    overrides: Parameters<typeof gameStore.buildDialogueContext>[1]
  ): Promise<void> {
    const ctx = gameStore.buildDialogueContext(residentId, overrides);
    const res = await this.dialogueProvider.getDialogue(residentId, ctx);
    if (!res) return;
    this.presentDialogue(residentId, speaker, res, {
      grantDailyBonus: false,
      fishName: overrides?.fishName,
    });
  }

  private async talkToResident(actor: ResidentActor): Promise<void> {
    const ctx = gameStore.buildDialogueContext(actor.def.id);
    const res = await this.dialogueProvider.getDialogue(actor.def.id, ctx);
    if (!res) return;
    this.presentDialogue(actor.def.id, actor.def.name, res, { grantDailyBonus: true });
  }

  private presentDialogue(
    residentId: string,
    speaker: string,
    res: DialogueResponse,
    opts?: { grantDailyBonus?: boolean; fishName?: string }
  ): void {
    if (res.effect) {
      const nodeRes = gameStore.applyDialogueEffect(residentId, res.effect, {
        fishName: opts?.fishName,
      });
      if (nodeRes.givenItemName) {
        uiOverlay.showToast(`🎁 ${nodeRes.givenItemName} 선물을 가방에 넣었어요!`);
      }
    }

    if (res.cat !== 'sign') {
      gameStore.recordTalk(residentId, res.nodeId, opts?.grantDailyBonus ?? true);
    }

    uiOverlay.showDialogue(
      speaker,
      res.lines,
      res.choices,
      (choice, commonChoice) => {
        if (choice?.effect) {
          const applied = gameStore.applyDialogueEffect(residentId, choice.effect, {
            fishName: opts?.fishName,
          });
          if (applied.givenItemName) {
            uiOverlay.showToast(`🎁 ${applied.givenItemName} 선물을 가방에 넣었어요!`);
          }
          if (applied.startedDuel) {
            uiOverlay.showToast('🎣 소라와 낚시 대결 시작! (0/3)');
            uiOverlay.renderHud();
          }
          if (applied.startedHouseVisit) {
            uiOverlay.showToast('🐑 몽이가 따라오고 있어요! 집 문으로 들어가 보세요.');
            uiOverlay.renderHud();
          }
          if (choice.effect.openShop) {
            this.openDotoShop();
          }
        }

        if (commonChoice?.effect.openGiftPicker === 'fish') {
          uiOverlay.openFishGiftPickerModal(speaker, (fishId) => {
            const giftRes = gameStore.giveFishToResident(residentId, fishId, {
              defaultFriendship: commonChoice.effect.giftFriendship?.default ?? 5,
              rareFriendship: commonChoice.effect.giftFriendship?.rare ?? 10,
              dailyFlag: commonChoice.effect.setDailyFlag,
            });
            if (giftRes.ok) {
              soundEngine.playSuccess();
              uiOverlay.showToast(
                `🎁 ${speaker}에게 ${giftRes.fishName} 선물! (호감도 +${giftRes.friendshipGain})`
              );
              const nextTrigger = commonChoice.then?.trigger ?? 'afterGift';
              void this.triggerSpecialDialogue(residentId, speaker, {
                trigger: nextTrigger,
                fishName: giftRes.fishName,
              });
            } else if (giftRes.reason) {
              uiOverlay.showToast(giftRes.reason);
            }
          });
        }
      },
      res.commonChoices
    );
  }

  private startFishing(wx: number, wy: number, kind: 'river' | 'sea'): void {
    this.clearFishingTimers();
    this.fishingState = 'waiting';
    this.fishingTargetWater = { x: wx, y: wy, kind };
    soundEngine.playCast();

    const bx = wx * TILE + TILE / 2;
    const by = wy * TILE + TILE / 2;
    this.bobber = this.add.image(bx, by, 'bobber').setDepth(7);
    this.biteLabel = this.add
      .text(bx, by - 12, '…', { fontSize: '9px', color: '#ffffff', stroke: '#3c2f27', strokeThickness: 2 })
      .setOrigin(0.5)
      .setDepth(8);

    const fakeCount = Math.random() < 0.5 ? 1 : 2;
    let delay = 1400 + Math.random() * 1200;

    for (let i = 0; i < fakeCount; i++) {
      const t = this.time.delayedCall(delay, () => {
        if (this.fishingState !== 'waiting') return;
        this.fishingState = 'fake_bite';
        this.biteLabel?.setText('톡…');
        if (this.bobber) {
          this.tweens.add({ targets: this.bobber, y: by + 2, duration: 120, yoyo: true });
        }
        this.time.delayedCall(450, () => {
          if (this.fishingState === 'fake_bite') {
            this.fishingState = 'waiting';
            this.biteLabel?.setText('…');
          }
        });
      });
      this.fishingTimers.push(t);
      delay += 1200 + Math.random() * 1200;
    }

    const realTimer = this.time.delayedCall(delay, () => {
      if (this.fishingState !== 'waiting' && this.fishingState !== 'fake_bite') return;
      this.fishingState = 'real_bite';
      soundEngine.playBite();
      this.cameras.main.shake(140, 0.008);
      this.biteLabel?.setText('!! 지금!');
      if (this.bobber) {
        this.tweens.add({ targets: this.bobber, y: by + 5, duration: 100, yoyo: true, repeat: 2 });
      }

      const missTimer = this.time.delayedCall(800, () => {
        if (this.fishingState === 'real_bite') {
          this.finishFishingAttempt('앗, 놓쳐버렸다…', null);
        }
      });
      this.fishingTimers.push(missTimer);
    });
    this.fishingTimers.push(realTimer);
  }

  private pullFishingRod(): void {
    if (this.fishingState === 'real_bite' && this.fishingTargetWater) {
      const tod = getCurrentGameClock().timeOfDay;
      const caught = rollFish(this.fishingTargetWater.kind, tod);
      const added = gameStore.recordFishCaught(caught.fish.id, caught.fish.name, caught.fish.rarity);
      if (added) {
        soundEngine.playSuccess();
        const duelStep = gameStore.recordDuelAttempt({
          name: caught.fish.name,
          price: caught.fish.price,
        });
        this.endFishing(`🐟 ${caught.fish.name} (${caught.sizeCm}cm) 낚았다!`);
        uiOverlay.showFishCard(caught.fish, caught.sizeCm, () => {
          if (duelStep && duelStep.finished) {
            void this.showDuelResultDialogue(
              duelStep.result,
              duelStep.playerFishName,
              duelStep.soraFishName
            );
          }
        });
      } else {
        this.finishFishingAttempt('가방이 가득 차서 놓아주었어요…', null);
      }
    } else {
      this.finishFishingAttempt('너무 빨리 당겨서 물고기가 도망갔어요!', null);
    }
  }

  private finishFishingAttempt(
    message: string,
    caughtFish: { name: string; price: number } | null
  ): void {
    const duelStep = gameStore.recordDuelAttempt(caughtFish);
    this.endFishing(message);
    if (duelStep && duelStep.finished) {
      void this.showDuelResultDialogue(
        duelStep.result,
        duelStep.playerFishName,
        duelStep.soraFishName
      );
    }
  }

  private async showDuelResultDialogue(
    result: DuelResultType,
    fishName: string,
    soraFishName: string
  ): Promise<void> {
    await this.triggerSpecialDialogue('sora', '소라', {
      trigger: 'duelResult',
      duelResult: result,
      fishName,
      soraFishName,
    });
  }

  private endFishing(message: string): void {
    this.clearFishingTimers();
    this.fishingState = 'idle';
    this.fishingTargetWater = null;
    this.bobber?.destroy();
    this.bobber = undefined;
    this.biteLabel?.destroy();
    this.biteLabel = undefined;
    uiOverlay.showToast(message);
    uiOverlay.renderHud();
  }

  private clearFishingTimers(): void {
    for (const t of this.fishingTimers) t.remove(false);
    this.fishingTimers = [];
  }
}
