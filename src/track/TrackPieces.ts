import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { TransformFrame, TrackPieceResult, TrackMaterials } from './TrackPiece';

const STANDARD_WIDTH = 14.0;
const STANDARD_SLOPE = 0.22; // ~12.4 degrees steep downhill for fast racing
const STANDARD_RAIL_HEIGHT = 4.2;
const RAIL_THICKNESS = 1.0;
const FLOOR_THICKNESS = 2.0;

interface SweptStation {
  pos: THREE.Vector3;
  forward: THREE.Vector3;
  right: THREE.Vector3;
  width: number;
  bankAngle: number;
  leftRailH: number;
  rightRailH: number;
}

/**
 * Builds a 100% watertight, continuous swept U-channel mesh + Rapier trimesh collider.
 * Eliminates all wedge gaps on curves, banking, spirals, funnels, waves, and width transitions.
 */
export function buildSweptUChannel(
  physics: PhysicsWorld,
  stations: SweptStation[],
  restitution: number = 0.25,
  friction: number = 0.18
): {
  group: THREE.Group;
  rigidBodies: RAPIER.RigidBody[];
  colliders: RAPIER.Collider[];
} {
  const group = new THREE.Group();
  const rigidBodies: RAPIER.RigidBody[] = [];
  const colliders: RAPIER.Collider[] = [];

  const n = stations.length;
  if (n < 2) return { group, rigidBodies, colliders };

  const worldUp = new THREE.Vector3(0, 1, 0);
  const wt = RAIL_THICKNESS;
  const ft = FLOOR_THICKNESS;

  // 8 vertices per station for the closed U-channel solid cross-section
  const physPositions = new Float32Array(n * 8 * 3);
  const physIndices: number[] = [];

  // Visual geometry buffers separated by material (floor vs rails vs neon curbs)
  const floorVisPos: number[] = [];
  const floorVisIdx: number[] = [];
  const railVisPos: number[] = [];
  const railVisIdx: number[] = [];
  const leftCurbPos: number[] = [];
  const leftCurbIdx: number[] = [];
  const rightCurbPos: number[] = [];
  const rightCurbIdx: number[] = [];

  const stationBases: { localRight: THREE.Vector3; localUp: THREE.Vector3; hw: number; lh: number; rh: number }[] = [];

  for (let i = 0; i < n; i++) {
    const st = stations[i];
    const cosB = Math.cos(st.bankAngle);
    const sinB = Math.sin(st.bankAngle);

    // Rotate horizontal right & worldUp around forward by bankAngle
    const localRight = st.right.clone().multiplyScalar(cosB).addScaledVector(worldUp, sinB).normalize();
    const localUp = worldUp.clone().multiplyScalar(cosB).addScaledVector(st.right, -sinB).normalize();

    const hw = st.width * 0.5;
    const lh = st.leftRailH;
    const rh = st.rightRailH;
    stationBases.push({ localRight, localUp, hw, lh, rh });

    // Cross-section profile points in (localRight, localUp)
    const profile: [number, number][] = [
      [-hw - wt, -ft], // 0: bottom-outer-left
      [+hw + wt, -ft], // 1: bottom-outer-right
      [+hw + wt, +rh], // 2: top-outer-right
      [+hw, +rh],      // 3: top-inner-right
      [+hw, 0],        // 4: floor-right
      [-hw, 0],        // 5: floor-left
      [-hw, +lh],      // 6: top-inner-left
      [-hw - wt, +lh]  // 7: top-outer-left
    ];

    for (let k = 0; k < 8; k++) {
      const [px, py] = profile[k];
      const v = st.pos.clone()
        .addScaledVector(localRight, px)
        .addScaledVector(localUp, py);
      const base = (i * 8 + k) * 3;
      physPositions[base] = v.x;
      physPositions[base + 1] = v.y;
      physPositions[base + 2] = v.z;
    }

    // Visual vertices for Floor (4 points: bottom-left, bottom-right, top-right, top-left)
    const fPts: [number, number][] = [
      [-hw - wt, -ft],
      [+hw + wt, -ft],
      [+hw, 0],
      [-hw, 0]
    ];
    for (const [px, py] of fPts) {
      const v = st.pos.clone().addScaledVector(localRight, px).addScaledVector(localUp, py);
      floorVisPos.push(v.x, v.y, v.z);
    }

    // Visual vertices for Left & Right Rails (8 points: 4 for left rail, 4 for right rail)
    const rPts: [number, number][] = [
      [-hw - wt, -ft], [-hw, 0], [-hw, +lh], [-hw - wt, +lh], // left rail (0..3)
      [+hw + wt, -ft], [+hw + wt, +rh], [+hw, +rh], [+hw, 0]  // right rail (4..7)
    ];
    for (const [px, py] of rPts) {
      const v = st.pos.clone().addScaledVector(localRight, px).addScaledVector(localUp, py);
      railVisPos.push(v.x, v.y, v.z);
    }

    // Neon curb ribbon vertices along inner floor edges
    const curbH = 0.08;
    const curbW = 0.34;
    const lcA = st.pos.clone().addScaledVector(localRight, -hw).addScaledVector(localUp, curbH);
    const lcB = st.pos.clone().addScaledVector(localRight, -hw + curbW).addScaledVector(localUp, curbH);
    leftCurbPos.push(lcA.x, lcA.y, lcA.z, lcB.x, lcB.y, lcB.z);

    const rcA = st.pos.clone().addScaledVector(localRight, hw - curbW).addScaledVector(localUp, curbH);
    const rcB = st.pos.clone().addScaledVector(localRight, hw).addScaledVector(localUp, curbH);
    rightCurbPos.push(rcA.x, rcA.y, rcA.z, rcB.x, rcB.y, rcB.z);
  }

  // Build swept quads between station i and i+1 (CCW outward-facing)
  for (let i = 0; i < n - 1; i++) {
    const aBase = i * 8;
    const bBase = (i + 1) * 8;

    for (let k = 0; k < 8; k++) {
      const kNext = (k + 1) % 8;
      const a0 = aBase + k;
      const a1 = aBase + kNext;
      const b0 = bBase + k;
      const b1 = bBase + kNext;
      physIndices.push(a0, a1, b1);
      physIndices.push(a0, b1, b0);
    }

    // Visual floor quads (4 points per station)
    const fa = i * 4;
    const fb = (i + 1) * 4;
    // Top floor (2 -> 3) and Bottom floor (0 -> 1)
    floorVisIdx.push(fa + 2, fa + 3, fb + 3, fa + 2, fb + 3, fb + 2);
    floorVisIdx.push(fa + 0, fa + 1, fb + 1, fa + 0, fb + 1, fb + 0);

    // Visual rail quads (8 points per station: 0..3 left, 4..7 right)
    const ra = i * 8;
    const rb = (i + 1) * 8;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      railVisIdx.push(ra + k, ra + kn, rb + kn, ra + k, rb + kn, rb + k);
      railVisIdx.push(ra + 4 + k, ra + 4 + kn, rb + 4 + kn, ra + 4 + k, rb + 4 + kn, rb + 4 + k);
    }

    // Curb ribbons
    const ca = i * 2;
    const cb = (i + 1) * 2;
    leftCurbIdx.push(ca + 1, ca, cb, ca + 1, cb, cb + 1);
    rightCurbIdx.push(ca + 1, ca, cb, ca + 1, cb, cb + 1);
  }

  // End caps for closed solid physics trimesh
  // Start cap (i = 0, outward -forward)
  physIndices.push(0, 4, 1, 0, 5, 4);
  physIndices.push(1, 3, 2, 1, 4, 3);
  physIndices.push(0, 6, 5, 0, 7, 6);

  // End cap (i = n - 1, outward +forward)
  const last = (n - 1) * 8;
  physIndices.push(last + 0, last + 1, last + 4, last + 0, last + 4, last + 5);
  physIndices.push(last + 1, last + 2, last + 3, last + 1, last + 3, last + 4);
  physIndices.push(last + 0, last + 5, last + 6, last + 0, last + 6, last + 7);

  // Physics Trimesh Collider
  const physGeo = new THREE.BufferGeometry();
  physGeo.setAttribute('position', new THREE.BufferAttribute(physPositions, 3));
  physGeo.setIndex(physIndices);

  const trimesh = physics.createTrimesh(
    physGeo,
    new THREE.Vector3(0, 0, 0),
    new THREE.Quaternion(),
    restitution,
    friction,
    { type: 'track' }
  );
  if (trimesh) {
    rigidBodies.push(trimesh.body);
    colliders.push(trimesh.collider);
  }
  physGeo.dispose();

  // Visual Floor Mesh (flat/crisp normals via toNonIndexed)
  const visFloorGeo = new THREE.BufferGeometry();
  visFloorGeo.setAttribute('position', new THREE.Float32BufferAttribute(floorVisPos, 3));
  visFloorGeo.setIndex(floorVisIdx);
  const visFloorNonIdx = visFloorGeo.toNonIndexed();
  visFloorNonIdx.computeVertexNormals();
  visFloorGeo.dispose();
  const floorMesh = new THREE.Mesh(visFloorNonIdx, TrackMaterials.trackSurface);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // Visual Rails Mesh
  const visRailGeo = new THREE.BufferGeometry();
  visRailGeo.setAttribute('position', new THREE.Float32BufferAttribute(railVisPos, 3));
  visRailGeo.setIndex(railVisIdx);
  const visRailNonIdx = visRailGeo.toNonIndexed();
  visRailNonIdx.computeVertexNormals();
  visRailGeo.dispose();
  const railMesh = new THREE.Mesh(visRailNonIdx, TrackMaterials.guardRail);
  railMesh.castShadow = true;
  railMesh.receiveShadow = true;
  group.add(railMesh);

  // Visual Neon Curbs
  const buildCurbMesh = (pos: number[], idx: number[], mat: THREE.Material) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    group.add(m);
  };
  buildCurbMesh(leftCurbPos, leftCurbIdx, TrackMaterials.neonCyan);
  buildCurbMesh(rightCurbPos, rightCurbIdx, TrackMaterials.neonMagenta);

  // Add rounded cylinder junction caps at start and end endpoints to seal piece-to-piece corners
  for (const idx of [0, n - 1]) {
    const st = stations[idx];
    const base = stationBases[idx];
    const capR = RAIL_THICKNESS * 0.5;
    const segQuat = new THREE.Quaternion().setFromUnitVectors(worldUp, base.localUp);

    const addEndCap = (side: -1 | 1, h: number) => {
      const capGeo = new THREE.CylinderGeometry(capR, capR, h, 14);
      const capPos = st.pos.clone()
        .addScaledVector(base.localRight, side * (base.hw + capR))
        .addScaledVector(base.localUp, h * 0.5);
      const capMesh = new THREE.Mesh(capGeo, TrackMaterials.guardRail);
      capMesh.position.copy(capPos);
      capMesh.quaternion.copy(segQuat);
      group.add(capMesh);

      const capPhys = physics.createFixedCylinder(
        capPos,
        segQuat,
        h * 0.5,
        capR,
        0.35,
        0.1,
        { type: 'track' }
      );
      rigidBodies.push(capPhys.body);
      colliders.push(capPhys.collider);
    };

    addEndCap(-1, base.lh);
    addEndCap(1, base.rh);
  }

  return { group, rigidBodies, colliders };
}

