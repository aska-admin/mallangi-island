import QRCode from 'qrcode';
import { getSyncApiUrl } from '../save/cloudSync';
import { encodeShareSnapshot, saveManager } from '../save/saveManager';
import { gameStore } from '../store/gameStore';
import type { CommonChoiceDef, DialogueChoice, FishDef, SaveData } from '../store/types';
import { soundEngine } from '../systems/audio';
import { getFishById } from '../systems/fishing';
import { getAllFurniture, getFurnitureById, isShopOpen } from '../systems/shop';
import {
  getCurrentGameClock,
  getDebugHourOverride,
  getTimeOfDayLabel,
  isDebugFastForward,
  isDebugUrl,
  setDebugFastForward,
  setDebugHourOverride,
} from '../systems/time';

export interface ShopModalCallbacks {
  onAfterSell?: (fishName: string) => void;
  onAfterBuy?: (furnitureName: string) => void;
  onClosedShop?: () => void;
}

class UIOverlay {
  private root: HTMLElement;
  private hudEl: HTMLDivElement;
  private actionBtn: HTMLButtonElement;
  private modalRoot: HTMLDivElement;
  private dialogueRoot: HTMLDivElement;
  private furnitureToolbar: HTMLDivElement;
  private debugBar: HTMLDivElement;
  private toastEl: HTMLDivElement | null = null;
  private swBanner: HTMLDivElement | null = null;
  private clockTimer: number | null = null;
  private actionHandler: (() => void) | null = null;

  constructor() {
    this.root = document.getElementById('ui-overlay') as HTMLElement;
    this.hudEl = document.createElement('div');
    this.hudEl.className = 'hud-bar';

    this.actionBtn = document.createElement('button');
    this.actionBtn.className = 'mobile-action-btn interactive';
    this.actionBtn.innerHTML = '<span>✨</span><span>행동</span>';
    this.actionBtn.addEventListener('click', () => {
      soundEngine.unlock();
      this.actionHandler?.();
    });

    this.modalRoot = document.createElement('div');
    this.dialogueRoot = document.createElement('div');
    this.furnitureToolbar = document.createElement('div');
    this.debugBar = document.createElement('div');

    this.root.append(
      this.hudEl,
      this.actionBtn,
      this.furnitureToolbar,
      this.dialogueRoot,
      this.modalRoot,
      this.debugBar
    );

    this.setGameplayVisible(false);
    gameStore.subscribe(() => this.renderHud());
  }

  setGameplayVisible(visible: boolean): void {
    this.hudEl.style.display = visible ? 'flex' : 'none';
    this.actionBtn.style.display = visible ? 'flex' : 'none';
    if (visible) {
      this.renderHud();
      this.renderDebugBar();
      if (!this.clockTimer) {
        this.clockTimer = window.setInterval(() => this.renderHud(), 1000);
      }
    }
  }

  setActionLabel(icon: string, label: string): void {
    this.actionBtn.innerHTML = `<span style="font-size:20px">${icon}</span><span>${label}</span>`;
  }

  onAction(handler: () => void): void {
    this.actionHandler = handler;
  }

  showToast(message: string, duration = 2200): void {
    this.toastEl?.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    this.root.appendChild(el);
    this.toastEl = el;
    window.setTimeout(() => {
      if (this.toastEl === el) {
        el.remove();
        this.toastEl = null;
      }
    }, duration);
  }

  showUpdateBanner(onReload: () => void): void {
    this.swBanner?.remove();
    const el = document.createElement('div');
    el.className = 'sw-banner interactive';
    el.innerHTML = `<span>새 버전이 있어요!</span>`;
    const btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.textContent = '새로고침';
    btn.onclick = onReload;
    el.appendChild(btn);
    this.root.appendChild(el);
    this.swBanner = el;
  }

