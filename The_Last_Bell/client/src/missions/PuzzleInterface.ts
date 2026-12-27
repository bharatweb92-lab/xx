/**
 * V0.5 — the puzzle panel: ten mechanics, one interface.
 *
 * Works with a mouse, a keyboard and a touchscreen at any aspect ratio:
 *   · every control is a real <button> (tab-reachable, Enter/Space activate);
 *   · arrow keys move a focus ring inside grid puzzles, Space/Enter rotates;
 *   · drag-and-drop is NOT required anywhere — tap-to-place works everywhere;
 *   · documents scroll and zoom with normal browser zoom, and use system font
 *     sizes so a phone in landscape stays readable.
 *
 * The panel is a VIEW. Every action is sent to the server (`puzzleAction`) and
 * the panel re-renders from the `puzzleView` the server sends back. Nothing here
 * knows the answer.
 */
import {
  SYMBOL_LABELS,
  type AssemblyPart,
  type AssemblySlot,
  type DocSheet,
  type PipeCell,
  type PuzzleAction,
  type PuzzleView,
  type SymbolShape,
  type TileCell,
} from '../../../shared/puzzles/PuzzleTypes.js';

/** A tiny inline SVG per symbol — distinct silhouettes, never colour-dependent. */
export function symbolSvg(symbol: SymbolShape, size = 26): string {
  const s = size;
  const stroke = 'currentColor';
  const common = `fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
  switch (symbol) {
    case 'bell':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="M6 17h12l-1.6-3V9a4.4 4.4 0 0 0-8.8 0v5L6 17Z"/><path d="M10.5 20a1.6 1.6 0 0 0 3 0"/></svg>`;
    case 'eye':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>`;
    case 'key':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><circle cx="8" cy="8" r="3.4"/><path d="m10.6 10.6 8 8M16 16l2-2M18.6 18.6l2-2"/></svg>`;
    case 'star':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="m12 3 2.7 5.7 6.1.8-4.5 4.2 1.2 6-5.5-3-5.5 3 1.2-6L3.2 9.5l6.1-.8Z"/></svg>`;
    case 'crescent':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="M16.5 4a8.5 8.5 0 1 0 0 16 9.5 9.5 0 0 1 0-16Z"/></svg>`;
    case 'triangle':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="M12 4 21 20H3Z"/></svg>`;
    case 'square':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><rect x="4.5" y="4.5" width="15" height="15" rx="1.6"/></svg>`;
    case 'circle':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><circle cx="12" cy="12" r="7.6"/></svg>`;
    case 'cross':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="M12 4v16M4 12h16"/></svg>`;
    case 'spiral':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="M12 12a2.5 2.5 0 1 0 2.5 2.5A5 5 0 0 0 9.5 9.5 7.5 7.5 0 0 0 2.5 17"/></svg>`;
    case 'diamond':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="M12 3 21 12l-9 9L3 12Z"/></svg>`;
    case 'arrow':
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><path d="M4 12h14M13 7l5 5-5 5"/></svg>`;
    default:
      return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" ${common}><circle cx="12" cy="12" r="7"/></svg>`;
  }
}

/** Tile glyph drawing for the rotation puzzles. */
function tileSvg(cell: TileCell, px: number): string {
  const mid = px / 2;
  const paths: Record<TileCell['glyph'], string> = {
    line: `M${mid} 2V${px - 2}`,
    corner: `M${mid} 2V${mid}H${px - 2}`,
    tee: `M${mid} 2V${px - 2}M${mid} ${mid}H2`,
    blank: '',
  };
  return `<svg width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><g transform="rotate(${cell.rot * 90} ${mid} ${mid})"><path d="${paths[cell.glyph]}"/></g></svg>`;
}

function pipeSvg(cell: PipeCell, px: number): string {
  const mid = px / 2;
  const e = 2;
  const paths: Record<PipeCell['kind'], string> = {
    straight: `M${mid} ${e}V${px - e}`,
    elbow: `M${mid} ${e}V${mid}H${px - e}`,
    tee: `M${mid} ${e}V${px - e}M${mid} ${mid}H${e}`,
    source: `M${mid} ${e}V${px - e}`,
    sink: `M${mid} ${e}V${px - e}`,
    blocked: '',
  };
  const fill = cell.kind === 'blocked' ? `<rect x="3" y="3" width="${px - 6}" height="${px - 6}" fill="rgba(255,120,90,.22)"/>` : '';
  const tint = cell.kind === 'source' ? '#7ee0a0' : cell.kind === 'sink' ? '#8fd3ff' : 'currentColor';
  return `<svg width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" ${fill} fill="none" stroke="${tint}" stroke-width="5" stroke-linecap="square"><g transform="rotate(${cell.rot * 90} ${mid} ${mid})"><path d="${paths[cell.kind]}"/></g></svg>`;
}