/**
 * Helper to place a decorative neon speed arch spanning the track
 */
function addTrackArch(
  group: THREE.Group,
  pos: THREE.Vector3,
  heading: number,
  width: number,
  material: THREE.Material,
  height: number = 5.4
) {
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, heading, 0, 'YXZ'));

  const pillarGeo = new THREE.BoxGeometry(0.45, height, 0.45);
  const topGeo = new THREE.BoxGeometry(width + RAIL_THICKNESS * 2 + 0.4, 0.45, 0.45);

  const leftP = new THREE.Mesh(pillarGeo, material);
  leftP.position.copy(pos).addScaledVector(right, -width * 0.5 - RAIL_THICKNESS * 0.5).add(new THREE.Vector3(0, height * 0.5, 0));
  leftP.quaternion.copy(quat);
  group.add(leftP);

  const rightP = new THREE.Mesh(pillarGeo, material);
  rightP.position.copy(pos).addScaledVector(right, width * 0.5 + RAIL_THICKNESS * 0.5).add(new THREE.Vector3(0, height * 0.5, 0));
  rightP.quaternion.copy(quat);
  group.add(rightP);

  const topBar = new THREE.Mesh(topGeo, material);
  topBar.position.copy(pos).add(new THREE.Vector3(0, height, 0));
  topBar.quaternion.copy(quat);
  group.add(topBar);
}

/**
 * Helper to create a visual boost pad strip placed cleanly on a sloped ramp
 */
function createBoostPadVisual(
  pos: THREE.Vector3,
  quat: THREE.Quaternion,
  width: number,
  length: number
): THREE.Mesh {
  const padMesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.1, length), TrackMaterials.boostPadMat);
  const upVec = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  padMesh.position.copy(pos).addScaledVector(upVec, 0.06);
  padMesh.quaternion.copy(quat);
  return padMesh;
}

/**
 * Builds a rock-solid, deep U-channel chute ramp segment with exact surface alignment
 */
export function buildChuteSegment(
  physics: PhysicsWorld,
  startPos: THREE.Vector3,
  heading: number, // yaw angle in radians (0 = +Z)
  length: number,
  width: number = STANDARD_WIDTH,
  slope: number = STANDARD_SLOPE,
  railHeight: number = STANDARD_RAIL_HEIGHT
): {
  group: THREE.Group;
  endPos: THREE.Vector3;
  endHeading: number;
  endFrame: TransformFrame;
  rigidBodies: RAPIER.RigidBody[];
  colliders: RAPIER.Collider[];
  checkpoints: THREE.Vector3[];
} {
  const group = new THREE.Group();
  const rigidBodies: RAPIER.RigidBody[] = [];
  const colliders: RAPIER.Collider[] = [];
  const checkpoints: THREE.Vector3[] = [];

  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const totalDrop = length * slope;
  const deltaVec = forward.clone().multiplyScalar(length).add(new THREE.Vector3(0, -totalDrop, 0));
  const centerPos = startPos.clone().add(deltaVec.clone().multiplyScalar(0.5));
  const endPos = startPos.clone().add(deltaVec);

  const pitch = Math.atan2(totalDrop, length);
  const trueLen = Math.hypot(length, totalDrop);
  const segmentQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, heading, 0, 'YXZ'));
  const upVec = new THREE.Vector3(0, 1, 0).applyQuaternion(segmentQuat);

  // 1. Floor (top surface passes strictly through startPos and endPos)
  const floorLen = trueLen + 0.06;
  const floorGeo = new THREE.BoxGeometry(width + RAIL_THICKNESS * 2, FLOOR_THICKNESS, floorLen);
  const floorMesh = new THREE.Mesh(floorGeo, TrackMaterials.trackSurface);
  floorMesh.position.copy(centerPos).addScaledVector(upVec, -FLOOR_THICKNESS * 0.5);
  floorMesh.quaternion.copy(segmentQuat);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // Neon curb lines along floor edges
  const edgeGeo = new THREE.BoxGeometry(0.32, 0.14, floorLen);
  const leftEdge = new THREE.Mesh(edgeGeo, TrackMaterials.neonCyan);
  leftEdge.position.set(-width * 0.5 + 0.18, FLOOR_THICKNESS * 0.5 + 0.05, 0);
  floorMesh.add(leftEdge);

  const rightEdge = new THREE.Mesh(edgeGeo, TrackMaterials.neonMagenta);
  rightEdge.position.set(width * 0.5 - 0.18, FLOOR_THICKNESS * 0.5 + 0.05, 0);
  floorMesh.add(rightEdge);

  const floorPhysics = physics.createFixedBox(
    floorMesh.position,
    floorMesh.quaternion,
    new THREE.Vector3((width + RAIL_THICKNESS * 2) * 0.5, FLOOR_THICKNESS * 0.5, floorLen * 0.5),
    0.18,
    0.25,
    { type: 'track' }
  );
  rigidBodies.push(floorPhysics.body);
  colliders.push(floorPhysics.collider);

  // 2. Left Guard Rail (flush on top of floor along upVec)
  const railGeo = new THREE.BoxGeometry(RAIL_THICKNESS, railHeight, trueLen);

  const leftRailMesh = new THREE.Mesh(railGeo, TrackMaterials.guardRail);
  leftRailMesh.position.copy(centerPos)
    .addScaledVector(right, -width * 0.5 - RAIL_THICKNESS * 0.5)
    .addScaledVector(upVec, railHeight * 0.5);
  leftRailMesh.quaternion.copy(segmentQuat);
  leftRailMesh.castShadow = true;
  group.add(leftRailMesh);

  const leftRailPhys = physics.createFixedBox(
    leftRailMesh.position,
    leftRailMesh.quaternion,
    new THREE.Vector3(RAIL_THICKNESS * 0.5, railHeight * 0.5, trueLen * 0.5),
    0.1,
    0.35,
    { type: 'track' }
  );
  rigidBodies.push(leftRailPhys.body);
  colliders.push(leftRailPhys.collider);

  // 3. Right Guard Rail
  const rightRailMesh = new THREE.Mesh(railGeo, TrackMaterials.guardRail);
  rightRailMesh.position.copy(centerPos)
    .addScaledVector(right, width * 0.5 + RAIL_THICKNESS * 0.5)
    .addScaledVector(upVec, railHeight * 0.5);
  rightRailMesh.quaternion.copy(segmentQuat);
  rightRailMesh.castShadow = true;
  group.add(rightRailMesh);

  const rightRailPhys = physics.createFixedBox(
    rightRailMesh.position,
    rightRailMesh.quaternion,
    new THREE.Vector3(RAIL_THICKNESS * 0.5, railHeight * 0.5, trueLen * 0.5),
    0.1,
    0.35,
    { type: 'track' }
  );
  rigidBodies.push(rightRailPhys.body);
  colliders.push(rightRailPhys.collider);

  // 4. Rounded cylinder junction caps at endPos aligned to upVec
  const capHalfH = railHeight * 0.5;
  const capRadius = RAIL_THICKNESS * 0.5;
  const capGeo = new THREE.CylinderGeometry(capRadius, capRadius, railHeight, 14);

  const leftCapPos = endPos.clone()
    .addScaledVector(right, -width * 0.5 - capRadius)
    .addScaledVector(upVec, capHalfH);
  const leftCapMesh = new THREE.Mesh(capGeo, TrackMaterials.guardRail);
  leftCapMesh.position.copy(leftCapPos);
  leftCapMesh.quaternion.copy(segmentQuat);
  group.add(leftCapMesh);

  const leftCapPhys = physics.createFixedCylinder(
    leftCapPos,
    segmentQuat,
    capHalfH,
    capRadius,
    0.35,
    0.1,
    { type: 'track' }
  );
  rigidBodies.push(leftCapPhys.body);
  colliders.push(leftCapPhys.collider);

  const rightCapPos = endPos.clone()
    .addScaledVector(right, width * 0.5 + capRadius)
    .addScaledVector(upVec, capHalfH);
  const rightCapMesh = new THREE.Mesh(capGeo, TrackMaterials.guardRail);
  rightCapMesh.position.copy(rightCapPos);
  rightCapMesh.quaternion.copy(segmentQuat);
  group.add(rightCapMesh);

  const rightCapPhys = physics.createFixedCylinder(
    rightCapPos,
    segmentQuat,
    capHalfH,
    capRadius,
    0.35,
    0.1,
    { type: 'track' }
  );
  rigidBodies.push(rightCapPhys.body);
  colliders.push(rightCapPhys.collider);

  // Checkpoints along centerline
  checkpoints.push(centerPos.clone().add(new THREE.Vector3(0, 1.2, 0)));
  checkpoints.push(endPos.clone().add(new THREE.Vector3(0, 1.2, 0)));

  const endFrame: TransformFrame = {
    position: endPos,
    heading,
    quaternion: segmentQuat,
    forward: forward.clone(),
    up: new THREE.Vector3(0, 1, 0)
  };

  return { group, endPos, endHeading: heading, endFrame, rigidBodies, colliders, checkpoints };
}

