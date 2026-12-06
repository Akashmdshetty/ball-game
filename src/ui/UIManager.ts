import { RaceController, RaceState } from '../game/RaceController';
import { MarbleParticipant } from '../participants/MarbleManager';
import { CameraSystem, CameraMode, CameraHoldAction } from '../camera/CameraSystem';
import { SceneManager, GraphicsQuality } from '../renderer/SceneManager';
import { SoundManager } from '../audio/SoundManager';
import { PRNG } from '../core/PRNG';
import { GameMode } from '../track/TrackGenerator';
import { InteractiveTool } from '../obstacles/ObstacleManager';

export class UIManager {
  private controller: RaceController;
  private cameraSystem: CameraSystem;
  private sceneManager: SceneManager;
  private soundManager: SoundManager;

  // DOM Elements
  private topBar!: HTMLElement;
  private hudModeBadge!: HTMLElement;
  private hudSeedDisplay!: HTMLElement;
  private hudTimer!: HTMLElement;
  private hudMarblesCount!: HTMLElement;
  private hudFinishedCount!: HTMLElement;
  private btnSoundToggle!: HTMLButtonElement;
  private soundIcon!: HTMLElement;
  private btnToggleUI!: HTMLButtonElement;

  private countdownOverlay!: HTMLElement;
  private countdownNumber!: HTMLElement;
  private countdownSubtext!: HTMLElement;

  private raceHud!: HTMLElement;
  private leaderboardList!: HTMLElement;
  private leaderAvatar!: HTMLElement;
  private leaderName!: HTMLElement;
  private leaderSpeed!: HTMLElement;
  private leaderSpeedBar!: HTMLElement;
  private spotlightBadge!: HTMLElement;
  private btnResetFollow!: HTMLButtonElement;
  private interactiveToolbar!: HTMLElement;
  private btnTouchCam!: HTMLButtonElement;
  private btnResetCamOffset!: HTMLButtonElement;
  private touchCamPad!: HTMLElement;
  private trackProgressFill!: HTMLElement;
  private finishAlertBanner!: HTMLElement;
  private finishBannerText!: HTMLElement;
  private btnViewResultsNow!: HTMLButtonElement;

  private speedLinesCanvas!: HTMLCanvasElement;
  private speedLinesCtx: CanvasRenderingContext2D | null = null;
  private speedLines: Array<{ angle: number; dist: number; length: number; speed: number; alpha: number }> = [];

  private mainMenu!: HTMLElement;
  private inputParticipants!: HTMLInputElement;
  private valParticipants!: HTMLElement;
  private inputTrackLength!: HTMLInputElement;
  private valTrackLength!: HTMLElement;
  private inputGravity!: HTMLInputElement;
  private valGravity!: HTMLElement;
  private inputSeed!: HTMLInputElement;
  private btnRandomSeed!: HTMLButtonElement;
  private btnStartRace!: HTMLButtonElement;
  private btnNameMarblesMenu!: HTMLButtonElement;
  private btnPreviewTrack!: HTMLButtonElement;

  // Naming Modal Elements
  private namingModal!: HTMLElement;
  private namingList!: HTMLElement;
  private inputSearchMarbles!: HTMLInputElement;
  private btnNamingBack!: HTMLButtonElement;
  private btnNamingStart!: HTMLButtonElement;
  private tabBulkNames!: HTMLButtonElement;
  private tabCardNames!: HTMLButtonElement;
  private viewBulkNames!: HTMLElement;
  private viewCardNames!: HTMLElement;
  private textareaBulkNames!: HTMLTextAreaElement;
  private bulkStatsBadge!: HTMLElement;
  private btnBulkPrefill!: HTMLButtonElement;
  private btnBulkClear!: HTMLButtonElement;
  private activeNamingTab: 'bulk' | 'card' = 'bulk';
  private cardsRenderedForCount: number = -1;

  private resultsOverlay!: HTMLElement;
  private resultsTableBody!: HTMLElement;
  private toastElement!: HTMLElement;

  private isUIHidden: boolean = false;
  private winnerName: string = '';

  constructor(
    controller: RaceController,
    cameraSystem: CameraSystem,
    sceneManager: SceneManager,
    soundManager: SoundManager
  ) {
    this.controller = controller;
    this.cameraSystem = cameraSystem;
    this.sceneManager = sceneManager;
    this.soundManager = soundManager;

    this.cacheElements();
    this.bindEvents();
    this.setupControllerCallbacks();
    this.updateMenuValues();
  }

