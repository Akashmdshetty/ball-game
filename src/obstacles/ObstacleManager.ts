import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { MarbleParticipant } from '../participants/MarbleManager';
import { GeneratedTrack } from '../track/TrackGenerator';
import { SoundManager } from '../audio/SoundManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';

export type InteractiveTool = 'follow' | 'shockwave' | 'boost' | 'bumper' | 'magnet';

interface ShockwaveEffect {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

interface TempBoostZone {
  position: THREE.Vector3;
  forward: THREE.Vector3;
  mesh: THREE.Group;
  expiresAt: number;
}

interface TempBumper {
  body: RAPIER.RigidBody;
  mesh: THREE.Mesh;
  expiresAt: number;
}

interface MagnetWell {
  position: THREE.Vector3;
  mesh: THREE.Group;
  expiresAt: number;
}

export class ObstacleManager {
  private physics: PhysicsWorld;
  private scene: THREE.Scene;
  private soundManager: SoundManager;
  public onBoostTrigger?: () => void;

  private padCooldowns: Map<number, number> = new Map();
  private lastBoostSoundTime: number = 0;
  private lastBumperSoundTime: number = 0;

  private shockwaves: ShockwaveEffect[] = [];
  private tempBoosts: TempBoostZone[] = [];
  private tempBumpers: TempBumper[] = [];
  private magnetWells: MagnetWell[] = [];

  constructor(physics: PhysicsWorld, scene: THREE.Scene, soundManager: SoundManager) {
    this.physics = physics;
    this.scene = scene;
    this.soundManager = soundManager;
  }

  /**
   * Updates all dynamic/kinematic track obstacles and temporary interactive toys
   */
  public update(time: number, delta: number, track: GeneratedTrack | null, marbles?: MarbleParticipant[]) {
    if (track) {
      for (const obstacle of track.movingObstacles) {
        obstacle.update(time, delta);
      }
    }

    // Animate shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += delta;
      const p = sw.age / sw.maxAge;
      if (p >= 1) {
        this.scene.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        (sw.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
      } else {
        const scale = 1 + p * 8.5;
        sw.mesh.scale.set(scale, scale, 1);
        (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9;
      }
    }

    // Expire temporary boost pads
    for (let i = this.tempBoosts.length - 1; i >= 0; i--) {
      const tb = this.tempBoosts[i];
      tb.mesh.rotation.y += delta * 3.0;
      if (time >= tb.expiresAt) {
        this.disposeGroup(tb.mesh);
        this.tempBoosts.splice(i, 1);
      }
    }

    // Expire temporary bumpers
    for (let i = this.tempBumpers.length - 1; i >= 0; i--) {
      const bm = this.tempBumpers[i];
      if (time >= bm.expiresAt) {
        this.physics.world.removeRigidBody(bm.body);
        this.scene.remove(bm.mesh);
        bm.mesh.geometry.dispose();
        (bm.mesh.material as THREE.Material).dispose();
        this.tempBumpers.splice(i, 1);
      } else {
        const pulse = 1.0 + Math.sin(time * 8.0) * 0.06;
        bm.mesh.scale.set(pulse, 1.0, pulse);
      }
    }

    // Apply magnet pull & expire magnet wells
    for (let i = this.magnetWells.length - 1; i >= 0; i--) {
      const mw = this.magnetWells[i];
      mw.mesh.rotation.y -= delta * 5.0;
      if (time >= mw.expiresAt) {
        this.disposeGroup(mw.mesh);
        this.magnetWells.splice(i, 1);
      } else if (marbles) {
        const pullRadiusSq = 13.0 * 13.0;
        for (const m of marbles) {
          if (m.isFinished || m.isEliminated) continue;
          const t = m.body.translation();
          const dx = mw.position.x - t.x;
          const dy = (mw.position.y + 0.6) - t.y;
          const dz = mw.position.z - t.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < pullRadiusSq && dSq > 0.4) {
            const dist = Math.sqrt(dSq);
            const strength = (1.0 - dist / 13.0) * 32.0 * delta;
            // Inward pull + subtle swirl
            const swirlX = -dz / dist;
            const swirlZ = dx / dist;
            m.body.applyImpulse(
              {
                x: (dx / dist) * strength + swirlX * strength * 0.35,
                y: Math.max(-0.2, (dy / dist) * strength * 0.4),
                z: (dz / dist) * strength + swirlZ * strength * 0.35
              },
              true
            );
          }
        }
      }
    }
  }

