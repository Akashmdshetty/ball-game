import * as THREE from 'three';
import { PhysicsWorld, CollisionUserData } from '../physics/PhysicsWorld';
import RAPIER from '@dimforge/rapier3d-compat';

export interface TransformFrame {
  position: THREE.Vector3;
  heading: number; // yaw angle in radians (0 = facing +Z)
  quaternion: THREE.Quaternion;
  forward: THREE.Vector3;
  up: THREE.Vector3;
}

export interface CheckpointMarker {
  position: THREE.Vector3;
  distance: number; // Cumulative distance from start of track
  index: number;
}

export interface TrackPieceResult {
  group: THREE.Group;
  endFrame: TransformFrame;
  checkpoints: THREE.Vector3[];
  rigidBodies: RAPIER.RigidBody[];
  colliders: RAPIER.Collider[];
  spawnPositions?: THREE.Vector3[];
  movingObstacles?: {
    body: RAPIER.RigidBody;
    mesh: THREE.Mesh | THREE.Group;
    update: (time: number, delta: number) => void;
  }[];
  boostPads?: {
    position: THREE.Vector3;
    forward: THREE.Vector3;
    strength: number;
  }[];
  finishLine?: {
    position: THREE.Vector3;
    halfExtents: THREE.Vector3;
  };
  startingGate?: {
    body: RAPIER.RigidBody;
    mesh: THREE.Mesh;
    open: () => void;
  };
}

export interface TrackPieceConfig {
  physics: PhysicsWorld;
  startFrame: TransformFrame;
  obstacleIntensity: 'low' | 'medium' | 'high' | 'extreme';
  isChaos: boolean;
  participantCount: number;
}

/**
 * Shared material palette for polished arcade toy aesthetic
 */
export class TrackMaterials {
  public static trackSurface: THREE.MeshStandardMaterial;
  public static trackSurfaceDark: THREE.MeshStandardMaterial;
  public static guardRail: THREE.MeshStandardMaterial;
  public static neonCyan: THREE.MeshStandardMaterial;
  public static neonMagenta: THREE.MeshStandardMaterial;
  public static neonYellow: THREE.MeshStandardMaterial;
  public static bumperMat: THREE.MeshStandardMaterial;
  public static boostPadMat: THREE.MeshStandardMaterial;
  public static finishArchMat: THREE.MeshStandardMaterial;

  public static init() {
    this.trackSurface = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.25,
      metalness: 0.15,
      flatShading: false
    });

    this.trackSurfaceDark = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.35,
      metalness: 0.2
    });

    this.guardRail = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.35,
      transparent: false,
      opacity: 1.0
    });

    this.neonCyan = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00c4d4,
      emissiveIntensity: 0.65,
      roughness: 0.2
    });

    this.neonMagenta = new THREE.MeshStandardMaterial({
      color: 0xff007f,
      emissive: 0xd6006a,
      emissiveIntensity: 0.65,
      roughness: 0.2
    });

    this.neonYellow = new THREE.MeshStandardMaterial({
      color: 0xffbe0b,
      emissive: 0xfb8500,
      emissiveIntensity: 0.7,
      roughness: 0.2
    });

    this.bumperMat = new THREE.MeshStandardMaterial({
      color: 0xff0055,
      emissive: 0xff0055,
      emissiveIntensity: 0.5,
      roughness: 0.1,
      metalness: 0.8
    });

    this.boostPadMat = new THREE.MeshStandardMaterial({
      color: 0x06d6a0,
      emissive: 0x06d6a0,
      emissiveIntensity: 0.8,
      roughness: 0.2
    });

    this.finishArchMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      roughness: 0.3,
      metalness: 0.5
    });
  }
}
