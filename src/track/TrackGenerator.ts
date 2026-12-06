import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PRNG } from '../core/PRNG';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import {
  TransformFrame,
  CheckpointMarker,
  TrackPieceResult,
  TrackMaterials
} from './TrackPiece';
import {
  createStartingPlatform,
  createStraightDownhill,
  createSteepRamp,
  createCurvedTurn,
  createBankedTurn,
  createSpiralRamp,
  createJumpRamp,
  createNarrowBridge,
  createZigzagTrack,
  createSplitPath,
  createFunnelBowl,
  createBumperArena,
  createRotatingObstacleSection,
  createFallingPlatformSection,
  createPlinkoSection,
  createPendulumGauntlet,
  createWaveSection,
  createTurntableSection,
  createFinalAccelerationRamp,
  createFinishSection
} from './TrackPieces';

export type GameMode = 'classic' | 'elimination' | 'last_standing' | 'speed_race' | 'chaos';

export interface GeneratedTrack {
  group: THREE.Group;
  checkpoints: CheckpointMarker[];
  totalDistance: number;
  startingGate: TrackPieceResult['startingGate'];
  finishLine: TrackPieceResult['finishLine'];
  boostPads: NonNullable<TrackPieceResult['boostPads']>;
  movingObstacles: NonNullable<TrackPieceResult['movingObstacles']>;
  rigidBodies: RAPIER.RigidBody[];
  colliders: RAPIER.Collider[];
  startPosition: THREE.Vector3;
  spawnPositions?: THREE.Vector3[];
}

export class TrackGenerator {
  private physics: PhysicsWorld;
  private scene: THREE.Scene;
  private currentTrack: GeneratedTrack | null = null;

  constructor(physics: PhysicsWorld, scene: THREE.Scene) {
    this.physics = physics;
    this.scene = scene;
    TrackMaterials.init();
  }

  public generate(
    prng: PRNG,
    sectionsCount: number = 20,
    mode: GameMode = 'classic',
    obstacleIntensity: 'low' | 'medium' | 'high' | 'extreme' = 'medium',
    participantCount: number = 100
  ): GeneratedTrack {
    // Clean up previous track if present
    this.dispose();

    try {
      return this.buildProceduralCourse(prng, sectionsCount, mode, obstacleIntensity, participantCount);
    } catch (err) {
      console.warn('Procedural generation warning, building safe fallback track:', err);
      return this.buildFallbackTrack(participantCount);
    }
  }