export class PuzzleInterface {
  private styleEl: HTMLStyleElement;
  private root: HTMLDivElement;
  private panel: HTMLDivElement;
  private titleEl: HTMLDivElement;
  private promptEl: HTMLDivElement;
  private bodyEl: HTMLDivElement;
  private clueEl: HTMLDivElement;
  private footEl: HTMLDivElement;
  private view: PuzzleView | null = null;
  private onAction: (action: PuzzleAction) => void = () => undefined;
  private onClose: () => void = () => undefined;
  private focusIndex = 0;
  private gridCols = 0;
  private memoryReplay = 0;
  private memoryTimer = 0;
  private memoryHidden = true;
  private tileOrder: SymbolShape[] = [];
  private open = false;

  constructor() {
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = `
      .pz-wrap { position: fixed; inset: 0; z-index: 60; display: none; align-items: center; justify-content: center;
        background: rgba(4,5,8,.72); backdrop-filter: blur(3px); padding: 12px; }
      .pz-wrap.open { display: flex; }
      .pz { width: min(720px, 96vw); max-height: 92vh; overflow: auto; border-radius: 14px;
        background: linear-gradient(180deg, #14171d, #0d1015); border: 1px solid rgba(255,210,122,.22);
        color: #ece7db; font: 14px/1.45 system-ui, sans-serif; box-shadow: 0 24px 70px rgba(0,0,0,.6); }
      .pz header { padding: 12px 16px 8px; border-bottom: 1px solid rgba(255,255,255,.08); }
      .pz h3 { margin: 0; font-size: 15px; letter-spacing: .04em; color: #ffd27a; }
      .pz .prompt { margin-top: 5px; opacity: .8; font-size: 12.5px; }
      .pz .body { padding: 14px 16px; display: grid; gap: 12px; }
      .pz .clues { border-top: 1px solid rgba(255,255,255,.08); padding: 10px 16px; font-size: 12.5px; }
      .pz .clues b { color: #ffd27a; font-weight: 600; font-size: 10px; letter-spacing: .14em; text-transform: uppercase; display: block; }
      .pz .clue { margin: 5px 0; opacity: .88; }
      .pz .pzfoot { display: flex; gap: 8px; align-items: center; padding: 10px 16px 14px;
        border-top: 1px solid rgba(255,255,255,.08); flex-wrap: wrap; }
      .pz .fb { flex: 1; min-width: 140px; font-size: 12.5px; opacity: .85; }
      .pz button { font: inherit; color: inherit; background: #1d222b; border: 1px solid rgba(255,255,255,.14);
        border-radius: 9px; padding: 9px 13px; cursor: pointer; touch-action: manipulation; }
      .pz button:hover, .pz button:focus-visible { border-color: rgba(255,210,122,.6); outline: none; }
      .pz button.primary { background: #2a2114; border-color: rgba(255,210,122,.5); color: #ffd27a; }
      .pz button:disabled { opacity: .45; cursor: default; }
      .pz .grid { display: grid; gap: 6px; justify-content: center; }
      .pz .cell { width: 56px; height: 56px; display: grid; place-items: center; color: #cfd8e3;
        background: #171b22; border-radius: 8px; border: 1px solid rgba(255,255,255,.1); }
      .pz .cell.focus { border-color: #ffd27a; box-shadow: 0 0 0 2px rgba(255,210,122,.25) inset; }
      .pz .cell.blocked { cursor: default; }
      .pz .symbols { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
      .pz .sym { width: 58px; height: 58px; display: grid; place-items: center; }
      .pz .slots { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; margin-top: 10px; }
      .pz .slot { width: 52px; height: 52px; border-radius: 8px; border: 1px dashed rgba(255,255,255,.25);
        display: grid; place-items: center; }
      .pz .slot.filled { border-style: solid; border-color: rgba(255,210,122,.5); }
      .pz .pad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; justify-content: center; max-width: 260px; margin: 0 auto; }
      .pz .pad button { font-size: 20px; padding: 12px 0; }
      .pz .combo { display: flex; gap: 8px; justify-content: center; font-variant-numeric: tabular-nums; }
      .pz .combo span { width: 34px; height: 44px; border-radius: 7px; background: #171b22;
        display: grid; place-items: center; font-size: 20px; border: 1px solid rgba(255,255,255,.12); }
      .pz .docs { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
      .pz .doc { background: #1a1f27; border-radius: 9px; padding: 10px 12px; border: 1px solid rgba(255,255,255,.1); }
      .pz .doc h5 { margin: 0 0 6px; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: #ffd27a; }
      .pz .doc p { margin: 2px 0; font-size: 12.5px; opacity: .9; }
      .pz .dial { display: flex; align-items: center; gap: 10px; justify-content: center; flex-wrap: wrap; }
      .pz .gauge { width: 190px; height: 12px; border-radius: 6px; background: #171b22; position: relative; overflow: hidden; }
      .pz .gauge i { position: absolute; top: 0; bottom: 0; background: #8fd3ff; }
      .pz .gauge b { position: absolute; top: -3px; bottom: -3px; width: 2px; background: #ffd27a; }
      .pz .parts { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
      .pz .housings { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
      .pz .housing { min-height: 62px; border-radius: 9px; border: 1px dashed rgba(255,255,255,.25);
        display: grid; place-items: center; gap: 2px; padding: 6px; }
      .pz .housing.filled { border-style: solid; border-color: rgba(255,210,122,.55); }
      .pz .seq { display: flex; gap: 6px; justify-content: center; min-height: 54px; align-items: center; }
      .pz .seq i { width: 42px; height: 42px; border-radius: 8px; background: #171b22; display: grid; place-items: center; }
      .pz .swatchSel { color: #ffd27a; }
      @media (max-width: 560px) {
        .pz .cell { width: 44px; height: 44px; }
        .pz header { padding: 10px 12px 6px; }
        .pz .body { padding: 10px 12px; }
        .pz .sym { width: 48px; height: 48px; }
      }
    `;
    document.head.appendChild(this.styleEl);
    this.root = document.createElement('div');
    this.root.className = 'pz-wrap';
    this.panel = document.createElement('div');
    this.panel.className = 'pz';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    const header = document.createElement('header');
    this.titleEl = document.createElement('h3');
    this.promptEl = document.createElement('div');
    this.promptEl.className = 'prompt';
    header.append(this.titleEl, this.promptEl);
    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'body';
    this.clueEl = document.createElement('div');
    this.clueEl.className = 'clues';
    this.footEl = document.createElement('div');
    this.footEl.className = 'pzfoot';
    this.panel.append(header, this.bodyEl, this.clueEl, this.footEl);
    this.root.appendChild(this.panel);
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
  }

