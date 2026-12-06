import * as THREE from 'three';
import confetti from 'canvas-confetti';
import { PRNG } from '../core/PRNG';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { TrackGenerator, GeneratedTrack, GameMode } from '../track/TrackGenerator';
import { MarbleManager, MarbleParticipant } from '../participants/MarbleManager';
import { ObstacleManager, InteractiveTool } from '../obstacles/ObstacleManager';
import { CameraSystem } from '../camera/CameraSystem';
import { SoundManager } from '../audio/SoundManager';
import { SceneManager } from '../renderer/SceneManager';

export type RaceState = 'menu' | 'generating' | 'ready' | 'countdown' | 'racing' | 'finished' | 'results';

export interface RaceConfig {
  participantCount: number;
  mode: GameMode;
  trackSections: number;
  obstacleIntensity: 'low' | 'medium' | 'high' | 'extreme';
  gravityScale: number;
  seed: string;
}

export class RaceController {
  public state: RaceState = 'menu';
  public config: RaceConfig = {
    participantCount: 100,
    mode: 'classic',
    trackSections: 20,
    obstacleIntensity: 'medium',
    gravityScale: 1.8,
    seed: PRNG.generateRandomSeed()
  };

  public raceTime: number = 0;
  public timeMultiplier: number = 1.0;
  public isPaused: boolean = false;

  public customNames: string[] = [];
  public finishGracePeriod: number = -1; // Countdown after 1st finisher

  private prng!: PRNG;
  private trackGenerator: TrackGenerator;
  private marbleManager: MarbleManager;
  private obstacleManager: ObstacleManager;
  private cameraSystem: CameraSystem;
  private soundManager: SoundManager;
  private sceneManager: SceneManager;
  private physics: PhysicsWorld;

  public currentTrack: GeneratedTrack | null = null;
  public leader: MarbleParticipant | null = null;
  public finishedMarbles: MarbleParticipant[] = [];
  public rankedMarbles: MarbleParticipant[] = [];
  public activeTool: InteractiveTool = 'shockwave';

  private countdownTimer: number = 3.99;
  private finishCheckRadiusSq: number = 25;
  private lowestTrackY: number = -50;
  private raycaster: THREE.Raycaster = new THREE.Raycaster();
  private rankingTimer: number = 0;
  private _sunTarget: THREE.Vector3 = new THREE.Vector3();

  // UI callbacks
  public onStateChange?: (state: RaceState) => void;
  public onCountdownTick?: (count: string | number) => void;
  public onLeaderboardUpdate?: (rankings: MarbleParticipant[], leader: MarbleParticipant | null) => void;
  public onRaceFinish?: (results: MarbleParticipant[]) => void;
  public onWinnerDeclared?: (winner: MarbleParticipant) => void;
  public onFollowedMarbleChange?: (marble: MarbleParticipant | null) => void;
  public onInteractiveAction?: (message: string) => void;

  constructor(
    physics: PhysicsWorld,
    sceneManager: SceneManager,
    marbleManager: MarbleManager,
    cameraSystem: CameraSystem,
    soundManager: SoundManager
  ) {
    this.physics = physics;
    this.sceneManager = sceneManager;
    this.marbleManager = marbleManager;
    this.cameraSystem = cameraSystem;
    this.soundManager = soundManager;
    this.trackGenerator = new TrackGenerator(this.physics, this.sceneManager.scene);
    this.obstacleManager = new ObstacleManager(this.physics, this.sceneManager.scene, this.soundManager);
    this.obstacleManager.onBoostTrigger = () => {
      this.cameraSystem.triggerShake(0.35, 0.25);
    };
    this.cameraSystem.onCanvasClick = (x, y) => this.handleCanvasClick(x, y);
  }

  public prepareRace(newSeed?: string) {
    if (newSeed) {
      this.config.seed = newSeed;
    }
    this.prng = new PRNG(this.config.seed);
    this.physics.setGravity(this.config.gravityScale);
    this.physics.configurePerformanceMode(this.config.participantCount);
    this.setState('generating');
    this.obstacleManager.clearInteractive();
    this.cameraSystem.followedMarble = null;
    this.onFollowedMarbleChange?.(null);

    // 1. Generate procedural track
    this.currentTrack = this.trackGenerator.generate(
      this.prng,
      this.config.trackSections,
      this.config.mode,
      this.config.obstacleIntensity,
      this.config.participantCount
    );

    // Compute lowest track Y elevation for fall-off boundary
    let minY = Infinity;
    for (const cp of this.currentTrack.checkpoints) {
      if (cp.position.y < minY) minY = cp.position.y;
    }
    this.lowestTrackY = minY;

    // 2. Spawn marble participants firmly on starting platform
    this.marbleManager.spawnParticipants(
      this.config.participantCount,
      this.currentTrack.startPosition,
      new THREE.Quaternion(),
      this.config.mode === 'chaos',
      this.currentTrack.spawnPositions,
      this.customNames
    );

    this.finishedMarbles = [];
    this.rankedMarbles = [...this.marbleManager.marbles];
    this.leader = this.rankedMarbles[0] || null;
    this.raceTime = 0;
    this.rankingTimer = 0;
    this.finishGracePeriod = -1;

    // Update finish trigger box dimensions
    if (this.currentTrack.finishLine) {
      const ext = this.currentTrack.finishLine.halfExtents;
      this.finishCheckRadiusSq = ext.x * ext.x + ext.z * ext.z + 16;
    }

    this.setState('ready');
  }

