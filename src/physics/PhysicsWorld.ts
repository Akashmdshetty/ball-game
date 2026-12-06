import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export interface CollisionUserData {
  type: 'marble' | 'track' | 'obstacle' | 'boost' | 'finish' | 'hazard' | 'gate';
  id?: number | string;
  data?: any;
}

export class PhysicsWorld {
  public world!: RAPIER.World;
  public RAPIER!: typeof RAPIER;
  private gravity: { x: number; y: number; z: number } = { x: 0, y: -9.81, z: 0 };
  private initialized: boolean = false;

  public async init(gravityScale: number = 1.0): Promise<void> {
    if (!this.initialized) {
      await RAPIER.init();
      this.RAPIER = RAPIER;
      this.initialized = true;
    }
    this.gravity = { x: 0, y: -9.81 * gravityScale, z: 0 };
    this.world = new RAPIER.World(this.gravity);
  }

  public setGravity(scale: number) {
    this.gravity.y = -9.81 * scale;
    if (this.world) {
      this.world.gravity = this.gravity;
    }
  }

  public configurePerformanceMode(participantCount: number) {
    if (!this.world) return;
    const iters = participantCount > 450 ? 2 : participantCount > 200 ? 3 : 4;
    if ('numSolverIterations' in this.world) {
      (this.world as any).numSolverIterations = iters;
    }
  }

  public step(timeStep: number = 1 / 60) {
    if (!this.world) return;
    this.world.timestep = timeStep;
    this.world.step();
  }

  /**
   * Create dynamic rigid body for a marble sphere
   */
  public createMarbleBody(
    position: THREE.Vector3,
    radius: number,
    userData: CollisionUserData,
    bounciness: number = 0.5,
    friction: number = 0.25,
    useCcd: boolean = true
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setLinearDamping(0.005)
      .setAngularDamping(0.01)
      .setCcdEnabled(useCcd);

    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = this.RAPIER.ColliderDesc.ball(radius)
      .setRestitution(bounciness)
      .setFriction(friction || 0.08)
      .setRestitutionCombineRule(this.RAPIER.CoefficientCombineRule.Max);

    const collider = this.world.createCollider(colliderDesc, body);
    (collider as any).userData = userData;

    return { body, collider };
  }

  /**
   * Create fixed box collider (used for rails, ramps, platforms)
   */
  public createFixedBox(
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    size: THREE.Vector3, // half extents (hx, hy, hz)
    friction: number = 0.2,
    restitution: number = 0.4,
    userData?: CollisionUserData
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation(quaternion);

    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.RAPIER.ColliderDesc.cuboid(size.x, size.y, size.z)
      .setFriction(friction)
      .setRestitution(restitution);

    const collider = this.world.createCollider(colliderDesc, body);
    if (userData) {
      (collider as any).userData = userData;
    }

    return { body, collider };
  }

  /**
   * Create fixed cylinder collider (used for bumpers, pillars)
   */
  public createFixedCylinder(
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    halfHeight: number,
    radius: number,
    restitution: number = 0.85,
    friction: number = 0.1,
    userData?: CollisionUserData
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation(quaternion);

    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.RAPIER.ColliderDesc.cylinder(halfHeight, radius)
      .setRestitution(restitution)
      .setFriction(friction)
      .setRestitutionCombineRule(this.RAPIER.CoefficientCombineRule.Max);

    const collider = this.world.createCollider(colliderDesc, body);
    if (userData) {
      (collider as any).userData = userData;
    }

    return { body, collider };
  }

  /**
   * Create kinematic rigid body for moving/rotating obstacles
   */
  public createKinematicObstacle(
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    halfExtents: THREE.Vector3,
    restitution: number = 0.9,
    userData?: CollisionUserData
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(position.x, position.y, position.z)
      .setRotation(quaternion);

    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setRestitution(restitution)
      .setFriction(0.2);

    const collider = this.world.createCollider(colliderDesc, body);
    if (userData) {
      (collider as any).userData = userData;
    }

    return { body, collider };
  }

  /**
   * Create kinematic rigid body with a sphere collider (for swinging pendulums)
   */
  public createKinematicSphere(
    position: THREE.Vector3,
    radius: number,
    restitution: number = 0.95,
    userData?: CollisionUserData
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(position.x, position.y, position.z);

    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.RAPIER.ColliderDesc.ball(radius)
      .setRestitution(restitution)
      .setFriction(0.1)
      .setRestitutionCombineRule(this.RAPIER.CoefficientCombineRule.Max);

    const collider = this.world.createCollider(colliderDesc, body);
    if (userData) {
      (collider as any).userData = userData;
    }

    return { body, collider };
  }

  /**
   * Create trimesh collider from a Three.js BufferGeometry (for smooth curved bowls, funnels, spirals)
   */
  public createTrimesh(
    geometry: THREE.BufferGeometry,
    position: THREE.Vector3 = new THREE.Vector3(),
    quaternion: THREE.Quaternion = new THREE.Quaternion(),
    restitution: number = 0.35,
    friction: number = 0.2,
    userData?: CollisionUserData
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } | null {
    const posAttr = geometry.getAttribute('position');
    const indexAttr = geometry.getIndex();
    if (!posAttr) return null;

    const vertices = new Float32Array(posAttr.array);
    let indices: Uint32Array;

    if (indexAttr) {
      indices = new Uint32Array(indexAttr.array);
    } else {
      indices = new Uint32Array(posAttr.count);
      for (let i = 0; i < posAttr.count; i++) indices[i] = i;
    }

    const bodyDesc = this.RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation(quaternion);

    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setRestitution(restitution)
      .setFriction(friction);

    const collider = this.world.createCollider(colliderDesc, body);
    if (userData) {
      (collider as any).userData = userData;
    }

    return { body, collider };
  }

  /**
   * Create sensor trigger (for checkpoints, boost pads, finish line)
   */
  public createSensor(
    position: THREE.Vector3,
    halfExtents: THREE.Vector3,
    userData: CollisionUserData
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z);

    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setSensor(true);

    const collider = this.world.createCollider(colliderDesc, body);
    (collider as any).userData = userData;

    return { body, collider };
  }

  public destroy() {
    if (this.world) {
      this.world.free();
    }
  }
}
