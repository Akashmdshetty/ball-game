import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { CheckpointMarker } from '../track/TrackPiece';
import { SoundManager } from '../audio/SoundManager';

export interface MarbleParticipant {
  id: number;
  number: number;
  name: string;
  colorHex: string;
  threeColor: THREE.Color;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  radius: number;
  progressDistance: number;
  lastCheckpointIdx: number;
  lastProgressTime: number;
  isFinished: boolean;
  finishTime: number | null;
  finishRank: number | null;
  isEliminated: boolean;
  eliminationTime: number | null;
  currentSpeed: number;
  maxSpeed: number;
  stuckTimer: number;
  lastValidPosition: THREE.Vector3;
}

export class MarbleManager {
  private physics: PhysicsWorld;
  private scene: THREE.Scene;
  private soundManager: SoundManager;

  public marbles: MarbleParticipant[] = [];
  public instancedMesh!: THREE.InstancedMesh;
  private badgeSprites: THREE.Sprite[] = [];
  private dummy: THREE.Object3D = new THREE.Object3D();
  private sphereRadius: number = 0.55;

  constructor(physics: PhysicsWorld, scene: THREE.Scene, soundManager: SoundManager) {
    this.physics = physics;
    this.scene = scene;
    this.soundManager = soundManager;
  }

  /**
   * Generates high-contrast, vibrant, visually distinguishable colors
   */
  private generateVibrantColor(index: number, total: number): THREE.Color {
    // Golden ratio hue distribution + varied saturation/lightness
    const hue = (index * 0.618033988749895) % 1.0;
    const saturation = 0.85 + (index % 3) * 0.05;
    const lightness = 0.5 + (index % 4) * 0.08;
    return new THREE.Color().setHSL(hue, saturation, lightness);
  }

  /**
   * Draws a sleek, high-visibility racer name tag onto a 2D canvas
   */
  private drawTagCanvas(canvas: HTMLCanvasElement, num: number, color: THREE.Color, name: string) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const colorHex = '#' + color.getHexString();
    const w = canvas.width;
    const boxX = 10;
    const boxY = 8;
    const boxW = w - 20;
    const boxH = 68;
    const radius = 18;

