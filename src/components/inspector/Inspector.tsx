'use client';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { finishMaterial } from './finish';
import type { Replica } from '@/lib/hardware/replicas';

/** Licensed GLB replicas load in their own chunk, fetched only when a profile has one. */
const ReplicaModel = lazy(() => import('./ReplicaModel'));
import { modelBounds, partBounds, type AssemblyModel, type Bounds, type Mat, type Shape, type TextFace, type V3 } from '@/lib/hardware/shapes';
import { shifted } from '@/lib/hardware/views';
import { createTextureCache, drawLabelCanvas, labelKey, type LabelSpec } from '@/lib/hardware/textures';
import { matToken, type SceneColors } from '../rack/colors';
import { bindWebglContextLoss } from '../rack/webgl';
import type { LedState } from '@/lib/hardware/live';
import type { DockLink } from '@/lib/hardware/dock';

const tmpObj = new THREE.Object3D();
const Y_UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const AXIS_ROT: Record<'x' | 'y' | 'z', THREE.Quaternion> = {
  y: new THREE.Quaternion(),
  x: new THREE.Quaternion().setFromUnitVectors(Y_UP, new THREE.Vector3(1, 0, 0)),
  z: new THREE.Quaternion().setFromUnitVectors(Y_UP, new THREE.Vector3(0, 0, 1)),
};

export type Tint = { color: string; amount: number };

type BoxShape = Extract<Shape, { t: 'box' }>;

/** Shared bevelled box geometry per size and radius (hero parts are few, sizes repeat). */
const bevelGeos = new Map<string, THREE.BufferGeometry>();
function bevelGeometry(s: BoxShape) {
  const [w, h, d] = s.s;
  const r = Math.max(0.01, Math.min(s.r ?? 0, Math.min(w, h, d) / 2 - 0.01));
  const key = `${w}|${h}|${d}|${r}`;
  let g = bevelGeos.get(key);
  if (!g) {
    if (bevelGeos.size > 512) bevelGeos.clear();
    g = new RoundedBoxGeometry(w, h, d, 3, r);
    bevelGeos.set(key, g);
  }
  return g;
}

/** Pointer handlers for a pickable part; structure ignores the pointer entirely. */
function pickHandlers(partId: string | null, onPick: (id: string) => void, onHover: (id: string | null) => void) {
  if (partId === null) return { raycast: () => null };
  return {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.delta > 6) return; // orbit drag, not a click
      onPick(partId);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(partId);
    },
    onPointerOut: () => onHover(null),
  };
}

/** Frosted case panel for the X-Ray view: translucent, matte, never hiding what is inside. */
function frostedMaterial(color: string) {
  return new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.1, roughness: 0.95, metalness: 0, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.4 });
}

/**
 * One part's shapes of one material and primitive: an instanced mesh for plain boxes and
 * cylinders, one mesh per bevelled box. `frosted` draws them as the X-Ray shell.
 */