  /**
   * Checks trigger interactions with per-marble cooldowns so boosts feel fast & controlled
   */
  public checkSpecialTriggers(marbles: MarbleParticipant[], track: GeneratedTrack | null) {
    if (!track) return;

    const now = performance.now() * 0.001;

    const applyPadBoost = (padNumId: number, padPos: THREE.Vector3, padFwd: THREE.Vector3, strength: number, radiusSq: number) => {
      for (let mIdx = 0; mIdx < marbles.length; mIdx++) {
        const marble = marbles[mIdx];
        if (marble.isFinished || marble.isEliminated) continue;

        const t = marble.body.translation();
        const dx = t.x - padPos.x;
        const dy = t.y - padPos.y;
        const dz = t.z - padPos.z;
        if (dx * dx + dy * dy + dz * dz >= radiusSq) continue;

        const key = marble.id * 4096 + padNumId;
        const lastTime = this.padCooldowns.get(key) || 0;
        if (now - lastTime < 0.45) continue;
        this.padCooldowns.set(key, now);

        // Cap speed so marbles don't launch over track walls
        if (marble.currentSpeed < 40) {
          const boostImpulse = padFwd.clone().multiplyScalar(strength);
          marble.body.applyImpulse(
            { x: boostImpulse.x, y: Math.min(2.0, boostImpulse.y), z: boostImpulse.z },
            true
          );
        }

        if (now - this.lastBoostSoundTime > 0.12) {
          this.lastBoostSoundTime = now;
          this.soundManager.playBoost();
          this.onBoostTrigger?.();
        }
      }
    };

    // 1. Track boost pads
    for (let i = 0; i < track.boostPads.length; i++) {
      const pad = track.boostPads[i];
      applyPadBoost(i, pad.position, pad.forward, pad.strength, 4.0 * 4.0);
    }

    // 2. Player-dropped interactive boost pads
    for (let i = 0; i < this.tempBoosts.length; i++) {
      const tb = this.tempBoosts[i];
      applyPadBoost(2048 + i, tb.position, tb.forward, 20.0, 4.2 * 4.2);
    }
  }

  /**
   * Interactive Click Power: Shockwave Blast at 3D track position
   */
  public spawnShockwave(position: THREE.Vector3, marbles: MarbleParticipant[]) {
    const ringGeo = new THREE.RingGeometry(0.6, 1.1, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.copy(position).add(new THREE.Vector3(0, 0.35, 0));
    this.scene.add(ringMesh);
    this.shockwaves.push({ mesh: ringMesh, age: 0, maxAge: 0.55 });

    const blastRadius = 9.0;
    const blastRadiusSq = blastRadius * blastRadius;
    for (const m of marbles) {
      if (m.isFinished || m.isEliminated) continue;
      const t = m.body.translation();
      const dx = t.x - position.x;
      const dy = t.y - position.y;
      const dz = t.z - position.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < blastRadiusSq) {
        const dist = Math.max(0.5, Math.sqrt(dSq));
        const falloff = 1.0 - dist / blastRadius;
        const horizForce = (12.0 + falloff * 14.0) / dist;
        m.body.applyImpulse(
          {
            x: dx * horizForce,
            y: 6.5 + falloff * 6.5,
            z: dz * horizForce
          },
          true
        );
      }
    }

    this.soundManager.playBounce(1.3);
    this.onBoostTrigger?.();
  }

  /**
   * Interactive Click Power: Drop a temporary Turbo Boost Pad on the track
   */
  public spawnTempBoost(position: THREE.Vector3, forward: THREE.Vector3) {
    const now = performance.now() * 0.001;
    const grp = new THREE.Group();
    grp.position.copy(position).add(new THREE.Vector3(0, 0.25, 0));

    const disc = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 3.2, 24),
      new THREE.MeshBasicMaterial({ color: 0x06d6a0, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    disc.rotation.x = -Math.PI / 2;
    grp.add(disc);

    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.2, 0.15, 18),
      new THREE.MeshBasicMaterial({ color: 0x00ffaa, transparent: true, opacity: 0.55 })
    );
    grp.add(core);

    this.scene.add(grp);
    this.tempBoosts.push({
      position: position.clone(),
      forward: forward.clone().normalize(),
      mesh: grp,
      expiresAt: now + 6.0
    });
    this.soundManager.playBoost();
  }