/**
 * 1. Starting Platform: seamless enclosed starting grid with instantaneous drop gate
 */
export function createStartingPlatform(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  participantCount: number
): TrackPieceResult {
  const group = new THREE.Group();
  const rigidBodies: RAPIER.RigidBody[] = [];
  const colliders: RAPIER.Collider[] = [];
  const checkpoints: THREE.Vector3[] = [];

  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const width = STANDARD_WIDTH;
  const cols = 10;
  const maxRowsPerLayer = 22;
  const perLayer = cols * maxRowsPerLayer;
  const layers = Math.max(1, Math.ceil(participantCount / perLayer));
  const rowsInLayer = Math.min(maxRowsPerLayer, Math.ceil(participantCount / cols));
  const spacingX = (width - 2.0) / cols;
  const spacingZ = 1.35;

  const startZ = 3.0;
  const lastRowZ = startZ + Math.max(0, rowsInLayer - 1) * spacingZ;
  const gateDist = Math.max(28.0, lastRowZ + 4.5);
  const length = gateDist + 8.0;
  const slope = 0.08;
  const railHeight = Math.max(STANDARD_RAIL_HEIGHT + 1.4, 2.5 + layers * 1.4);

  const segment = buildChuteSegment(physics, startPos, heading, length, width, slope, railHeight);
  group.add(segment.group);
  rigidBodies.push(...segment.rigidBodies);
  colliders.push(...segment.colliders);
  checkpoints.push(...segment.checkpoints);

  // Sturdy Rear Back-Wall
  const backWallH = Math.max(5.2, railHeight + 1.0);
  const backWallGeo = new THREE.BoxGeometry(width + RAIL_THICKNESS * 2, backWallH, 1.0);
  const backWallMesh = new THREE.Mesh(backWallGeo, TrackMaterials.guardRail);
  backWallMesh.position.copy(startPos).add(new THREE.Vector3(0, backWallH * 0.5, 0)).add(forward.clone().multiplyScalar(-0.5));
  backWallMesh.quaternion.copy(segment.endFrame.quaternion);
  group.add(backWallMesh);

  const backWallPhys = physics.createFixedBox(
    backWallMesh.position,
    backWallMesh.quaternion,
    new THREE.Vector3((width + RAIL_THICKNESS * 2) * 0.5, backWallH * 0.5, 0.5),
    0.1,
    0.4,
    { type: 'track' }
  );
  rigidBodies.push(backWallPhys.body);
  colliders.push(backWallPhys.collider);

  // Drop Gate located past the last row
  const gateWidth = width - 0.2;
  const gateHeight = Math.max(2.6, 1.8 + layers * 1.4);
  const gateThickness = 0.6;

  const gateGeo = new THREE.BoxGeometry(gateWidth, gateHeight, gateThickness);
  const gateMat = new THREE.MeshStandardMaterial({
    color: 0xff3366,
    emissive: 0x990022,
    emissiveIntensity: 0.6,
    roughness: 0.2,
    metalness: 0.7
  });
  const gateMesh = new THREE.Mesh(gateGeo, gateMat);

  const gatePos = startPos.clone()
    .add(forward.clone().multiplyScalar(gateDist))
    .add(new THREE.Vector3(0, -gateDist * slope + gateHeight * 0.5, 0));

  gateMesh.position.copy(gatePos);
  gateMesh.quaternion.copy(segment.endFrame.quaternion);
  gateMesh.castShadow = true;
  group.add(gateMesh);

  const gatePhysics = physics.createKinematicObstacle(
    gateMesh.position,
    gateMesh.quaternion,
    new THREE.Vector3(gateWidth * 0.5, gateHeight * 0.5, gateThickness * 0.5),
    0.2,
    { type: 'gate' }
  );
  rigidBodies.push(gatePhysics.body);
  colliders.push(gatePhysics.collider);

  let isGateOpen = false;

  const openGate = () => {
    isGateOpen = true;
    const dropDist = gateHeight + 10.0;
    gatePhysics.body.setNextKinematicTranslation({
      x: gateMesh.position.x,
      y: gateMesh.position.y - dropDist,
      z: gateMesh.position.z
    });
    gateMesh.position.y -= dropDist;
  };

  const movingObstacles = [
    {
      body: gatePhysics.body,
      mesh: gateMesh,
      update: (_time: number, _delta: number) => {
        if (isGateOpen) {
          gatePhysics.body.setNextKinematicTranslation({
            x: gateMesh.position.x,
            y: gateMesh.position.y,
            z: gateMesh.position.z
          });
        }
      }
    }
  ];

  // Safe grounded multi-layer spawn coordinates (supports 1000+ marbles behind gate)
  const spawnPositions: THREE.Vector3[] = [];
  const ballRadius = 0.55;

  for (let i = 0; i < participantCount; i++) {
    const layer = Math.floor(i / perLayer);
    const inLayer = i % perLayer;
    const row = Math.floor(inLayer / cols);
    const col = inLayer % cols;

    const offsetX = (col - (cols - 1) * 0.5) * spacingX + (layer % 2 === 1 ? 0.35 : 0);
    const offsetZ = startZ + row * spacingZ;
    const dropY = offsetZ * slope;
    const layerY = layer * 1.3;

    const marblePos = startPos.clone()
      .add(forward.clone().multiplyScalar(offsetZ))
      .add(right.clone().multiplyScalar(offsetX))
      .add(new THREE.Vector3(0, -dropY + ballRadius + 0.15 + layerY, 0));

    spawnPositions.push(marblePos);
  }

  return {
    group,
    endFrame: segment.endFrame,
    checkpoints,
    rigidBodies,
    colliders,
    spawnPositions,
    movingObstacles,
    startingGate: {
      body: gatePhysics.body,
      mesh: gateMesh,
      open: openGate
    }
  };
}

/**
 * 2. Straight Downhill Ramp: Fast descending chute with speed boost pad
 */
export function createStraightDownhill(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  length: number = 32,
  width: number = STANDARD_WIDTH,
  slope: number = STANDARD_SLOPE
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  return buildChuteSegment(physics, startPos, heading, length, width, slope, STANDARD_RAIL_HEIGHT);
}

/**
 * 3. Steep Ramp with smooth acceleration & neon gate arches
 */