  renderHud(): void {
    const state = gameStore.getState();
    const clock = getCurrentGameClock();
    const todLabel = getTimeOfDayLabel(clock.timeOfDay);
    const duel = gameStore.getActiveDuel();
    const mongVisiting = gameStore.isMongVisiting();

    const statusPills = [
      duel
        ? `<div class="hud-pill duel-pill" id="duel-hud-pill">🎣 대결 중 ${duel.tries}/${duel.maxAttempts}</div>`
        : '',
      mongVisiting
        ? `<div class="hud-pill" id="visit-hud-pill">🐑 몽이 집 구경 중</div>`
        : '',
    ]
      .filter(Boolean)
      .join('');

    this.hudEl.innerHTML = `
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        <div class="hud-pill interactive">
          <span>🕒 ${clock.formattedTime} (${todLabel})</span>
          <span>🪙 ${state.player.coins.toLocaleString()}</span>
        </div>
        ${statusPills}
      </div>
      <div class="hud-actions interactive">
        <button class="btn" id="btn-bag">🎒 가방 (${state.inventory.length}/20)</button>
        <button class="btn" id="btn-share">🔗 섬 공유</button>
      </div>
    `;

    this.hudEl.querySelector('#btn-bag')?.addEventListener('click', () => this.openInventoryModal());
    this.hudEl.querySelector('#btn-share')?.addEventListener('click', () => this.openShareModal());
    if (isDebugUrl()) {
      this.renderDebugBar();
    }
  }

  private renderDebugBar(): void {
    if (!isDebugUrl()) {
      this.debugBar.innerHTML = '';
      this.debugBar.style.display = 'none';
      return;
    }
    this.debugBar.className = 'debug-bar interactive';
    this.debugBar.style.display = this.dialogueRoot.innerHTML !== '' ? 'none' : 'flex';
    const active = isDebugFastForward();
    const hourOverride = getDebugHourOverride();
    const clock = getCurrentGameClock();
    const state = gameStore.getState();
    const dotoF = gameStore.getResidentState('doto').friendship;
    const soraF = gameStore.getResidentState('sora').friendship;
    const mongF = gameStore.getResidentState('mong').friendship;

    this.debugBar.innerHTML = `
      <span>DEBUG(분리슬롯·백업끔) · ${clock.dayKey} ${clock.formattedTime} · 가구${state.house.furniture.length} · 호감(${dotoF}/${soraF}/${mongF})</span>
      <button class="btn" id="btn-ff" style="padding:2px 6px;font-size:10px;">
        ${active ? '⏩ 빨리감기 중' : '▶ 빨리감기'}
      </button>
      <button class="btn" data-dbg-hour="8" style="padding:2px 6px;font-size:10px;">08시</button>
      <button class="btn" data-dbg-hour="11" style="padding:2px 6px;font-size:10px;">11시</button>
      <button class="btn" data-dbg-hour="14" style="padding:2px 6px;font-size:10px;">14시</button>
      <button class="btn" data-dbg-hour="18" style="padding:2px 6px;font-size:10px;">18시</button>
      <button class="btn" data-dbg-hour="23" style="padding:2px 6px;font-size:10px;">23시</button>
      ${
        hourOverride !== null
          ? `<button class="btn" id="btn-dbg-realtime" style="padding:2px 6px;font-size:10px;">실시간</button>`
          : ''
      }
      <button class="btn" id="btn-dbg-friend" style="padding:2px 6px;font-size:10px;">+호감25</button>
      <button class="btn" id="btn-dbg-furn5" style="padding:2px 6px;font-size:10px;">가구5개</button>
      <button class="btn" id="btn-dbg-fish" style="padding:2px 6px;font-size:10px;">+붕어</button>
    `;

    this.debugBar.querySelector('#btn-ff')?.addEventListener('click', () => {
      setDebugFastForward(!isDebugFastForward());
      this.renderDebugBar();
      this.renderHud();
    });
    this.debugBar.querySelectorAll('[data-dbg-hour]').forEach((el) => {
      el.addEventListener('click', () => {
        const h = Number((el as HTMLElement).dataset.dbgHour);
        setDebugHourOverride(h);
        this.renderDebugBar();
        this.renderHud();
      });
    });
    this.debugBar.querySelector('#btn-dbg-realtime')?.addEventListener('click', () => {
      setDebugHourOverride(null);
      this.renderDebugBar();
      this.renderHud();
    });
    this.debugBar.querySelector('#btn-dbg-friend')?.addEventListener('click', () => {
      for (const id of ['doto', 'sora', 'mong']) {
        const cur = gameStore.getResidentState(id).friendship;
        gameStore.setResidentFriendship(id, cur + 25);
      }
      this.showToast('DEBUG: 주민 호감도 +25');
    });
    this.debugBar.querySelector('#btn-dbg-furn5')?.addEventListener('click', () => {
      const sample: { itemId: string; x: number; y: number }[] = [
        { itemId: 'furn_star_rug', x: 0, y: 0 },
        { itemId: 'furn_shell_lamp', x: 3, y: 0 },
        { itemId: 'furn_table', x: 5, y: 0 },
        { itemId: 'furn_chair', x: 0, y: 3 },
        { itemId: 'furn_plant', x: 6, y: 3 },
      ];
      let added = 0;
      for (const item of sample) {
        if (gameStore.getState().house.furniture.length >= 5) break;
        gameStore.addItem(item.itemId, 1);
        if (gameStore.placeFurniture(item.itemId, item.x, item.y, 0)) {
          added++;
        }
      }
      this.showToast(`DEBUG: 집 가구 ${gameStore.getState().house.furniture.length}개 (+${added})`);
    });
    this.debugBar.querySelector('#btn-dbg-fish')?.addEventListener('click', () => {
      gameStore.addItem('fish_crucian', 1);
      this.showToast('DEBUG: 붕어 1마리 추가');
    });
  }

