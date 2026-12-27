import {Lineup} from './core/Lineup.js';
import {Friends} from './core/Friends.js';
/**
 * THE LAST BELL — client entry point. Boots the renderer, settings,
 * profile, audio and UI, then runs the frame loop and orchestrates the
 * menu / lobby / match / results state machine around the authoritative
 * Colyseus room.
 */
import './ui/styles.css';
import * as THREE from 'three';
import { GAME_VERSION, MatchState } from '../../shared/constants.js';
import { PRESETS, loadSettings, saveSettings, type GameSettings } from '../../shared/configuration.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { PerfMonitor, PerfTracker } from './core/Perf.js';
import { CctvFeed } from './world/CctvFeed.js';
import { NAV_STATS } from '../../shared/navigation.js';
const navStats = () => (typeof NAV_STATS === 'function' ? NAV_STATS() : { perLevel: { ground: 0 }, stairLinks: 0 });
import { loadProfile, saveProfile, type ProfileData } from './core/Profile.js';
import { GameApp } from './core/GameApp.js';
import { Renderer } from './rendering/Renderer.js';
import { World } from './world/World.js';
import { InputManager } from './player/Input.js';
import { MobileControls } from './ui/MobileControls.js';
import { UI } from './ui/UI.js';
import { Hud } from './ui/Hud.js';
import { NetClient } from './multiplayer/NetClient.js';
import type { RoleMessage } from '../../shared/types.js';

// ---------------------------------------------------------------------------
// Boot screen helpers
// ---------------------------------------------------------------------------

const bootScreen = document.getElementById('boot-screen')!;
const bootFill = document.getElementById('boot-fill')!;
const bootStatus = document.getElementById('boot-status')!;

function setBoot(pct: number, text: string): void {
  bootFill.style.width = `${pct}%`;
  bootStatus.textContent = text;
}

function hideBoot(): void {
  bootScreen.classList.add('hidden');
  window.setTimeout(() => bootScreen.remove(), 700);
}

// ---------------------------------------------------------------------------
// Application
// ---------------------------------------------------------------------------

type AppMode = 'menu' | 'connecting' | 'lobby' | 'game' | 'results';