export function createSteepRamp(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  length: number = 28,
  width: number = STANDARD_WIDTH
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const slope = 0.28;
  const seg = buildChuteSegment(physics, startPos, heading, length, width, slope, STANDARD_RAIL_HEIGHT + 0.6);

  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const midPos = startPos.clone()
    .addScaledVector(forward, length * 0.5)
    .add(new THREE.Vector3(0, -length * 0.5 * slope, 0));

  addTrackArch(seg.group, midPos, heading, width, TrackMaterials.neonCyan, 5.2);

  const padMesh = createBoostPadVisual(midPos, seg.endFrame.quaternion, width * 0.55, 5.5);
  seg.group.add(padMesh);

  return {
    group: seg.group,
    endFrame: seg.endFrame,
    checkpoints: seg.checkpoints,
    rigidBodies: seg.rigidBodies,
    colliders: seg.colliders,
    boostPads: [
      {
        position: midPos.clone().add(new THREE.Vector3(0, 0.8, 0)),
        forward: forward.clone().add(new THREE.Vector3(0, -slope * 0.5, 0)).normalize(),
        strength: 18.0
      }
    ]
  };
}

/**
 * 4 & 5. Curved Turn (Left or Right): 100% Watertight Swept U-Channel with Smooth Banking & Zero Gaps!
 */
export function createCurvedTurn(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  direction: 'left' | 'right',
  radius: number = 26,
  angleRad: number = Math.PI * 0.45,
  width: number = STANDARD_WIDTH,
  totalDrop: number = 5.5,
  maxBankRad: number = 0.12
): TrackPieceResult {
  const startHeading = startFrame.heading || 0;
  const isLeft = direction === 'left';
  const startPos = startFrame.position.clone();

  const startForward = new THREE.Vector3(Math.sin(startHeading), 0, Math.cos(startHeading));
  const startRight = new THREE.Vector3(Math.cos(startHeading), 0, -Math.sin(startHeading));

  const centerOfCircle = isLeft
    ? startPos.clone().addScaledVector(startRight, -radius)
    : startPos.clone().addScaledVector(startRight, radius);

  // Fine angular resolution (~6 degrees per step) so every turn and spiral is ultra-smooth
  const steps = Math.max(18, Math.ceil(Math.abs(angleRad) / (Math.PI / 28)));
  const outerPeakH = 6.8;
  const innerH = STANDARD_RAIL_HEIGHT + 0.6;

  const stations: SweptStation[] = [];
  const checkpoints: THREE.Vector3[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const alpha = t * angleRad;
    const yDrop = -totalDrop * t;

    let localArcVec: THREE.Vector3;
    let tangent: THREE.Vector3;

    if (isLeft) {
      localArcVec = startRight.clone().multiplyScalar(radius * Math.cos(alpha))
        .addScaledVector(startForward, radius * Math.sin(alpha));
      tangent = startRight.clone().multiplyScalar(-Math.sin(alpha))
        .addScaledVector(startForward, Math.cos(alpha)).normalize();
    } else {
      localArcVec = startRight.clone().multiplyScalar(-radius * Math.cos(alpha))
        .addScaledVector(startForward, radius * Math.sin(alpha));
      tangent = startRight.clone().multiplyScalar(Math.sin(alpha))
        .addScaledVector(startForward, Math.cos(alpha)).normalize();
    }

    const pos = centerOfCircle.clone().add(localArcVec).add(new THREE.Vector3(0, yDrop, 0));
    const right = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();

    // Smooth bell curve banking (0 at entry & exit so junctions stay completely flat/flush)
    const bankEnv = Math.sin(Math.PI * t);
    const bankAngle = (isLeft ? 1 : -1) * maxBankRad * bankEnv;

    // Smoothly raise outer wall from STANDARD_RAIL_HEIGHT at ends to outerPeakH in curve
    const outerH = STANDARD_RAIL_HEIGHT + (outerPeakH - STANDARD_RAIL_HEIGHT) * Math.sin(Math.PI * t);
    const leftRailH = isLeft ? innerH : outerH;
    const rightRailH = isLeft ? outerH : innerH;

    stations.push({
      pos,
      forward: tangent,
      right,
      width,
      bankAngle,
      leftRailH,
      rightRailH
    });

    if (i > 0 && (i % Math.max(2, Math.floor(steps / 6)) === 0 || i === steps)) {
      checkpoints.push(pos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    }
  }

  const swept = buildSweptUChannel(physics, stations, 0.25, 0.16);

  // Add glowing directional chevron arches along long turns/spirals
  if (angleRad >= Math.PI * 0.45) {
    const midIdx = Math.floor(stations.length / 2);
    const midSt = stations[midIdx];
    const midHeading = Math.atan2(midSt.forward.x, midSt.forward.z);
    addTrackArch(swept.group, midSt.pos, midHeading, width, TrackMaterials.neonMagenta, 5.8);
  }

  const finalSt = stations[stations.length - 1];
  const finalHeading = Math.atan2(finalSt.forward.x, finalSt.forward.z);
  const arcLen = Math.max(1.0, radius * angleRad);
  const endPitch = Math.atan2(totalDrop, arcLen);
  const finalQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(endPitch, finalHeading, 0, 'YXZ'));

  const endFrame: TransformFrame = {
    position: finalSt.pos.clone(),
    heading: finalHeading,
    quaternion: finalQuat,
    forward: finalSt.forward.clone(),
    up: new THREE.Vector3(0, 1, 0)
  };

  return {
    group: swept.group,
    endFrame,
    checkpoints,
    rigidBodies: swept.rigidBodies,
    colliders: swept.colliders
  };
}

/**
 * 6. Banked Turn: High-speed banked bobsled curve with extra banking
 */
export function createBankedTurn(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  direction: 'left' | 'right'
): TrackPieceResult {
  return createCurvedTurn(physics, startFrame, direction, 28, Math.PI * 0.5, STANDARD_WIDTH, 6.2, 0.18);
}

/**
 * 7. Spiral Ramp: Smooth enclosed 324-degree corkscrew descending safely with banked outer wall
 */
export function createSpiralRamp(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  radius: number = 22,
  totalDrop: number = 18,
  width: number = 14.0
): TrackPieceResult {
  const result = createCurvedTurn(physics, startFrame, 'right', radius, Math.PI * 1.8, width, totalDrop, 0.16);
  return result;
}

/**
 * 8. Jump Ramp: Thrilling enclosed ski-jump kicker + drop-down catch basin (100% gap-safe!)
 */
export function createJumpRamp(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH
): TrackPieceResult {
  const group = new THREE.Group();
  const rigidBodies: RAPIER.RigidBody[] = [];
  const colliders: RAPIER.Collider[] = [];
  const checkpoints: THREE.Vector3[] = [];

  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));

  // 1. Fast downhill approach with turbo strip
  const seg1 = buildChuteSegment(physics, startPos, heading, 14, width, 0.24, STANDARD_RAIL_HEIGHT);
  group.add(seg1.group);
  rigidBodies.push(...seg1.rigidBodies);
  colliders.push(...seg1.colliders);
  checkpoints.push(...seg1.checkpoints);

  const padPos = startPos.clone().addScaledVector(forward, 9).add(new THREE.Vector3(0, -9 * 0.24, 0));
  const boostMesh = createBoostPadVisual(padPos, seg1.endFrame.quaternion, width * 0.65, 6.5);
  group.add(boostMesh);

  // 2. Kicker lip (tilts upward -0.11 slope for 4.5m to launch marbles into airtime!)
  const kicker = buildChuteSegment(physics, seg1.endPos, heading, 4.5, width, -0.11, STANDARD_RAIL_HEIGHT + 2.0);
  group.add(kicker.group);
  rigidBodies.push(...kicker.rigidBodies);
  colliders.push(...kicker.colliders);

  // Glowing launch ring arch at kicker lip
  addTrackArch(group, kicker.endPos, heading, width, TrackMaterials.neonYellow, 6.5);

  // 3. Drop-down Catch Basin starting 2.8m BELOW and 2.0m BACK under the kicker lip so zero marbles can ever drop out!
  const catchStartPos = kicker.endPos.clone()
    .addScaledVector(forward, -2.0)
    .add(new THREE.Vector3(0, -2.8, 0));
  const seg2 = buildChuteSegment(physics, catchStartPos, heading, 24, width, 0.16, STANDARD_RAIL_HEIGHT + 2.4);
  group.add(seg2.group);
  rigidBodies.push(...seg2.rigidBodies);
  colliders.push(...seg2.colliders);
  checkpoints.push(...seg2.checkpoints);

  // Low backstop under the kicker lip (stays below kicker floor so launched marbles fly freely over it)
  const catchBackPos = catchStartPos.clone().add(new THREE.Vector3(0, 1.0, 0));
  const catchBackPhys = physics.createFixedBox(
    catchBackPos,
    seg2.endFrame.quaternion,
    new THREE.Vector3(width * 0.5, 1.0, 0.5),
    0.1,
    0.3,
    { type: 'track' }
  );
  rigidBodies.push(catchBackPhys.body);
  colliders.push(catchBackPhys.collider);

  const boostPads = [
    {
      position: padPos.clone().add(new THREE.Vector3(0, 0.8, 0)),
      forward: forward.clone().add(new THREE.Vector3(0, 0.12, 0)).normalize(),
      strength: 18.0
    }
  ];

  return {
    group,
    endFrame: seg2.endFrame,
    checkpoints,
    rigidBodies,
    colliders,
    boostPads
  };
}

/**
 * 9. Narrow Bridge: Smoothly tapers from 14m down to a tight 7.5m speed gauntlet and back!
 */