  public startCountdown() {
    this.setState('countdown');
    this.countdownTimer = 3.99;
  }

  private startRace() {
    this.setState('racing');
    this.raceTime = 0;

    // Open starting gate barrier
    if (this.currentTrack?.startingGate) {
      this.currentTrack.startingGate.open();
    }
    this.soundManager.playGateOpen();
  }

  public update(delta: number) {
    if (this.isPaused) return;

    // Apply speed multiplier
    const effectiveDelta = delta * this.timeMultiplier;

    // 1. Countdown state logic
    if (this.state === 'countdown') {
      const prevInt = Math.ceil(this.countdownTimer);
      this.countdownTimer -= delta;
      const curInt = Math.ceil(this.countdownTimer);

      if (curInt !== prevInt && curInt > 0) {
        this.soundManager.playCountdown(curInt);
        this.onCountdownTick?.(curInt);
      }

      if (this.countdownTimer <= 0) {
        this.soundManager.playCountdown('GO');
        this.onCountdownTick?.('GO!');
        this.startRace();
      }
    }

    // 2. Racing / Active simulation
    if (this.state === 'racing' || this.state === 'finished') {
      this.raceTime += effectiveDelta;

      // Adaptive Rapier physics stepping for high marble counts (1000+ marbles)
      const count = this.marbleManager.marbles.length;
      const subSteps = count > 400
        ? (this.timeMultiplier >= 2 ? 2 : 1)
        : (this.timeMultiplier > 2 ? 3 : 2);
      const stepDelta = effectiveDelta / subSteps;
      for (let s = 0; s < subSteps; s++) {
        this.physics.step(stepDelta);
      }

      // Update obstacles & interactive toys
      const now = performance.now() * 0.001;
      this.obstacleManager.update(now, effectiveDelta, this.currentTrack, this.marbleManager.marbles);
      this.obstacleManager.checkSpecialTriggers(this.marbleManager.marbles, this.currentTrack);

      // Update marble positions & progress
      const isElimination = this.config.mode === 'elimination' || this.config.mode === 'last_standing';
      this.marbleManager.update(
        effectiveDelta,
        this.raceTime,
        this.currentTrack?.checkpoints || [],
        this.state === 'racing',
        isElimination,
        this.lowestTrackY
      );

      // Check finish line crossings & throttled 10 Hz leaderboard sorting/DOM update
      if (this.state === 'racing') {
        const hadFinish = this.checkFinishLine();
        this.rankingTimer += delta;
        if (hadFinish || this.rankingTimer >= 0.1) {
          this.rankingTimer = 0;
          this.updateRankings();
        }

        // Handle countdown timer after winner has crossed
        if (this.finishGracePeriod > 0) {
          this.finishGracePeriod -= effectiveDelta;
          if (this.finishGracePeriod <= 0) {
            this.finishGracePeriod = 0;
            this.finishRace();
          }
        }
      }
    }

    // Update camera & sun shadows
    const targetEntity = this.cameraSystem.followedMarble || this.leader || this.marbleManager.marbles[0] || null;
    if (targetEntity) {
      const t = targetEntity.body.translation();
      this._sunTarget.set(t.x, t.y, t.z);
      this.sceneManager.updateSunPosition(this._sunTarget);
    }

    this.cameraSystem.update(
      delta,
      this.leader,
      this.marbleManager.marbles,
      this.currentTrack,
      this.state === 'countdown'
    );
  }

