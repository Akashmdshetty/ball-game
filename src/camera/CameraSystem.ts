import * as THREE from 'three';
import { MarbleParticipant } from '../participants/MarbleManager';
import { GeneratedTrack } from '../track/TrackGenerator';

export type CameraMode = 'cinematic' | 'leader' | 'action' | 'free';

export class CameraSystem {
  public camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'cinematic';
  private domElement: HTMLElement;

  // Smoothing targets
  private targetPos: THREE.Vector3 = new THREE.Vector3();
  private targetLookAt: THREE.Vector3 = new THREE.Vector3();
  private currentLookAt: THREE.Vector3 = new THREE.Vector3();

  // Free camera controls & click detection
  private isPointerDown: boolean = false;
  private pointerDownPos: { x: number; y: number } = { x: 0, y: 0 };
  private pointerPrev: { x: number; y: number } = { x: 0, y: 0 };
  private freeSpherical: THREE.Spherical = new THREE.Spherical(35, Math.PI / 3, 0);
  private freeCenter: THREE.Vector3 = new THREE.Vector3(0, 40, 0);

  // Optional player-selected marble to follow
  public followedMarble: MarbleParticipant | null = null;
  public onCanvasClick?: (clientX: number, clientY: number) => void;

  // Cinematic timer
  private cinematicTimer: number = 0;
  private cinematicShotIdx: number = 0;

  // FOV and dynamic shake effects
  private baseFov: number = 60;
  private targetFov: number = 60;
  private shakeIntensity: number = 0;
  private shakeDuration: number = 0;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;