  showFishCard(fish: FishDef, sizeCm: number, onClose?: () => void): void {
    const rarityLabel =
      fish.rarity === 'rare' ? '귀함 ★' : fish.rarity === 'uncommon' ? '보통' : '흔함';
    this.modalRoot.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-card" style="max-width:340px;text-align:center;">
          <div class="modal-header">
            <h2 class="modal-title">🐟 물고기를 낚았어요!</h2>
            <button class="btn" id="btn-close-modal">닫기</button>
          </div>
          <div style="font-size:24px;font-weight:800;margin:8px 0;">${fish.name}</div>
          <div class="item-card-meta" style="margin-bottom:8px;">
            크기 ${sizeCm}cm · ${rarityLabel} · 기본 ${fish.price} 코인
          </div>
          <p style="margin:8px 0 14px;font-size:13px;line-height:1.5;">${fish.description}</p>
          <button class="btn btn-primary" id="btn-fish-ok">가방에 넣기</button>
        </div>
      </div>
    `;
    const close = () => {
      this.closeModal();
      onClose?.();
    };
    this.modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', close);
    this.modalRoot.querySelector('#btn-fish-ok')?.addEventListener('click', close);
  }

  showDialogue(
    speaker: string,
    lines: string[],
    choices: DialogueChoice[] | undefined,
    onChoice: (choice?: DialogueChoice, commonChoice?: CommonChoiceDef) => void,
    commonChoices?: CommonChoiceDef[]
  ): void {
    this.debugBar.style.display = 'none';
    let idx = 0;
    let replyText: string | null = null;
    let pickedChoice: DialogueChoice | undefined;
    let postChoiceStep = false;
    const extraChoices = commonChoices ?? [];

    const renderCommonButtonsHtml = () =>
      extraChoices
        .map(
          (c, i) =>
            `<button class="btn btn-accent" data-common-choice="${i}">🎁 ${c.text}</button>`
        )
        .join('');

    const bindCommonButtons = () => {
      this.dialogueRoot.querySelectorAll('[data-common-choice]').forEach((el) => {
        el.addEventListener('click', () => {
          const ci = Number((el as HTMLElement).dataset.commonChoice);
          const chosenCommon = extraChoices[ci];
          this.closeDialogue();
          onChoice(pickedChoice, chosenCommon);
        });
      });
    };

    const render = () => {
      if (replyText !== null || postChoiceStep) {
        const displayText = replyText ?? lines[lines.length - 1] ?? '';
        const extraHtml = renderCommonButtonsHtml();
        this.dialogueRoot.innerHTML = `
          <div class="dialogue-box interactive">
            <div class="dialogue-speaker">${speaker}</div>
            <p class="dialogue-text">${displayText}</p>
            <div class="dialogue-choices">
              ${extraHtml}
              <button class="btn btn-primary" id="btn-dlg-reply-done">닫기</button>
            </div>
          </div>
        `;
        bindCommonButtons();
        this.dialogueRoot.querySelector('#btn-dlg-reply-done')?.addEventListener('click', () => {
          this.closeDialogue();
          onChoice(pickedChoice, undefined);
        });
        return;
      }

      const isLast = idx >= lines.length - 1;
      const hasChoices = Boolean(choices && choices.length > 0);
      const buttonsHtml =
        isLast && hasChoices
          ? choices!
              .map(
                (c, i) =>
                  `<button class="btn btn-primary" data-choice="${i}">${c.text}</button>`
              )
              .join('')
          : isLast
          ? `${renderCommonButtonsHtml()}<button class="btn btn-primary" id="btn-dlg-next">닫기</button>`
          : `<button class="btn btn-primary" id="btn-dlg-next">다음 ▶</button>`;

      this.dialogueRoot.innerHTML = `
        <div class="dialogue-box interactive">
          <div class="dialogue-speaker">${speaker}</div>
          <p class="dialogue-text">${lines[idx] ?? ''}</p>
          <div class="dialogue-choices">${buttonsHtml}</div>
        </div>
      `;

      if (isLast && !hasChoices) {
        bindCommonButtons();
      }

      this.dialogueRoot.querySelector('#btn-dlg-next')?.addEventListener('click', () => {
        if (!isLast) {
          idx++;
          render();
        } else {
          this.closeDialogue();
          onChoice(undefined, undefined);
        }
      });

      this.dialogueRoot.querySelectorAll('[data-choice]').forEach((el) => {
        el.addEventListener('click', () => {
          const ci = Number((el as HTMLElement).dataset.choice);
          const chosen = choices?.[ci];
          pickedChoice = chosen;
          if (chosen?.reply) {
            replyText = chosen.reply;
            render();
          } else if (extraChoices.length > 0) {
            postChoiceStep = true;
            render();
          } else {
            this.closeDialogue();
            onChoice(chosen, undefined);
          }
        });
      });
    };
    render();
  }

  openFishGiftPickerModal(
    residentName: string,
    onPickFish: (fishId: string) => void,
    onCancel?: () => void
  ): void {
    const state = gameStore.getState();
    const fishSlots = state.inventory.filter((s) => Boolean(getFishById(s.itemId)));
    const cardsHtml =
      fishSlots.length === 0
        ? `<p class="item-card-meta">줄 수 있는 물고기가 가방에 없어요.</p>`
        : fishSlots
            .map((s) => {
              const f = getFishById(s.itemId)!;
              const rarityLabel =
                f.rarity === 'rare' ? '귀함 ★ (호감도 +10)' : '호감도 +5';
              return `
                <div class="item-card">
                  <div class="item-card-title">🐟 ${f.name} × ${s.count}</div>
                  <div class="item-card-meta">${rarityLabel}</div>
                  <button class="btn btn-primary" data-gift-fish="${f.id}">선물하기</button>
                </div>
              `;
            })
            .join('');

    this.modalRoot.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-card">
          <div class="modal-header">
            <h2 class="modal-title">🎁 ${residentName}에게 물고기 주기</h2>
            <button class="btn" id="btn-cancel-gift">취소</button>
          </div>
          <p class="item-card-meta" style="margin-bottom:10px;">가방에서 선물할 물고기 1마리를 골라 주세요. (주민별 하루 1회)</p>
          <div class="grid-list">${cardsHtml}</div>
        </div>
      </div>
    `;

    this.modalRoot.querySelector('#btn-cancel-gift')?.addEventListener('click', () => {
      this.closeModal();
      onCancel?.();
    });
    this.modalRoot.querySelectorAll('[data-gift-fish]').forEach((el) => {
      el.addEventListener('click', () => {
        const fishId = (el as HTMLElement).dataset.giftFish!;
        this.closeModal();
        onPickFish(fishId);
      });
    });
  }