  /**
   * Interactive Click Power: Drop a temporary bouncy Neon Pinball Bumper on the track
   */
  public spawnTempBumper(position: THREE.Vector3) {
    const now = performance.now() * 0.001;
    const radius = 1.35;
    const halfH = 1.35;
    const pos = position.clone().add(new THREE.Vector3(0, halfH * 0.9, 0));

    const geo = new THREE.CylinderGeometry(radius, radius * 1.12, halfH * 2, 20);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xff007f,
      emissive: 0xff007f,
      emissiveIntensity: 0.7,
      roughness: 0.15,
      metalness: 0.7
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.castShadow = true;
    this.scene.add(mesh);

    const phys = this.physics.createFixedCylinder(
      pos,
      new THREE.Quaternion(),
      halfH,
      radius,
      1.05,
      0.08,
      { type: 'obstacle', id: `temp-bumper-${now}` }
    );

    this.tempBumpers.push({
      body: phys.body,
      mesh,
      expiresAt: now + 8.0
    });

    if (now - this.lastBumperSoundTime > 0.1) {
      this.lastBumperSoundTime = now;
      this.soundManager.playBounce(1.0);
    }
  }

  /**
   * Interactive Click Power: Drop a swirling Vortex Magnet Well
   */
  public spawnMagnetWell(position: THREE.Vector3) {
    const now = performance.now() * 0.001;
    const grp = new THREE.Group();
    grp.position.copy(position).add(new THREE.Vector3(0, 0.35, 0));

    const outer = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 3.6, 28),
      new THREE.MeshBasicMaterial({ color: 0xff007f, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
    );
    outer.rotation.x = -Math.PI / 2;
    grp.add(outer);

    const inner = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1.5, 20),
      new THREE.MeshBasicMaterial({ color: 0xbc6ff1, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    inner.rotation.x = -Math.PI / 2;
    grp.add(inner);

    this.scene.add(grp);
    this.magnetWells.push({
      position: position.clone(),
      mesh: grp,
      expiresAt: now + 3.5
    });
    this.soundManager.playBoost();
  }

  /**
   * Global Chaos Button: Quake Hop all active marbles
   */
  public triggerQuakeHop(marbles: MarbleParticipant[]) {
    for (const m of marbles) {
      if (m.isFinished || m.isEliminated) continue;
      m.body.applyImpulse(
        {
          x: (Math.random() - 0.5) * 6.0,
          y: 6.0 + Math.random() * 4.5,
          z: (Math.random() - 0.5) * 6.0
        },
        true
      );
    }
    this.soundManager.playBounce(1.4);
    this.onBoostTrigger?.();
  }

  /**
   * Global Chaos Button: Give trailing 50% of active marbles a dramatic catch-up surge
   */
  public triggerCatchupBoost(rankedMarbles: MarbleParticipant[], track: GeneratedTrack | null) {
    const active = rankedMarbles.filter(m => !m.isFinished && !m.isEliminated);
    if (active.length === 0) return;

    const startIdx = Math.floor(active.length * 0.45);
    const checkpoints = track?.checkpoints || [];

    for (let i = startIdx; i < active.length; i++) {
      const m = active[i];
      const cp = checkpoints[m.lastCheckpointIdx];
      const nextCp = checkpoints[Math.min(checkpoints.length - 1, m.lastCheckpointIdx + 1)];
      let fwd = new THREE.Vector3(0, 0, 1);
      if (cp && nextCp) {
        fwd.copy(nextCp.position).sub(cp.position).normalize();
      }
      m.body.applyImpulse({ x: fwd.x * 16.0, y: 1.5, z: fwd.z * 16.0 }, true);
    }

    this.soundManager.playBoost();
    this.onBoostTrigger?.();
  }

  public clearInteractive() {
    this.padCooldowns.clear();
    for (const sw of this.shockwaves) {
      this.scene.remove(sw.mesh);
      sw.mesh.geometry.dispose();
      (sw.mesh.material as THREE.Material).dispose();
    }
    this.shockwaves = [];

    for (const tb of this.tempBoosts) {
      this.disposeGroup(tb.mesh);
    }
    this.tempBoosts = [];

    for (const bm of this.tempBumpers) {
      this.physics.world.removeRigidBody(bm.body);
      this.scene.remove(bm.mesh);
      bm.mesh.geometry.dispose();
      (bm.mesh.material as THREE.Material).dispose();
    }
    this.tempBumpers = [];

    for (const mw of this.magnetWells) {
      this.disposeGroup(mw.mesh);
    }
    this.magnetWells = [];
  }

  private disposeGroup(grp: THREE.Group) {
    this.scene.remove(grp);
    grp.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    });
  }
}