  private cacheElements() {
    this.topBar = document.getElementById('top-bar')!;
    this.hudModeBadge = document.getElementById('hud-mode-badge')!;
    this.hudSeedDisplay = document.getElementById('hud-seed-display')!;
    this.hudTimer = document.getElementById('hud-timer')!;
    this.hudMarblesCount = document.getElementById('hud-marbles-count')!;
    this.hudFinishedCount = document.getElementById('hud-finished-count')!;
    this.btnSoundToggle = document.getElementById('btn-sound-toggle') as HTMLButtonElement;
    this.soundIcon = document.getElementById('sound-icon')!;
    this.btnToggleUI = document.getElementById('btn-toggle-ui') as HTMLButtonElement;

    this.countdownOverlay = document.getElementById('countdown-overlay')!;
    this.countdownNumber = document.getElementById('countdown-number')!;
    this.countdownSubtext = document.getElementById('countdown-subtext')!;

    this.raceHud = document.getElementById('race-hud')!;
    this.leaderboardList = document.getElementById('leaderboard-list')!;
    this.leaderAvatar = document.getElementById('leader-avatar')!;
    this.leaderName = document.getElementById('leader-name')!;
    this.leaderSpeed = document.getElementById('leader-speed')!;
    this.leaderSpeedBar = document.getElementById('leader-speed-bar')!;
    this.spotlightBadge = document.getElementById('spotlight-badge')!;
    this.btnResetFollow = document.getElementById('btn-reset-follow') as HTMLButtonElement;
    this.interactiveToolbar = document.getElementById('interactive-toolbar')!;
    this.btnTouchCam = document.getElementById('btn-touch-cam') as HTMLButtonElement;
    this.btnResetCamOffset = document.getElementById('btn-reset-cam-offset') as HTMLButtonElement;
    this.touchCamPad = document.getElementById('touch-cam-pad')!;
    this.trackProgressFill = document.getElementById('track-progress-fill')!;
    this.finishAlertBanner = document.getElementById('finish-alert-banner')!;
    this.finishBannerText = document.getElementById('finish-banner-text')!;
    this.btnViewResultsNow = document.getElementById('btn-view-results-now') as HTMLButtonElement;

    this.speedLinesCanvas = document.getElementById('speed-lines-canvas') as HTMLCanvasElement;
    if (this.speedLinesCanvas) {
      this.speedLinesCtx = this.speedLinesCanvas.getContext('2d');
      this.initSpeedLines();
      window.addEventListener('resize', () => this.resizeSpeedLines());
      this.resizeSpeedLines();
    }

    this.mainMenu = document.getElementById('main-menu')!;
    this.inputParticipants = document.getElementById('input-participants') as HTMLInputElement;
    this.valParticipants = document.getElementById('val-participants')!;
    this.inputTrackLength = document.getElementById('input-track-length') as HTMLInputElement;
    this.valTrackLength = document.getElementById('val-track-length')!;
    this.inputGravity = document.getElementById('input-gravity') as HTMLInputElement;
    this.valGravity = document.getElementById('val-gravity')!;
    this.inputSeed = document.getElementById('input-seed') as HTMLInputElement;
    this.btnRandomSeed = document.getElementById('btn-random-seed') as HTMLButtonElement;
    this.btnStartRace = document.getElementById('btn-start-race') as HTMLButtonElement;
    this.btnNameMarblesMenu = document.getElementById('btn-name-marbles-menu') as HTMLButtonElement;
    this.btnPreviewTrack = document.getElementById('btn-preview-track') as HTMLButtonElement;

    this.namingModal = document.getElementById('naming-modal')!;
    this.namingList = document.getElementById('naming-marbles-list')!;
    this.inputSearchMarbles = document.getElementById('input-search-marbles') as HTMLInputElement;
    this.btnNamingBack = document.getElementById('btn-naming-back') as HTMLButtonElement;
    this.btnNamingStart = document.getElementById('btn-naming-start') as HTMLButtonElement;
    this.tabBulkNames = document.getElementById('tab-bulk-names') as HTMLButtonElement;
    this.tabCardNames = document.getElementById('tab-card-names') as HTMLButtonElement;
    this.viewBulkNames = document.getElementById('view-bulk-names')!;
    this.viewCardNames = document.getElementById('view-card-names')!;
    this.textareaBulkNames = document.getElementById('textarea-bulk-names') as HTMLTextAreaElement;
    this.bulkStatsBadge = document.getElementById('bulk-stats-badge')!;
    this.btnBulkPrefill = document.getElementById('btn-bulk-prefill') as HTMLButtonElement;
    this.btnBulkClear = document.getElementById('btn-bulk-clear') as HTMLButtonElement;

    this.resultsOverlay = document.getElementById('results-overlay')!;
    this.resultsTableBody = document.getElementById('results-table-body')!;
    this.toastElement = document.getElementById('toast')!;
  }