export function createNarrowBridge(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  length: number = 32
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const steps = 20;
  const slope = 0.21;
  const stations: SweptStation[] = [];
  const checkpoints: THREE.Vector3[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = t * length;
    const pos = startPos.clone().addScaledVector(forward, z).add(new THREE.Vector3(0, -z * slope, 0));

    // Smooth cosine squeeze from 14.0 -> 7.2 -> 14.0
    const squeeze = 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
    const width = STANDARD_WIDTH - (STANDARD_WIDTH - 7.2) * squeeze;

    stations.push({
      pos,
      forward: forward.clone(),
      right: right.clone(),
      width,
      bankAngle: 0,
      leftRailH: STANDARD_RAIL_HEIGHT + 0.6 * squeeze,
      rightRailH: STANDARD_RAIL_HEIGHT + 0.6 * squeeze
    });

    if (i > 0 && (i % 5 === 0 || i === steps)) {
      checkpoints.push(pos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    }
  }

  const swept = buildSweptUChannel(physics, stations, 0.25, 0.16);
  const midPos = startPos.clone().addScaledVector(forward, length * 0.5).add(new THREE.Vector3(0, -length * 0.5 * slope, 0));
  const pitch = Math.atan(slope);
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, heading, 0, 'YXZ'));

  // Boost pad right through the narrow throat
  const padMesh = createBoostPadVisual(midPos, quat, 4.5, 6.0);
  swept.group.add(padMesh);
  addTrackArch(swept.group, midPos, heading, 7.2, TrackMaterials.neonCyan, 4.8);

  const endPos = stations[stations.length - 1].pos.clone();
  const endFrame: TransformFrame = {
    position: endPos,
    heading,
    quaternion: quat,
    forward: forward.clone(),
    up: new THREE.Vector3(0, 1, 0)
  };

  return {
    group: swept.group,
    endFrame,
    checkpoints,
    rigidBodies: swept.rigidBodies,
    colliders: swept.colliders,
    boostPads: [
      {
        position: midPos.clone().add(new THREE.Vector3(0, 0.8, 0)),
        forward: forward.clone(),
        strength: 16.0
      }
    ]
  };
}

/**
 * 10. Zigzag Track: Alternating rapid banked chicanes with zero gaps
 */
export function createZigzagTrack(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH
): TrackPieceResult {
  const group = new THREE.Group();
  const rigidBodies: RAPIER.RigidBody[] = [];
  const colliders: RAPIER.Collider[] = [];
  const checkpoints: THREE.Vector3[] = [];

  const turn1 = createCurvedTurn(physics, startFrame, 'left', 19, Math.PI * 0.35, width, 3.2, 0.22);
  group.add(turn1.group);
  rigidBodies.push(...turn1.rigidBodies);
  colliders.push(...turn1.colliders);
  checkpoints.push(...turn1.checkpoints);

  const turn2 = createCurvedTurn(physics, turn1.endFrame, 'right', 19, Math.PI * 0.70, width, 6.0, 0.26);
  group.add(turn2.group);
  rigidBodies.push(...turn2.rigidBodies);
  colliders.push(...turn2.colliders);
  checkpoints.push(...turn2.checkpoints);

  const turn3 = createCurvedTurn(physics, turn2.endFrame, 'left', 19, Math.PI * 0.35, width, 3.2, 0.22);
  group.add(turn3.group);
  rigidBodies.push(...turn3.rigidBodies);
  colliders.push(...turn3.colliders);
  checkpoints.push(...turn3.checkpoints);

  return {
    group,
    endFrame: turn3.endFrame,
    checkpoints,
    rigidBodies,
    colliders
  };
}

/**
 * 11. Split Path: Widens cleanly into Left (Pinball Bumper Lane) and Right (Turbo Boost Lane)
 */
export function createSplitPath(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  length: number = 34
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const slope = 0.20;
  const steps = 18;
  const stations: SweptStation[] = [];
  const checkpoints: THREE.Vector3[] = [];

  // Smoothly widen from 14 -> 18 -> 14 so both lanes have plenty of breathing room
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = t * length;
    const pos = startPos.clone().addScaledVector(forward, z).add(new THREE.Vector3(0, -z * slope, 0));
    const swell = 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
    const width = STANDARD_WIDTH + 4.5 * swell;

    stations.push({
      pos,
      forward: forward.clone(),
      right: right.clone(),
      width,
      bankAngle: 0,
      leftRailH: STANDARD_RAIL_HEIGHT + 0.5,
      rightRailH: STANDARD_RAIL_HEIGHT + 0.5
    });

    if (i > 0 && (i % 6 === 0 || i === steps)) {
      checkpoints.push(pos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    }
  }

  const swept = buildSweptUChannel(physics, stations, 0.25, 0.16);
  const group = swept.group;
  const rigidBodies = [...swept.rigidBodies];
  const colliders = [...swept.colliders];

  const pitch = Math.atan(slope);
  const segQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, heading, 0, 'YXZ'));

  // Central dividing wall properly positioned in track coordinates
  const divLen = length * 0.68;
  const midPos = startPos.clone()
    .addScaledVector(forward, length * 0.5)
    .add(new THREE.Vector3(0, -length * 0.5 * slope, 0));

  const centerDividerGeo = new THREE.BoxGeometry(0.9, 3.8, divLen);
  const centerDividerMesh = new THREE.Mesh(centerDividerGeo, TrackMaterials.guardRail);
  centerDividerMesh.position.copy(midPos).add(new THREE.Vector3(0, 1.9, 0));
  centerDividerMesh.quaternion.copy(segQuat);
  centerDividerMesh.castShadow = true;
  group.add(centerDividerMesh);

  const centerDividerPhys = physics.createFixedBox(
    centerDividerMesh.position,
    segQuat,
    new THREE.Vector3(0.45, 1.9, divLen * 0.5),
    0.1,
    0.4,
    { type: 'track' }
  );
  rigidBodies.push(centerDividerPhys.body);
  colliders.push(centerDividerPhys.collider);

  // Rounded nose bumper at entrance of divider so marbles split cleanly instead of dead-stopping
  const nosePos = startPos.clone()
    .addScaledVector(forward, length * 0.5 - divLen * 0.5)
    .add(new THREE.Vector3(0, -(length * 0.5 - divLen * 0.5) * slope + 1.5, 0));
  const noseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 3.0, 16), TrackMaterials.neonYellow);
  noseMesh.position.copy(nosePos);
  noseMesh.quaternion.copy(segQuat);
  group.add(noseMesh);
  const nosePhys = physics.createFixedCylinder(nosePos, segQuat, 1.5, 0.9, 0.7, 0.1, { type: 'obstacle' });
  rigidBodies.push(nosePhys.body);
  colliders.push(nosePhys.collider);

  // Right Lane: Two Turbo Boost Pads
  const boostPads: NonNullable<TrackPieceResult['boostPads']> = [];
  [0.36, 0.64].forEach(frac => {
    const padPos = startPos.clone()
      .addScaledVector(forward, length * frac)
      .addScaledVector(right, 4.4)
      .add(new THREE.Vector3(0, -length * frac * slope, 0));
    const padMesh = createBoostPadVisual(padPos, segQuat, 5.0, 5.5);
    group.add(padMesh);
    boostPads.push({
      position: padPos.clone().add(new THREE.Vector3(0, 0.8, 0)),
      forward: forward.clone(),
      strength: 15.0
    });
  });

  // Left Lane: 3 Pinball Bumpers
  [0.35, 0.50, 0.65].forEach((frac, idx) => {
    const sideOffset = idx === 1 ? -5.8 : -3.4;
    const bPos = startPos.clone()
      .addScaledVector(forward, length * frac)
      .addScaledVector(right, sideOffset)
      .add(new THREE.Vector3(0, -length * frac * slope + 1.1, 0));
    const bMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 2.2, 16), TrackMaterials.bumperMat);
    bMesh.position.copy(bPos);
    bMesh.quaternion.copy(segQuat);
    group.add(bMesh);
    const bPhys = physics.createFixedCylinder(bPos, segQuat, 1.1, 1.1, 0.95, 0.1, { type: 'obstacle', id: `split-bumper-${idx}` });
    rigidBodies.push(bPhys.body);
    colliders.push(bPhys.collider);
  });

  const endPos = stations[stations.length - 1].pos.clone();
  const endFrame: TransformFrame = {
    position: endPos,
    heading,
    quaternion: segQuat,
    forward: forward.clone(),
    up: new THREE.Vector3(0, 1, 0)
  };

  return {
    group,
    endFrame,
    checkpoints,
    rigidBodies,
    colliders,
    boostPads
  };
}

/**
 * 12. Swirling Funnel Arena: Widens into a banked 240-degree centrifugal bowl with central bumpers
 */