function ShapeInstances({ shapes, color, mat, partId, tint, frosted, onPick, onHover }: { shapes: Shape[]; color: string; mat: Mat; partId: string | null; tint?: Tint; frosted?: boolean; onPick: (id: string) => void; onHover: (id: string | null) => void }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const cyl = shapes[0]?.t === 'cyl';
  const bevelled = shapes[0]?.t === 'box' && !!shapes[0].r;
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    shapes.forEach((s, i) => {
      tmpObj.position.set(...s.p);
      if (s.t === 'box') {
        if (s.rz) tmpObj.quaternion.setFromAxisAngle(Z_AXIS, s.rz);
        else if (s.ry) tmpObj.quaternion.setFromAxisAngle(Y_UP, s.ry);
        else tmpObj.quaternion.identity();
        tmpObj.scale.set(...s.s);
      } else if (s.t === 'cyl') {
        tmpObj.quaternion.copy(AXIS_ROT[s.axis ?? 'y']);
        tmpObj.scale.set(s.r, s.h, s.r);
      }
      tmpObj.updateMatrix();
      m.setMatrixAt(i, tmpObj.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingBox();
    m.computeBoundingSphere();
    invalidate();
  }, [shapes, invalidate]);
  const finalColor = useMemo(() => {
    if (!tint || tint.amount <= 0) return color;
    return `#${new THREE.Color(color).lerp(new THREE.Color(tint.color), Math.min(1, tint.amount)).getHexString()}`;
  }, [color, tint]);
  const material = useMemo(() => (frosted ? frostedMaterial(finalColor) : finishMaterial(mat, finalColor)), [frosted, mat, finalColor]);
  useEffect(() => () => material.dispose(), [material]);
  const handlers = pickHandlers(frosted ? null : partId, onPick, onHover);
  if (bevelled)
    return (
      <>
        {(shapes as BoxShape[]).map((s, i) => (
          <mesh key={i} geometry={bevelGeometry(s)} material={material} position={s.p} rotation={[0, s.ry ?? 0, s.rz ?? 0]} renderOrder={frosted ? 2 : 0} castShadow={!frosted} receiveShadow={!frosted} {...handlers} />
        ))}
      </>
    );
  return (
    <instancedMesh ref={ref} args={[undefined, material, shapes.length]} renderOrder={frosted ? 2 : 0} castShadow={!frosted} receiveShadow={!frosted} {...handlers}>
      {cyl ? <cylinderGeometry args={[1, 1, 1, 28]} /> : <boxGeometry args={[1, 1, 1]} />}
    </instancedMesh>
  );
}

/** Hairline edges of the X-Ray shell's boxes, one line set for the whole case. */
function ShellEdges({ shapes, color }: { shapes: Shape[]; color: string }) {
  const geo = useMemo(() => {
    const pts: number[] = [];
    const corner = new THREE.Vector3();
    for (const s of shapes) {
      if (s.t !== 'box') continue;
      const half = s.s.map((v) => v / 2) as V3;
      const rot = new THREE.Quaternion().setFromAxisAngle(Y_UP, s.ry ?? 0);
      const c = (i: number) => corner.set(i & 1 ? half[0] : -half[0], i & 2 ? half[1] : -half[1], i & 4 ? half[2] : -half[2]).applyQuaternion(rot).add(new THREE.Vector3(...s.p)).toArray();
      for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const) pts.push(...c(a), ...c(b));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [shapes]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <lineSegments geometry={geo} raycast={() => null} renderOrder={3}>
      <lineBasicMaterial color={color} transparent opacity={0.32} depthWrite={false} />
    </lineSegments>
  );
}

/**
 * Studio rig: soft neutral key from the front right above, a cool rim from behind, a dim fill
 * and a hemisphere, with the room environment (PMREM) for reflections on metal. The key casts a
 * soft, low-contrast shadow (filtered PCF, fitted to the model) so parts sit on the board and the
 * model sits on the floor. No glow, no post-processing.
 */
function StudioLights({ bounds, colors, studio }: { bounds: Bounds; colors: SceneColors; studio: boolean }) {
  const keyRef = useRef<THREE.DirectionalLight>(null);
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const scene = get().scene;
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.4;
    invalidate();
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
      room.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    };
  }, [gl, get, invalidate]);
  const size = Math.max(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]);
  const c = useMemo(() => bounds.min.map((v, i) => (v + bounds.max[i]!) / 2) as V3, [bounds]);
  const at = (dx: number, dy: number, dz: number): V3 => [c[0] + dx * size, c[1] + dy * size, c[2] + dz * size];
  useLayoutEffect(() => {
    const key = keyRef.current;
    if (!key) return;
    key.target.position.set(...c);
    key.target.updateMatrixWorld();
    const cam = key.shadow.camera;
    const half = size * 0.85;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = size * 0.2;
    cam.far = size * 5;
    cam.updateProjectionMatrix();
    key.shadow.radius = 5;
    key.shadow.blurSamples = 12;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = size * 0.0012;
    key.shadow.intensity = 0.55;
    key.shadow.needsUpdate = true;
    invalidate();
  }, [c, size, invalidate]);
  return (
    <>
      <hemisphereLight args={[colors['scene-light-sky'], colors[studio ? 'scene-studio-floor' : 'scene-floor'], 0.45]} />
      <directionalLight ref={keyRef} position={at(1.1, 1.8, 1.4)} color={colors['scene-light-key']} intensity={1.15} castShadow shadow-mapSize={[2048, 2048]} />
      <directionalLight position={at(-1.6, 1.2, -1.4)} color={colors['scene-light-rim']} intensity={0.7} />
      <directionalLight position={at(-1.4, 0.4, 1.2)} color={colors['scene-light-key']} intensity={0.3} />
    </>
  );
}