  private buildProceduralCourse(
    prng: PRNG,
    sectionsCount: number,
    mode: GameMode,
    obstacleIntensity: 'low' | 'medium' | 'high' | 'extreme',
    participantCount: number
  ): GeneratedTrack {
    const trackGroup = new THREE.Group();
    const allRigidBodies: RAPIER.RigidBody[] = [];
    const allColliders: RAPIER.Collider[] = [];
    const allMovingObstacles: NonNullable<TrackPieceResult['movingObstacles']> = [];
    const allBoostPads: NonNullable<TrackPieceResult['boostPads']> = [];
    const rawCheckpoints: THREE.Vector3[] = [];

    const numSections = Math.max(8, sectionsCount);
    // Dynamic starting elevation in sky according to track length
    const startY = Math.max(120, numSections * 8.5 + 60);

    // Starting orientation: elevated high in the sky, pointing along +Z
    let curFrame: TransformFrame = {
      position: new THREE.Vector3(0, startY, -20),
      heading: 0,
      quaternion: new THREE.Quaternion(),
      forward: new THREE.Vector3(0, 0, 1),
      up: new THREE.Vector3(0, 1, 0)
    };

    const initialStartPos = curFrame.position.clone();

    // 1. Starting Platform
    const startPlatform = createStartingPlatform(this.physics, curFrame, participantCount);
    trackGroup.add(startPlatform.group);
    allRigidBodies.push(...startPlatform.rigidBodies);
    allColliders.push(...startPlatform.colliders);
    if (startPlatform.movingObstacles) allMovingObstacles.push(...startPlatform.movingObstacles);
    rawCheckpoints.push(...startPlatform.checkpoints);
    curFrame = startPlatform.endFrame;

    // Obstacle intensity multiplier
    const obsMult =
      obstacleIntensity === 'low' ? 0.55 :
      obstacleIntensity === 'high' ? 1.55 :
      obstacleIntensity === 'extreme' ? 2.2 : 1.0;

    // Helper to keep heading normalized in [-PI, PI]
    const normAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

    // Piece generator choices pool
    type PieceFn = (physics: PhysicsWorld, frame: TransformFrame) => TrackPieceResult;

    const availablePieces: { name: string; fn: PieceFn; weight: number }[] = [
      { name: 'straight', fn: (p, f) => createStraightDownhill(p, f, 30), weight: 2.0 },
      { name: 'steep', fn: (p, f) => createSteepRamp(p, f, 28, 14.0), weight: mode === 'speed_race' ? 3.0 : 2.0 },
      { name: 'turn_left', fn: (p, f) => createCurvedTurn(p, f, 'left', 24, Math.PI * 0.45, 14.0, 5.5), weight: 2.5 },
      { name: 'turn_right', fn: (p, f) => createCurvedTurn(p, f, 'right', 24, Math.PI * 0.45, 14.0, 5.5), weight: 2.5 },
      {
        name: 'banked_turn',
        fn: (p, f) => {
          const h = normAngle(f.heading);
          const dir = h > 0.4 ? 'right' : h < -0.4 ? 'left' : (prng.chance(0.5) ? 'left' : 'right');
          return createBankedTurn(p, f, dir);
        },
        weight: 2.4
      },
      { name: 'spiral', fn: (p, f) => createSpiralRamp(p, f, 22, 18, 14.0), weight: 1.8 },
      { name: 'jump', fn: (p, f) => createJumpRamp(p, f, 14.0), weight: mode === 'speed_race' ? 3.2 : 1.8 },
      { name: 'narrow_bridge', fn: (p, f) => createNarrowBridge(p, f, 32), weight: mode === 'elimination' ? 3.0 : 1.8 },
      { name: 'zigzag', fn: (p, f) => createZigzagTrack(p, f, 14.0), weight: 2.0 },
      { name: 'split', fn: (p, f) => createSplitPath(p, f, 34), weight: 2.4 },
      { name: 'funnel', fn: (p, f) => createFunnelBowl(p, f), weight: 1.8 },
      { name: 'waves', fn: (p, f) => createWaveSection(p, f, 14.0, 36.0), weight: mode === 'speed_race' ? 3.0 : 2.2 },
      { name: 'bumpers', fn: (p, f) => createBumperArena(p, f, 14.0, 32.0), weight: (mode === 'chaos' ? 3.5 : 2.0) * obsMult },
      { name: 'plinko', fn: (p, f) => createPlinkoSection(p, f, 34.0), weight: (mode === 'chaos' ? 3.2 : 2.2) * obsMult },
      { name: 'pendulum', fn: (p, f) => createPendulumGauntlet(p, f, 14.0, 34.0), weight: (mode === 'chaos' ? 3.2 : 2.0) * obsMult },
      { name: 'turntable', fn: (p, f) => createTurntableSection(p, f, 32.0), weight: (mode === 'chaos' ? 3.0 : 1.8) * obsMult },
      { name: 'rotating', fn: (p, f) => createRotatingObstacleSection(p, f, 14.0, 30.0), weight: 1.8 * obsMult },
      { name: 'falling', fn: (p, f) => createFallingPlatformSection(p, f, 14.0, 28.0), weight: 1.8 * obsMult }
    ];

    // Filter/adjust by game mode & prevent track from looping backward into itself
    let lastPieceType = '';

    for (let i = 0; i < numSections; i++) {
      const h = normAngle(curFrame.heading);
      const validPieces = availablePieces.filter(p => {
        if (lastPieceType === 'turn_left' && p.name === 'turn_left') return false;
        if (lastPieceType === 'turn_right' && p.name === 'turn_right') return false;
        if (lastPieceType === 'spiral' && p.name === 'spiral') return false;
        if (lastPieceType === 'funnel' && p.name === 'funnel') return false;
        if (lastPieceType === p.name && p.name !== 'straight') return false;
        if (h > Math.PI * 0.48 && (p.name === 'turn_left' || p.name === 'funnel')) return false;
        if (h < -Math.PI * 0.48 && p.name === 'turn_right') return false;
        return true;
      });

      const totalWeight = validPieces.reduce((acc, p) => acc + p.weight, 0);
      let r = prng.range(0, totalWeight);
      let chosen = validPieces[0];
      for (const piece of validPieces) {
        if (r < piece.weight) {
          chosen = piece;
          break;
        }
        r -= piece.weight;
      }

      lastPieceType = chosen.name;
      const pieceResult = chosen.fn(this.physics, curFrame);
      trackGroup.add(pieceResult.group);
      allRigidBodies.push(...pieceResult.rigidBodies);
      allColliders.push(...pieceResult.colliders);
      if (pieceResult.movingObstacles) allMovingObstacles.push(...pieceResult.movingObstacles);
      if (pieceResult.boostPads) allBoostPads.push(...pieceResult.boostPads);
      rawCheckpoints.push(...pieceResult.checkpoints);
      curFrame = pieceResult.endFrame;
    }

    // Penultimate piece: Final Acceleration Ramp
    const finalAccel = createFinalAccelerationRamp(this.physics, curFrame, 14.0, 34);
    trackGroup.add(finalAccel.group);
    allRigidBodies.push(...finalAccel.rigidBodies);
    allColliders.push(...finalAccel.colliders);
    if (finalAccel.boostPads) allBoostPads.push(...finalAccel.boostPads);
    rawCheckpoints.push(...finalAccel.checkpoints);
    curFrame = finalAccel.endFrame;

    // Final piece: Finish Section
    const finish = createFinishSection(this.physics, curFrame, 14.0, 36);
    trackGroup.add(finish.group);
    allRigidBodies.push(...finish.rigidBodies);
    allColliders.push(...finish.colliders);
    rawCheckpoints.push(...finish.checkpoints);

    // Compute cumulative checkpoint distances for ranking calculation
    const checkpoints: CheckpointMarker[] = [];
    let accumulatedDist = 0;
    for (let i = 0; i < rawCheckpoints.length; i++) {
      if (i > 0) {
        accumulatedDist += rawCheckpoints[i].distanceTo(rawCheckpoints[i - 1]);
      }
      checkpoints.push({
        position: rawCheckpoints[i],
        distance: accumulatedDist,
        index: i
      });
    }

    this.scene.add(trackGroup);

    this.currentTrack = {
      group: trackGroup,
      checkpoints,
      totalDistance: accumulatedDist,
      startingGate: startPlatform.startingGate,
      finishLine: finish.finishLine,
      boostPads: allBoostPads,
      movingObstacles: allMovingObstacles,
      rigidBodies: allRigidBodies,
      colliders: allColliders,
      startPosition: initialStartPos,
      spawnPositions: startPlatform.spawnPositions
    };

    return this.currentTrack;
  }