export function createFunnelBowl(
  physics: PhysicsWorld,
  startFrame: TransformFrame
): TrackPieceResult {
  const startHeading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const startForward = new THREE.Vector3(Math.sin(startHeading), 0, Math.cos(startHeading));
  const startRight = new THREE.Vector3(Math.cos(startHeading), 0, -Math.sin(startHeading));

  const radius = 24;
  const angleRad = Math.PI * 1.15;
  const totalDrop = 12.0;
  const steps = 36;
  const centerOfCircle = startPos.clone().addScaledVector(startRight, -radius);

  const stations: SweptStation[] = [];
  const checkpoints: THREE.Vector3[] = [];
  const bumperCoords: THREE.Vector3[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const alpha = t * angleRad;
    const yDrop = -totalDrop * t;

    const localArcVec = startRight.clone().multiplyScalar(radius * Math.cos(alpha))
      .addScaledVector(startForward, radius * Math.sin(alpha));
    const tangent = startRight.clone().multiplyScalar(-Math.sin(alpha))
      .addScaledVector(startForward, Math.cos(alpha)).normalize();

    const pos = centerOfCircle.clone().add(localArcVec).add(new THREE.Vector3(0, yDrop, 0));
    const right = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();

    const swell = Math.sin(Math.PI * t);
    const width = STANDARD_WIDTH + 9.0 * swell;
    const bankAngle = 0.18 * swell;
    const outerH = STANDARD_RAIL_HEIGHT + 4.2 * swell;

    stations.push({
      pos,
      forward: tangent,
      right,
      width,
      bankAngle,
      leftRailH: STANDARD_RAIL_HEIGHT + 1.4 * swell,
      rightRailH: outerH
    });

    if (i > 0 && (i % 6 === 0 || i === steps)) {
      checkpoints.push(pos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    }
    if (i === 12 || i === 18 || i === 24) {
      bumperCoords.push(pos.clone().addScaledVector(right, (i === 18 ? 3.5 : -2.5)));
    }
  }

  const swept = buildSweptUChannel(physics, stations, 0.25, 0.14);
  const group = swept.group;
  const rigidBodies = [...swept.rigidBodies];
  const colliders = [...swept.colliders];

  bumperCoords.forEach((bPos, idx) => {
    const pos = bPos.clone().add(new THREE.Vector3(0, 1.3, 0));
    const bMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.55, 2.8, 18), TrackMaterials.bumperMat);
    bMesh.position.copy(pos);
    group.add(bMesh);
    const bPhys = physics.createFixedCylinder(pos, new THREE.Quaternion(), 1.4, 1.4, 1.0, 0.1, { type: 'obstacle', id: `funnel-b-${idx}` });
    rigidBodies.push(bPhys.body);
    colliders.push(bPhys.collider);
  });

  const finalSt = stations[stations.length - 1];
  const finalHeading = Math.atan2(finalSt.forward.x, finalSt.forward.z);
  const endPitch = Math.atan2(totalDrop, radius * angleRad);
  const finalQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(endPitch, finalHeading, 0, 'YXZ'));

  return {
    group,
    endFrame: {
      position: finalSt.pos.clone(),
      heading: finalHeading,
      quaternion: finalQuat,
      forward: finalSt.forward.clone(),
      up: new THREE.Vector3(0, 1, 0)
    },
    checkpoints,
    rigidBodies,
    colliders
  };
}

/**
 * 13. Bumper Arena: Wide enclosed arena filled with 6 springy pinball bumpers
 */
export function createBumperArena(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH,
  length: number = 32.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const slope = 0.15;

  const segment = buildChuteSegment(physics, startPos, heading, length, width, slope, STANDARD_RAIL_HEIGHT + 1.4);
  const group = segment.group;
  const rigidBodies = [...segment.rigidBodies];
  const colliders = [...segment.colliders];

  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const bumperRadius = 1.3;
  const bumperHalfHeight = 1.4;
  const bumperPositions = [
    { x: -4.2, z: length * 0.22 },
    { x: 4.2, z: length * 0.22 },
    { x: 0.0, z: length * 0.48 },
    { x: -4.2, z: length * 0.74 },
    { x: 4.2, z: length * 0.74 }
  ];

  bumperPositions.forEach((bPos, idx) => {
    const bGeo = new THREE.CylinderGeometry(bumperRadius, bumperRadius * 1.12, bumperHalfHeight * 2, 20);
    const bMesh = new THREE.Mesh(bGeo, TrackMaterials.bumperMat);

    const worldPos = startPos.clone()
      .addScaledVector(forward, bPos.z)
      .addScaledVector(right, bPos.x)
      .add(new THREE.Vector3(0, -bPos.z * slope + bumperHalfHeight * 0.9, 0));

    bMesh.position.copy(worldPos);
    bMesh.quaternion.copy(segment.endFrame.quaternion);
    bMesh.castShadow = true;
    group.add(bMesh);

    const bPhys = physics.createFixedCylinder(
      worldPos,
      segment.endFrame.quaternion,
      bumperHalfHeight,
      bumperRadius,
      1.0,
      0.1,
      { type: 'obstacle', id: `bumper-${idx}` }
    );
    rigidBodies.push(bPhys.body);
    colliders.push(bPhys.collider);
  });

  return {
    group,
    endFrame: segment.endFrame,
    checkpoints: segment.checkpoints,
    rigidBodies,
    colliders
  };
}

/**
 * 14. Rotating Obstacle Section: Spinning horizontal crossbars that bat marbles across the chute
 */
export function createRotatingObstacleSection(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH,
  length: number = 30.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();

  const segment = buildChuteSegment(physics, startPos, heading, length, width, STANDARD_SLOPE, STANDARD_RAIL_HEIGHT + 1.4);
  const group = segment.group;
  const rigidBodies = [...segment.rigidBodies];
  const colliders = [...segment.colliders];
  const movingObstacles: TrackPieceResult['movingObstacles'] = [];

  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const armHalfExtents = new THREE.Vector3(width * 0.42, 0.45, 0.45);

  [length * 0.35, length * 0.70].forEach((zRel, idx) => {
    const armGeo = new THREE.BoxGeometry(armHalfExtents.x * 2, armHalfExtents.y * 2, armHalfExtents.z * 2);
    const armMesh = new THREE.Mesh(armGeo, TrackMaterials.neonYellow);

    const worldPos = startPos.clone()
      .addScaledVector(forward, zRel)
      .add(new THREE.Vector3(0, -zRel * STANDARD_SLOPE + 0.65, 0));

    armMesh.position.copy(worldPos);
    armMesh.castShadow = true;
    group.add(armMesh);

    const armPhys = physics.createKinematicObstacle(
      worldPos,
      segment.endFrame.quaternion,
      armHalfExtents,
      0.85,
      { type: 'obstacle', id: `rot-arm-${idx}` }
    );
    rigidBodies.push(armPhys.body);
    colliders.push(armPhys.collider);

    const rotSpeed = (idx % 2 === 0 ? 1 : -1) * (2.2 + idx * 0.7);

    movingObstacles.push({
      body: armPhys.body,
      mesh: armMesh,
      update: (time: number, _delta: number) => {
        const curAngle = time * rotSpeed;
        const euler = new THREE.Euler(0, curAngle, 0);
        const rotQuat = segment.endFrame.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(euler));
        armMesh.quaternion.copy(rotQuat);
        armPhys.body.setNextKinematicRotation(rotQuat);
      }
    });
  });

  return {
    group,
    endFrame: segment.endFrame,
    checkpoints: segment.checkpoints,
    rigidBodies,
    colliders,
    movingObstacles
  };
}

/**
 * 15. Sweeping Flipper / Tilting Gate Section: Dual alternating sweeping paddles across the chute
 */
export function createFallingPlatformSection(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH,
  length: number = 28.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();

  const segment = buildChuteSegment(physics, startPos, heading, length, width, STANDARD_SLOPE, STANDARD_RAIL_HEIGHT + 1.4);
  const group = segment.group;
  const rigidBodies = [...segment.rigidBodies];
  const colliders = [...segment.colliders];
  const movingObstacles: TrackPieceResult['movingObstacles'] = [];

  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  // Two sweeping flipper paddles that slide side-to-side across the track
  [0.35, 0.70].forEach((frac, idx) => {
    const zRel = length * frac;
    const paddleHalf = new THREE.Vector3(2.4, 0.7, 0.6);
    const paddleMesh = new THREE.Mesh(
      new THREE.BoxGeometry(paddleHalf.x * 2, paddleHalf.y * 2, paddleHalf.z * 2),
      idx === 0 ? TrackMaterials.neonCyan : TrackMaterials.neonMagenta
    );
    const basePos = startPos.clone()
      .addScaledVector(forward, zRel)
      .add(new THREE.Vector3(0, -zRel * STANDARD_SLOPE + 0.75, 0));

    paddleMesh.position.copy(basePos);
    paddleMesh.quaternion.copy(segment.endFrame.quaternion);
    paddleMesh.castShadow = true;
    group.add(paddleMesh);

    const paddlePhys = physics.createKinematicObstacle(
      basePos,
      segment.endFrame.quaternion,
      paddleHalf,
      0.85,
      { type: 'obstacle', id: `sweeper-${idx}` }
    );
    rigidBodies.push(paddlePhys.body);
    colliders.push(paddlePhys.collider);

    const phase = idx * Math.PI;
    const sweepAmp = width * 0.3;

    movingObstacles.push({
      body: paddlePhys.body,
      mesh: paddleMesh,
      update: (time: number) => {
        const offsetX = Math.sin(time * 2.8 + phase) * sweepAmp;
        const nextPos = basePos.clone().addScaledVector(right, offsetX);
        paddleMesh.position.copy(nextPos);
        paddlePhys.body.setNextKinematicTranslation(nextPos);
      }
    });
  });

  return {
    group,
    endFrame: segment.endFrame,
    checkpoints: segment.checkpoints,
    rigidBodies,
    colliders,
    movingObstacles
  };
}