  private checkFinishLine(): boolean {
    if (!this.currentTrack?.finishLine) return false;
    const finishPos = this.currentTrack.finishLine.position;
    const finishRadiusSq = this.finishCheckRadiusSq;
    const totalDist = this.currentTrack.totalDistance;
    const marbles = this.marbleManager.marbles;
    let newFinish = false;

    for (let i = 0; i < marbles.length; i++) {
      const marble = marbles[i];
      if (marble.isFinished || marble.isEliminated) continue;

      const t = marble.body.translation();
      const dx = t.x - finishPos.x;
      const dy = t.y - finishPos.y;
      const dz = t.z - finishPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      // Close to finish line or reached final distance
      const reachedByDistance = marble.progressDistance >= (totalDist - 12);
      const closeToSensor = distSq < finishRadiusSq;

      if ((closeToSensor || reachedByDistance) && marble.lastCheckpointIdx >= (this.currentTrack.checkpoints.length - 4)) {
        marble.isFinished = true;
        marble.finishTime = this.raceTime;
        marble.finishRank = this.finishedMarbles.length + 1;
        this.finishedMarbles.push(marble);
        newFinish = true;

        // Sound & celebratory feedback on first 3 finishers
        if (marble.finishRank === 1) {
          this.soundManager.playFinish();
          this.triggerConfetti();
          this.onWinnerDeclared?.(marble);
          if (this.finishGracePeriod < 0) {
            this.finishGracePeriod = 15.0;
          }
        } else if (marble.finishRank <= 3) {
          this.soundManager.playFinish();
          this.triggerConfetti();
        }
      }
    }

    // Count active (non-eliminated) marbles without array allocation
    let activeCount = 0;
    let firstSurviving: MarbleParticipant | null = null;
    for (let i = 0; i < marbles.length; i++) {
      if (!marbles[i].isEliminated) {
        activeCount++;
        if (!firstSurviving) firstSurviving = marbles[i];
      }
    }

    if (newFinish && this.finishedMarbles.length >= activeCount) {
      this.finishRace();
    }

    if (this.config.mode === 'last_standing' && activeCount === 1 && firstSurviving && !firstSurviving.isFinished) {
      firstSurviving.isFinished = true;
      firstSurviving.finishTime = this.raceTime;
      firstSurviving.finishRank = 1;
      this.finishedMarbles.push(firstSurviving);
      this.finishRace();
      newFinish = true;
    }

    return newFinish;
  }

  private updateRankings() {
    // Sort in-place on rankedMarbles (1. Finished by rank, 2. Active by distance, 3. Eliminated)
    this.rankedMarbles.sort((a, b) => {
      if (a.isFinished && b.isFinished) return (a.finishRank || 0) - (b.finishRank || 0);
      if (a.isFinished) return -1;
      if (b.isFinished) return 1;

      if (a.isEliminated && b.isEliminated) return (b.eliminationTime || 0) - (a.eliminationTime || 0);
      if (a.isEliminated) return 1;
      if (b.isEliminated) return -1;

      return b.progressDistance - a.progressDistance;
    });

    this.leader = this.rankedMarbles[0] || null;
    this.marbleManager.updateBadgeVisibility(this.rankedMarbles, this.cameraSystem.followedMarble);
    this.onLeaderboardUpdate?.(this.rankedMarbles, this.leader);
  }

  public finishRace() {
    if (this.state === 'finished' || this.state === 'results') return;
    this.setState('finished');
    this.soundManager.playVictory();
    this.triggerConfetti();

    // Finalize finish times for all non-eliminated participants
    const winnerTime = (this.finishedMarbles[0] && this.finishedMarbles[0].finishTime) || this.raceTime;
    const totalDist = this.currentTrack?.totalDistance || 100;

    let previousTime = winnerTime;
    for (let i = 0; i < this.rankedMarbles.length; i++) {
      const m = this.rankedMarbles[i];
      if (m.isEliminated) continue;

      if (!m.isFinished || m.finishTime === null) {
        m.isFinished = true;
        m.finishRank = i + 1;
        // Project finish time based on remaining track distance and marble speed
        const remainingDist = Math.max(0.5, totalDist - m.progressDistance);
        const estSpeed = Math.max(6.0, Math.min(22.0, m.currentSpeed || (m.maxSpeed * 0.6) || 10.0));
        const deltaSec = remainingDist / estSpeed;
        const projectedTime = Math.max(previousTime + 0.18 + (i * 0.02), winnerTime + deltaSec);
        m.finishTime = Math.round(projectedTime * 100) / 100;
        previousTime = m.finishTime;

        if (!this.finishedMarbles.includes(m)) {
          this.finishedMarbles.push(m);
        }
      } else {
        previousTime = Math.max(previousTime, m.finishTime);
      }
    }

    setTimeout(() => {
      this.setState('results');
      this.onRaceFinish?.(this.rankedMarbles);
    }, 1800);
  }

  private triggerConfetti() {
    // Dual side cannons + center burst for esports-style victory
    confetti({
      particleCount: 80,
      angle: 60,
      spread: 60,
      origin: { x: 0.05, y: 0.75 }
    });
    confetti({
      particleCount: 80,
      angle: 120,
      spread: 60,
      origin: { x: 0.95, y: 0.75 }
    });
    confetti({
      particleCount: 60,
      spread: 90,
      origin: { x: 0.5, y: 0.55 }
    });
    this.cameraSystem.triggerShake(0.35, 0.35);
  }