  private buildFallbackTrack(participantCount: number): GeneratedTrack {
    const trackGroup = new THREE.Group();
    const allRigidBodies: RAPIER.RigidBody[] = [];
    const allColliders: RAPIER.Collider[] = [];
    const allMovingObstacles: NonNullable<TrackPieceResult['movingObstacles']> = [];
    const allBoostPads: NonNullable<TrackPieceResult['boostPads']> = [];
    const rawCheckpoints: THREE.Vector3[] = [];

    let curFrame: TransformFrame = {
      position: new THREE.Vector3(0, 80, -20),
      heading: 0,
      quaternion: new THREE.Quaternion(),
      forward: new THREE.Vector3(0, 0, 1),
      up: new THREE.Vector3(0, 1, 0)
    };

    const initialStartPos = curFrame.position.clone();

    // 1. Start Platform
    const startPlatform = createStartingPlatform(this.physics, curFrame, participantCount);
    trackGroup.add(startPlatform.group);
    allRigidBodies.push(...startPlatform.rigidBodies);
    allColliders.push(...startPlatform.colliders);
    if (startPlatform.movingObstacles) allMovingObstacles.push(...startPlatform.movingObstacles);
    rawCheckpoints.push(...startPlatform.checkpoints);
    curFrame = startPlatform.endFrame;

    // 2. Straight Downhill
    const straight1 = createStraightDownhill(this.physics, curFrame, 32);
    trackGroup.add(straight1.group);
    allRigidBodies.push(...straight1.rigidBodies);
    allColliders.push(...straight1.colliders);
    rawCheckpoints.push(...straight1.checkpoints);
    curFrame = straight1.endFrame;

    // 3. Curved Left
    const turn1 = createCurvedTurn(this.physics, curFrame, 'left', 24, Math.PI * 0.45, 14.0, 4.0);
    trackGroup.add(turn1.group);
    allRigidBodies.push(...turn1.rigidBodies);
    allColliders.push(...turn1.colliders);
    rawCheckpoints.push(...turn1.checkpoints);
    curFrame = turn1.endFrame;

    // 4. Bumper Arena
    const bumpers = createBumperArena(this.physics, curFrame, 14.0, 32.0);
    trackGroup.add(bumpers.group);
    allRigidBodies.push(...bumpers.rigidBodies);
    allColliders.push(...bumpers.colliders);
    rawCheckpoints.push(...bumpers.checkpoints);
    curFrame = bumpers.endFrame;

    // 5. Curved Right
    const turn2 = createCurvedTurn(this.physics, curFrame, 'right', 24, Math.PI * 0.45, 14.0, 4.0);
    trackGroup.add(turn2.group);
    allRigidBodies.push(...turn2.rigidBodies);
    allColliders.push(...turn2.colliders);
    rawCheckpoints.push(...turn2.checkpoints);
    curFrame = turn2.endFrame;

    // 6. Final Acceleration
    const finalAccel = createFinalAccelerationRamp(this.physics, curFrame, 14.0, 34);
    trackGroup.add(finalAccel.group);
    allRigidBodies.push(...finalAccel.rigidBodies);
    allColliders.push(...finalAccel.colliders);
    if (finalAccel.boostPads) allBoostPads.push(...finalAccel.boostPads);
    rawCheckpoints.push(...finalAccel.checkpoints);
    curFrame = finalAccel.endFrame;

    // 7. Finish
    const finish = createFinishSection(this.physics, curFrame, 14.0, 36);
    trackGroup.add(finish.group);
    allRigidBodies.push(...finish.rigidBodies);
    allColliders.push(...finish.colliders);
    rawCheckpoints.push(...finish.checkpoints);

    const checkpoints: CheckpointMarker[] = [];
    let accumulatedDist = 0;
    for (let i = 0; i < rawCheckpoints.length; i++) {
      if (i > 0) {
        accumulatedDist += rawCheckpoints[i].distanceTo(rawCheckpoints[i - 1]);
      }
      checkpoints.push({
        position: rawCheckpoints[i],
        distance: accumulatedDist,
        index: i
      });
    }

    this.scene.add(trackGroup);

    this.currentTrack = {
      group: trackGroup,
      checkpoints,
      totalDistance: accumulatedDist,
      startingGate: startPlatform.startingGate,
      finishLine: finish.finishLine,
      boostPads: allBoostPads,
      movingObstacles: allMovingObstacles,
      rigidBodies: allRigidBodies,
      colliders: allColliders,
      startPosition: initialStartPos,
      spawnPositions: startPlatform.spawnPositions
    };

    return this.currentTrack;
  }

  public dispose() {
    if (this.currentTrack) {
      this.scene.remove(this.currentTrack.group);
      for (const body of this.currentTrack.rigidBodies) {
        this.physics.world.removeRigidBody(body);
      }
      this.currentTrack = null;
    }
  }
}