    this.setupFreeControls();
  }

  private setupFreeControls() {
    this.domElement.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.isPointerDown = true;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.pointerPrev = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('pointerup', (e) => {
      if (this.isPointerDown && e.target === this.domElement) {
        const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
        if (dist < 6) {
          this.onCanvasClick?.(e.clientX, e.clientY);
        }
      }
      this.isPointerDown = false;
    });

    this.domElement.addEventListener('pointermove', (e) => {
      if (!this.isPointerDown || this.mode !== 'free') return;

      const dx = e.clientX - this.pointerPrev.x;
      const dy = e.clientY - this.pointerPrev.y;
      this.pointerPrev = { x: e.clientX, y: e.clientY };

      this.freeSpherical.theta -= dx * 0.006;
      this.freeSpherical.phi = Math.max(0.1, Math.min(Math.PI * 0.48, this.freeSpherical.phi - dy * 0.006));
    });

    this.domElement.addEventListener('wheel', (e) => {
      if (this.mode !== 'free') return;
      this.freeSpherical.radius = Math.max(8, Math.min(200, this.freeSpherical.radius + e.deltaY * 0.05));
    }, { passive: true });
  }

  public setMode(mode: CameraMode) {
    this.mode = mode;
    if (mode === 'free') {
      this.freeCenter.copy(this.currentLookAt);
    }
  }

  public triggerShake(intensity: number = 0.5, duration: number = 0.25) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = Math.max(this.shakeDuration, duration);
  }

  public update(
    delta: number,
    leader: MarbleParticipant | null,
    marbles: MarbleParticipant[],
    track: GeneratedTrack | null,
    isCountdown: boolean
  ) {
    if (isCountdown && track) {
      // Dramatic sweep during starting countdown
      this.updateCountdownCamera(delta, track);
      return;
    }

    if (this.followedMarble && this.followedMarble.isEliminated) {
      this.followedMarble = null;
    }
    const focusTarget = this.followedMarble || leader;

    switch (this.mode) {
      case 'leader':
        this.updateLeaderCamera(delta, focusTarget);
        break;
      case 'action':
        this.updateActionCamera(delta, marbles, focusTarget);
        break;
      case 'cinematic':
        this.updateCinematicCamera(delta, focusTarget, track);
        break;
      case 'free':
        this.updateFreeCamera(delta, focusTarget);
        break;
    }

    // Dynamic FOV kick based on focused marble speed (arcade rush feel)
    if (focusTarget && this.mode !== 'free') {
      const speed = focusTarget.currentSpeed;
      const speedFactor = Math.min(1.0, Math.max(0, (speed - 10) / 30));
      this.targetFov = this.baseFov + speedFactor * 14;
    } else {
      this.targetFov = this.baseFov;
    }

    if (Math.abs(this.camera.fov - this.targetFov) > 0.05) {
      this.camera.fov += (this.targetFov - this.camera.fov) * Math.min(1.0, delta * 4.0);
      this.camera.updateProjectionMatrix();
    }

    // Smoothly interpolate lookAt and camera position to prevent jitter
    this.currentLookAt.lerp(this.targetLookAt, Math.min(1.0, delta * 6.0));
    this.camera.position.lerp(this.targetPos, Math.min(1.0, delta * 6.0));

    // Impact micro-shake
    if (this.shakeDuration > 0) {
      this.shakeDuration -= delta;
      const decay = Math.max(0, this.shakeDuration / 0.25);
      const curIntensity = this.shakeIntensity * decay;
      this.camera.position.x += (Math.random() - 0.5) * curIntensity;
      this.camera.position.y += (Math.random() - 0.5) * curIntensity;
      this.camera.position.z += (Math.random() - 0.5) * curIntensity;
      if (this.shakeDuration <= 0) {
        this.shakeIntensity = 0;
      }
    }

    this.camera.lookAt(this.currentLookAt);
  }

  private updateCountdownCamera(delta: number, track: GeneratedTrack) {
    this.cinematicTimer += delta;
    const startPos = track.startPosition;

    // Orbit slowly around starting platform
    const angle = this.cinematicTimer * 0.6;
    const radius = 22;
    this.targetPos.set(
      startPos.x + Math.sin(angle) * radius,
      startPos.y + 12 + Math.cos(angle * 0.5) * 4,
      startPos.z + Math.cos(angle) * radius
    );
    this.targetLookAt.copy(startPos).add(new THREE.Vector3(0, 2, 6));
  }

  private updateLeaderCamera(_delta: number, leader: MarbleParticipant | null) {
    if (!leader) return;

    const t = leader.body.translation();
    const vel = leader.body.linvel();
    const leaderPos = new THREE.Vector3(t.x, t.y, t.z);

    // Look ahead in direction of motion
    const speed = leader.currentSpeed;
    const lookAhead = new THREE.Vector3(vel.x, vel.y * 0.5, vel.z).normalize().multiplyScalar(Math.min(speed * 0.4, 8));
    this.targetLookAt.copy(leaderPos).add(lookAhead);

    // Dynamic distance based on speed
    const camDist = 12 + Math.min(speed * 0.35, 12);
    const camHeight = 7 + Math.min(speed * 0.2, 5);

    // Camera stays behind leader's velocity vector, or fallback to +Z
    const backVec = new THREE.Vector3(vel.x, 0, vel.z).normalize().multiplyScalar(-camDist);
    if (backVec.lengthSq() < 0.1) {
      backVec.set(0, 0, -camDist);
    }

    this.targetPos.copy(leaderPos).add(backVec).add(new THREE.Vector3(0, camHeight, 0));
  }

  private updateActionCamera(delta: number, marbles: MarbleParticipant[], leader: MarbleParticipant | null) {
    // Finds dense cluster of active marbles or dramatic jump
    const activeMarbles = marbles.filter(m => !m.isFinished && !m.isEliminated);
    if (activeMarbles.length === 0) {
      this.updateLeaderCamera(delta, leader);
      return;
    }

    // Top 5 cluster centroid
    const cluster = activeMarbles.slice(0, 5);
    const center = new THREE.Vector3();
    for (const m of cluster) {
      const t = m.body.translation();
      center.add(new THREE.Vector3(t.x, t.y, t.z));
    }
    center.divideScalar(cluster.length);

    this.targetLookAt.copy(center);

    // Low, aggressive side-action angle
    const time = performance.now() * 0.001;
    const sideOffset = new THREE.Vector3(
      Math.sin(time * 0.5) * 14,
      5.5,
      Math.cos(time * 0.5) * -12
    );
    this.targetPos.copy(center).add(sideOffset);
  }

  private updateCinematicCamera(delta: number, leader: MarbleParticipant | null, track: GeneratedTrack | null) {
    this.cinematicTimer += delta;

    // Switch shot angle every 5.5 seconds for engaging broadcast-style viewing
    if (this.cinematicTimer > 5.5) {
      this.cinematicTimer = 0;
      this.cinematicShotIdx = (this.cinematicShotIdx + 1) % 4;
    }

    if (!leader || !track) return;

    const t = leader.body.translation();
    const leaderPos = new THREE.Vector3(t.x, t.y, t.z);
    this.targetLookAt.copy(leaderPos);

    switch (this.cinematicShotIdx) {
      case 0: // High bird's eye drone shot
        this.targetPos.set(leaderPos.x + 8, leaderPos.y + 24, leaderPos.z - 18);
        break;
      case 1: // Low flyby trackside shot
        this.targetPos.set(leaderPos.x - 16, leaderPos.y + 4, leaderPos.z + 12);
        break;
      case 2: // Reverse chase shot (looking frontally at descending marbles)
        this.targetPos.set(leaderPos.x + 2, leaderPos.y + 6, leaderPos.z + 18);
        break;
      case 3: // Wide panoramic overview
        this.targetPos.set(leaderPos.x + 28, leaderPos.y + 18, leaderPos.z - 28);
        break;
    }
  }

  private updateFreeCamera(_delta: number, leader: MarbleParticipant | null) {
    if (leader) {
      const t = leader.body.translation();
      this.freeCenter.lerp(new THREE.Vector3(t.x, t.y, t.z), 0.05);
    }

    const pos = new THREE.Vector3().setFromSpherical(this.freeSpherical).add(this.freeCenter);
    this.targetPos.copy(pos);
    this.targetLookAt.copy(this.freeCenter);
  }
}