/**
 * Soft contact shadow for one footprint: alpha falls off smoothly from the footprint's edge, so
 * the object reads as resting on the floor. Greyscale data, no image, no colour string.
 */
const blobTextures = new Map<string, THREE.DataTexture>();
function blobTexture(fx: number, fz: number) {
  const key = `${Math.round((fx / Math.max(1e-6, fz)) * 20)}`;
  let t = blobTextures.get(key);
  if (t) return t;
  const n = 128;
  const aspect = fx / Math.max(1e-6, fz);
  const data = new Uint8Array(n * n * 4);
  // The plane is the footprint plus a margin of 18 % of the shorter side on every edge.
  const margin = 0.18;
  const hx = 0.5 / (1 + (2 * margin) / Math.min(1, aspect));
  const hz = 0.5 / (1 + (2 * margin) / Math.min(1, 1 / aspect));
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n - 0.5;
      const v = (j + 0.5) / n - 0.5;
      const dx = Math.max(0, Math.abs(u) - hx) / (0.5 - hx);
      const dz = Math.max(0, Math.abs(v) - hz) / (0.5 - hz);
      const d = Math.min(1, Math.hypot(dx, dz));
      const a = Math.round(255 * (1 - d) ** 2.2);
      data.set([a, a, a, 255], (j * n + i) * 4);
    }
  t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  blobTextures.set(key, t);
  return t;
}

/** Floor: a shadow catcher for the key light, and a soft contact shadow under each footprint. */
function Ground({ footprints, colors, studio }: { footprints: Bounds[]; colors: SceneColors; studio: boolean }) {
  const all = useMemo(() => {
    const min = [0, 1, 2].map((k) => Math.min(...footprints.map((b) => b.min[k]!))) as V3;
    const max = [0, 1, 2].map((k) => Math.max(...footprints.map((b) => b.max[k]!))) as V3;
    return { min, max };
  }, [footprints]);
  const R = Math.max(all.max[0] - all.min[0], all.max[1] - all.min[1], all.max[2] - all.min[2]);
  const y = all.min[1];
  const cx = (all.min[0] + all.max[0]) / 2;
  const cz = (all.min[2] + all.max[2]) / 2;
  return (
    <group raycast={() => null}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, y - R * 0.0006, cz]} receiveShadow raycast={() => null} renderOrder={-1}>
        <planeGeometry args={[R * 5, R * 5]} />
        <shadowMaterial color={colors['scene-shadow']} transparent opacity={studio ? 0.42 : 0.26} depthWrite={false} />
      </mesh>
      {footprints.map((b, i) => {
        const fx = Math.max(1, b.max[0] - b.min[0]);
        const fz = Math.max(1, b.max[2] - b.min[2]);
        const m = Math.min(fx, fz) * 0.18;
        return (
          <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[(b.min[0] + b.max[0]) / 2, y - R * 0.0003, (b.min[2] + b.max[2]) / 2]} raycast={() => null} renderOrder={-1}>
            <planeGeometry args={[fx + 2 * m, fz + 2 * m]} />
            <meshBasicMaterial color={colors['scene-shadow']} alphaMap={blobTexture(fx, fz)} transparent opacity={studio ? 0.6 : 0.42} depthWrite={false} toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Hairline links from the case to each docked peripheral; the selected one reads stronger. */
function DockLinks({ links, color, selected }: { links: DockLink[]; color: string; selected: string | null }) {
  const geos = useMemo(() => {
    const make = (list: DockLink[]) => {
      const pts: number[] = [];
      for (const l of list) for (let i = 0; i + 1 < l.points.length; i++) pts.push(...l.points[i]!, ...l.points[i + 1]!);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      return g;
    };
    return { rest: make(links.filter((l) => l.part !== selected)), sel: make(links.filter((l) => l.part === selected)) };
  }, [links, selected]);
  useEffect(
    () => () => {
      geos.rest.dispose();
      geos.sel.dispose();
    },
    [geos],
  );
  return (
    <>
      <lineSegments geometry={geos.rest} raycast={() => null}>
        <lineBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={geos.sel} raycast={() => null}>
        <lineBasicMaterial color={color} transparent opacity={0.8} depthWrite={false} />
      </lineSegments>
    </>
  );
}

/** Matte selection outline: the part's bounding box edges, no glow. */
function PartOutline({ b, color, opacity }: { b: Bounds; color: string; opacity: number }) {
  const { geo, center } = useMemo(() => {
    const size = b.max.map((v, i) => v - b.min[i]!);
    const pad = Math.max(0.6, Math.max(...size) * 0.04);
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0]! + pad, size[1]! + pad, size[2]! + pad));
    return { geo: g, center: b.min.map((v, i) => (v + b.max[i]!) / 2) as [number, number, number] };
  }, [b]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <lineSegments geometry={geo} position={center} raycast={() => null}>
      <lineBasicMaterial color={color} transparent opacity={opacity} depthTest={false} />
    </lineSegments>
  );
}