  setOnAction(cb: (action: PuzzleAction) => void): void {
    this.onAction = cb;
  }

  setOnClose(cb: () => void): void {
    this.onClose = cb;
  }

  isOpen(): boolean {
    return this.open;
  }

  /** The puzzle currently on screen ('' when closed). */
  get id(): string {
    return this.view?.id ?? '';
  }

  openWith(view: PuzzleView): void {
    this.view = view;
    this.open = true;
    this.focusIndex = 0;
    this.memoryHidden = true;
    this.memoryTimer = 0;
    this.memoryReplay = 0;
    this.tileOrder = view.payload.symbols ? [...view.payload.symbols] : [];
    this.root.classList.add('open');
    this.render();
    // Start the memory demonstration after the panel is on screen.
    if (view.kind === 'memory' && !view.solved) this.memoryTimer = 1.2;
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.root.classList.remove('open');
    this.onClose();
  }

  /** Re-render from the server's view (called on every `puzzleView`). */
  update(view: PuzzleView): void {
    const samePuzzle = this.view?.id === view.id;
    this.view = view;
    if (view.solved) {
      this.render();
      window.setTimeout(() => {
        if (this.view?.id === view.id && this.view.solved) this.close();
      }, 1400);
      return;
    }
    if (!samePuzzle) this.tileOrder = view.payload.symbols ? [...view.payload.symbols] : this.tileOrder;
    this.render();
  }