/**
 * 16. Plinko Peg Board (NEW): Wide pachinko-style pin grid for wild side-to-side chaos
 */
export function createPlinkoSection(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  length: number = 34.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const slope = 0.24;
  const steps = 16;
  const stations: SweptStation[] = [];
  const checkpoints: THREE.Vector3[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = t * length;
    const pos = startPos.clone().addScaledVector(forward, z).add(new THREE.Vector3(0, -z * slope, 0));
    const swell = 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
    const width = STANDARD_WIDTH + 4.5 * swell;

    stations.push({
      pos,
      forward: forward.clone(),
      right: right.clone(),
      width,
      bankAngle: 0,
      leftRailH: STANDARD_RAIL_HEIGHT + 0.6,
      rightRailH: STANDARD_RAIL_HEIGHT + 0.6
    });

    if (i > 0 && (i % 5 === 0 || i === steps)) {
      checkpoints.push(pos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    }
  }

  const swept = buildSweptUChannel(physics, stations, 0.25, 0.16);
  const group = swept.group;
  const rigidBodies = [...swept.rigidBodies];
  const colliders = [...swept.colliders];

  const pitch = Math.atan(slope);
  const segQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, heading, 0, 'YXZ'));

  // 4 staggered rows of glowing plinko pegs
  const pegRows = [
    { frac: 0.24, xs: [-5.2, -1.8, 1.8, 5.2], mat: TrackMaterials.neonCyan },
    { frac: 0.42, xs: [-3.6, 0.0, 3.6], mat: TrackMaterials.neonMagenta },
    { frac: 0.60, xs: [-5.2, -1.8, 1.8, 5.2], mat: TrackMaterials.neonYellow },
    { frac: 0.78, xs: [-3.6, 0.0, 3.6], mat: TrackMaterials.bumperMat }
  ];

  const pegR = 0.65;
  const pegHalfH = 1.1;
  const pegGeo = new THREE.CylinderGeometry(pegR, pegR * 1.1, pegHalfH * 2, 14);

  pegRows.forEach((row, rIdx) => {
    const z = length * row.frac;
    row.xs.forEach((x, cIdx) => {
      const worldPos = startPos.clone()
        .addScaledVector(forward, z)
        .addScaledVector(right, x)
        .add(new THREE.Vector3(0, -z * slope + pegHalfH * 0.9, 0));

      const pegMesh = new THREE.Mesh(pegGeo, row.mat);
      pegMesh.position.copy(worldPos);
      pegMesh.quaternion.copy(segQuat);
      pegMesh.castShadow = true;
      group.add(pegMesh);

      const pegPhys = physics.createFixedCylinder(
        worldPos,
        segQuat,
        pegHalfH,
        pegR,
        0.92,
        0.08,
        { type: 'obstacle', id: `plinko-${rIdx}-${cIdx}` }
      );
      rigidBodies.push(pegPhys.body);
      colliders.push(pegPhys.collider);
    });
  });

  const endPos = stations[stations.length - 1].pos.clone();
  return {
    group,
    endFrame: {
      position: endPos,
      heading,
      quaternion: segQuat,
      forward: forward.clone(),
      up: new THREE.Vector3(0, 1, 0)
    },
    checkpoints,
    rigidBodies,
    colliders
  };
}

/**
 * 17. Pendulum Gauntlet (NEW): 3 swinging overhead wrecking balls smashing across the chute
 */
export function createPendulumGauntlet(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH,
  length: number = 34.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();

  const segment = buildChuteSegment(physics, startPos, heading, length, width, STANDARD_SLOPE, STANDARD_RAIL_HEIGHT + 1.8);
  const group = segment.group;
  const rigidBodies = [...segment.rigidBodies];
  const colliders = [...segment.colliders];
  const movingObstacles: TrackPieceResult['movingObstacles'] = [];

  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));
  const pivotHeight = 6.0;
  const ropeLen = 4.6;
  const ballRadius = 1.2;

  [0.25, 0.52, 0.78].forEach((frac, idx) => {
    const zRel = length * frac;
    const floorPt = startPos.clone()
      .addScaledVector(forward, zRel)
      .add(new THREE.Vector3(0, -zRel * STANDARD_SLOPE, 0));

    addTrackArch(group, floorPt, heading, width, TrackMaterials.neonYellow, pivotHeight);

    const pivot = floorPt.clone().add(new THREE.Vector3(0, pivotHeight, 0));

    // Visual rod + sphere wrapped in a Group pivoted at top
    const armGroup = new THREE.Group();
    armGroup.position.copy(pivot);

    const rodMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, ropeLen, 8),
      TrackMaterials.guardRail
    );
    rodMesh.position.set(0, -ropeLen * 0.5, 0);
    armGroup.add(rodMesh);

    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(ballRadius, 20, 20),
      idx % 2 === 0 ? TrackMaterials.bumperMat : TrackMaterials.neonCyan
    );
    ballMesh.position.set(0, -ropeLen, 0);
    ballMesh.castShadow = true;
    armGroup.add(ballMesh);
    group.add(armGroup);

    const initBallPos = pivot.clone().add(new THREE.Vector3(0, -ropeLen, 0));
    const ballPhys = physics.createKinematicSphere(
      initBallPos,
      ballRadius,
      0.72,
      { type: 'obstacle', id: `pendulum-${idx}` }
    );
    rigidBodies.push(ballPhys.body);
    colliders.push(ballPhys.collider);

    const speed = 1.9 + idx * 0.25;
    const phase = idx * 1.9;
    const maxSwing = 0.48; // radians

    movingObstacles.push({
      body: ballPhys.body,
      mesh: armGroup,
      update: (time: number) => {
        const theta = Math.sin(time * speed + phase) * maxSwing;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);

        // Compute world ball position swinging along track `right` vector
        const worldBallPos = pivot.clone()
          .addScaledVector(right, sinT * ropeLen)
          .add(new THREE.Vector3(0, -cosT * ropeLen, 0));

        // Rotate visual arm group around track forward axis
        armGroup.quaternion.setFromAxisAngle(forward, theta);
        ballPhys.body.setNextKinematicTranslation(worldBallPos);
      }
    });
  });

  return {
    group,
    endFrame: segment.endFrame,
    checkpoints: segment.checkpoints,
    rigidBodies,
    colliders,
    movingObstacles
  };
}

/**
 * 18. Wave Moguls Section (NEW): Smooth undulating roller-coaster humps with a mid turbo boost!
 */
export function createWaveSection(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH,
  length: number = 36.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const slope = 0.22;
  const steps = 28;
  const stations: SweptStation[] = [];
  const checkpoints: THREE.Vector3[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = t * length;
    // Smooth sinusoidal humps that vanish cleanly at t=0 and t=1
    const env = Math.sin(Math.PI * t);
    const waveY = Math.sin(t * Math.PI * 6) * 0.85 * env;
    const pos = startPos.clone()
      .addScaledVector(forward, z)
      .add(new THREE.Vector3(0, -z * slope + waveY, 0));

    stations.push({
      pos,
      forward: forward.clone(),
      right: right.clone(),
      width,
      bankAngle: 0,
      leftRailH: STANDARD_RAIL_HEIGHT + 1.0,
      rightRailH: STANDARD_RAIL_HEIGHT + 1.0
    });

    if (i > 0 && (i % 7 === 0 || i === steps)) {
      checkpoints.push(pos.clone().add(new THREE.Vector3(0, 1.4, 0)));
    }
  }

  const swept = buildSweptUChannel(physics, stations, 0.25, 0.14);
  const pitch = Math.atan(slope);
  const segQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, heading, 0, 'YXZ'));

  const midPos = stations[Math.floor(steps / 2)].pos.clone();
  const padMesh = createBoostPadVisual(midPos, segQuat, width * 0.65, 5.5);
  swept.group.add(padMesh);

  const endPos = stations[stations.length - 1].pos.clone();
  return {
    group: swept.group,
    endFrame: {
      position: endPos,
      heading,
      quaternion: segQuat,
      forward: forward.clone(),
      up: new THREE.Vector3(0, 1, 0)
    },
    checkpoints,
    rigidBodies: swept.rigidBodies,
    colliders: swept.colliders,
    boostPads: [
      {
        position: midPos.clone().add(new THREE.Vector3(0, 0.8, 0)),
        forward: forward.clone(),
        strength: 16.0
      }
    ]
  };
}

