import * as THREE from 'three';
import { MarbleParticipant } from '../participants/MarbleManager';
import { GeneratedTrack } from '../track/TrackGenerator';

export type CameraMode = 'cinematic' | 'leader' | 'action' | 'free';
export type CameraHoldAction = 'left' | 'right' | 'up' | 'down' | 'zoomIn' | 'zoomOut';

export class CameraSystem {
  public camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'cinematic';
  public touchCamEnabled: boolean = false;
  private domElement: HTMLElement;

  // Smoothing targets
  private targetPos: THREE.Vector3 = new THREE.Vector3();
  private targetLookAt: THREE.Vector3 = new THREE.Vector3();
  private currentLookAt: THREE.Vector3 = new THREE.Vector3();
  private smoothTrackFwd: THREE.Vector3 = new THREE.Vector3(0, 0, 1);

  // Free camera & manual orbit offsets (usable in all modes via Arrow keys or Touch)
  private isPointerDown: boolean = false;
  private pointerDownPos: { x: number; y: number } = { x: 0, y: 0 };
  private pointerPrev: { x: number; y: number } = { x: 0, y: 0 };
  private freeSpherical: THREE.Spherical = new THREE.Spherical(32, Math.PI / 3, 0);
  private freeCenter: THREE.Vector3 = new THREE.Vector3(0, 40, 0);

  private manualYawOffset: number = 0;
  private manualHeightOffset: number = 0;
  private manualDistOffset: number = 0;

  // Multi-touch pinch state
  private activeTouchPts: Map<number, { x: number; y: number }> = new Map();
  private prevPinchDist: number | null = null;

  // Continuous key / touch-pad hold state
  private heldActions: Set<CameraHoldAction> = new Set();

  // Optional player-selected marble to follow
  public followedMarble: MarbleParticipant | null = null;
  public onCanvasClick?: (clientX: number, clientY: number) => void;
  public onManualOffsetChange?: (hasOffset: boolean) => void;

  // Cinematic timer
  private cinematicTimer: number = 0;
  private cinematicShotIdx: number = 0;

  // FOV and dynamic shake effects
  private baseFov: number = 60;
  private targetFov: number = 60;
  private shakeIntensity: number = 0;
  private shakeDuration: number = 0;

  // Wall occlusion raycaster & scratch vectors
  private occlusionRaycaster: THREE.Raycaster = new THREE.Raycaster();
  private _rayDir: THREE.Vector3 = new THREE.Vector3();
  private _desiredDir: THREE.Vector3 = new THREE.Vector3();
  private _tmpVec: THREE.Vector3 = new THREE.Vector3();
  private _upAxis: THREE.Vector3 = new THREE.Vector3(0, 1, 0);

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;