  closeDialogue(): void {
    this.dialogueRoot.innerHTML = '';
    if (isDebugUrl()) {
      this.debugBar.style.display = 'flex';
    }
  }

  isModalOpen(): boolean {
    return this.modalRoot.innerHTML !== '' || this.dialogueRoot.innerHTML !== '';
  }

  closeModal(): void {
    this.modalRoot.innerHTML = '';
  }

  openInventoryModal(): void {
    const state = gameStore.getState();
    const cards =
      state.inventory.length === 0
        ? `<p style="color:#6f5d51;">가방이 비어 있어요. 강이나 바다에서 낚시를 해보세요!</p>`
        : state.inventory
            .map((slot) => {
              const fish = getFishById(slot.itemId);
              const furn = getFurnitureById(slot.itemId);
              const title = fish ? `🐟 ${fish.name}` : furn ? `🪑 ${furn.name}` : slot.itemId;
              const desc = fish
                ? `판매가 ${fish.price}코인 · ${fish.description}`
                : furn
                ? `${furn.width}×${furn.height} 가구 · ${furn.description}`
                : '';
              return `
                <div class="item-card">
                  <div class="item-card-title">${title} × ${slot.count}</div>
                  <div class="item-card-meta">${desc}</div>
                </div>
              `;
            })
            .join('');

    this.modalRoot.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-card">
          <div class="modal-header">
            <h2 class="modal-title">🎒 가방 (${state.inventory.length}/20)</h2>
            <button class="btn" id="btn-close-modal">닫기</button>
          </div>
          <div class="grid-list">${cards}</div>
        </div>
      </div>
    `;
    this.modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', () => this.closeModal());
  }

  openShopModal(callbacks?: ShopModalCallbacks): void {
    gameStore.refreshShopIfNewDay(false);
    const clock = getCurrentGameClock();
    if (!isShopOpen(clock.hour)) {
      if (callbacks?.onClosedShop) {
        callbacks.onClosedShop();
      } else {
        this.showToast('도토네 가게는 07:00~22:00에 열려요!');
      }
      return;
    }

    const render = () => {
      const state = gameStore.getState();
      const fishSlots = state.inventory.filter((s) => Boolean(getFishById(s.itemId)));
      const fishHtml =
        fishSlots.length === 0
          ? `<p class="item-card-meta">팔 수 있는 물고기가 없어요.</p>`
          : fishSlots
              .map((s) => {
                const f = getFishById(s.itemId)!;
                return `
                  <div class="item-card">
                    <div class="item-card-title">🐟 ${f.name} × ${s.count}</div>
                    <div class="item-card-meta">기본 ${f.price} 코인</div>
                    <button class="btn btn-accent" data-sell="${f.id}">1마리 팔기</button>
                  </div>
                `;
              })
              .join('');

      const stockHtml = state.shop.stock
        .map((id) => {
          const furn = getFurnitureById(id) ?? getAllFurniture()[0];
          return `
            <div class="item-card">
              <div class="item-card-title">🪑 ${furn.name}</div>
              <div class="item-card-meta">${furn.width}×${furn.height} · ${furn.price ?? 0} 코인</div>
              <button class="btn btn-primary" data-buy="${furn.id}">사기</button>
            </div>
          `;
        })
        .join('');

      this.modalRoot.innerHTML = `
        <div class="modal-backdrop interactive">
          <div class="modal-card">
            <div class="modal-header">
              <h2 class="modal-title">🏪 도토네 가게 · 🪙 ${state.player.coins.toLocaleString()}</h2>
              <button class="btn" id="btn-close-modal">나가기</button>
            </div>
            <h3 style="margin:6px 0;">물고기 팔기</h3>
            <div class="grid-list">${fishHtml}</div>
            <h3 style="margin:14px 0 6px;">오늘의 가구 진열 (${state.shop.day} · 매일 05:00 갱신)</h3>
            <div class="grid-list">${stockHtml}</div>
          </div>
        </div>
      `;

      this.modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', () => this.closeModal());
      this.modalRoot.querySelectorAll('[data-sell]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = (el as HTMLElement).dataset.sell!;
          const hadFirstSale = Boolean(gameStore.getWorldFlags()['first_sale_done']);
          const res = gameStore.sellFish(id);
          if (res.ok) {
            soundEngine.playCoin();
            this.showToast(`+${res.earned} 말랑 코인!`);
            if (!hadFirstSale && callbacks?.onAfterSell) {
              this.closeModal();
              callbacks.onAfterSell(res.fishName ?? '물고기');
              return;
            }
            render();
          }
        });
      });
      this.modalRoot.querySelectorAll('[data-buy]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = (el as HTMLElement).dataset.buy!;
          const flags = gameStore.getWorldFlags();
          const shouldCelebrateFirstBuy =
            Boolean(flags['first_sale_done']) && !flags['first_buy_done'];
          const res = gameStore.buyFurniture(id);
          if (res.ok) {
            soundEngine.playCoin();
            this.showToast('가구를 샀어요! 집 안에서 배치해 보세요.');
            if (shouldCelebrateFirstBuy && callbacks?.onAfterBuy) {
              this.closeModal();
              callbacks.onAfterBuy(res.furnitureName ?? '가구');
              return;
            }
            render();
          } else {
            this.showToast(res.reason ?? '구매할 수 없어요.');
          }
        });
      });
    };
    render();
  }

  openShareModal(): void {
    const state = gameStore.getState();
    const key = gameStore.getIslandKey();
    const hasServer = Boolean(getSyncApiUrl());
    const baseUrl = window.location.origin + window.location.pathname;
    const shareUrl = hasServer
      ? `${baseUrl}#key=${encodeURIComponent(key)}`
      : `${baseUrl}?share=${encodeShareSnapshot(state)}`;

    this.modalRoot.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-card">
          <div class="modal-header">
            <h2 class="modal-title">🔗 섬 공유 & 이어하기</h2>
            <button class="btn" id="btn-close-modal">닫기</button>
          </div>
          <p class="item-card-meta">비밀번호처럼 보관하세요. 링크나 섬 열쇠로 다른 기기에서 같은 섬을 이어서 플레이할 수 있어요.</p>
          <div style="margin:10px 0;">
            <label style="font-size:12px;font-weight:700;">내 섬 열쇠</label>
            <input class="input-field" readonly value="${key}" id="island-key-view" />
            <div class="item-card-meta" id="share-link-format" style="margin-top:4px;">
              공유 링크 형식: <code>${hasServer ? `${baseUrl}#key=••••••` : `${baseUrl}?share=…`}</code> (열면 주소창에서 열쇠 자동 제거)
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
            <button class="btn btn-primary" id="btn-copy-link">🔗 공유 링크 복사</button>
            <button class="btn" id="btn-native-share">📤 기기 공유</button>
            <button class="btn" id="btn-toggle-sound">${state.settings.sound ? '🔊 소리 켜짐' : '🔇 소리 꺼짐'}</button>
          </div>
          <div style="display:flex;justify-content:center;margin:10px 0;">
            <canvas id="share-qr-canvas"></canvas>
          </div>
          <hr style="border:none;border-top:1px solid #ebd9c0;margin:12px 0;" />
          <label style="font-size:12px;font-weight:700;">다른 기기 섬 열쇠로 불러오기</label>
          <div style="display:flex;gap:6px;margin-top:4px;">
            <input class="input-field" placeholder="예: star-mint-cloud-wave-shell-moon" id="input-load-key" />
            <button class="btn btn-accent" id="btn-load-key">불러오기</button>
          </div>
        </div>
      </div>
    `;

    const qrCanvas = this.modalRoot.querySelector('#share-qr-canvas') as HTMLCanvasElement | null;
    if (qrCanvas) {
      void QRCode.toCanvas(qrCanvas, shareUrl, { width: 150, margin: 1 }).catch(() => {});
    }

    this.modalRoot.querySelector('#btn-close-modal')?.addEventListener('click', () => this.closeModal());
    this.modalRoot.querySelector('#btn-copy-link')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(shareUrl);
        this.showToast('공유 링크를 복사했어요!');
      } catch {
        this.showToast('복사 권한이 없어 직접 복사해 주세요.');
      }
    });
    this.modalRoot.querySelector('#btn-native-share')?.addEventListener('click', async () => {
      if (navigator.share) {
        try {
          await navigator.share({ title: '말랑이 섬', text: '내 말랑이 섬에 놀러와!', url: shareUrl });
        } catch {
          // cancelled
        }
      } else {
        this.showToast('이 브라우저에서는 공유 링크 복사를 이용해 주세요.');
      }
    });
    this.modalRoot.querySelector('#btn-toggle-sound')?.addEventListener('click', () => {
      const next = !gameStore.getState().settings.sound;
      gameStore.setSoundEnabled(next);
      soundEngine.setEnabled(next);
      this.openShareModal();
    });
    this.modalRoot.querySelector('#btn-load-key')?.addEventListener('click', async () => {
      const input = (this.modalRoot.querySelector('#input-load-key') as HTMLInputElement).value.trim();
      if (!input) return;
      const res = await saveManager.loadFromCloudWithKey(input);
      if (res.status === 'ok') {
        gameStore.setIslandKey(input);
        gameStore.replaceState(res.save, true);
        this.showToast('섬 데이터를 불러왔어요!');
        this.closeModal();
      } else if (res.status === 'unconfigured') {
        this.showToast('세이브 서버가 연결되지 않았어요. 공유 링크를 사용해 주세요.');
      } else {
        this.showToast('해당 섬 열쇠를 찾을 수 없어요.');
      }
    });
  }

  openConflictModal(local: SaveData, remote: SaveData): void {
    const localFurn = local.house.furniture.length;
    const remoteFurn = remote.house.furniture.length;
    this.modalRoot.innerHTML = `
      <div class="modal-backdrop interactive">
        <div class="modal-card">
          <div class="modal-header">
            <h2 class="modal-title">⚠️ 세이브 충돌</h2>
          </div>
          <p class="item-card-meta">두 기기에서 동시에 저장되었어요. 유지할 섬을 골라주세요.</p>
          <div class="grid-list" style="margin-top:10px;">
            <div class="item-card">
              <div class="item-card-title">이 기기 (rev ${local.rev})</div>
              <div class="item-card-meta">🪙 ${local.player.coins} · 🪑 ${localFurn}개</div>
              <div class="item-card-meta">${local.savedAt.slice(0, 16)}</div>
              <button class="btn btn-primary" id="btn-keep-local">이 기기 유지</button>
            </div>
            <div class="item-card">
              <div class="item-card-title">서버 (rev ${remote.rev})</div>
              <div class="item-card-meta">🪙 ${remote.player.coins} · 🪑 ${remoteFurn}개</div>
              <div class="item-card-meta">${remote.savedAt.slice(0, 16)}</div>
              <button class="btn btn-accent" id="btn-keep-remote">서버 불러오기</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.modalRoot.querySelector('#btn-keep-local')?.addEventListener('click', () => {
      saveManager.markRemoteAccepted(remote);
      void saveManager.syncToCloud(local);
      this.closeModal();
    });
    this.modalRoot.querySelector('#btn-keep-remote')?.addEventListener('click', () => {
      gameStore.replaceState(remote, true);
      this.closeModal();
    });
  }