  public setTimeMultiplier(mult: number) {
    this.timeMultiplier = mult;
  }

  public togglePause(): boolean {
    this.isPaused = !this.isPaused;
    return this.isPaused;
  }

  public setState(state: RaceState) {
    this.state = state;
    this.onStateChange?.(state);
  }

  public resetRace() {
    this.prepareRace(this.config.seed);
    this.startCountdown();
  }

  public setActiveTool(tool: InteractiveTool) {
    this.activeTool = tool;
  }

  public clearFollowedMarble() {
    this.cameraSystem.followedMarble = null;
    this.marbleManager.updateBadgeVisibility(this.rankedMarbles, null);
    this.onFollowedMarbleChange?.(null);
  }

  public followMarble(marble: MarbleParticipant) {
    this.cameraSystem.followedMarble = marble;
    if (this.cameraSystem.mode === 'action') {
      this.cameraSystem.setMode('leader');
    }
    this.marbleManager.updateBadgeVisibility(this.rankedMarbles, marble);
    this.onFollowedMarbleChange?.(marble);
  }

  public triggerQuakeHop() {
    if (this.state !== 'racing') return;
    this.obstacleManager.triggerQuakeHop(this.marbleManager.marbles);
    this.onInteractiveAction?.('🌊 QUAKE HOP!');
  }

  public triggerCatchupBoost() {
    if (this.state !== 'racing') return;
    this.obstacleManager.triggerCatchupBoost(this.rankedMarbles, this.currentTrack);
    this.onInteractiveAction?.('🚀 PACK CATCH-UP BOOST!');
  }

  public handleCanvasClick(clientX: number, clientY: number) {
    if (this.state !== 'racing' && this.state !== 'ready') return;
    if (!this.currentTrack) return;

    const rect = this.sceneManager.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.sceneManager.camera);

    // 1. Follow Marble mode: pick closest active marble along camera ray
    if (this.activeTool === 'follow') {
      const ray = this.raycaster.ray;
      let bestMarble: MarbleParticipant | null = null;
      let bestRayDist = Infinity;
      const pt = new THREE.Vector3();

      for (const m of this.marbleManager.marbles) {
        if (m.isEliminated) continue;
        const t = m.body.translation();
        pt.set(t.x, t.y, t.z);
        const distToRay = ray.distanceToPoint(pt);
        if (distToRay <= m.radius * 2.4) {
          const camDist = ray.origin.distanceTo(pt);
          if (camDist < bestRayDist) {
            bestRayDist = camDist;
            bestMarble = m;
          }
        }
      }

      if (bestMarble) {
        this.followMarble(bestMarble);
        this.onInteractiveAction?.(`📷 Following ${bestMarble.name}`);
      } else if (this.cameraSystem.followedMarble) {
        this.clearFollowedMarble();
        this.onInteractiveAction?.('👑 Back to Race Leader');
      }
      return;
    }

    // 2. Track Power Tools: raycast onto track meshes (or fallback to nearest ray-to-marble plane)
    const hits = this.raycaster.intersectObjects(this.currentTrack.group.children, true);
    if (hits.length === 0) return;

    const hitPoint = hits[0].point.clone();

    // Find nearest checkpoint forward direction for directional boost pads
    const cps = this.currentTrack.checkpoints;
    let bestIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < cps.length; i++) {
      const dSq = hitPoint.distanceToSquared(cps[i].position);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    const nextIdx = Math.min(cps.length - 1, bestIdx + 1);
    const prevIdx = Math.max(0, nextIdx - 1);
    const trackFwd = cps.length >= 2
      ? cps[nextIdx].position.clone().sub(cps[prevIdx].position).normalize()
      : new THREE.Vector3(0, 0, 1);

    switch (this.activeTool) {
      case 'shockwave':
        this.obstacleManager.spawnShockwave(hitPoint, this.marbleManager.marbles);
        break;
      case 'boost':
        this.obstacleManager.spawnTempBoost(hitPoint, trackFwd);
        this.onInteractiveAction?.('⚡ Dropped Turbo Boost!');
        break;
      case 'bumper':
        this.obstacleManager.spawnTempBumper(hitPoint);
        this.onInteractiveAction?.('🧱 Dropped Pinball Bumper!');
        break;
      case 'magnet':
        this.obstacleManager.spawnMagnetWell(hitPoint);
        this.onInteractiveAction?.('🧲 Dropped Vortex Magnet!');
        break;
    }
  }
}