    // Auto-enable touch cam helper on coarse-pointer (mobile/tablet) devices
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) {
      this.touchCamEnabled = true;
    }

    this.setupPointerAndTouchControls();
    this.setupKeyboardControls();
  }

  private setupPointerAndTouchControls() {
    this.domElement.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.activeTouchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activeTouchPts.size === 1) {
        this.isPointerDown = true;
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
        this.pointerPrev = { x: e.clientX, y: e.clientY };
        this.prevPinchDist = null;
      } else if (this.activeTouchPts.size === 2) {
        this.isPointerDown = false;
        this.prevPinchDist = this.computePinchDist();
      }
    });

    const handlePointerEnd = (e: PointerEvent) => {
      const hadSingle = this.activeTouchPts.size === 1 && this.isPointerDown;
      this.activeTouchPts.delete(e.pointerId);

      if (this.activeTouchPts.size < 2) {
        this.prevPinchDist = null;
      }

      if (hadSingle && e.target === this.domElement) {
        const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
        if (dist < 6) {
          this.onCanvasClick?.(e.clientX, e.clientY);
        }
      }

      if (this.activeTouchPts.size === 0) {
        this.isPointerDown = false;
      }
    };

    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);

    this.domElement.addEventListener('pointermove', (e) => {
      if (this.activeTouchPts.has(e.pointerId)) {
        this.activeTouchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // Two-finger pinch to zoom
      if (this.activeTouchPts.size === 2 && (this.mode === 'free' || this.touchCamEnabled)) {
        const dist = this.computePinchDist();
        if (dist !== null && this.prevPinchDist !== null) {
          const deltaDist = this.prevPinchDist - dist;
          this.applyZoomDelta(deltaDist * 0.12);
        }
        this.prevPinchDist = dist;
        return;
      }

      const canOrbit = this.mode === 'free' || this.touchCamEnabled;
      if (!this.isPointerDown || !canOrbit) return;

      const dx = e.clientX - this.pointerPrev.x;
      const dy = e.clientY - this.pointerPrev.y;
      this.pointerPrev = { x: e.clientX, y: e.clientY };

      if (this.mode === 'free') {
        this.freeSpherical.theta -= dx * 0.006;
        this.freeSpherical.phi = Math.max(0.12, Math.min(Math.PI * 0.46, this.freeSpherical.phi - dy * 0.006));
      } else {
        this.manualYawOffset -= dx * 0.007;
        this.manualHeightOffset = Math.max(-4, Math.min(26, this.manualHeightOffset + dy * 0.045));
        this.notifyOffsetState();
      }
    });

    this.domElement.addEventListener('wheel', (e) => {
      if (this.mode !== 'free' && !this.touchCamEnabled) return;
      this.applyZoomDelta(e.deltaY * 0.04);
    }, { passive: true });
  }

  private computePinchDist(): number | null {
    if (this.activeTouchPts.size < 2) return null;
    const pts = Array.from(this.activeTouchPts.values());
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private setupKeyboardControls() {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      const action = this.mapKeyToAction(e.key);
      if (action) {
        e.preventDefault();
        this.heldActions.add(action);
      } else if (e.key === '0' || e.key === 'c' || e.key === 'C') {
        this.resetManualOffsets();
      }
    });

    window.addEventListener('keyup', (e) => {
      const action = this.mapKeyToAction(e.key);
      if (action) {
        this.heldActions.delete(action);
      }
    });

    window.addEventListener('blur', () => {
      this.heldActions.clear();
    });
  }

  private mapKeyToAction(key: string): CameraHoldAction | null {
    switch (key) {
      case 'ArrowLeft': return 'left';
      case 'ArrowRight': return 'right';
      case 'ArrowUp': return 'up';
      case 'ArrowDown': return 'down';
      case '=':
      case '+':
      case 'PageUp': return 'zoomIn';
      case '-':
      case '_':
      case 'PageDown': return 'zoomOut';
      default: return null;
    }
  }

  public setManualHold(action: CameraHoldAction, active: boolean) {
    if (active) {
      this.heldActions.add(action);
    } else {
      this.heldActions.delete(action);
    }
  }

  public setTouchCamEnabled(enabled: boolean) {
    this.touchCamEnabled = enabled;
  }

  public resetManualOffsets() {
    this.manualYawOffset = 0;
    this.manualHeightOffset = 0;
    this.manualDistOffset = 0;
    this.notifyOffsetState();
  }

  public hasManualOffset(): boolean {
    return Math.abs(this.manualYawOffset) > 0.02 ||
      Math.abs(this.manualHeightOffset) > 0.1 ||
      Math.abs(this.manualDistOffset) > 0.1;
  }

  private notifyOffsetState() {
    this.onManualOffsetChange?.(this.hasManualOffset());
  }

  private applyZoomDelta(deltaAmount: number) {
    if (this.mode === 'free') {
      this.freeSpherical.radius = Math.max(8, Math.min(200, this.freeSpherical.radius + deltaAmount));
    } else {
      this.manualDistOffset = Math.max(-8, Math.min(35, this.manualDistOffset + deltaAmount));
      this.notifyOffsetState();
    }
  }

  private processHeldCameraControls(delta: number) {
    if (this.heldActions.size === 0) return;

    const yawSpeed = 2.0;
    const heightSpeed = 14.0;
    const zoomSpeed = 22.0;

    if (this.mode === 'free') {
      if (this.heldActions.has('left')) this.freeSpherical.theta += yawSpeed * delta;
      if (this.heldActions.has('right')) this.freeSpherical.theta -= yawSpeed * delta;
      if (this.heldActions.has('up')) {
        this.freeSpherical.phi = Math.max(0.12, this.freeSpherical.phi - 1.3 * delta);
      }
      if (this.heldActions.has('down')) {
        this.freeSpherical.phi = Math.min(Math.PI * 0.46, this.freeSpherical.phi + 1.3 * delta);
      }
      if (this.heldActions.has('zoomIn')) this.applyZoomDelta(-zoomSpeed * delta);
      if (this.heldActions.has('zoomOut')) this.applyZoomDelta(zoomSpeed * delta);
    } else {
      let changed = false;
      if (this.heldActions.has('left')) {
        this.manualYawOffset += yawSpeed * delta;
        changed = true;
      }
      if (this.heldActions.has('right')) {
        this.manualYawOffset -= yawSpeed * delta;
        changed = true;
      }
      if (this.heldActions.has('up')) {
        this.manualHeightOffset = Math.min(26, this.manualHeightOffset + heightSpeed * delta);
        changed = true;
      }
      if (this.heldActions.has('down')) {
        this.manualHeightOffset = Math.max(-4, this.manualHeightOffset - heightSpeed * delta);
        changed = true;
      }
      if (this.heldActions.has('zoomIn')) {
        this.applyZoomDelta(-zoomSpeed * delta);
      }
      if (this.heldActions.has('zoomOut')) {
        this.applyZoomDelta(zoomSpeed * delta);
      }
      if (changed) this.notifyOffsetState();
    }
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

  /**
   * Computes smooth track forward direction around a marble so camera stays aligned with the chute
   */
  private updateSmoothTrackForward(delta: number, target: MarbleParticipant | null, track: GeneratedTrack | null) {
    if (!target || !track || track.checkpoints.length < 2) return;

    const cps = track.checkpoints;
    const idx = Math.max(0, Math.min(cps.length - 2, target.lastCheckpointIdx));
    const nextIdx = Math.min(cps.length - 1, idx + 2);
    const prevIdx = Math.max(0, nextIdx - 2);

    this._tmpVec.copy(cps[nextIdx].position).sub(cps[prevIdx].position);
    this._tmpVec.y = 0;
    if (this._tmpVec.lengthSq() > 0.05) {
      this._tmpVec.normalize();
      this.smoothTrackFwd.lerp(this._tmpVec, Math.min(1.0, delta * 3.5)).normalize();
    }
  }

  /**
   * Ensures track walls/rails never block the camera's sightline to the marbles
   */
  private preventWallOcclusion(track: GeneratedTrack | null) {
    if (!track || this.mode === 'free') return;

    this._rayDir.copy(this.targetPos).sub(this.targetLookAt);
    const dist = this._rayDir.length();
    if (dist < 1.0) return;
    this._rayDir.divideScalar(dist);

    this.occlusionRaycaster.set(this.targetLookAt, this._rayDir);
    this.occlusionRaycaster.far = dist;

    const hits = this.occlusionRaycaster.intersectObjects(track.group.children, true);
    if (hits.length > 0 && hits[0].distance < dist - 1.2) {
      // Lift camera smoothly above the blocking wall/chute and bring slightly closer
      const minClearY = this.targetLookAt.y + 11.5;
      if (this.targetPos.y < minClearY) {
        this.targetPos.y = minClearY;
      }
      // Pull closer along horizontal direction toward lookAt if deeply occluded
      if (hits[0].distance < dist * 0.7) {
        this.targetPos.lerp(this.targetLookAt, 0.25);
        this.targetPos.y = Math.max(this.targetPos.y, minClearY + 2.5);
      }
    }
  }

  public update(
    delta: number,
    leader: MarbleParticipant | null,
    marbles: MarbleParticipant[],
    track: GeneratedTrack | null,
    isCountdown: boolean
  ) {
    this.processHeldCameraControls(delta);

    if (isCountdown && track) {
      this.updateCountdownCamera(delta, track);
      this.currentLookAt.lerp(this.targetLookAt, Math.min(1.0, delta * 4.5));
      this.camera.position.lerp(this.targetPos, Math.min(1.0, delta * 4.5));
      this.camera.lookAt(this.currentLookAt);
      return;
    }

    if (this.followedMarble && this.followedMarble.isEliminated) {
      this.followedMarble = null;
    }
    const focusTarget = this.followedMarble || leader;

    this.updateSmoothTrackForward(delta, focusTarget, track);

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

    // Apply user's manual yaw/height/zoom offsets in non-free modes
    if (this.mode !== 'free' && this.hasManualOffset()) {
      this._desiredDir.copy(this.targetPos).sub(this.targetLookAt);
      if (Math.abs(this.manualYawOffset) > 0.001) {
        this._desiredDir.applyAxisAngle(this._upAxis, this.manualYawOffset);
      }
      const horizLen = Math.hypot(this._desiredDir.x, this._desiredDir.z);
      if (horizLen > 0.5 && Math.abs(this.manualDistOffset) > 0.01) {
        const scale = Math.max(4, horizLen + this.manualDistOffset) / horizLen;
        this._desiredDir.x *= scale;
        this._desiredDir.z *= scale;
      }
      this._desiredDir.y = Math.max(4.5, this._desiredDir.y + this.manualHeightOffset);
      this.targetPos.copy(this.targetLookAt).add(this._desiredDir);
    }

    // Keep sightline clear over side guard rails
    this.preventWallOcclusion(track);

    // Dynamic FOV kick based on focused marble speed + portrait aspect compensation
    const aspect = this.camera.aspect || 1;
    const effectiveBaseFov = aspect < 1.0
      ? Math.min(88, Math.max(this.baseFov, this.baseFov / Math.pow(aspect, 0.52)))
      : this.baseFov;

    if (focusTarget && this.mode !== 'free') {
      const speed = focusTarget.currentSpeed;
      const speedFactor = Math.min(1.0, Math.max(0, (speed - 10) / 30));
      this.targetFov = effectiveBaseFov + speedFactor * 12;
    } else {
      this.targetFov = effectiveBaseFov;
    }

    if (Math.abs(this.camera.fov - this.targetFov) > 0.05) {
      this.camera.fov += (this.targetFov - this.camera.fov) * Math.min(1.0, delta * 4.0);
      this.camera.updateProjectionMatrix();
    }

    // Smoothly interpolate lookAt and camera position
    const lerpRate = Math.min(1.0, delta * 6.5);
    this.currentLookAt.lerp(this.targetLookAt, lerpRate);
    this.camera.position.lerp(this.targetPos, lerpRate);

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

    const angle = this.cinematicTimer * 0.55;
    const radius = 24;
    this.targetPos.set(
      startPos.x + Math.sin(angle) * radius,
      startPos.y + 15 + Math.cos(angle * 0.5) * 3,
      startPos.z + Math.cos(angle) * radius
    );
    this.targetLookAt.set(startPos.x, startPos.y + 1.5, startPos.z + 8);
  }

  private updateLeaderCamera(_delta: number, leader: MarbleParticipant | null) {
    if (!leader) return;

    const t = leader.body.translation();
    const speed = leader.currentSpeed;
    const fwd = this.smoothTrackFwd;

    // Look ahead smoothly along the track corridor (never snaps sideways on bumper collisions)
    const lookDist = Math.min(8.5, 3.0 + speed * 0.25);
    this.targetLookAt.set(
      t.x + fwd.x * lookDist,
      t.y - lookDist * 0.14,
      t.z + fwd.z * lookDist
    );

    // Elevated behind-chase position clearly above 4.2m-6.8m guard rails
    const camDist = 14 + Math.min(speed * 0.3, 10);
    const camHeight = 10.5 + Math.min(speed * 0.15, 4.5);

    this.targetPos.set(
      t.x - fwd.x * camDist,
      t.y + camHeight,
      t.z - fwd.z * camDist
    );
  }

  private updateActionCamera(_delta: number, marbles: MarbleParticipant[], leader: MarbleParticipant | null) {
    // Centroid of top 8 active marbles
    let count = 0;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < marbles.length && count < 8; i++) {
      const m = marbles[i];
      if (!m.isFinished && !m.isEliminated) {
        const t = m.body.translation();
        cx += t.x;
        cy += t.y;
        cz += t.z;
        count++;
      }
    }
    if (count === 0) {
      this.updateLeaderCamera(_delta, leader);
      return;
    }

    this.targetLookAt.set(cx / count, cy / count, cz / count);

    // Elevated oscillating over-the-shoulder angle that stays well above side rails
    const fwd = this.smoothTrackFwd;
    const rightX = fwd.z;
    const rightZ = -fwd.x;
    const time = performance.now() * 0.001;
    const sway = Math.sin(time * 0.45) * 9.0;

    this.targetPos.set(
      this.targetLookAt.x - fwd.x * 13.5 + rightX * sway,
      this.targetLookAt.y + 11.5,
      this.targetLookAt.z - fwd.z * 13.5 + rightZ * sway
    );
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
    const fwd = this.smoothTrackFwd;
    const rightX = fwd.z;
    const rightZ = -fwd.x;

    this.targetLookAt.set(t.x + fwd.x * 3.0, t.y, t.z + fwd.z * 3.0);

    switch (this.cinematicShotIdx) {
      case 0: // Elevated helicopter chase (behind & slightly right, clear above walls)
        this.targetPos.set(
          t.x - fwd.x * 18 + rightX * 7,
          t.y + 15.5,
          t.z - fwd.z * 18 + rightZ * 7
        );
        break;
      case 1: // High front-facing hero shot (ahead of marbles looking back as they charge down)
        this.targetPos.set(
          t.x + fwd.x * 20 - rightX * 6,
          t.y + 12.0,
          t.z + fwd.z * 20 - rightZ * 6
        );
        break;
      case 2: // Elevated trackside drone sweep (high above rail height so marbles stay visible)
        this.targetPos.set(
          t.x - fwd.x * 8 - rightX * 14,
          t.y + 13.5,
          t.z - fwd.z * 8 - rightZ * 14
        );
        break;
      case 3: // Wide sky panoramic overview
        this.targetPos.set(
          t.x - fwd.x * 24 + rightX * 16,
          t.y + 23.0,
          t.z - fwd.z * 24 + rightZ * 16
        );
        break;
    }
  }

  private updateFreeCamera(_delta: number, leader: MarbleParticipant | null) {
    if (leader) {
      const t = leader.body.translation();
      this._tmpVec.set(t.x, t.y, t.z);
      this.freeCenter.lerp(this._tmpVec, 0.08);
    }

    this._tmpVec.setFromSpherical(this.freeSpherical).add(this.freeCenter);
    this.targetPos.copy(this._tmpVec);
    this.targetLookAt.copy(this.freeCenter);
  }
}