  setFurnitureToolbar(
    visible: boolean,
    opts?: {
      selectedItemId: string | null;
      rot: 0 | 1 | 2 | 3;
      onSelectItem: (itemId: string | null) => void;
      onRotate: () => void;
      onExitHouse: () => void;
    }
  ): void {
    if (!visible || !opts) {
      this.furnitureToolbar.innerHTML = '';
      this.furnitureToolbar.className = '';
      return;
    }

    const state = gameStore.getState();
    const furnItems = state.inventory.filter((s) => Boolean(getFurnitureById(s.itemId)));
    const buttons = furnItems
      .map((s) => {
        const def = getFurnitureById(s.itemId)!;
        const active = opts.selectedItemId === s.itemId ? 'btn-primary' : '';
        return `<button class="btn ${active}" data-pick-furn="${s.itemId}">${def.name}(${s.count})</button>`;
      })
      .join('');

    this.furnitureToolbar.className = isDebugUrl()
      ? 'furniture-toolbar with-debug interactive'
      : 'furniture-toolbar interactive';
    this.furnitureToolbar.innerHTML = `
      ${buttons || '<span class="item-card-meta">가방에 가구가 없어요</span>'}
      <button class="btn btn-accent" id="btn-rot-furn">🔄 회전 (${opts.rot * 90}°)</button>
      <button class="btn btn-pink" id="btn-exit-house">🚪 나가기</button>
    `;

    this.furnitureToolbar.querySelectorAll('[data-pick-furn]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = (el as HTMLElement).dataset.pickFurn!;
        opts.onSelectItem(opts.selectedItemId === id ? null : id);
      });
    });
    this.furnitureToolbar.querySelector('#btn-rot-furn')?.addEventListener('click', opts.onRotate);
    this.furnitureToolbar.querySelector('#btn-exit-house')?.addEventListener('click', opts.onExitHouse);
  }
}

export const uiOverlay = new UIOverlay();