  private bindEvents() {
    // 1. Participant count slider & quick chips
    this.inputParticipants.addEventListener('input', () => {
      const count = parseInt(this.inputParticipants.value, 10);
      this.controller.config.participantCount = count;
      this.valParticipants.textContent = count.toString();
      this.syncChipActiveState(count);
    });

    document.querySelectorAll('.btn-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const count = parseInt(chip.getAttribute('data-count')!, 10);
        this.inputParticipants.value = count.toString();
        this.controller.config.participantCount = count;
        this.valParticipants.textContent = count.toString();
        this.syncChipActiveState(count);
      });
    });

    // 2. Mode Selector
    document.querySelectorAll('.mode-card').forEach(card => {
      card.addEventListener('click', () => {
        document.querySelectorAll('.mode-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        const mode = card.getAttribute('data-mode') as GameMode;
        this.controller.config.mode = mode;
      });
    });

    // 3. Track Length
    this.inputTrackLength.addEventListener('input', () => {
      const len = parseInt(this.inputTrackLength.value, 10);
      this.controller.config.trackSections = len;
      this.valTrackLength.textContent = `${len} sections`;
    });

    // 4. Obstacle Intensity
    document.querySelectorAll('#obstacle-buttons .btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#obstacle-buttons .btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const val = btn.getAttribute('data-val') as 'low' | 'medium' | 'high' | 'extreme';
        this.controller.config.obstacleIntensity = val;
        document.getElementById('val-obstacles')!.textContent = val.toUpperCase();
      });
    });

    // 5. Gravity Scale
    this.inputGravity.addEventListener('input', () => {
      const g = parseFloat(this.inputGravity.value);
      this.controller.config.gravityScale = g;
      this.valGravity.textContent = `${g.toFixed(1)}x (${(9.8 * g).toFixed(1)} m/s²)`;
    });

    // 6. Seed controls
    this.inputSeed.value = this.controller.config.seed;
    this.btnRandomSeed.addEventListener('click', () => {
      const newSeed = PRNG.generateRandomSeed();
      this.inputSeed.value = newSeed;
      this.controller.config.seed = newSeed;
      this.showToast(`New Seed: ${newSeed}`);
    });

    this.inputSeed.addEventListener('change', () => {
      if (this.inputSeed.value.trim()) {
        this.controller.config.seed = this.inputSeed.value.trim();
      }
    });

    // Click top seed badge to copy
    this.hudSeedDisplay.addEventListener('click', () => {
      navigator.clipboard?.writeText(this.controller.config.seed);
      this.showToast('Seed copied to clipboard!');
    });

    // 7. Graphics Quality
    document.querySelectorAll('#quality-buttons .btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#quality-buttons .btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const q = btn.getAttribute('data-quality') as GraphicsQuality;
        this.sceneManager.setQuality(q);
        this.showToast(`Graphics set to ${q.toUpperCase()}`);
      });
    });

    // 8. Start & Name Marbles Buttons (Asks user to name marbles before starting)
    this.btnStartRace.addEventListener('click', () => {
      this.openNamingModal();
    });

    this.btnNameMarblesMenu.addEventListener('click', () => {
      this.openNamingModal();
    });

    this.btnPreviewTrack.addEventListener('click', () => {
      this.mainMenu.classList.add('hidden');
      this.controller.prepareRace();
      this.showToast('Previewing Track! Press START in menu when ready.');
    });

    // 9. Naming Modal Controls
    this.btnNamingBack.addEventListener('click', () => {
      this.namingModal.classList.add('hidden');
      this.mainMenu.classList.remove('hidden');
    });

    this.btnNamingStart.addEventListener('click', () => {
      this.saveCustomNames();
      this.namingModal.classList.add('hidden');
      this.mainMenu.classList.add('hidden');
      this.controller.prepareRace();
      this.controller.startCountdown();
    });

    // View mode tabs (Bulk Text Box vs Individual Cards)
    this.tabBulkNames.addEventListener('click', () => {
      this.switchNamingTab('bulk');
    });

    this.tabCardNames.addEventListener('click', () => {
      this.switchNamingTab('card');
    });

    // Realtime typing in bulk textarea updates badge counter
    this.textareaBulkNames.addEventListener('input', () => {
      this.updateBulkStats();
    });

    // Bulk prefill button
    this.btnBulkPrefill.addEventListener('click', () => {
      const count = this.controller.config.participantCount;
      const lines: string[] = [];
      for (let i = 0; i < count; i++) {
        lines.push(`Marble #${i + 1}`);
      }
      this.textareaBulkNames.value = lines.join('\n');
      this.updateBulkStats();
      this.showToast('Pre-filled default marble names!');
    });

    // Bulk clear button
    this.btnBulkClear.addEventListener('click', () => {
      this.textareaBulkNames.value = '';
      this.updateBulkStats();
      this.showToast('Cleared text box');
    });

    // Preset buttons
    document.getElementById('preset-heroes')?.addEventListener('click', () => this.applyNamingPreset('heroes'));
    document.getElementById('preset-countries')?.addEventListener('click', () => this.applyNamingPreset('countries'));
    document.getElementById('preset-animals')?.addEventListener('click', () => this.applyNamingPreset('animals'));
    document.getElementById('preset-sweets')?.addEventListener('click', () => this.applyNamingPreset('sweets'));
    document.getElementById('preset-reset')?.addEventListener('click', () => this.applyNamingPreset('reset'));

    // Filter search in naming modal
    this.inputSearchMarbles.addEventListener('input', () => {
      const q = this.inputSearchMarbles.value.toLowerCase().trim();
      const cards = this.namingList.querySelectorAll('.marble-name-card') as NodeListOf<HTMLElement>;
      cards.forEach(card => {
        const text = card.textContent?.toLowerCase() || '';
        const inputVal = (card.querySelector('input') as HTMLInputElement)?.value.toLowerCase() || '';
        card.style.display = (text.includes(q) || inputVal.includes(q)) ? 'flex' : 'none';
      });
    });

    // 10. Finish Alert View Results Now Button
    this.btnViewResultsNow.addEventListener('click', () => {
      this.controller.finishRace();
    });

    // 11. Camera Controls in Race HUD
    document.querySelectorAll('#camera-buttons .btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#camera-buttons .btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const cam = btn.getAttribute('data-cam') as CameraMode;
        this.cameraSystem.setMode(cam);
        this.showToast(`Camera: ${cam.toUpperCase()}`);
      });
    });

    // Sync initial Touch Cam toggle state (auto-enabled on touchscreens)
    const syncTouchCamUI = () => {
      const enabled = this.cameraSystem.touchCamEnabled;
      this.btnTouchCam.classList.toggle('active', enabled);
      this.touchCamPad.classList.toggle('hidden', !enabled);
    };
    syncTouchCamUI();

    this.btnTouchCam.addEventListener('click', () => {
      this.cameraSystem.setTouchCamEnabled(!this.cameraSystem.touchCamEnabled);
      syncTouchCamUI();
      this.showToast(
        this.cameraSystem.touchCamEnabled
          ? '📱 Touch Cam ON (Drag screen or use D-Pad)'
          : '📱 Touch Cam OFF'
      );
    });

    const resetOffsets = () => {
      this.cameraSystem.resetManualOffsets();
      this.showToast('↺ Camera Angle Reset');
    };
    this.btnResetCamOffset.addEventListener('click', resetOffsets);
    document.getElementById('btn-touch-cam-reset')?.addEventListener('click', resetOffsets);

    this.cameraSystem.onManualOffsetChange = (hasOffset) => {
      this.btnResetCamOffset.classList.toggle('hidden', !hasOffset);
    };

    // On-screen Touch D-Pad continuous hold controls
    document.querySelectorAll('[data-cam-hold]').forEach(btn => {
      const action = btn.getAttribute('data-cam-hold') as CameraHoldAction;
      const startHold = (e: Event) => {
        e.preventDefault();
        this.cameraSystem.setManualHold(action, true);
      };
      const endHold = () => {
        this.cameraSystem.setManualHold(action, false);
      };
      btn.addEventListener('pointerdown', startHold);
      btn.addEventListener('pointerup', endHold);
      btn.addEventListener('pointerleave', endHold);
      btn.addEventListener('pointercancel', endHold);
    });

    // 11b. Interactive Track Powers Toolbar
    const selectTool = (tool: InteractiveTool) => {
      this.controller.setActiveTool(tool);
      document.querySelectorAll('#interactive-tool-buttons .btn').forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-tool') === tool);
      });
    };

    document.querySelectorAll('#interactive-tool-buttons .btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tool = btn.getAttribute('data-tool') as InteractiveTool;
        selectTool(tool);
        this.showToast(`Tool: ${tool.toUpperCase()} (Click Track!)`);
      });
    });

    document.getElementById('btn-quake-hop')?.addEventListener('click', () => {
      this.controller.triggerQuakeHop();
    });

    document.getElementById('btn-catchup-boost')?.addEventListener('click', () => {
      this.controller.triggerCatchupBoost();
    });

    this.btnResetFollow.addEventListener('click', () => {
      this.controller.clearFollowedMarble();
      this.showToast('👑 Following Race Leader');
    });

    // Click any marble in leaderboard to follow it
    this.leaderboardList.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement).closest('.leaderboard-item') as HTMLElement | null;
      if (!item) return;
      const marbleId = parseInt(item.getAttribute('data-marble-id') || '', 10);
      const found = this.controller.rankedMarbles.find(m => m.id === marbleId);
      if (found) {
        this.controller.followMarble(found);
        this.showToast(`📷 Following ${found.name}`);
      }
    });

    // 12. Speed Buttons
    document.querySelectorAll('#speed-buttons .btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#speed-buttons .btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const spd = parseFloat(btn.getAttribute('data-speed')!);
        this.controller.setTimeMultiplier(spd);
      });
    });

    // 13. In-Race Action Buttons
    const btnPause = document.getElementById('btn-pause-race')!;
    btnPause.addEventListener('click', () => {
      const paused = this.controller.togglePause();
      btnPause.innerHTML = paused ? '▶️ Resume' : '⏸️ Pause';
    });

    document.getElementById('btn-restart-race')!.addEventListener('click', () => {
      this.controller.resetRace();
    });

    document.getElementById('btn-new-track')!.addEventListener('click', () => {
      const newSeed = PRNG.generateRandomSeed();
      this.controller.config.seed = newSeed;
      this.inputSeed.value = newSeed;
      this.controller.prepareRace(newSeed);
      this.controller.startCountdown();
      this.showToast(`Generated: ${newSeed}`);
    });

    document.getElementById('btn-return-menu')!.addEventListener('click', () => {
      this.mainMenu.classList.remove('hidden');
    });

    // 14. Results Screen Buttons
    document.getElementById('btn-replay-same-track')!.addEventListener('click', () => {
      this.resultsOverlay.classList.add('hidden');
      this.controller.resetRace();
    });

    document.getElementById('btn-results-new-track')!.addEventListener('click', () => {
      this.resultsOverlay.classList.add('hidden');
      const newSeed = PRNG.generateRandomSeed();
      this.controller.config.seed = newSeed;
      this.inputSeed.value = newSeed;
      this.controller.prepareRace(newSeed);
      this.controller.startCountdown();
    });

    document.getElementById('btn-results-menu')!.addEventListener('click', () => {
      this.resultsOverlay.classList.add('hidden');
      this.mainMenu.classList.remove('hidden');
    });

    // 15. Sound, Aspect Ratio & UI Toggles
    const aspectIcon = document.getElementById('aspect-icon');
    const btnMenuAspect = document.getElementById('btn-menu-aspect');
    const syncAspectUI = () => {
      const isMobile = document.body.classList.contains('mobile-ratio');
      if (aspectIcon) aspectIcon.textContent = isMobile ? '📱' : '🖥️';
      if (btnMenuAspect) btnMenuAspect.textContent = isMobile ? '📱 9:16 Mobile' : '🖥️ Wide Screen';
      this.sceneManager.onWindowResize();
      this.resizeSpeedLines();
    };
    const toggleAspectRatio = () => {
      document.body.classList.toggle('mobile-ratio');
      syncAspectUI();
      const isMobile = document.body.classList.contains('mobile-ratio');
      this.showToast(isMobile ? '📱 9:16 Mobile Screen Ratio' : '🖥️ Fullscreen Wide Ratio');
    };
    document.getElementById('btn-aspect-toggle')?.addEventListener('click', toggleAspectRatio);
    btnMenuAspect?.addEventListener('click', toggleAspectRatio);

    this.btnSoundToggle.addEventListener('click', () => {
      const muted = this.soundManager.toggleMute();
      this.soundIcon.textContent = muted ? '🔇' : '🔊';
      this.showToast(muted ? 'Sound Muted' : 'Sound On');
    });

    this.btnToggleUI.addEventListener('click', () => {
      this.toggleUIVisibility();
    });

    // 16. Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      const key = e.key.toLowerCase();
      if (key === 'h') {
        this.toggleUIVisibility();
      } else if (e.key === ' ') {
        e.preventDefault();
        const paused = this.controller.togglePause();
        btnPause.innerHTML = paused ? '▶️ Resume' : '⏸️ Pause';
      } else if (key === 'r') {
        this.controller.resetRace();
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        const modes: CameraMode[] = ['cinematic', 'leader', 'action', 'free'];
        const mode = modes[parseInt(e.key, 10) - 1];
        this.cameraSystem.setMode(mode);
        document.querySelectorAll('#camera-buttons .btn').forEach(b => {
          b.classList.toggle('active', b.getAttribute('data-cam') === mode);
        });
        this.showToast(`Camera: ${mode.toUpperCase()}`);
      } else if (key === 'q') {
        selectTool('shockwave');
        this.showToast('Tool: SHOCKWAVE (Click Track!)');
      } else if (key === 'w') {
        selectTool('boost');
        this.showToast('Tool: BOOST PAD (Click Track!)');
      } else if (key === 'e') {
        selectTool('bumper');
        this.showToast('Tool: BUMPER (Click Track!)');
      } else if (key === 't') {
        selectTool('magnet');
        this.showToast('Tool: VORTEX MAGNET (Click Track!)');
      } else if (key === 'f') {
        selectTool('follow');
        this.showToast('Tool: FOLLOW MARBLE (Click a Marble!)');
      } else if (key === 'g') {
        this.controller.triggerQuakeHop();
      } else if (key === 'b') {
        this.controller.triggerCatchupBoost();
      }
    });
  }

  /**
   * Opens the naming modal asking the user to customize names before the race
   */
  public openNamingModal() {
    this.mainMenu.classList.add('hidden');
    this.namingModal.classList.remove('hidden');

    const count = this.controller.config.participantCount;

    // 1. Pre-fill bulk textarea with current names (one per line)
    const lines: string[] = [];
    for (let i = 0; i < count; i++) {
      lines.push(this.controller.customNames[i] || `Marble #${i + 1}`);
    }
    this.textareaBulkNames.value = lines.join('\n');
    this.updateBulkStats();

    // 2. Lazy-render cards only when user switches to Individual Cards tab
    this.cardsRenderedForCount = -1;

    // 3. Switch to Bulk view by default (per user request)
    this.switchNamingTab('bulk');
  }

  private switchNamingTab(tab: 'bulk' | 'card') {
    this.activeNamingTab = tab;
    if (tab === 'bulk') {
      this.tabBulkNames.classList.add('active');
      this.tabCardNames.classList.remove('active');
      this.viewBulkNames.classList.remove('hidden');
      this.viewCardNames.classList.add('hidden');
      // Sync from card inputs to textarea if cards were rendered
      if (this.cardsRenderedForCount === this.controller.config.participantCount) {
        this.syncCardsToTextarea();
      }
    } else {
      this.tabCardNames.classList.add('active');
      this.tabBulkNames.classList.remove('active');
      this.viewCardNames.classList.remove('hidden');
      this.viewBulkNames.classList.add('hidden');
      if (this.cardsRenderedForCount !== this.controller.config.participantCount) {
        this.renderCardInputs();
        this.cardsRenderedForCount = this.controller.config.participantCount;
      }
      // Sync from textarea to card inputs
      this.syncTextareaToCards();
    }
  }

  private updateBulkStats() {
    const count = this.controller.config.participantCount;
    const lines = this.textareaBulkNames.value.split('\n').filter(l => l.trim().length > 0);
    this.bulkStatsBadge.textContent = `${lines.length} / ${count} names entered`;
    if (lines.length >= count) {
      this.bulkStatsBadge.style.color = 'var(--accent-green)';
    } else {
      this.bulkStatsBadge.style.color = 'var(--accent-cyan)';
    }
  }

  private syncTextareaToCards() {
    const count = this.controller.config.participantCount;
    const rawLines = this.textareaBulkNames.value.split('\n');
    const inputs = this.namingList.querySelectorAll('.marble-input-field') as NodeListOf<HTMLInputElement>;
    inputs.forEach((input, i) => {
      const line = rawLines[i] ? rawLines[i].trim() : '';
      input.value = line || `Marble #${i + 1}`;
    });
  }

  private syncCardsToTextarea() {
    const inputs = this.namingList.querySelectorAll('.marble-input-field') as NodeListOf<HTMLInputElement>;
    if (inputs.length === 0) return;
    const lines: string[] = [];
    inputs.forEach((input, i) => {
      lines.push(input.value.trim() || `Marble #${i + 1}`);
    });
    this.textareaBulkNames.value = lines.join('\n');
    this.updateBulkStats();
  }

  private renderCardInputs() {
    const count = this.controller.config.participantCount;
    let html = '';

    for (let i = 0; i < count; i++) {
      const num = i + 1;
      const hue = (i * 0.618033988749895) % 1.0;
      const colorHex = this.hslToHex(hue, 0.88, 0.52);

      const currentName = this.controller.customNames[i] || `Marble #${num}`;

      html += `
        <div class="marble-name-card" data-idx="${i}">
          <div class="marble-pill-badge" style="background-color: ${colorHex};">#${num}</div>
          <input type="text" class="marble-input-field" data-idx="${i}" value="${this.escapeHtml(currentName)}" maxlength="24" />
        </div>
      `;
    }

    this.namingList.innerHTML = html;
    this.inputSearchMarbles.value = '';
  }

  private saveCustomNames() {
    const count = this.controller.config.participantCount;
    const names: string[] = [];

    if (this.activeNamingTab === 'bulk') {
      const rawLines = this.textareaBulkNames.value.split('\n');
      for (let i = 0; i < count; i++) {
        const line = rawLines[i] ? rawLines[i].trim() : '';
        names.push(line || `Marble #${i + 1}`);
      }
    } else {
      const inputs = this.namingList.querySelectorAll('.marble-input-field') as NodeListOf<HTMLInputElement>;
      inputs.forEach((input, i) => {
        const val = input.value.trim();
        names.push(val || `Marble #${i + 1}`);
      });
    }

    this.controller.customNames = names;
  }

  private applyNamingPreset(preset: 'heroes' | 'countries' | 'animals' | 'sweets' | 'reset') {
    const presetsData: Record<string, string[]> = {
      heroes: [
        'Flash', 'Blaze', 'Vortex', 'Titan', 'Shadow', 'Thunder', 'Frost', 'Nova',
        'Cyber', 'Apex', 'Phantom', 'Comet', 'Sonic', 'Nebula', 'Specter', 'Inferno',
        'Volt', 'Pulse', 'Storm', 'Zero', 'Echo', 'Aegis', 'Zenith', 'Quantum',
        'Solar', 'Cosmo', 'Matrix', 'Hydra', 'Chrono', 'Onyx', 'Falcon', 'Riptide'
      ],
      countries: [
        'USA', 'UK', 'Canada', 'Japan', 'Germany', 'France', 'Brazil', 'India',
        'Australia', 'Italy', 'Spain', 'Mexico', 'Sweden', 'Netherlands', 'Norway',
        'Argentina', 'Portugal', 'Switzerland', 'South Korea', 'Greece', 'Ireland',
        'New Zealand', 'Denmark', 'Finland', 'Austria', 'Belgium', 'Poland', 'Chile'
      ],
      animals: [
        'Tiger', 'Falcon', 'Panther', 'Cheetah', 'Wolf', 'Eagle', 'Shark', 'Bear',
        'Dragon', 'Cobra', 'Lion', 'Leopard', 'Hawk', 'Viper', 'Fox', 'Bison',
        'Jaguar', 'Rhino', 'Stallion', 'Lynx', 'Raven', 'Mustang', 'Grizzly', 'Orca'
      ],
      sweets: [
        'Marshmallow', 'Gummy Bear', 'Caramel', 'Lollipop', 'Skittles', 'Jellybean',
        'Macaron', 'Truffle', 'Donut', 'Cupcake', 'Butterscotch', 'Taffy', 'Fudge',
        'Tootsie', 'Peppermint', 'Bubblegum', 'Brownie', 'Eclair', 'Cotton Candy'
      ]
    };

    const count = this.controller.config.participantCount;
    const lines: string[] = [];
    const inputs = this.namingList.querySelectorAll('.marble-input-field') as NodeListOf<HTMLInputElement>;

    for (let i = 0; i < count; i++) {
      const num = i + 1;
      let name = `Marble #${num}`;
      if (preset !== 'reset') {
        const list = presetsData[preset];
        const baseName = list[i % list.length];
        const suffix = i >= list.length ? ` ${Math.floor(i / list.length) + 1}` : '';
        name = `${baseName}${suffix}`;
      }
      lines.push(name);
      if (inputs[i]) {
        inputs[i].value = name;
      }
    }

    this.textareaBulkNames.value = lines.join('\n');
    this.updateBulkStats();
    this.showToast(`Applied ${preset.toUpperCase()} names preset!`);
  }

  private hslToHex(h: number, s: number, l: number): string {
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => {
      const k = (n + h * 12) % 12;
      const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }

  private escapeHtml(str: string): string {
    return str.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  private toggleUIVisibility() {
    this.isUIHidden = !this.isUIHidden;
    const targets = [this.topBar, this.raceHud, this.leaderboardList, this.interactiveToolbar, this.touchCamPad, document.getElementById('leader-spotlight')];
    targets.forEach(t => {
      if (t) t.style.opacity = this.isUIHidden ? '0' : '1';
    });
    this.showToast(this.isUIHidden ? 'UI Hidden (Press H to restore)' : 'UI Restored');
  }

  private syncChipActiveState(count: number) {
    document.querySelectorAll('.btn-chip').forEach(c => {
      const chipCount = parseInt(c.getAttribute('data-count')!, 10);
      c.classList.toggle('active', chipCount === count);
    });
  }

  private updateMenuValues() {
    this.valParticipants.textContent = this.controller.config.participantCount.toString();
    this.valTrackLength.textContent = `${this.controller.config.trackSections} sections`;
    this.valGravity.textContent = `${this.controller.config.gravityScale.toFixed(1)}x (9.8 m/s²)`;
  }

  private setupControllerCallbacks() {
    this.controller.onStateChange = (state: RaceState) => {
      this.handleStateChange(state);
    };

    this.controller.onCountdownTick = (count: string | number) => {
      this.countdownNumber.textContent = count.toString();
      this.countdownNumber.classList.remove('countdown-bounce');
      void this.countdownNumber.offsetWidth; // trigger reflow
      this.countdownNumber.classList.add('countdown-bounce');
      this.countdownSubtext.textContent = count === 'GO!' ? 'RACE IS ON!' : 'GET READY!';
    };

    this.controller.onWinnerDeclared = (winner) => {
      this.winnerName = winner.name;
      this.finishAlertBanner.classList.remove('hidden');
      this.finishBannerText.textContent = `👑 WINNER: ${winner.name}! Finishing race...`;
      this.showToast(`🏆 WINNER: ${winner.name} finished 1st!`);
    };

    this.controller.onLeaderboardUpdate = (rankings, leader) => {
      this.updateLeaderboard(rankings);
      this.updateLeaderSpotlight(leader);
      this.updateCounters(rankings);
    };

    this.controller.onFollowedMarbleChange = (marble) => {
      this.updateLeaderSpotlight(this.controller.leader);
      if (marble) {
        this.spotlightBadge.textContent = '📷 FOLLOWING';
        this.btnResetFollow.classList.remove('hidden');
      } else {
        this.spotlightBadge.textContent = '👑 CURRENT LEADER';
        this.btnResetFollow.classList.add('hidden');
      }
    };

    this.controller.onInteractiveAction = (msg) => {
      this.showToast(msg);
    };

    this.controller.onRaceFinish = (results) => {
      this.finishAlertBanner.classList.add('hidden');
      this.showResultsScreen(results);
    };
  }

  private handleStateChange(state: RaceState) {
    if (state === 'menu') {
      this.mainMenu.classList.remove('hidden');
      this.namingModal.classList.add('hidden');
      this.raceHud.classList.add('hidden');
      this.topBar.classList.add('hidden');
      this.countdownOverlay.classList.add('hidden');
      this.resultsOverlay.classList.add('hidden');
      this.finishAlertBanner.classList.add('hidden');
    } else if (state === 'countdown') {
      this.mainMenu.classList.add('hidden');
      this.namingModal.classList.add('hidden');
      this.topBar.classList.remove('hidden');
      this.raceHud.classList.remove('hidden');
      this.countdownOverlay.classList.remove('hidden');
      this.resultsOverlay.classList.add('hidden');
      this.finishAlertBanner.classList.add('hidden');
      this.updateTopBarMeta();
    } else if (state === 'racing') {
      this.countdownOverlay.classList.add('hidden');
      this.topBar.classList.remove('hidden');
      this.raceHud.classList.remove('hidden');
      this.resultsOverlay.classList.add('hidden');
      this.updateTopBarMeta();
    } else if (state === 'results') {
      this.countdownOverlay.classList.add('hidden');
      this.finishAlertBanner.classList.add('hidden');
      this.resultsOverlay.classList.remove('hidden');
    }
  }

  private updateTopBarMeta() {
    this.hudModeBadge.textContent = this.controller.config.mode.replace('_', ' ').toUpperCase();
    this.hudSeedDisplay.textContent = `SEED: ${this.controller.config.seed}`;
    this.hudMarblesCount.textContent = this.controller.config.participantCount.toString();
  }

  private formatTime(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 100);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
  }

  public updateTimerDisplay() {
    this.hudTimer.textContent = this.formatTime(this.controller.raceTime);

    if (this.controller.finishGracePeriod > 0) {
      const secs = Math.ceil(this.controller.finishGracePeriod);
      this.finishBannerText.textContent = `👑 WINNER: ${this.winnerName}! Finishing in ${secs}s...`;
    }
  }

  private updateCounters(rankings: MarbleParticipant[]) {
    const finishedCount = rankings.filter(m => m.isFinished).length;
    const total = rankings.length;
    this.hudFinishedCount.textContent = `${finishedCount}/${total}`;
  }

  private updateLeaderboard(rankings: MarbleParticipant[]) {
    const top10 = rankings.slice(0, 10);
    const totalDist = this.controller.currentTrack?.totalDistance || 1;

    let html = '';
    top10.forEach((m, idx) => {
      const rank = idx + 1;
      const rankClass = rank <= 3 ? `rank-${rank}` : '';
      const pct = Math.min(100, Math.floor((m.progressDistance / totalDist) * 100));

      let statusHtml = `<span class="lb-progress">${pct}%</span>`;
      if (m.isFinished) {
        statusHtml = `<span class="lb-finished">🏁 ${this.formatTime(m.finishTime || 0)}</span>`;
      } else if (m.isEliminated) {
        statusHtml = `<span style="color:#ef4444;font-weight:700;">OUT</span>`;
      }

      html += `
        <div class="leaderboard-item ${rankClass}" data-marble-id="${m.id}" title="Click to follow ${this.escapeHtml(m.name)}">
          <span class="lb-rank">#${rank}</span>
          <div class="lb-marble">
            <span class="lb-badge" style="background-color: ${m.colorHex}"></span>
            <span class="lb-name">${m.name}</span>
          </div>
          ${statusHtml}
        </div>
      `;
    });

    this.leaderboardList.innerHTML = html;

    // Update top bar live progress fill
    const leader = rankings[0];
    if (leader && this.trackProgressFill) {
      const pct = Math.min(100, Math.floor((leader.progressDistance / totalDist) * 100));
      this.trackProgressFill.style.width = `${pct}%`;
    }
  }

  private updateLeaderSpotlight(leader: MarbleParticipant | null) {
    const target = (this.cameraSystem.followedMarble && !this.cameraSystem.followedMarble.isEliminated)
      ? this.cameraSystem.followedMarble
      : leader;

    if (this.cameraSystem.followedMarble && !this.cameraSystem.followedMarble.isEliminated) {
      this.spotlightBadge.textContent = '📷 FOLLOWING';
      this.btnResetFollow.classList.remove('hidden');
    } else {
      this.spotlightBadge.textContent = '👑 CURRENT LEADER';
      this.btnResetFollow.classList.add('hidden');
    }

    if (!target) return;
    this.leaderAvatar.style.backgroundColor = target.colorHex;
    this.leaderAvatar.textContent = target.number.toString();
    this.leaderName.textContent = target.name;
    this.leaderSpeed.textContent = `Speed: ${target.currentSpeed.toFixed(1)} m/s`;
    if (this.leaderSpeedBar) {
      const speedPct = Math.min(100, Math.max(5, (target.currentSpeed / 35) * 100));
      this.leaderSpeedBar.style.width = `${speedPct}%`;
    }
  }

  private initSpeedLines() {
    this.speedLines = [];
    const count = 40;
    for (let i = 0; i < count; i++) {
      this.speedLines.push({
        angle: Math.random() * Math.PI * 2,
        dist: 0.15 + Math.random() * 0.85,
        length: 35 + Math.random() * 70,
        speed: 0.6 + Math.random() * 0.8,
        alpha: 0.2 + Math.random() * 0.5
      });
    }
  }

  private resizeSpeedLines() {
    if (!this.speedLinesCanvas) return;
    const parent = this.speedLinesCanvas.parentElement;
    this.speedLinesCanvas.width = parent?.clientWidth || window.innerWidth;
    this.speedLinesCanvas.height = parent?.clientHeight || window.innerHeight;
  }

  public updateFrame(delta: number) {
    if (!this.speedLinesCtx || !this.speedLinesCanvas) return;
    const ctx = this.speedLinesCtx;
    const width = this.speedLinesCanvas.width;
    const height = this.speedLinesCanvas.height;

    const leader = this.controller.leader;
    const speed = leader ? leader.currentSpeed : 0;
    const timeMultiplier = this.controller.timeMultiplier || 1;

    // Show speed lines when racing at high speed (> 20 m/s) or fast-forwarding (2x, 4x)
    const isHighSpeed = this.controller.state === 'racing' && (speed > 20 || timeMultiplier >= 2);

    if (!isHighSpeed) {
      ctx.clearRect(0, 0, width, height);
      return;
    }

    ctx.clearRect(0, 0, width, height);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxRadius = Math.sqrt(cx * cx + cy * cy);

    ctx.lineWidth = 2.0;

    for (const line of this.speedLines) {
      line.dist += delta * line.speed * (speed > 25 ? 1.8 : 1.1);
      if (line.dist > 1.0) {
        line.dist = 0.15 + Math.random() * 0.2;
        line.angle = Math.random() * Math.PI * 2;
      }

      const r1 = line.dist * maxRadius;
      const r2 = Math.min(maxRadius, r1 + line.length);

      const x1 = cx + Math.cos(line.angle) * r1;
      const y1 = cy + Math.sin(line.angle) * r1;
      const x2 = cx + Math.cos(line.angle) * r2;
      const y2 = cy + Math.sin(line.angle) * r2;

      ctx.strokeStyle = `rgba(0, 240, 255, ${line.alpha * 0.4})`;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  private showResultsScreen(rankings: MarbleParticipant[]) {
    const p1 = rankings[0];
    const p2 = rankings[1];
    const p3 = rankings[2];

    const winnerTime = (p1 && p1.finishTime) ? p1.finishTime : 0;

    if (p1) {
      document.getElementById('name-1')!.textContent = p1.name;
      document.getElementById('time-1')!.textContent = p1.finishTime ? this.formatTime(p1.finishTime) : 'Winner';
      const a1 = document.getElementById('avatar-1')!;
      a1.style.backgroundColor = p1.colorHex;
      a1.textContent = p1.number.toString();
    }
    if (p2) {
      document.getElementById('name-2')!.textContent = p2.name;
      const gap2 = (p2.finishTime && winnerTime) ? ` (+${Math.max(0.01, p2.finishTime - winnerTime).toFixed(2)}s)` : '';
      document.getElementById('time-2')!.textContent = p2.finishTime ? `${this.formatTime(p2.finishTime)}${gap2}` : '-';
      const a2 = document.getElementById('avatar-2')!;
      a2.style.backgroundColor = p2.colorHex;
      a2.textContent = p2.number.toString();
    }
    if (p3) {
      document.getElementById('name-3')!.textContent = p3.name;
      const gap3 = (p3.finishTime && winnerTime) ? ` (+${Math.max(0.01, p3.finishTime - winnerTime).toFixed(2)}s)` : '';
      document.getElementById('time-3')!.textContent = p3.finishTime ? `${this.formatTime(p3.finishTime)}${gap3}` : '-';
      const a3 = document.getElementById('avatar-3')!;
      a3.style.backgroundColor = p3.colorHex;
      a3.textContent = p3.number.toString();
    }

    // Populate full results table with all participants and their custom names
    let tableHtml = '';
    rankings.forEach((m, idx) => {
      const rank = idx + 1;
      const isFin = m.isFinished && m.finishTime !== null;
      const statusHtml = isFin
        ? '<span style="color:var(--accent-green);font-weight:700;">Finished</span>'
        : (m.isEliminated ? '<span style="color:#ef4444;font-weight:700;">Eliminated</span>' : 'Active');

      let timeDisplay = '-';
      if (m.finishTime !== null) {
        if (idx === 0) {
          timeDisplay = `<b>${this.formatTime(m.finishTime)}</b>`;
        } else {
          const gap = Math.max(0.01, m.finishTime - winnerTime).toFixed(2);
          timeDisplay = `${this.formatTime(m.finishTime)} <span style="color:var(--text-muted);font-size:0.75rem;">(+${gap}s)</span>`;
        }
      }
      const maxSpd = `${m.maxSpeed.toFixed(1)} m/s`;

      tableHtml += `
        <tr>
          <td><b>#${rank}</b></td>
          <td>
            <span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${m.colorHex};margin-right:6px;vertical-align:middle;"></span>
            ${m.name}
          </td>
          <td>${statusHtml}</td>
          <td style="font-family:var(--font-mono);">${timeDisplay}</td>
          <td style="font-family:var(--font-mono);">${maxSpd}</td>
        </tr>
      `;
    });

    this.resultsTableBody.innerHTML = tableHtml;
    this.resultsOverlay.classList.remove('hidden');
  }

  public showToast(message: string) {
    this.toastElement.textContent = message;
    this.toastElement.classList.remove('hidden');
    // Restart animation
    this.toastElement.style.animation = 'none';
    void this.toastElement.offsetWidth;
    this.toastElement.style.animation = 'fadeInOut 2.5s forwards';
  }
}
