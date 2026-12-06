import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { CheckpointMarker } from '../track/TrackPiece';
import { SoundManager } from '../audio/SoundManager';

const MAX_VISIBLE_BADGES = 18;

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
  hiddenInMesh?: boolean;
}

interface PooledBadge {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement | null;
  texture: THREE.CanvasTexture | null;
  assignedMarbleId: number;
  assignedName: string;
  targetMarble: MarbleParticipant | null;
}

export class MarbleManager {
  private physics: PhysicsWorld;
  private scene: THREE.Scene;
  private soundManager: SoundManager;

  public marbles: MarbleParticipant[] = [];
  public instancedMesh!: THREE.InstancedMesh;
  private badgePool: PooledBadge[] = [];
  private sphereRadius: number = 0.55;

  // Reusable scratch objects to eliminate per-frame GC allocations
  private _pos: THREE.Vector3 = new THREE.Vector3();
  private _quat: THREE.Quaternion = new THREE.Quaternion();
  private _scaleOne: THREE.Vector3 = new THREE.Vector3(1, 1, 1);
  private _scaleZero: THREE.Vector3 = new THREE.Vector3(0.0001, 0.0001, 0.0001);
  private _mat4: THREE.Matrix4 = new THREE.Matrix4();
  private _toCenter: THREE.Vector3 = new THREE.Vector3();

  constructor(physics: PhysicsWorld, scene: THREE.Scene, soundManager: SoundManager) {
    this.physics = physics;
    this.scene = scene;
    this.soundManager = soundManager;
  }

  /**
   * Generates high-contrast, vibrant, visually distinguishable colors
   */
  private generateVibrantColor(index: number): THREE.Color {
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

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, radius);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.fill();