/**
 * 19. Spinning Turntable Mixer (NEW): Dual counter-rotating cross-spinners in a wide arena
 */
export function createTurntableSection(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  length: number = 32.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const slope = 0.18;
  const steps = 16;
  const stations: SweptStation[] = [];
  const checkpoints: THREE.Vector3[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = t * length;
    const pos = startPos.clone().addScaledVector(forward, z).add(new THREE.Vector3(0, -z * slope, 0));
    const swell = 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
    const width = STANDARD_WIDTH + 5.5 * swell;

    stations.push({
      pos,
      forward: forward.clone(),
      right: right.clone(),
      width,
      bankAngle: 0,
      leftRailH: STANDARD_RAIL_HEIGHT + 0.6,
      rightRailH: STANDARD_RAIL_HEIGHT + 0.6
    });

    if (i > 0 && (i % 5 === 0 || i === steps)) {
      checkpoints.push(pos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    }
  }

  const swept = buildSweptUChannel(physics, stations, 0.25, 0.16);
  const group = swept.group;
  const rigidBodies = [...swept.rigidBodies];
  const colliders = [...swept.colliders];
  const movingObstacles: TrackPieceResult['movingObstacles'] = [];

  const pitch = Math.atan(slope);
  const segQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, heading, 0, 'YXZ'));

  // Two side-by-side counter-rotating cross-turnstiles
  [-3.8, 3.8].forEach((sideX, idx) => {
    const zRel = length * 0.5;
    const hubPos = startPos.clone()
      .addScaledVector(forward, zRel)
      .addScaledVector(right, sideX)
      .add(new THREE.Vector3(0, -zRel * slope + 0.75, 0));

    // Create two perpendicular arms forming a "+" cross
    const armLen = 3.8;
    const crossGroup = new THREE.Group();
    crossGroup.position.copy(hubPos);

    const armA = new THREE.Mesh(new THREE.BoxGeometry(armLen * 2, 1.1, 0.65), TrackMaterials.neonCyan);
    const armB = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.1, armLen * 2), TrackMaterials.neonMagenta);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.3, 14), TrackMaterials.neonYellow);
    crossGroup.add(armA, armB, cap);
    group.add(crossGroup);

    const physA = physics.createKinematicObstacle(hubPos, segQuat, new THREE.Vector3(armLen, 0.55, 0.325), 0.75, { type: 'obstacle', id: `turnstile-a-${idx}` });
    const physB = physics.createKinematicObstacle(hubPos, segQuat, new THREE.Vector3(0.325, 0.55, armLen), 0.75, { type: 'obstacle', id: `turnstile-b-${idx}` });
    rigidBodies.push(physA.body, physB.body);
    colliders.push(physA.collider, physB.collider);

    const spinDir = idx === 0 ? 1 : -1;
    movingObstacles.push({
      body: physA.body,
      mesh: crossGroup,
      update: (time: number) => {
        const angle = time * 2.5 * spinDir;
        const rot = segQuat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, angle, 0)));
        crossGroup.quaternion.copy(rot);
        physA.body.setNextKinematicRotation(rot);
        physB.body.setNextKinematicRotation(rot);
      }
    });
  });

  const endPos = stations[stations.length - 1].pos.clone();
  return {
    group,
    endFrame: {
      position: endPos,
      heading,
      quaternion: segQuat,
      forward: forward.clone(),
      up: new THREE.Vector3(0, 1, 0)
    },
    checkpoints,
    rigidBodies,
    colliders,
    movingObstacles
  };
}

/**
 * 20. Final Acceleration Ramp: Steep descent lined with 3 neon turbo boost strips
 */
export function createFinalAccelerationRamp(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH,
  length: number = 34.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();
  const slope = 0.18;

  const segment = buildChuteSegment(physics, startPos, heading, length, width, slope, STANDARD_RAIL_HEIGHT + 1.4);
  const group = segment.group;
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const boostPads: NonNullable<TrackPieceResult['boostPads']> = [];

  // 3 consecutive turbo boost strips properly placed on the sloped ramp
  [0.22, 0.50, 0.78].forEach(frac => {
    const z = length * frac;
    const padPos = startPos.clone()
      .addScaledVector(forward, z)
      .add(new THREE.Vector3(0, -z * slope, 0));

    const padMesh = createBoostPadVisual(padPos, segment.endFrame.quaternion, width * 0.72, 4.8);
    group.add(padMesh);

    boostPads.push({
      position: padPos.clone().add(new THREE.Vector3(0, 0.8, 0)),
      forward: forward.clone(),
      strength: 18.0
    });
  });

  return {
    group,
    endFrame: segment.endFrame,
    checkpoints: segment.checkpoints,
    rigidBodies: segment.rigidBodies,
    colliders: segment.colliders,
    boostPads
  };
}

/**
 * 21. Finish Section: Grand checkered archway, sensor trigger, deceleration runout and safety backstop
 */
export function createFinishSection(
  physics: PhysicsWorld,
  startFrame: TransformFrame,
  width: number = STANDARD_WIDTH,
  length: number = 36.0
): TrackPieceResult {
  const heading = startFrame.heading || 0;
  const startPos = startFrame.position.clone();

  const segment = buildChuteSegment(physics, startPos, heading, length, width, -0.03, STANDARD_RAIL_HEIGHT);
  const group = segment.group;
  const rigidBodies = [...segment.rigidBodies];
  const colliders = [...segment.colliders];

  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const archDist = length * 0.35;
  const archHeight = 6.5;
  const archCenter = startPos.clone()
    .addScaledVector(forward, archDist)
    .add(new THREE.Vector3(0, archDist * 0.03, 0));

  const pillarGeo = new THREE.BoxGeometry(0.8, archHeight, 0.8);
  const crossbarGeo = new THREE.BoxGeometry(width + 1.8, 1.0, 1.0);

  const leftPillar = new THREE.Mesh(pillarGeo, TrackMaterials.finishArchMat);
  leftPillar.position.copy(archCenter)
    .addScaledVector(right, -width * 0.5 - 0.4)
    .add(new THREE.Vector3(0, archHeight * 0.5, 0));
  leftPillar.quaternion.copy(segment.endFrame.quaternion);
  group.add(leftPillar);

  const rightPillar = new THREE.Mesh(pillarGeo, TrackMaterials.finishArchMat);
  rightPillar.position.copy(archCenter)
    .addScaledVector(right, width * 0.5 + 0.4)
    .add(new THREE.Vector3(0, archHeight * 0.5, 0));
  rightPillar.quaternion.copy(segment.endFrame.quaternion);
  group.add(rightPillar);

  const crossbar = new THREE.Mesh(crossbarGeo, TrackMaterials.finishArchMat);
  crossbar.position.copy(archCenter).add(new THREE.Vector3(0, archHeight, 0));
  crossbar.quaternion.copy(segment.endFrame.quaternion);
  group.add(crossbar);

  let bannerMat: THREE.Material;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#000000';
    const sq = 16;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 16; c++) {
        if ((r + c) % 2 === 0) {
          ctx.fillRect(c * sq, r * sq, sq, sq);
        }
      }
    }
    const bannerTex = new THREE.CanvasTexture(canvas);
    bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, side: THREE.DoubleSide });
  } else {
    bannerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  }
  const bannerMesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 1.8), bannerMat);
  bannerMesh.position.copy(archCenter).add(new THREE.Vector3(0, archHeight - 1.0, 0));
  bannerMesh.quaternion.copy(segment.endFrame.quaternion);
  group.add(bannerMesh);

  const finishLinePos = archCenter.clone().add(new THREE.Vector3(0, 1.8, 0));
  const finishSensor = physics.createSensor(
    finishLinePos,
    new THREE.Vector3(width * 0.5, 3.5, 2.0),
    { type: 'finish' }
  );
  rigidBodies.push(finishSensor.body);
  colliders.push(finishSensor.collider);

  const endWallGeo = new THREE.BoxGeometry(width + 1.2, 5.0, 1.0);
  const endWallMat = new THREE.MeshStandardMaterial({ color: 0xff3366, roughness: 0.3, metalness: 0.5 });
  const endWallMesh = new THREE.Mesh(endWallGeo, endWallMat);
  endWallMesh.position.copy(segment.endPos).add(new THREE.Vector3(0, 2.5, 0));
  endWallMesh.quaternion.copy(segment.endFrame.quaternion);
  group.add(endWallMesh);

  const endWallPhys = physics.createFixedBox(
    endWallMesh.position,
    endWallMesh.quaternion,
    new THREE.Vector3(width * 0.5 + 0.6, 2.5, 0.5),
    0.3,
    0.1,
    { type: 'track' }
  );
  rigidBodies.push(endWallPhys.body);
  colliders.push(endWallPhys.collider);

  return {
    group,
    endFrame: segment.endFrame,
    checkpoints: segment.checkpoints,
    rigidBodies,
    colliders,
    finishLine: {
      position: finishLinePos,
      halfExtents: new THREE.Vector3(width * 0.5, 3.5, 2.0)
    }
  };
}