const ISO = new THREE.Vector3(0.55, 0.75, 1).normalize();

function fitFor(b: Bounds, camera: THREE.PerspectiveCamera, aspect: number, margin = 1.08) {
  const min = new THREE.Vector3(...b.min);
  const max = new THREE.Vector3(...b.max);
  const center = min.clone().add(max).multiplyScalar(0.5);
  const radius = Math.max(1, max.clone().sub(min).length() / 2);
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) * margin;
  return { center, radius, dist };
}

function InspectRig({ bounds, view, focus, fitToken, reduced }: { bounds: Bounds; view?: [number, number, number]; focus: Bounds | null; fitToken: number; reduced: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const size = useThree((s) => s.size);
  const controlsRef = useRef<OrbitControls | null>(null);
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const aspect = size.width / Math.max(1, size.height);
  const fit = useMemo(() => ({ ...fitFor(bounds, camera, aspect), dir: view ? new THREE.Vector3(...view).normalize() : ISO }), [bounds, camera, aspect, view]);
  const fitRef = useRef(fit);
  useEffect(() => {
    fitRef.current = fit;
  }, [fit]);

  useEffect(() => {
    const { center, radius, dist, dir } = fitRef.current;
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enableDamping = !reduced;
    controls.dampingFactor = 0.12;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.9;
    controls.screenSpacePanning = true;
    controls.minDistance = radius * 0.12;
    controls.maxDistance = radius * 10;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.target.copy(center);
    const final = center.clone().add(dir.clone().multiplyScalar(dist));
    // Zoom in from a distance (the rack view); reduced motion starts at the final framing.
    camera.position.copy(reduced ? final : center.clone().add(dir.clone().multiplyScalar(dist * 3.2)));
    goal.current = reduced ? null : { pos: final, target: center.clone() };
    controls.update();
    const onChange = () => invalidate();
    const onStart = () => {
      goal.current = null;
    };
    controls.addEventListener('change', onChange);
    controls.addEventListener('start', onStart);
    controlsRef.current = controls;
    invalidate();
    return () => {
      controls.removeEventListener('change', onChange);
      controls.removeEventListener('start', onStart);
      controls.dispose();
    };
  }, [camera, gl, invalidate, reduced]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const { center, dist, dir } = fitRef.current;
    goal.current = { pos: center.clone().add(dir.clone().multiplyScalar(dist)), target: center.clone() };
    invalidate();
  }, [fitToken, invalidate]);

  useEffect(() => {
    if (!focus) return;
    const f = fitFor(focus, camera, aspect, 1.9);
    const { radius } = fitRef.current;
    // Keep the current viewing direction so the move reads as a zoom, not a cut.
    const controls = controlsRef.current;
    const dir = controls ? camera.position.clone().sub(controls.target).normalize() : ISO.clone();
    const dist = Math.max(f.dist, radius * 0.35);
    goal.current = { pos: f.center.clone().add(dir.multiplyScalar(dist)), target: f.center };
    invalidate();
  }, [focus, camera, aspect, invalidate]);

  useFrame((state, dt) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const g = goal.current;
    if (g) {
      if (reduced) {
        state.camera.position.copy(g.pos);
        controls.target.copy(g.target);
        goal.current = null;
      } else {
        const k = 1 - Math.exp(-dt * 5.5);
        state.camera.position.lerp(g.pos, k);
        controls.target.lerp(g.target, k);
        const eps = fitRef.current.radius * 0.002;
        if (state.camera.position.distanceTo(g.pos) < eps && controls.target.distanceTo(g.target) < eps) goal.current = null;
      }
      state.invalidate();
    }
    controls.update();
  });
  return null;
}