    // 1. Tag Container Card with rounded corners
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, radius);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.fill();

    // Colored accent border with subtle neon glow
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = colorHex;
    ctx.shadowColor = colorHex;
    ctx.shadowBlur = 8;
    ctx.stroke();

    // 2. Downward pointer caret anchored to marble
    ctx.beginPath();
    const midX = w / 2;
    ctx.moveTo(midX - 14, boxY + boxH);
    ctx.lineTo(midX, boxY + boxH + 16);
    ctx.lineTo(midX + 14, boxY + boxH);
    ctx.closePath();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
    ctx.fill();
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    // 3. Left Number Circle Badge
    const circleX = boxX + 38;
    const circleY = boxY + boxH / 2;
    const circleR = 23;

    ctx.save();
    ctx.beginPath();
    ctx.arc(circleX, circleY, circleR, 0, Math.PI * 2);
    ctx.fillStyle = colorHex;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Number text inside circle
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 22px "Outfit", -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 4;
    ctx.fillText(num.toString(), circleX, circleY);
    ctx.restore();

    // 4. Marble Racer Name Text
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 6;

    let fontSize = 26;
    ctx.font = `800 ${fontSize}px "Outfit", -apple-system, sans-serif`;
    const textStartX = circleX + circleR + 14;
    const maxTextW = boxW - (textStartX - boxX) - 14;

    while (ctx.measureText(name).width > maxTextW && fontSize > 16) {
      fontSize -= 2;
      ctx.font = `800 ${fontSize}px "Outfit", -apple-system, sans-serif`;
    }

    ctx.fillText(name, textStartX, boxY + boxH / 2);
    ctx.restore();
  }

  /**
   * Creates a crisp text canvas sprite for marble racer name tags
   */
  private createNameTag(num: number, color: THREE.Color, name: string): THREE.Sprite {
    if (typeof document === 'undefined') {
      return new THREE.Sprite();
    }
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 100;
    this.drawTagCanvas(canvas, num, color, name);

    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    const spriteMat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      opacity: 0.98
    });

    const sprite = new THREE.Sprite(spriteMat);
    // Aspect ratio 360 / 100 = 3.6 -> scale (2.4, 0.67, 1)
    sprite.scale.set(2.4, 0.67, 1);
    sprite.renderOrder = 999;
    return sprite;
  }

  /**
   * Spawns marble participants in a clean non-overlapping grid formation behind the gate
   */
  public spawnParticipants(
    count: number,
    startPlatformPos: THREE.Vector3,
    startFrameQuaternion: THREE.Quaternion,
    isChaos: boolean = false,
    presetSpawnPositions?: THREE.Vector3[],
    customNames?: string[]
  ) {
    this.clear();

    const ballRadius = this.sphereRadius;
    const sphereGeo = new THREE.SphereGeometry(ballRadius, 24, 24);
    const sphereMat = new THREE.MeshStandardMaterial({
      roughness: 0.25,
      metalness: 0.25,
      emissive: 0x222222
    });

    this.instancedMesh = new THREE.InstancedMesh(sphereGeo, sphereMat, count);
    this.instancedMesh.castShadow = true;
    this.instancedMesh.receiveShadow = true;
    this.instancedMesh.frustumCulled = false; // Prevents Three.js from culling marbles as they move down the course!
    this.scene.add(this.instancedMesh);

    // Fallback grid calculations if presetSpawnPositions is not supplied
    const cols = Math.min(10, Math.max(4, Math.floor(Math.sqrt(count * 1.5))));
    const spacingX = ballRadius * 2.3;
    const spacingZ = ballRadius * 2.3;

    const bounciness = isChaos ? 0.75 : 0.45;
    const friction = isChaos ? 0.02 : 0.04;

    for (let i = 0; i < count; i++) {
      const num = i + 1;
      const color = this.generateVibrantColor(i, count);
      const colorHex = '#' + color.getHexString();

      let spawnPos: THREE.Vector3;
      if (presetSpawnPositions && presetSpawnPositions[i]) {
        spawnPos = presetSpawnPositions[i].clone();
      } else {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const offsetX = (col - (cols - 1) * 0.5) * spacingX;
        const offsetZ = 4.0 + row * spacingZ;
        const offsetY = ballRadius + 0.2;
        const localOffset = new THREE.Vector3(offsetX, offsetY, offsetZ).applyQuaternion(startFrameQuaternion);
        spawnPos = startPlatformPos.clone().add(localOffset);
      }

      const { body, collider } = this.physics.createMarbleBody(
        spawnPos,
        ballRadius,
        { type: 'marble', id: num },
        bounciness,
        friction
      );

      const assignedName = (customNames && customNames[i]) ? customNames[i] : `Marble #${num}`;

      // Create floating name tag for participants
      const badge = this.createNameTag(num, color, assignedName);
      badge.position.copy(spawnPos).add(new THREE.Vector3(0, ballRadius + 0.95, 0));
      badge.visible = i < 25; // display initially on first 25 marbles
      this.scene.add(badge);
      this.badgeSprites.push(badge);

      const marble: MarbleParticipant = {
        id: num,
        number: num,
        name: assignedName,
        colorHex,
        threeColor: color,
        body,
        collider,
        radius: ballRadius,
        progressDistance: 0,
        lastCheckpointIdx: 0,
        lastProgressTime: 0,
        isFinished: false,
        finishTime: null,
        finishRank: null,
        isEliminated: false,
        eliminationTime: null,
        currentSpeed: 0,
        maxSpeed: 0,
        stuckTimer: 0,
        lastValidPosition: spawnPos.clone()
      };

      this.marbles.push(marble);

      // Set instance color
      this.instancedMesh.setColorAt(i, color);

      // Set initial transform
      this.dummy.position.copy(spawnPos);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.instancedMesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }

  public setCustomNames(names: string[]) {
    for (let i = 0; i < this.marbles.length; i++) {
      if (names[i] && names[i].trim()) {
        this.marbles[i].name = names[i].trim();
        const sprite = this.badgeSprites[i];
        if (sprite && sprite.material.map) {
          const canvas = sprite.material.map.image as HTMLCanvasElement;
          if (canvas) {
            this.drawTagCanvas(canvas, this.marbles[i].number, this.marbles[i].threeColor, this.marbles[i].name);
            sprite.material.map.needsUpdate = true;
          }
        }
      }
    }
  }

  /**
   * Updates marble visual positions from Rapier physics rigid bodies and updates progress
   */
  public update(
    delta: number,
    raceTime: number,
    checkpoints: CheckpointMarker[],
    isRacing: boolean,
    isEliminationMode: boolean,
    lowestTrackY: number
  ) {
    if (!this.instancedMesh || this.marbles.length === 0) return;

    for (let i = 0; i < this.marbles.length; i++) {
      const marble = this.marbles[i];

      if (marble.isEliminated) {
        // Hide eliminated marbles beneath the scene
        this.dummy.position.set(0, -9999, 0);
        this.dummy.scale.set(0.001, 0.001, 0.001);
        this.dummy.updateMatrix();
        this.instancedMesh.setMatrixAt(i, this.dummy.matrix);
        if (this.badgeSprites[i]) this.badgeSprites[i].visible = false;
        continue;
      }

      // Read physics translation & rotation
      const t = marble.body.translation();
      const r = marble.body.rotation();

      this.dummy.position.set(t.x, t.y, t.z);
      this.dummy.quaternion.set(r.x, r.y, r.z, r.w);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.instancedMesh.setMatrixAt(i, this.dummy.matrix);

      // Velocity & speed
      const vel = marble.body.linvel();
      const speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
      marble.currentSpeed = speed;
      if (speed > marble.maxSpeed) marble.maxSpeed = speed;

      // Update badge position
      if (this.badgeSprites[i]) {
        this.badgeSprites[i].position.set(t.x, t.y + marble.radius + 0.95, t.z);
      }

      if (!isRacing || marble.isFinished) continue;

      // Checkpoint progress calculation
      const marblePos = new THREE.Vector3(t.x, t.y, t.z);
      this.calculateMarbleProgress(marble, marblePos, checkpoints);

      // Check if marble flew out of the track or fell into the void
      const currentCP = checkpoints[marble.lastCheckpointIdx] || checkpoints[0];
      const distXZ = currentCP ? Math.hypot(t.x - currentCP.position.x, t.z - currentCP.position.z) : 0;
      const fellIntoVoid = t.y < lowestTrackY - 12.0;
      const flewOffTrack = currentCP ? (t.y < currentCP.position.y - 14.0 && distXZ > 20.0) : false;

      if (fellIntoVoid || flewOffTrack) {
        // Marble flew off the track or dropped into the void: eliminate immediately (OUT - no respawn)
        this.eliminateMarble(marble, raceTime);
        continue;
      }

      // Stuck detection: speed < 0.25 m/s while remaining safely on the track
      if (speed < 0.25) {
        marble.stuckTimer += delta;
        const nextCP = checkpoints[Math.min(checkpoints.length - 1, marble.lastCheckpointIdx + 1)];
        let fwdX = 0;
        let fwdZ = 1;
        if (currentCP && nextCP) {
          const dx = nextCP.position.x - currentCP.position.x;
          const dz = nextCP.position.z - currentCP.position.z;
          const len = Math.hypot(dx, dz) || 1;
          fwdX = dx / len;
          fwdZ = dz / len;
        }

        if (marble.stuckTimer > 4.5) {
          // If stationary on track for > 4.5s, give a strong forward rolling launch
          marble.stuckTimer = 0;
          marble.body.setLinvel({ x: fwdX * 7.0, y: 1.5, z: fwdZ * 7.0 }, true);
        } else if (marble.stuckTimer > 1.8 && (marble.stuckTimer - delta) <= 1.8) {
          // Quick unstick hop: launch towards center of the track away from side rails
          const toCenter = currentCP ? currentCP.position.clone().sub(marblePos) : new THREE.Vector3();
          toCenter.y = 0;
          if (toCenter.lengthSq() > 0.01) {
            toCenter.normalize();
          }

          marble.body.setLinvel({
            x: toCenter.x * 4.0 + fwdX * 5.0,
            y: 3.5,
            z: toCenter.z * 4.0 + fwdZ * 5.0
          }, true);
        }
      } else {
        marble.stuckTimer = Math.max(0, marble.stuckTimer - delta * 0.5);
      }
    }

    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Projects marble onto track checkpoints to compute accurate distance traveled
   */
  private calculateMarbleProgress(
    marble: MarbleParticipant,
    pos: THREE.Vector3,
    checkpoints: CheckpointMarker[]
  ) {
    if (checkpoints.length === 0) return;

    // Search around last checkpoint index for efficiency
    const searchStart = Math.max(0, marble.lastCheckpointIdx - 3);
    const searchEnd = Math.min(checkpoints.length - 1, marble.lastCheckpointIdx + 12);

    let closestDistSq = Infinity;
    let closestIdx = marble.lastCheckpointIdx;

    for (let j = searchStart; j <= searchEnd; j++) {
      const dSq = pos.distanceToSquared(checkpoints[j].position);
      if (dSq < closestDistSq) {
        closestDistSq = dSq;
        closestIdx = j;
      }
    }

    if (closestIdx >= marble.lastCheckpointIdx) {
      marble.lastCheckpointIdx = closestIdx;
      marble.lastValidPosition.copy(checkpoints[closestIdx].position);
      marble.progressDistance = checkpoints[closestIdx].distance;
    }
  }

  /**
   * Respawns marble at last safe checkpoint
   */
  public respawnMarble(marble: MarbleParticipant, checkpoints: CheckpointMarker[]) {
    const cp = checkpoints[marble.lastCheckpointIdx] || checkpoints[0];
    const spawnPos = cp ? cp.position.clone().add(new THREE.Vector3(0, 1.8, 0)) : marble.lastValidPosition;

    const nextCP = checkpoints[Math.min(checkpoints.length - 1, marble.lastCheckpointIdx + 1)];
    let fwdX = 0;
    let fwdZ = 1;
    if (cp && nextCP) {
      const dx = nextCP.position.x - cp.position.x;
      const dz = nextCP.position.z - cp.position.z;
      const len = Math.hypot(dx, dz) || 1;
      fwdX = dx / len;
      fwdZ = dz / len;
    }

    marble.body.setTranslation(spawnPos, true);
    marble.body.setLinvel({ x: fwdX * 5.0, y: -0.5, z: fwdZ * 5.0 }, true);
    marble.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    marble.stuckTimer = 0;
  }

  /**
   * Eliminates a marble
   */
  public eliminateMarble(marble: MarbleParticipant, raceTime: number) {
    marble.isEliminated = true;
    marble.eliminationTime = raceTime;
    marble.body.setTranslation({ x: 0, y: -9999, z: 0 }, true);
    marble.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.soundManager.playElimination();
  }

  /**
   * Updates visibility of badge sprites so tags never vanish during race
   */
  public updateBadgeVisibility(topMarbles: MarbleParticipant[]) {
    for (let i = 0; i < this.marbles.length; i++) {
      const marble = this.marbles[i];
      if (this.badgeSprites[i]) {
        this.badgeSprites[i].visible = !marble.isEliminated;
      }
    }
  }

  public clear() {
    if (this.instancedMesh) {
      this.scene.remove(this.instancedMesh);
      this.instancedMesh.geometry.dispose();
      (this.instancedMesh.material as THREE.Material).dispose();
    }
    for (const sprite of this.badgeSprites) {
      this.scene.remove(sprite);
      sprite.material.map?.dispose();
      sprite.material.dispose();
    }
    this.badgeSprites = [];

    for (const marble of this.marbles) {
      this.physics.world.removeRigidBody(marble.body);
    }
    this.marbles = [];
  }
}