    ctx.lineWidth = 3.5;
    ctx.strokeStyle = colorHex;
    ctx.shadowColor = colorHex;
    ctx.shadowBlur = 8;
    ctx.stroke();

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

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 22px "Outfit", -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 4;
    ctx.fillText(num.toString(), circleX, circleY);
    ctx.restore();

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
   * Creates a pooled reusable badge sprite (max 18 total even for 1000+ marbles)
   */
  private createPooledBadge(): PooledBadge {
    if (typeof document === 'undefined') {
      const sprite = new THREE.Sprite();
      sprite.visible = false;
      return {
        sprite,
        canvas: null,
        texture: null,
        assignedMarbleId: -1,
        assignedName: '',
        targetMarble: null
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 100;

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
    sprite.scale.set(2.4, 0.67, 1);
    sprite.renderOrder = 999;
    sprite.visible = false;

    return {
      sprite,
      canvas,
      texture,
      assignedMarbleId: -1,
      assignedName: '',
      targetMarble: null
    };
  }

  /**
   * Spawns marble participants in a clean non-overlapping formation behind the gate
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
    // Adaptive sphere LOD so 1000+ marbles render at high FPS
    const segments = count > 500 ? 10 : count > 250 ? 14 : count > 100 ? 18 : 24;
    const sphereGeo = new THREE.SphereGeometry(ballRadius, segments, segments);
    const sphereMat = new THREE.MeshStandardMaterial({
      roughness: 0.25,
      metalness: 0.25,
      emissive: 0x222222
    });

    this.instancedMesh = new THREE.InstancedMesh(sphereGeo, sphereMat, count);
    this.instancedMesh.castShadow = count <= 750;
    this.instancedMesh.receiveShadow = count <= 350;
    this.instancedMesh.frustumCulled = false;
    this.scene.add(this.instancedMesh);

    const cols = Math.min(10, Math.max(4, Math.floor(Math.sqrt(count * 1.5))));
    const spacingX = ballRadius * 2.3;
    const spacingZ = ballRadius * 2.3;

    const bounciness = isChaos ? 0.75 : 0.45;
    const friction = isChaos ? 0.02 : 0.04;
    const useCcd = count <= 350;

    // Create fixed small pool of floating badges
    const poolSize = Math.min(count, MAX_VISIBLE_BADGES);
    for (let k = 0; k < poolSize; k++) {
      const slot = this.createPooledBadge();
      this.scene.add(slot.sprite);
      this.badgePool.push(slot);
    }

    for (let i = 0; i < count; i++) {
      const num = i + 1;
      const color = this.generateVibrantColor(i);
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
        friction,
        useCcd
      );

      const assignedName = (customNames && customNames[i]) ? customNames[i] : `Marble #${num}`;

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
        lastValidPosition: spawnPos.clone(),
        hiddenInMesh: false
      };

      this.marbles.push(marble);

      this.instancedMesh.setColorAt(i, color);
      this._quat.identity();
      this._mat4.compose(spawnPos, this._quat, this._scaleOne);
      this.instancedMesh.setMatrixAt(i, this._mat4);
    }

    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;

    // Bind initial top marbles to badge pool
    this.updateBadgeVisibility(this.marbles);
  }

  public setCustomNames(names: string[]) {
    for (let i = 0; i < this.marbles.length; i++) {
      if (names[i] && names[i].trim()) {
        this.marbles[i].name = names[i].trim();
      }
    }
    for (const slot of this.badgePool) {
      slot.assignedMarbleId = -1;
    }
    this.updateBadgeVisibility(this.marbles);
  }

  /**
   * Updates marble visual positions from Rapier physics rigid bodies and updates progress
   */
  public update(
    delta: number,
    raceTime: number,
    checkpoints: CheckpointMarker[],
    isRacing: boolean,
    _isEliminationMode: boolean,
    lowestTrackY: number
  ) {
    if (!this.instancedMesh || this.marbles.length === 0) return;

    const cpLen = checkpoints.length;
    const minYBound = lowestTrackY - 12.0;
    let matrixDirty = false;

    for (let i = 0; i < this.marbles.length; i++) {
      const marble = this.marbles[i];

      if (marble.isEliminated) {
        if (!marble.hiddenInMesh) {
          this._pos.set(0, -9999, 0);
          this._quat.identity();
          this._mat4.compose(this._pos, this._quat, this._scaleZero);
          this.instancedMesh.setMatrixAt(i, this._mat4);
          marble.hiddenInMesh = true;
          matrixDirty = true;
        }
        continue;
      }

      const t = marble.body.translation();
      const r = marble.body.rotation();

      this._pos.set(t.x, t.y, t.z);
      this._quat.set(r.x, r.y, r.z, r.w);
      this._mat4.compose(this._pos, this._quat, this._scaleOne);
      this.instancedMesh.setMatrixAt(i, this._mat4);
      matrixDirty = true;

      const vel = marble.body.linvel();
      const speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
      marble.currentSpeed = speed;
      if (speed > marble.maxSpeed) marble.maxSpeed = speed;

      if (!isRacing || marble.isFinished) continue;

      this.calculateMarbleProgress(marble, t.x, t.y, t.z, checkpoints, cpLen);

      const currentCP = checkpoints[marble.lastCheckpointIdx] || checkpoints[0];
      const fellIntoVoid = t.y < minYBound;
      let flewOffTrack = false;
      if (!fellIntoVoid && currentCP && t.y < currentCP.position.y - 14.0) {
        const dx = t.x - currentCP.position.x;
        const dz = t.z - currentCP.position.z;
        if (dx * dx + dz * dz > 400.0) {
          flewOffTrack = true;
        }
      }

      if (fellIntoVoid || flewOffTrack) {
        this.eliminateMarble(marble, raceTime);
        continue;
      }

      if (speed < 0.25) {
        marble.stuckTimer += delta;
        const nextCP = checkpoints[Math.min(cpLen - 1, marble.lastCheckpointIdx + 1)];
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
          marble.stuckTimer = 0;
          marble.body.setLinvel({ x: fwdX * 7.0, y: 1.5, z: fwdZ * 7.0 }, true);
        } else if (marble.stuckTimer > 1.8 && (marble.stuckTimer - delta) <= 1.8) {
          if (currentCP) {
            this._toCenter.set(currentCP.position.x - t.x, 0, currentCP.position.z - t.z);
            if (this._toCenter.lengthSq() > 0.01) {
              this._toCenter.normalize();
            }
          } else {
            this._toCenter.set(0, 0, 0);
          }

          marble.body.setLinvel({
            x: this._toCenter.x * 4.0 + fwdX * 5.0,
            y: 3.5,
            z: this._toCenter.z * 4.0 + fwdZ * 5.0
          }, true);
        }
      } else {
        marble.stuckTimer = Math.max(0, marble.stuckTimer - delta * 0.5);
      }
    }

    if (matrixDirty) {
      this.instancedMesh.instanceMatrix.needsUpdate = true;
    }

    // Update positions only for the <= 18 pooled badge sprites
    for (let k = 0; k < this.badgePool.length; k++) {
      const slot = this.badgePool[k];
      const m = slot.targetMarble;
      if (!m || m.isEliminated) {
        slot.sprite.visible = false;
        continue;
      }
      const mt = m.body.translation();
      slot.sprite.position.set(mt.x, mt.y + m.radius + 0.95, mt.z);
      slot.sprite.visible = true;
    }
  }

  /**
   * Projects marble onto track checkpoints using zero-allocation scalar math
   */
  private calculateMarbleProgress(
    marble: MarbleParticipant,
    px: number,
    py: number,
    pz: number,
    checkpoints: CheckpointMarker[],
    cpLen: number
  ) {
    if (cpLen === 0) return;

    const searchStart = Math.max(0, marble.lastCheckpointIdx - 3);
    const searchEnd = Math.min(cpLen - 1, marble.lastCheckpointIdx + 12);

    let closestDistSq = Infinity;
    let closestIdx = marble.lastCheckpointIdx;

    for (let j = searchStart; j <= searchEnd; j++) {
      const cp = checkpoints[j].position;
      const dx = px - cp.x;
      const dy = py - cp.y;
      const dz = pz - cp.z;
      const dSq = dx * dx + dy * dy + dz * dz;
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
   * Assigns the <= 18 pooled badge sprites to the Top ranked marbles (+ followed marble)
   */
  public updateBadgeVisibility(topMarbles: MarbleParticipant[], followedMarble?: MarbleParticipant | null) {
    if (this.badgePool.length === 0) return;

    let slotIdx = 0;
    let followedId = -1;

    if (followedMarble && !followedMarble.isEliminated) {
      followedId = followedMarble.id;
      this.assignBadgeSlot(slotIdx++, followedMarble);
    }

    for (let i = 0; i < topMarbles.length && slotIdx < this.badgePool.length; i++) {
      const m = topMarbles[i];
      if (m.isEliminated || m.id === followedId) continue;
      this.assignBadgeSlot(slotIdx++, m);
    }

    for (let k = slotIdx; k < this.badgePool.length; k++) {
      this.badgePool[k].targetMarble = null;
      this.badgePool[k].sprite.visible = false;
    }
  }

  private assignBadgeSlot(slotIdx: number, marble: MarbleParticipant) {
    const slot = this.badgePool[slotIdx];
    slot.targetMarble = marble;

    if (slot.assignedMarbleId !== marble.id || slot.assignedName !== marble.name) {
      slot.assignedMarbleId = marble.id;
      slot.assignedName = marble.name;
      if (slot.canvas && slot.texture) {
        this.drawTagCanvas(slot.canvas, marble.number, marble.threeColor, marble.name);
        slot.texture.needsUpdate = true;
      }
    }

    const mt = marble.body.translation();
    slot.sprite.position.set(mt.x, mt.y + marble.radius + 0.95, mt.z);
    slot.sprite.visible = true;
  }

  public clear() {
    if (this.instancedMesh) {
      this.scene.remove(this.instancedMesh);
      this.instancedMesh.geometry.dispose();
      (this.instancedMesh.material as THREE.Material).dispose();
    }
    for (const slot of this.badgePool) {
      this.scene.remove(slot.sprite);
      slot.texture?.dispose();
      slot.sprite.material.dispose();
    }
    this.badgePool = [];

    for (const marble of this.marbles) {
      this.physics.world.removeRigidBody(marble.body);
    }
    this.marbles = [];
  }
}