type Group = { key: string; partId: string | null; mat: Mat; shapes: Shape[]; frosted?: boolean };

/** Case panels: structure in a chassis finish, frosted in the X-Ray view. */
const isCase = (partId: string | null, s: Shape) => partId === null && (s.m === 'chassis' || s.m === 'chassisLight');

const ZERO: V3 = [0, 0, 0];

/**
 * A part's meshes, moved by its exploded-view offset: eased towards the target each frame (on
 * demand, so the canvas only redraws while something moves), set at once with reduced motion.
 */
function PartGroup({ offset, reduced, children }: { offset: V3; reduced: boolean; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const invalidate = useThree((st) => st.invalidate);
  const target = useMemo(() => new THREE.Vector3(...offset), [offset]);
  useEffect(() => {
    if (reduced && ref.current) ref.current.position.copy(target);
    invalidate();
  }, [target, reduced, invalidate]);
  useFrame((state, dt) => {
    const g = ref.current;
    if (!g || g.position.equals(target)) return;
    if (reduced || g.position.distanceTo(target) < 0.05) g.position.copy(target);
    else g.position.lerp(target, 1 - Math.exp(-dt * 6));
    state.invalidate();
  });
  return <group ref={ref}>{children}</group>;
}
type TextShape = Extract<Shape, { t: 'text' }>;

function groupShapes(model: AssemblyModel, xray: boolean): Group[] {
  const map = new Map<string, Group>();
  const add = (partId: string | null, s: Shape, frosted: boolean) => {
    if (s.t === 'text') return;
    const kind = s.t === 'box' && s.r ? 'rbox' : s.t;
    const key = `${partId ?? '-'}|${s.m}|${kind}${frosted ? '|x' : ''}`;
    const g = map.get(key) ?? { key, partId, mat: s.m, shapes: [], frosted };
    g.shapes.push(s);
    map.set(key, g);
  };
  for (const part of model.parts) for (const s of part.shapes) add(part.id, s, xray && isCase(part.id, s));
  if (xray) for (const s of model.shell ?? []) add(null, s, true);
  return [...map.values()];
}

/** Lettering textures, shared by identical labels and disposed when the last one unmounts. */
const letteringTextures = createTextureCache(
  async (spec: LabelSpec) => {
    const t = new THREE.CanvasTexture(await drawLabelCanvas(spec));
    t.anisotropy = 8; // clamped to the GPU's maximum; keeps lettering sharp at grazing angles
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  },
  (t) => t.dispose(),
);

const FACE_ROTATION: Record<TextFace, [number, number, number]> = { up: [-Math.PI / 2, 0, 0], '+x': [0, Math.PI / 2, 0], '-x': [0, -Math.PI / 2, 0], '+z': [0, 0, 0] };

/** Printed lettering on a plane: drawn once its font has loaded (`textures.ts`). */
function PrintedText({ s, color }: { s: TextShape; color: string }) {
  const spec = useMemo<LabelSpec>(() => ({ role: s.font ?? 'mono', label: s.text, sub: s.sub, w: s.w, d: s.d, size: s.size, color }), [s.font, s.text, s.sub, s.w, s.d, s.size, color]);
  const key = labelKey(spec);
  const [ready, setReady] = useState<{ key: string; texture: THREE.Texture } | null>(null);
  const invalidate = useThree((st) => st.invalidate);
  useEffect(() => {
    let live = true;
    letteringTextures.acquire(spec).then(
      (texture) => {
        if (!live) return;
        setReady({ key: labelKey(spec), texture });
        invalidate();
      },
      () => undefined,
    );
    return () => {
      live = false;
      letteringTextures.release(spec);
    };
  }, [spec, invalidate]);
  if (!ready || ready.key !== key) return null;
  const face = s.face ?? 'up';
  const [rx, ry, rz] = FACE_ROTATION[face];
  return (
    <mesh position={s.p} rotation={[rx, ry, face === 'up' && s.rot === 90 ? Math.PI / 2 : rz]} raycast={() => null}>
      <planeGeometry args={[s.w, s.d]} />
      <meshStandardMaterial map={ready.texture} transparent alphaTest={0.2} roughness={0.9} metalness={0} depthWrite={false} />
    </mesh>
  );
}

function Leds({ model, colors, ledState, offsets }: { model: AssemblyModel; colors: SceneColors; ledState: (part: string, role: string, i: number) => LedState; offsets?: Record<string, V3> }) {
  if (!model.leds.length) return null;
  const color = (s: LedState) => (s === 'on' ? colors.up : s === 'warn' ? colors.degraded : s === 'down' ? colors.down : colors['scene-led-off']);
  const seen = new Map<string, number>();
  return (
    <>
      {model.leds.map((l, i) => {
        const n = seen.get(l.part) ?? 0;
        seen.set(l.part, n + 1);
        return (
          <mesh key={i} position={offsets?.[l.part] ? (l.p.map((v, k) => v + offsets[l.part]![k]!) as V3) : l.p} raycast={() => null}>
            <boxGeometry args={[1.6, 0.8, 1.6]} />
            <meshBasicMaterial color={color(ledState(l.part, l.role, n))} toneMapped={false} />
          </mesh>
        );
      })}
    </>
  );
}

export type InspectorProps = {
  model: AssemblyModel;
  colors: SceneColors;
  selectedPart: string | null;
  hoveredPart: string | null;
  onSelectPart: (id: string | null) => void;
  onHoverPart: (id: string | null) => void;
  /** Heat per part id, 0..1, tinting towards --scene-heat. */
  heat?: Record<string, number>;
  /** Thermal view: parts without a reading fade towards the background so the readings stand out. */
  mute?: boolean;
  /** Exploded view: offset per part id in millimetres. */
  offsets?: Record<string, V3>;
  /** X-Ray view: the closed case as a frosted shell (models with a `shell`). */
  xray?: boolean;
  /** Docked peripherals: link lines, and the case and shelf footprints for contact shadows. */
  dock?: { links: DockLink[]; footprints: Bounds[] };
  /** Neutral dark studio backdrop instead of the theme's scene background. */
  studio?: boolean;
  /** A drop-in GLB replica that replaces the procedural meshes (see `replicas.ts`). */
  replica?: Replica;
  ledState?: (part: string, role: string, i: number) => LedState;
  fitToken: number;
  reduced: boolean;
  onError: () => void;
};

function InspectorContent({ model, colors, selectedPart, hoveredPart, onSelectPart, onHoverPart, heat, mute, offsets, xray = false, dock, studio = false, replica, ledState, fitToken, reduced }: InspectorProps) {
  const bg = colors[studio ? 'scene-studio-bg' : 'scene-bg'];
  const groups = useMemo(() => groupShapes(model, xray), [model, xray]);
  const caseShapes = useMemo(() => (xray ? [...model.parts.flatMap((p) => p.shapes.filter((s) => isCase(p.id, s))), ...(model.shell ?? [])] : []), [model, xray]);
  const texts = useMemo(() => model.parts.flatMap((p) => p.shapes.filter((s): s is TextShape => s.t === 'text').map((s) => ({ s, partId: p.id }))), [model]);
  // Meshes and lettering per part, so each part moves as one in the exploded view.
  const byPart = useMemo(() => {
    const m = new Map<string, { groups: Group[]; texts: TextShape[] }>();
    const of = (id: string | null) => m.get(id ?? '') ?? (m.set(id ?? '', { groups: [], texts: [] }), m.get(id ?? '')!);
    for (const g of groups) of(g.partId).groups.push(g);
    for (const t of texts) of(t.partId).texts.push(t.s);
    return [...m];
  }, [groups, texts]);
  const bounds = useMemo(() => modelBounds(model), [model]);
  const footprints = useMemo(() => dock?.footprints.length ? dock.footprints : [bounds], [dock, bounds]);
  const pBounds = useMemo(() => partBounds(model), [model]);
  const setHover = useCallback(
    (id: string | null) => {
      onHoverPart(id);
      document.body.style.cursor = id ? 'pointer' : '';
    },
    [onHoverPart],
  );
  useEffect(() => () => {
    document.body.style.cursor = '';
  }, []);
  const pick = useCallback((id: string) => onSelectPart(id), [onSelectPart]);
  const boundsOfPart = useCallback((id: string) => {
    const b = pBounds.get(id);
    return b ? shifted(b, offsets?.[id]) : null;
  }, [pBounds, offsets]);
  const focus = useMemo(() => (selectedPart ? boundsOfPart(selectedPart) : null), [selectedPart, boundsOfPart]);
  const selB = focus;
  const hovB = hoveredPart && hoveredPart !== selectedPart ? boundsOfPart(hoveredPart) : null;
  // The whole exploded model stays in frame when fitting the view.
  const frame = useMemo(() => {
    if (!offsets || !Object.keys(offsets).length) return bounds;
    const all = [bounds, ...[...pBounds].map(([id, b]) => shifted(b, offsets[id]))];
    return { min: [0, 1, 2].map((k) => Math.min(...all.map((b) => b.min[k]!))) as V3, max: [0, 1, 2].map((k) => Math.max(...all.map((b) => b.max[k]!))) as V3 };
  }, [bounds, pBounds, offsets]);
  const partIds = useMemo(() => new Set(model.parts.flatMap((p) => (p.id ? [p.id] : []))), [model]);
  const tintFor = (id: string | null): Tint | undefined => {
    const h = id ? heat?.[id] : undefined;
    if (h) return { color: colors['scene-heat'], amount: h };
    return mute ? { color: bg, amount: 0.6 } : undefined;
  };
  const procedural = (
    <>
      {byPart.map(([id, p]) => (
        <PartGroup key={id || '-'} offset={(id && offsets?.[id]) || ZERO} reduced={reduced}>
          {p.groups.map((g) => (
            <ShapeInstances key={g.key} shapes={g.shapes} mat={g.mat} color={colors[matToken(g.mat)]} partId={g.partId} tint={g.frosted ? undefined : tintFor(g.partId)} frosted={g.frosted} onPick={pick} onHover={setHover} />
          ))}
          {p.texts.map((s, i) => (
            <PrintedText key={i} s={s} color={colors[matToken(s.m)]} />
          ))}
        </PartGroup>
      ))}
    </>
  );
  return (
    <>
      <color attach="background" args={[bg]} />
      <StudioLights bounds={bounds} colors={colors} studio={studio} />
      <Ground footprints={footprints} colors={colors} studio={studio} />
      {replica ? (
        <Suspense fallback={procedural}>
          <ReplicaModel replica={replica} partIds={partIds} onPick={pick} onHover={setHover} fallback={procedural} />
        </Suspense>
      ) : (
        procedural
      )}
      {dock?.links.length ? <DockLinks links={dock.links} color={colors['scene-select']} selected={selectedPart} /> : null}
      {caseShapes.length ? <ShellEdges shapes={caseShapes} color={colors['scene-select']} /> : null}
      <Leds model={model} colors={colors} ledState={ledState ?? (() => 'off')} offsets={offsets} />
      {selB ? <PartOutline b={selB} color={colors['scene-select']} opacity={1} /> : null}
      {hovB ? <PartOutline b={hovB} color={colors['scene-select']} opacity={0.45} /> : null}
      <InspectRig bounds={frame} view={model.view} focus={focus} fitToken={fitToken} reduced={reduced} />
    </>
  );
}

export default function Inspector(props: InspectorProps) {
  const { onError, onSelectPart, model } = props;
  // Clip planes scale with the model (a Pi is 85 mm, a 2U server 700 mm deep).
  const radius = useMemo(() => {
    const b = modelBounds(model);
    return Math.max(1, Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2);
  }, [model]);
  const mounted = useRef(true);
  const cleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      // Filtered PCF (PCFSoftShadowMap is deprecated in three r182); softness from shadow.radius.
      shadows="percentage"
      camera={{ fov: 30, near: Math.max(0.1, radius / 200), far: radius * 60, position: [radius * 3, radius * 3, radius * 6] }}
      // PBR Neutral tone mapping: base colours stay as the tokens give them; bright metal rolls
      // off instead of clipping to white under the key light.
      gl={{ antialias: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false, toneMapping: THREE.NeutralToneMapping }}
      onPointerMissed={(e) => e.button === 0 && onSelectPart(null)}
      onCreated={({ gl }) => {
        cleanupRef.current?.();
        cleanupRef.current = bindWebglContextLoss(gl, () => mounted.current, onError);
      }}
      aria-hidden="true"
    >
      <InspectorContent {...props} />
    </Canvas>
  );
}