class App {
  settings: GameSettings = loadSettings();
  profile: ProfileData = loadProfile();
  private friends:Friends;
  private lineup?:Lineup;
  mode: AppMode = 'menu';
  renderer: Renderer;
  world: World;
  audio: AudioEngine;
  input: InputManager;
  mobile: MobileControls;
  ui: UI;
  hud: Hud;
  net: NetClient;
  game: GameApp;
  perf = new PerfTracker();
  perfMonitor: PerfMonitor;
  private cctv: CctvFeed | null = null;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private serverOnline = false;
  private reconnectAttempts = 0;
  private retryEpoch=0;
  /** Latest private role message (used to re-show the reveal on reconnect). */
  private pendingRole: RoleMessage | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas, this.settings);
    this.world = new World(this.settings, window.innerWidth / Math.max(1, window.innerHeight));
    this.audio = new AudioEngine(this.settings.audio);
    this.audio.subtitlesEnabled = this.settings.accessibility.subtitles;
    this.audio.setJumpscareIntensity(this.settings.accessibility.jumpscareIntensity);
    this.world.onLightning = () => this.audio.play('thunder', { volume: 0.5, subtitle: true });

    const uiRoot = document.getElementById('ui-root')!;

    this.input = new InputManager(canvas, this.settings.controls, {
      onLook: () => undefined,
      onPause: () => this.onPauseKey(),
      onQuickChat: () => {
        if (this.mode === 'game') this.hud.toggleQuick();
      },
      onChat: () => {
        if (this.mode === 'game') this.hud.toggleChat();
      },
      onObjectives: () => {
        if (this.mode === 'game') this.hud.showObjectives();
      },
      onToggleNav: () => this.onDebugKey({ key: 'F9' } as KeyboardEvent),
      onInputModeChanged: (touch: boolean) => {
        this.mobile.setVisible(touch);
        if (!touch) this.input.requestLock();
      },
      onUseTool: (tool) => {
        if (this.mode === 'game') this.game.useTool(tool);
      },
      onJournal: () => {
        if (this.mode === 'game') this.game.toggleJournal();
      },
      onMissionJournal: () => {
        if (this.mode === 'game') this.game.toggleMissionJournal();
      },
      onUiKey: (e) => {
        if (this.mode !== 'game') return false;
        // Puzzle panel and journal are modal: they get the key first.
        if (this.game.handleMissionUiKey(e)) return true;
        return false;
      },
      onToggleAiDebug: () => {
        if (this.mode === 'game') this.game.toggleAiDebug();
      },
      onTogglePerf: () => {
        this.settings.showPerfMonitor = !this.settings.showPerfMonitor;
        saveSettings(this.settings);
        this.perfMonitor.setVisible(this.settings.showPerfMonitor);
      },
      onAnyInput: () => this.audio.init(),
    });

    this.mobile = new MobileControls(uiRoot, this.input, this.settings.controls, {
      onPause: () => this.onPauseKey(),
      onQuick: () => this.hud.toggleQuick(),
      onText:()=>this.hud.toggleChat(),
      onObjectives: () => this.hud.showObjectives(),
      onInteractDown: () => undefined,
      onInteractUp: () => undefined,
      onSlot: (i) => this.game.activateSlot(i),
      onJournal: () => this.game.toggleJournal(),
      onMissionJournal: () => this.game.toggleMissionJournal(),
      onUseTool: (tool) => this.game.useTool(tool),
    });

    this.hud = new Hud(uiRoot, this.settings, {
      onSlotTap: (i) => this.game.activateSlot(i),
      onQuickSend: (i) => this.net.send('quick', { index: i }),
      onChatSend: (text) => this.net.send('chat', { text }),
      onSpectateNext: () => this.game.cycleSpectate(),
    });

    this.ui = new UI(
      uiRoot,
      {
        onPlayOnline: () => this.quickPlay(),
        onCreateRoom: (opts) => void this.createRoom(opts),
        onJoinRoom: (code, name, color) => void this.joinRoom(code, name, color),
        onPractice: (name, color, difficulty) => void this.practice(name, color, difficulty),
        onLeaveRoom: () => this.leaveToMenu('You left the room.'),
        onReady: (ready) => this.net.send('ready', { ready }),
        onStartMatch: () => this.net.send('start'),
        onLobbySettings: (s) => this.net.send('settings', s),
        onVolunteer: (volunteer) => this.net.send('volunteer', { volunteer }),
        onGhostSelect: (targetId) => this.net.send('ghostSelect', { targetId }),
        onKick: (targetId) => this.net.send('kick', { targetId }),
        onRematchVote: (vote, rotate) => this.game.voteRematch(vote, rotate),
        onReturnToLobby: () => this.net.send('toLobby'),
        onToggleSound: () => this.toggleSound(),
        onFullscreen: () => this.toggleFullscreen(),
        onSettingChanged: (s) => this.applySettings(s),
        onNicknameChanged: (name) => {
          this.profile.nickname = name;
          saveProfile(this.profile);
          this.ui.refreshMenu();
        },
        onColorChanged: (color) => {
          this.profile.color = color;
          saveProfile(this.profile);
        },
        onUiClick: () => this.audio.play('uiClick', { volume: 0.5, subtitle: false }),
      },
      this.settings,
      this.profile,
    );
    this.ui.onChatSend = (text) => this.net.send('chat', { text });

    this.net = new NetClient();
    this.friends=new Friends(this.net,this.settings.audio,()=>this.mode,()=>this.profile.nickname||'Student',
      code=>{if(this.mode==='lobby')this.leaveToMenu('');void this.joinRoom(code,this.nickname(),this.profile.color)},()=>void this.quickPlay(),msg=>this.ui.toast(msg));
    this.wireNetEvents();

    this.game = new GameApp({
      world: this.world,
      net: this.net,
      hud: this.hud,
      ui: this.ui,
      audio: this.audio,
      input: this.input,
      mobile: this.mobile,
      settings: this.settings,
      profile: this.profile,
    });
    this.game.onShowResults = () => {
      this.mode = 'results';
      this.mobile.setInMatch(false);
      this.game.showResultsScreen();
    };
    this.game.onLeaveMatch = () => this.leaveToMenu('You left the match.');
    this.game.onBackToLobby = () => {
      this.game.stop();
      this.mode = 'lobby';
      this.mobile.setInMatch(false);
      this.ui.show('lobby');
    };

    this.perfMonitor = new PerfMonitor(uiRoot);
    this.cctv = new CctvFeed(this.renderer.renderer, this.world.scene, uiRoot);
    this.perfMonitor.setVisible(this.settings.showPerfMonitor);

    window.addEventListener('resize', () => {
      this.renderer.resize();
      this.world.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      this.world.camera.updateProjectionMatrix();
    });
    window.addEventListener('beforeunload', () => this.net.leave());
  }

  // ------------------------------------------------------------------
  // Start-up
  // ------------------------------------------------------------------

  async start(): Promise<void> {
    setBoot(20, 'Painting the corridors…');
    await frameDelay();
    this.world.buildMenuWorld();
    setBoot(55, 'Hanging the notice boards…');
    await frameDelay();
    this.ui.refreshMenu();
    this.ui.show('menu');
    this.ui.setServerStatus(false);
    setBoot(80, 'Ringing the bell…');
    this.serverOnline = await this.net.probeServer();
    this.ui.setServerStatus(this.serverOnline);
    window.setInterval(() => {
      void this.net.probeServer().then((ok) => {
        this.serverOnline = ok;
        this.ui.setServerStatus(ok);
      });
    }, 15000);
    setBoot(100, 'Ready.');
    hideBoot();

    // Invite links: /?room=123456 jumps straight into the join screen.
    const params = new URLSearchParams(window.location.search);
    // Optional ?gfx=low|medium|high forces a graphics preset (also used
    // by the automated browser tests and low-end devices).
    const gfx = params.get('gfx');
    if (gfx === 'low' || gfx === 'medium' || gfx === 'high') {
      Object.assign(this.settings.graphics, PRESETS[gfx]);
      saveSettings(this.settings);
      this.applySettings(this.settings);
    }
    const roomCode = params.get('room');
    if (roomCode && /^\d{6}$/.test(roomCode)) {
      this.ui.prefillJoinCode(roomCode);
      this.ui.show('join');
      this.ui.toast(`Room code ${roomCode} detected — enter a nickname and join.`);
    }

    this.loop();
  }

  // ------------------------------------------------------------------
  // Networking flow
  // ------------------------------------------------------------------

  private nickname(): string {
    return this.profile.nickname || `Guest ${Math.floor(Math.random() * 900 + 100)}`;
  }

  async createRoom(opts: { name: string; color: string; maxPlayers: number; difficulty: string; mode: string; escapeMode?: string }): Promise<void> {
    if(this.mode!=='menu'||this.net.connected)return;
    this.mode = 'connecting';
    this.audio.init();
    this.ui.setCreateError('');
    try {
      await this.net.createRoom(opts);
      this.enterLobby(true);
    } catch (err) {
      this.mode = 'menu';
      this.ui.setCreateError(friendlyError(err));
    }
  }

  async joinRoom(code: string, name: string, color: string): Promise<void> {
    if(this.mode!=='menu'||this.net.connected)return;
    this.mode = 'connecting';
    this.audio.init();
    this.ui.setJoinError('');
    try {
      await this.net.joinByCode(code, { name, color });
      this.enterLobby();
    } catch (err) {
      this.mode = 'menu';
      this.ui.setJoinError(friendlyError(err));this.ui.toast(friendlyError(err));
    }
  }

  async practice(name: string, color: string, difficulty: string): Promise<void> {
    if(this.mode!=='menu'||this.net.connected)return;
    this.mode = 'connecting';
    this.audio.init();
    try {
      await this.net.createRoom({ name, color, maxPlayers: 1, difficulty, practice: true });
      this.enterLobby(true);
    } catch (err) {
      this.mode = 'menu';
      this.ui.toast(friendlyError(err));
    }
  }

  async quickPlay(): Promise<void> {
    // PLAY ONLINE = create a room instantly with the saved nickname.
    if(this.mode!=='menu'||this.net.connected)return;
    this.mode = 'connecting';
    this.audio.init();
    this.ui.toast('Creating a room…');
    try {
      await this.net.createRoom({
        name: this.nickname(),
        color: this.profile.color,
        maxPlayers: 6,
        difficulty: 'normal',
      });
      this.enterLobby(true);
    } catch (err) {
      this.mode = 'menu';
      this.ui.toast(friendlyError(err));
    }
  }

  private enterLobby(host=false): void {
    if(host)this.net.send('settings',{
      escapeMode:this.ui.homeMode===1?'dawn':this.ui.homeMode===2?'bus':this.ui.homeMode===3?'helicopter':'door',
      coach:this.ui.homeMode===2,dawn:this.ui.homeMode===1,
    });
    if(this.ui.homeVoice)setTimeout(()=>{if(this.mode==='lobby'&&this.net.state&&!this.net.state.practice)document.querySelector<HTMLButtonElement>('#lobby-voice')?.click()},500);
    this.mode = 'lobby';
    this.net.send('kit',{id:this.profile.kit??0});
    this.ui.hideAll();
    this.ui.show('lobby');
    const render = (): void => {
      try {
        const state = this.net.state;
        if (state && this.mode === 'lobby') this.ui.renderLobby(state, this.net.sessionId);
      } catch {
        /* partial state — the next patch will re-render */
      }
    };
    render();
    // The schema reflection handshake can land a moment after the join
    // resolves — re-render shortly after to pick up the full state.
    window.setTimeout(render, 250);
    window.setTimeout(render, 900);
  }

  private leaveToMenu(message: string): void {
    this.retryEpoch++;
    this.game.stop();
    this.mobile.setInMatch(false);
    this.friends.leaveVoice();this.net.leave();
    this.mode = 'menu';
    this.ui.showReconnect(false);
    this.ui.hideAll();
    this.ui.show('menu');
    this.ui.refreshMenu();
    if (message) this.ui.toast(message);
    if (!this.world.school) this.world.buildMenuWorld();
    else {
      this.world.disposeWorld();
      this.world.buildMenuWorld();
    }
  }

  private wireNetEvents(): void {
    this.net.events = {
      onEvent: (ev) => {
        if (ev.event === 'error' && this.mode === 'lobby') {
          this.ui.toast(ev.message);
          return;
        }
        if (this.mode === 'game') this.game.handleEvent(ev);
        else if (this.mode === 'lobby') {
          if (ev.event === 'playerJoined') this.ui.toast(`${ev.name} joined the room.`);
          else if (ev.event === 'playerLeft') this.ui.toast(`${ev.name} left the room.`);
          else if (ev.event === 'hostChanged') this.ui.toast(`${ev.name} is the new host.`);
          else if (ev.event === 'error') this.ui.toast(ev.message);
          else if (ev.event === 'matchStarted') this.tryStartGame();
        }
      },
      onChat: (msg) => {
        if (this.mode === 'lobby') this.ui.appendLobbyChat(msg.from, msg.text);
        else if (this.mode === 'game') this.game.handleChat(msg);
      },
      onQuick: (msg) => {
        if (this.mode === 'game') this.game.handleQuick(msg);
      },
      onKicked: () => {
        this.leaveToMenu('The host removed you from the room.');
      },
      onStateChange: (state) => {
        if (this.mode === 'lobby') {
          if (!this.net.hasFullState()) return;
          if (state.matchState === MatchState.COUNTDOWN) {
            this.ui.showLobbyCountdown(Math.ceil(state.countdown));
          } else if (state.matchState === MatchState.PLAYING || state.matchState===MatchState.ROLE_REVEAL) {
            this.tryStartGame();
          } else {
            this.ui.renderLobby(state, this.net.sessionId);
          }
        } else if (this.mode === 'game') {
          // The synchronized reveal window just closed — drop the overlay.
          if (state.matchState === MatchState.PLAYING) this.ui.hideAll();
        } else if (this.mode === 'results') {
          if (state.matchState === MatchState.PLAYING) {
            this.game.stop();
            this.tryStartGame();
          } else if (state.matchState === MatchState.COUNTDOWN) {
            this.ui.show('lobby');
            this.ui.renderLobby(state,this.net.sessionId);
            this.ui.showLobbyCountdown(Math.ceil(state.countdown));
          } else if (state.matchState === MatchState.WAITING) {
            this.game.stop();
            this.mode = 'lobby';
            this.ui.show('lobby');
            this.ui.renderLobby(state, this.net.sessionId);
          }
        }
      },
      onLeave: (code) => {
        // Codes > 4000 are intentional kicks/consented leaves.
        if (this.mode === 'menu' || this.mode === 'connecting') return;
        if (code >= 4000 && code !== 4000) {
          this.leaveToMenu('Disconnected from the room.');
          return;
        }
        void this.attemptReconnect();
      },
      onError: (message) => {
        this.ui.toast(message);
      },
      // ---- V0.2 targeted messages ----
      onRole: (msg: RoleMessage) => {
        this.game.setRoleInfo(msg);
        this.pendingRole = msg;
        // If the match is already running we were in the lobby reading state;
        // otherwise the reveal appears on top of the game view.
        if (this.mode === 'lobby') {
          this.tryStartGame();
        }
        this.ui.showRoleReveal(msg.role, msg.revealEndsAt, msg.solo);
      },
      onGhostPrivate: (msg) => {
        if (this.mode === 'game') this.game.handleGhostPrivate(msg);
      },
      onGhostDenied: (msg) => {
        if (this.mode === 'game') this.game.handleGhostDenied(msg);
      },
      onNoisePing: (msg) => {
        if (this.mode === 'game') this.game.handleNoisePing(msg);
      },
      onSurvivorVisibility: (msg) => {
        if (this.mode === 'game') this.game.handleSurvivorVisibility(msg);
      },
      // ---- V0.4 — The Intelligence of Fear ----
      onHallucination: (ev) => {
        if (this.mode === 'game') this.game.onHallucination(ev as unknown as Parameters<GameApp['onHallucination']>[0]);
      },
      onFear: (state) => {
        if (this.mode === 'game') this.game.onFearState(state);
      },
      onJournal: (state) => {
        if (this.mode === 'game') this.game.onJournalState(state as unknown as Parameters<GameApp['onJournalState']>[0]);
      },
      onToolResult: (res) => {
        if (this.mode === 'game') this.game.onToolResult(res as unknown as Parameters<GameApp['onToolResult']>[0]);
      },
      onAiDebugState: (state) => {
        if (this.mode === 'game') this.game.onAiDebugState(state);
      },
      // ---- V0.5 missions ----
      onMissions: (snapshot) => {
        if (this.mode === 'game') this.game.onMissions(snapshot as Parameters<GameApp['onMissions']>[0]);
      },
      onMissionDetail: (detail) => {
        if (this.mode === 'game') this.game.onMissionDetail(detail as Parameters<GameApp['onMissionDetail']>[0]);
      },
      onMissionEvent: (ev) => {
        if (this.mode === 'game') this.game.onMissionEvent(ev);
      },
      onMissionDenied: (denied) => {
        if (this.mode === 'game') this.game.onMissionDenied(denied);
      },
      onMissionPoints: (payload) => {
        if (this.mode === 'game') this.game.onMissionPoints(payload as Parameters<GameApp['onMissionPoints']>[0]);
      },
      onPuzzleView: (view) => {
        if (this.mode === 'game') this.game.onPuzzleView(view as Parameters<GameApp['onPuzzleView']>[0]);
      },
      onPuzzleResult: (res) => {
        if (this.mode === 'game') this.game.onPuzzleResult(res);
      },
      onCrateResult: (res) => {
        if (this.mode === 'game') this.game.onCrateResult(res);
      },
      onReconnected: () => {
        this.ui.showReconnect(false);
        this.ui.toast('Reconnected.');
        const state = this.net.state;
        if (!state) return;
        if (state.matchState === MatchState.PLAYING || state.matchState === MatchState.ROLE_REVEAL) {
          if(this.mode==='game')this.game.stop();
          {
            this.mode = 'game';
            this.ui.hideAll();
            this.game.start(state,this.friends.takeVoice());
          }
        } else if (state.matchState === MatchState.FINISHED) {
          this.mode = 'results';
        } else {
          this.mode = 'lobby';
          this.ui.hideAll();
          this.ui.show('lobby');
          this.ui.renderLobby(state, this.net.sessionId);
        }
      },
    };
  }

  private tryStartGame(): void {
    const state = this.net.state;
    if (!state || (state.matchState!==MatchState.PLAYING && state.matchState!==MatchState.ROLE_REVEAL)) return;
    if (this.mode === 'game') return;
    this.mode = 'game';
    this.ui.hideAll();
    this.game.start(state,this.friends.takeVoice());
    // The role reveal screen sits above the live scene until the server's
    // synchronized reveal window closes.
    if (this.pendingRole && state.matchState === MatchState.ROLE_REVEAL) {
      this.ui.showRoleReveal(this.pendingRole.role, this.pendingRole.revealEndsAt, this.pendingRole.solo);
    }
  }

  private async attemptReconnect(): Promise<void> {
    this.ui.showReconnect(true, 'Connection lost — reconnecting…');
    const epoch=++this.retryEpoch;
    this.reconnectAttempts = 0;
    const tryOnce = async (): Promise<void> => {
      if (this.mode === 'menu' || this.retryEpoch!==epoch || this.net.connected) return;
      this.reconnectAttempts++;
      const ok = await this.net.tryReconnect();
      if (ok || this.retryEpoch!==epoch) return;
      if (this.reconnectAttempts < 5) {
        this.ui.showReconnect(true, `Reconnecting… (attempt ${this.reconnectAttempts + 1}/5)`);
        window.setTimeout(() => void tryOnce(), [0,800,1700,3200,4800][this.reconnectAttempts]);
      } else {
        this.leaveToMenu('Could not reconnect — the room may be gone.');
      }
    };
    void tryOnce();
  }

  // ------------------------------------------------------------------
  // Misc handlers
  // ------------------------------------------------------------------

  private onPauseKey(): void {
    if (this.mode === 'game') this.game.togglePause();
  }

  private toggleSound(): void {
    this.settings.audio.muted = !this.settings.audio.muted;
    this.audio.init();
    this.audio.applySettings(this.settings.audio);
    saveSettings(this.settings);
    this.ui.refreshMenu();
  }

  private toggleFullscreen(): void {
    const doc = document;
    if (!doc.fullscreenElement) {
      void doc.documentElement.requestFullscreen?.().catch(() => undefined);
    } else {
      void doc.exitFullscreen().catch(() => undefined);
    }
  }

  private applySettings(s: GameSettings): void {
    this.settings = s;
    saveSettings(s);
    this.renderer.applySettings(s);
    this.world.applySettings(s);
    this.audio.applySettings(s.audio);
    this.audio.subtitlesEnabled = s.accessibility.subtitles;
    this.audio.setJumpscareIntensity(s.accessibility.jumpscareIntensity);
    this.input.applyControls(s.controls);
    this.mobile.applyControls(s.controls);
    // V0.5.1 — the touch layout follows the detected/forced input device.
    this.mobile.setVisible(this.input.isTouchDevice);
    this.hud.applySettings(s);
    this.perfMonitor.setVisible(s.showPerfMonitor);
    this.installDebugHook();
  }

  // ------------------------------------------------------------------
  // Frame loop
  // ------------------------------------------------------------------

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    this.clock.getDelta();

    // FPS limiter.
    const limit = this.renderer.fpsLimit;
    if (limit > 0) {
      const minFrame = 1 / limit;
      const now=this.clock.elapsedTime;
      if(now+.0008<this.nextRenderTime)return;
      this.nextRenderTime= Math.max(now+.5*minFrame, Math.min(now+minFrame,this.nextRenderTime+minFrame));
    }
    const rawDt = Math.min(.1,this.clock.elapsedTime-this.lastRenderTime);
    this.elapsed += rawDt;
    const now = performance.now();
    const frameMs = now - this.lastFrameStamp;
    this.lastFrameStamp = now;
    this.lastRenderTime = this.clock.elapsedTime;
    this.perf.frame(Math.min(100, frameMs));
    this.renderer.trackFrame(Math.min(250, frameMs));
    if(this.mode==="menu"&&this.ui.current==="menu"){this.audio.update(rawDt,0);this.lineup?.clear();return}

    if (this.mode === 'game') {
      this.game.update(rawDt, this.elapsed);
    } else {
      // Menu / lobby / results background.
      this.world.update(rawDt, this.elapsed, this.world.camera.position);
      this.audio.update(rawDt, 0);
    }

    if(this.mode==='game'&&this.game?.renderDrive(this.renderer.renderer))return;
    if(this.mode==='lobby'&&this.ui.current==='lobby'&&this.net.state?.players){
      this.lineup??=new Lineup();this.lineup.draw(this.renderer.renderer,this.net.state,this.elapsed);
    }else{
      this.lineup?.clear();
      this.renderer.renderer.render(this.world.scene, this.world.camera);
    }
    // V0.5.3 — the survivor's arms and tools, drawn over the world frame.
    if (this.mode === 'game' && this.game) this.game.renderViewmodel(this.renderer.renderer);

    // V0.3 — live CCTV feed (6 fps render target, only inside the CCTV room).
    if (this.mode === 'game' && this.game) {
      const cs = this.game.cctvState();
      this.cctv?.update(rawDt, cs, this.world.cameras());
    }

    this.perfMonitor.update(
      this.perf,
      this.renderer.drawCalls,
      this.renderer.triangles,
      this.world.scene.children.length,
      this.net.netStats(),
      `Preset ${this.settings.graphics.preset} · scale ${(this.renderer.renderer.getPixelRatio()).toFixed(2)}` +
        this.worldDebugExtras() +
        this.debugExtras(),
    );
  };
  /**
   * V0.5.3 — a read-only debug hook. It exposes numbers only (no setters), which
   * makes it useful for the automated screenshot pass and harmless in production:
   * nothing can be changed through it.
   */
  private installDebugHook(): void {
    (window as unknown as { tlbDebug?: unknown }).tlbDebug = () => {
      const cam = this.world.camera.position;
      const st = this.net.state as unknown as { matchTime?: number; activeLevels?: string; playArea?: string } | null;
      return {
        mode: this.mode,
        camera: { x: +cam.x.toFixed(2), y: +cam.y.toFixed(2), z: +cam.z.toFixed(2) },
        player: this.game
          ? { x: +this.game.player.x.toFixed(2), z: +this.game.player.z.toFixed(2), y: +this.game.player.y.toFixed(2), level: this.game.player.level, yaw: +this.game.player.yaw.toFixed(2) }
          : null,
        matchTime: st?.matchTime ?? 0,
        playArea: st?.playArea ?? '',
        activeLevels: st?.activeLevels ?? '',
      };
    };
  }

  private lastRenderTime = 0;
  private nextRenderTime = 0;
  private lastFrameStamp = performance.now();

  /**
   * V0.2 debug extras: role, ghost control, ghost form/energy/cooldowns,
   * active traps and the number of live timers. Only shown by the developer
   * overlay (F3 / settings switch) and only outside production builds, so
   * privileged state is never exposed to real players.
   */
  /**
   * V0.3 developer key: F9 draws the multi-floor navigation graph
   * (nodes coloured per level, stair links in red). Ignored mid-typing.
   */
  private onDebugKey = (e: KeyboardEvent): void => {
    if (e.key !== 'F9') return;
    const levels = (this.world.scene.userData.activeLevels as string[] | undefined) ?? ['ground'];
    const on = this.world.toggleNavDebug(levels as never);
    this.perfMonitor.setVisible(on || this.settings.showPerfMonitor);
  };

  /** V0.3 world metrics shown in the developer overlay (F3). */
  private worldDebugExtras(): string {
    const state = this.net?.state as unknown as {
      playArea?: string;
      activeLevels?: string;
      generator?: { state: string; fuel: number; rpm: number };
      weather?: { kind: string };
    } | null;
    if (!state?.activeLevels) return '';
    const nodes = Object.values(navStats().perLevel).reduce((a, b) => a + b, 0);
    return (
      `\nArea       ${state.playArea ?? '—'} (${state.activeLevels})` +
      `\nNav nodes  ${nodes} · stairs ${navStats().stairLinks}` +
      `\nLevel      ${this.world.scene.userData.playerLevel ?? '—'}` +
      `\nWeather    ${state.weather?.kind ?? '—'} · gen ${state.generator?.state ?? '—'} ${(state.generator?.fuel ?? 0).toFixed(2)}`
    );
  }

  private debugExtras(): string {
    if (!import.meta.env.DEV || this.mode !== 'game') return '';
    const g = this.game as unknown as {
      role?: string;
      ghostPriv?: {
        energy?: number;
        cooldowns?: Record<string, number>;
        traps?: unknown[];
        campPenalty?: boolean;
      } | null;
      pendingTimeouts?: number[];
    };
    const state = this.net.state;
    const priv = g.ghostPriv ?? null;
    const lines: string[] = [];
    lines.push(`Role       ${g.role ?? '—'}${state?.mode === 'hunt' ? ' (hunt)' : ''}`);
    if (state) {
      lines.push(`Ghost ctrl ${state.ghostHuman?.controlled === false ? 'AI' : 'human'}`);
      if (g.role === 'ghost' && priv) {
        lines.push(`Ghost form ${state.ghostHuman?.form ?? 0} · energy ${Math.round(priv.energy ?? 0)}`);
        const cds = Object.entries(priv.cooldowns ?? {})
          .filter(([, v]) => v > 0)
          .map(([k, v]) => `${k}:${Math.ceil(v)}`);
        lines.push(`Cooldowns  ${cds.length ? cds.join(' ') : 'ready'}`);
        lines.push(`Traps      ${priv.traps?.length ?? 0}${priv.campPenalty ? ' · CAMP PENALTY' : ''}`);
      }
    }
    lines.push(`Timers     ${g.pendingTimeouts?.length ?? 0} · blackouts ${state?.blackoutZones?.size ?? 0}`);
    return `\n${lines.join('\n')}`;
  }
}

function frameDelay(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/fetch|network|Failed to/i.test(msg)) return 'Cannot reach the game server. Check your connection and try again.';
  if (/full/i.test(msg)) return 'That room is full.';
  if (/started/i.test(msg)) return 'That match has already started.';
  if (/not found|No room/i.test(msg)) return 'No room found with that code.';
  return msg || 'Something went wrong. Try again.';
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot(): Promise<void> {
  try {
    setBoot(8, 'Waking the night…');
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const app = new App(canvas);
    (window as unknown as { __tlb: App; __tlbVersion: string }).__tlb = app;
    (window as unknown as { __tlbVersion: string }).__tlbVersion = GAME_VERSION;
    await app.start();
  } catch (err) {
    console.error(err);
    setBoot(100, `Failed to start: ${err instanceof Error ? err.message : String(err)}`);
  }
}

void boot();