  /** Keyboard: arrows move focus, Enter/Space activate, Esc closes. */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.open || !this.view) return false;
    if (e.code === 'Escape') {
      e.preventDefault();
      this.close();
      return true;
    }
    const gridKinds = ['rotateTile', 'pipes', 'sliding'];
    if (gridKinds.includes(this.view.kind)) {
      const cols = this.view.payload.tileSize ?? this.view.payload.pipeSize ?? this.view.payload.slideSize ?? 0;
      this.gridCols = cols;
      let moved = false;
      if (e.code === 'ArrowRight') {
        this.focusIndex = Math.min(cols * cols - 1, this.focusIndex + 1);
        moved = true;
      } else if (e.code === 'ArrowLeft') {
        this.focusIndex = Math.max(0, this.focusIndex - 1);
        moved = true;
      } else if (e.code === 'ArrowDown') {
        this.focusIndex = Math.min(cols * cols - 1, this.focusIndex + cols);
        moved = true;
      } else if (e.code === 'ArrowUp') {
        this.focusIndex = Math.max(0, this.focusIndex - cols);
        moved = true;
      } else if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (this.view.kind === 'sliding') this.onAction({ type: 'move', index: this.focusIndex });
        else this.onAction({ type: 'rotate', index: this.focusIndex, dir: e.shiftKey ? -1 : 1 });
        moved = true;
      }
      if (moved) {
        e.preventDefault();
        this.render();
        return true;
      }
    }
    if (e.code === 'KeyR' && ['rotateTile', 'pipes', 'sliding', 'assembly'].includes(this.view.kind)) {
      e.preventDefault();
      this.onAction({ type: 'reset' });
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ render

  private button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.innerHTML = label;
    b.addEventListener('click', onClick);
    return b;
  }

  private render(): void {
    const view = this.view;
    if (!view) return;
    this.titleEl.textContent = view.title;
    this.promptEl.textContent = view.prompt;
    this.bodyEl.innerHTML = '';
    const disabled = view.lockedFor > 0;

    switch (view.kind) {
      case 'rotateTile':
      case 'pipes':
        this.renderRotation(view, disabled);
        break;
      case 'sliding':
        this.renderSliding(view, disabled);
        break;
      case 'safe':
        this.renderSafe(view, disabled);
        break;
      case 'symbolMatch':
        this.renderSymbolMatch(view, disabled);
        break;
      case 'memory':
        this.renderMemory(view, disabled);
        break;
      case 'cooperative':
        this.renderCooperative(view, disabled);
        break;
      case 'documents':
        this.renderDocuments(view, disabled);
        break;
      case 'signal':
        this.renderSignal(view, disabled);
        break;
      case 'assembly':
        this.renderAssembly(view, disabled);
        break;
    }

    // Clues the team has earned.
    this.clueEl.innerHTML = '';
    if (view.clues.length) {
      const title = document.createElement('b');
      title.textContent = 'Clues found';
      this.clueEl.appendChild(title);
      for (const clue of view.clues) {
        const line = document.createElement('div');
        line.className = 'clue';
        line.textContent = clue.roomId ? `${clue.text} (${clue.roomId})` : clue.text;
        this.clueEl.appendChild(line);
      }
    } else {
      const none = document.createElement('div');
      none.className = 'clue';
      none.textContent = 'No clues yet — search the rooms this mechanism serves.';
      this.clueEl.appendChild(none);
    }

    // Footer: feedback + close.
    this.footEl.innerHTML = '';
    const fb = document.createElement('div');
    fb.className = 'fb';
    fb.textContent = view.feedback || (disabled ? `Locked for ${Math.ceil(view.lockedFor)}s` : '');
    this.footEl.appendChild(fb);
    if (['rotateTile', 'pipes', 'sliding', 'assembly'].includes(view.kind)) {
      this.footEl.appendChild(this.button('Reset (R)', () => this.onAction({ type: 'reset' })));
    }
    this.footEl.appendChild(this.button('Step back (Esc)', () => this.close()));
  }

  private grid(size: number, cells: HTMLElement[]): HTMLDivElement {
    const grid = document.createElement('div');
    grid.className = 'grid';
    grid.style.gridTemplateColumns = `repeat(${size}, auto)`;
    for (const cell of cells) grid.appendChild(cell);
    return grid;
  }

  private renderRotation(view: PuzzleView, disabled: boolean): void {
    const isPipes = view.kind === 'pipes';
    const size = (isPipes ? view.payload.pipeSize : view.payload.tileSize) ?? 4;
    const cells: HTMLElement[] = [];
    const list: (TileCell | PipeCell)[] = isPipes ? view.payload.pipes ?? [] : view.payload.tiles ?? [];
    list.forEach((cell, index) => {
      const el = document.createElement('button');
      el.type = 'button';
      const blockedCell = isPipes && (cell as PipeCell).kind === 'blocked';
      el.className = `cell${index === this.focusIndex ? ' focus' : ''}${blockedCell ? ' blocked' : ''}`;
      const px = 52;
      el.innerHTML = isPipes ? pipeSvg(cell as PipeCell, px) : tileSvg(cell as TileCell, px);
      el.setAttribute('aria-label', `tile ${index + 1}`);
      if (!disabled && !(isPipes && ((cell as PipeCell).kind === 'blocked' || (cell as PipeCell).kind === 'source' || (cell as PipeCell).kind === 'sink'))) {
        el.addEventListener('click', () => {
          this.focusIndex = index;
          this.onAction({ type: 'rotate', index, dir: 1 });
        });
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this.onAction({ type: 'rotate', index, dir: -1 });
        });
      }
      cells.push(el);
    });
    this.bodyEl.appendChild(this.grid(size, cells));
    const hint = document.createElement('div');
    hint.style.cssText = 'text-align:center;opacity:.6;font-size:12px';
    hint.textContent = 'Tap to turn clockwise · right-click or Shift for anti-clockwise · arrows + Space also work';
    this.bodyEl.appendChild(hint);
  }

  private renderSliding(view: PuzzleView, disabled: boolean): void {
    const size = view.payload.slideSize ?? 3;
    const blocks = view.payload.blocks ?? [];
    const cells: HTMLElement[] = [];
    blocks.forEach((value, index) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `cell${index === this.focusIndex ? ' focus' : ''}`;
      el.style.opacity = value === 0 ? '0.25' : '1';
      el.textContent = value === 0 ? '' : String(value);
      el.style.fontSize = '18px';
      el.setAttribute('aria-label', value === 0 ? 'gap' : `block ${value}`);
      if (!disabled && value !== 0) el.addEventListener('click', () => this.onAction({ type: 'move', index }));
      cells.push(el);
    });
    this.bodyEl.appendChild(this.grid(size, cells));
    const hint = document.createElement('div');
    hint.style.cssText = 'text-align:center;opacity:.6;font-size:12px';
    hint.textContent = 'Move any block beside the gap · arrows move the cursor · R resets';
    this.bodyEl.appendChild(hint);
  }

  private renderSafe(view: PuzzleView, disabled: boolean): void {
    const digits = view.payload.digits ?? 3;
    let value = '';
    const combo = document.createElement('div');
    combo.className = 'combo';
    const cells: HTMLSpanElement[] = [];
    for (let i = 0; i < digits; i++) {
      const cell = document.createElement('span');
      cell.textContent = '–';
      cells.push(cell);
      combo.appendChild(cell);
    }
    this.bodyEl.appendChild(combo);
    const draw = () => {
      cells.forEach((c, i) => (c.textContent = value[i] ?? '–'));
    };
    const pad = document.createElement('div');
    pad.className = 'pad';
    for (let n = 1; n <= 9; n++) {
      pad.appendChild(
        this.button(String(n), () => {
          if (value.length < digits) value += String(n);
          draw();
        }),
      );
    }
    pad.appendChild(
      this.button('⌫', () => {
        value = value.slice(0, -1);
        draw();
      }),
    );
    pad.appendChild(
      this.button('0', () => {
        if (value.length < digits) value += '0';
        draw();
      }),
    );
    pad.appendChild(
      this.button('✓', () => {
        if (value.length === digits) this.onAction({ type: 'enter', value });
      }, 'primary'),
    );
    this.bodyEl.appendChild(pad);
    const apply = document.createElement('div');
    apply.style.cssText = 'text-align:center;margin-top:6px';
    apply.appendChild(
      this.button('Enter combination', () => {
        if (value.length === digits) this.onAction({ type: 'enter', value });
      }, 'primary'),
    );
    if (disabled) {
      pad.querySelectorAll('button').forEach((b) => ((b as HTMLButtonElement).disabled = true));
    }
    this.bodyEl.appendChild(apply);
  }

  private renderSymbolMatch(view: PuzzleView, disabled: boolean): void {
    const pad = view.payload.symbols ?? [];
    const slots = view.payload.slots ?? pad.length;
    const chosen: SymbolShape[] = (this.chosenOrder = []);
    const slotRow = document.createElement('div');
    slotRow.className = 'slots';
    const slotEls: HTMLDivElement[] = [];
    for (let i = 0; i < slots; i++) {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slotEls.push(slot);
      slotRow.appendChild(slot);
    }
    const draw = () => {
      slotEls.forEach((el, i) => {
        const symbol = chosen[i];
        el.className = `slot${symbol ? ' filled' : ''}`;
        el.innerHTML = symbol ? symbolSvg(symbol, 26) : '';
      });
    };
    this.bodyEl.appendChild(slotRow);
    const row = document.createElement('div');
    row.className = 'symbols';
    for (const symbol of pad) {
      const b = this.button(symbolSvg(symbol, 26), () => {
        if (chosen.length >= slots) chosen.shift();
        chosen.push(symbol);
        draw();
      }, 'sym');
      b.setAttribute('aria-label', SYMBOL_LABELS[symbol]);
      row.appendChild(b);
    }
    this.bodyEl.appendChild(row);
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:center;margin-top:6px';
    actions.append(
      this.button('Clear', () => {
        chosen.length = 0;
        draw();
      }),
      this.button('Press the lock', () => this.onAction({ type: 'order', order: [...chosen] }), 'primary'),
    );
    this.bodyEl.appendChild(actions);
    void disabled;
  }

  private chosenOrder: SymbolShape[] = [];

  private renderMemory(view: PuzzleView, disabled: boolean): void {
    const seq = view.payload.symbols ?? [];
    const slots = view.payload.slots ?? seq.length;
    const input: SymbolShape[] = [];
    const seqRow = document.createElement('div');
    seqRow.className = 'seq';
    this.bodyEl.appendChild(seqRow);
    const inputRow = document.createElement('div');
    inputRow.className = 'seq';
    this.bodyEl.appendChild(inputRow);

    const drawSeq = (visible: boolean) => {
      seqRow.innerHTML = '';
      const order = this.memoryOrder(view);
      for (let i = 0; i < order.length; i++) {
        const cell = document.createElement('i');
        const symbol = visible ? order[i] : null;
        cell.innerHTML = symbol ? symbolSvg(symbol, 24) : '<span style="opacity:.35">?</span>';
        seqRow.appendChild(cell);
      }
    };
    const drawInput = () => {
      inputRow.innerHTML = '';
      for (let i = 0; i < slots; i++) {
        const cell = document.createElement('i');
        cell.innerHTML = input[i] ? symbolSvg(input[i], 24) : '';
        inputRow.appendChild(cell);
      }
    };
    drawSeq(!this.memoryHidden);
    drawInput();
    const row = document.createElement('div');
    row.className = 'symbols';
    for (const symbol of seq) {
      const b = this.button(symbolSvg(symbol, 26), () => {
        if (input.length >= slots) return;
        input.push(symbol);
        drawInput();
      }, 'sym');
      b.setAttribute('aria-label', SYMBOL_LABELS[symbol]);
      row.appendChild(b);
    }
    this.bodyEl.appendChild(row);
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:center;margin-top:6px';
    actions.append(
      this.button('Replay', () => {
        this.memoryHidden = false;
        this.memoryReplay = 0;
        this.memoryTimer = 0;
        drawSeq(true);
      }),
      this.button('Clear', () => {
        input.length = 0;
        drawInput();
      }),
      this.button('Submit', () => this.onAction({ type: 'input', sequence: [...input] }), 'primary'),
    );
    this.bodyEl.appendChild(actions);
    void disabled;
  }

  /** The memory sequence comes from the server's clue-free display order. */
  private memoryOrder(view: PuzzleView): SymbolShape[] {
    return (view.payload.symbols ?? []).slice(0, view.payload.slots ?? 0);
  }

  private renderCooperative(view: PuzzleView, disabled: boolean): void {
    const info = document.createElement('div');
    info.style.cssText = 'text-align:center;opacity:.85;font-size:12.5px;margin-bottom:6px';
    info.textContent =
      view.payload.symbols && view.payload.symbols.length > 0
        ? 'You can see the sequence. Say it out loud, or press the numbered quick-messages below.'
        : 'You have the buttons. Ask your partner for the order.';
    this.bodyEl.appendChild(info);
    const seqRow = document.createElement('div');
    seqRow.className = 'seq';
    const shown = view.payload.symbols ?? [];
    for (const symbol of shown) {
      const cell = document.createElement('i');
      cell.innerHTML = symbolSvg(symbol, 24);
      cell.setAttribute('aria-label', SYMBOL_LABELS[symbol]);
      seqRow.appendChild(cell);
    }
    this.bodyEl.appendChild(seqRow);
    const input: SymbolShape[] = [];
    const inputRow = document.createElement('div');
    inputRow.className = 'seq';
    this.bodyEl.appendChild(inputRow);
    const drawInput = () => {
      inputRow.innerHTML = '';
      const size = view.payload.slots ?? 0;
      for (let i = 0; i < size; i++) {
        const cell = document.createElement('i');
        cell.innerHTML = input[i] ? symbolSvg(input[i], 24) : '';
        inputRow.appendChild(cell);
      }
    };
    drawInput();
    const row = document.createElement('div');
    row.className = 'symbols';
    const options = shown.length ? shown : [];
    for (const symbol of options) {
      const b = this.button(
        `${symbolSvg(symbol, 24)}`,
        () => {
          if (view.payload.slots && input.length >= view.payload.slots) return;
          input.push(symbol);
          drawInput();
        },
        'sym',
      );
      b.setAttribute('aria-label', SYMBOL_LABELS[symbol]);
      row.appendChild(b);
    }
    if (options.length) this.bodyEl.appendChild(row);
    if (shown.length) {
      const quick = document.createElement('div');
      quick.style.cssText = 'display:flex;gap:6px;justify-content:center;flex-wrap:wrap;margin-top:6px';
      shown.forEach((symbol, i) => {
        quick.appendChild(this.button(`${i + 1}: ${SYMBOL_LABELS[symbol]}`, () => undefined));
      });
      this.bodyEl.appendChild(quick);
    }
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:center;margin-top:8px';
    actions.append(
      this.button('Clear', () => {
        input.length = 0;
        drawInput();
      }),
      this.button('Send to console', () => this.onAction({ type: 'input', sequence: [...input] }), 'primary'),
    );
    this.bodyEl.appendChild(actions);
    void disabled;
  }

  private renderDocuments(view: PuzzleView, disabled: boolean): void {
    const docs: DocSheet[] = view.payload.docs ?? [];
    const question = document.createElement('div');
    question.style.cssText = 'font-size:13px;color:#ffd27a';
    question.textContent = view.payload.question ?? 'Find the sheet that does not match.';
    this.bodyEl.appendChild(question);
    const wrap = document.createElement('div');
    wrap.className = 'docs';
    for (const doc of docs) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'doc';
      card.style.textAlign = 'left';
      if (disabled) card.disabled = true;
      card.innerHTML = `<h5>${doc.title}</h5>${doc.lines.map((l) => `<p>${l}</p>`).join('')}`;
      card.addEventListener('click', () => this.onAction({ type: 'answer', option: doc.id }));
      wrap.appendChild(card);
    }
    this.bodyEl.appendChild(wrap);
  }

  private renderSignal(view: PuzzleView, disabled: boolean): void {
    const maxAz = view.payload.azimuthMax ?? 359;
    const maxEl = view.payload.elevationMax ?? 40;
    const tolerance = view.payload.tolerance ?? 8;
    const state = { azimuth: 0, elevation: 0 };
    this.signalState = state;
    const build = (label: string, axis: 'azimuth' | 'elevation', max: number, signed: boolean) => {
      const row = document.createElement('div');
      row.className = 'dial';
      const name = document.createElement('span');
      name.style.cssText = 'width:84px;opacity:.8';
      name.textContent = label;
      const minus = this.button('−', () => this.onAction({ type: 'adjust', axis, delta: signed ? -1 : -1 }));
      const gauge = document.createElement('div');
      gauge.className = 'gauge';
      const fill = document.createElement('i');
      const marker = document.createElement('b');
      gauge.append(fill, marker);
      const plus = this.button('+', () => this.onAction({ type: 'adjust', axis, delta: 1 }));
      const value = document.createElement('span');
      value.style.cssText = 'width:56px;text-align:right;font-variant-numeric:tabular-nums';
      value.textContent = '0';
      row.append(name, minus, gauge, plus, value);
      const update = () => {
        const v = axis === 'azimuth' ? this.signalState.azimuth : this.signalState.elevation;
        const norm = signed ? (v + max) / (max * 2) : v / max;
        fill.style.left = '0';
        fill.style.width = `${Math.max(0, Math.min(1, norm)) * 100}%`;
        marker.style.left = `${Math.max(0, Math.min(1, 0.5)) * 100}%`;
        value.textContent = signed && v > 0 ? `+${v}` : String(v);
      };
      update();
      gaugeStyles.set(axis, update);
      if (disabled) {
        minus.disabled = true;
        plus.disabled = true;
      }
      return row;
    };
    const gaugeStyles = new Map<string, () => void>();
    this.bodyEl.appendChild(build('Azimuth', 'azimuth', maxAz, false));
    if ((view.payload.elevationMax ?? 0) > 0) this.bodyEl.appendChild(build('Elevation', 'elevation', maxEl, true));
    const hint = document.createElement('div');
    hint.style.cssText = 'text-align:center;opacity:.65;font-size:12px';
    hint.textContent = `Click and hold to sweep · the readout says whether you are getting warmer · tolerance ±${tolerance}°`;
    this.bodyEl.appendChild(hint);
    void gaugeStyles;
  }

  private signalState = { azimuth: 0, elevation: 0 };

  private renderAssembly(view: PuzzleView, disabled: boolean): void {
    const slots: AssemblySlot[] = view.payload.assemblySlots ?? [];
    const parts: AssemblyPart[] = view.payload.parts ?? [];
    const placement: Record<string, string> = (this.placement = {});
    const selected = { part: '' };
    const housings = document.createElement('div');
    housings.className = 'housings';
    const partRow = document.createElement('div');
    partRow.className = 'parts';
    const draw = () => {
      housings.innerHTML = '';
      for (const slot of slots) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `housing${placement[slot.id] ? ' filled' : ''}`;
        const part = parts.find((p) => p.id === placement[slot.id]);
        el.innerHTML = `<span style="font-size:11px;opacity:.7">${slot.label}</span>${
          part ? symbolSvg(part.shape, 24) : symbolSvg(slot.accepts, 20)
        }`;
        el.addEventListener('click', () => {
          if (selected.part) this.onAction({ type: 'place', part: selected.part, slot: slot.id });
        });
        housings.appendChild(el);
      }
      partRow.innerHTML = '';
      for (const part of parts) {
        const used = Object.values(placement).includes(part.id);
        const b = this.button(`${symbolSvg(part.shape, 22)}<br><span style="font-size:10px;opacity:.7">${part.label}</span>`, () => {
          selected.part = part.id;
          partRow.querySelectorAll('button').forEach((x) => x.classList.remove('swatchSel'));
          b.classList.add('swatchSel');
        }, `sym${used ? '' : ''}`);
        if (used) b.style.opacity = '0.75';
        partRow.appendChild(b);
      }
    };
    draw();
    this.bodyEl.appendChild(housings);
    this.bodyEl.appendChild(partRow);
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:center;margin-top:8px';
    actions.append(this.button('Commit (nothing is consumed until it fits)', () => this.onAction({ type: 'commit' }), 'primary'));
    this.bodyEl.appendChild(actions);
    void disabled;
  }

  private placement: Record<string, string> = {};

  update2(dt: number): void {
    if (!this.open || !this.view) return;
    void dt;
    // Live lockout countdown without waiting for a server round-trip.
    if (this.view.lockedFor > 0) {
      this.view.lockedFor = Math.max(0, this.view.lockedFor - dt);
      const fb = this.footEl.querySelector('.fb');
      if (fb && this.view.lockedFor > 0) fb.textContent = `Mechanism resetting — ${Math.ceil(this.view.lockedFor)}s`;
    }
    // Memory demonstration window.
    if (this.view.kind === 'memory' && !this.memoryHidden) {
      this.memoryTimer += dt;
      const show = this.view.payload.displayMs ?? 1000;
      if (this.memoryTimer * 1000 > show && this.memoryReplay >= 0) {
        this.memoryReplay++;
        this.memoryTimer = 0;
        if (this.memoryReplay >= 3) {
          this.memoryHidden = true;
          this.memoryReplay = 0;
          this.render();
        }
      }
    }
  }

  dispose(): void {
    this.root.remove();
    this.styleEl.remove();
  }
}
