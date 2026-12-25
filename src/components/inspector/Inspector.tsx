'use client';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createGlide, stepGlide, type CameraGlide } from '@/lib/camera-glide';
import { cachedFinishMaterial, cachedFrostedMaterial } from './finish';
import { bevelGeometry, disposeStudioEnv, Ground, STUDIO_GL_OPTIONS, StudioLights, UNIT_BOX_GEO, UNIT_CYL_28_GEO } from '../rack/studio';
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

/**
 * One part's shapes of one material and primitive: an instanced mesh for plain boxes and
 * cylinders, one mesh per bevelled box. `frosted` draws them as the X-Ray shell.
 */
const ShapeInstances = memo(function ShapeInstances({ shapes, color, colors, mat, partId, tint, frosted, onPick, onHover }: { shapes: Shape[]; color: string; colors: SceneColors; mat: Mat; partId: string | null; tint?: Tint; frosted?: boolean; onPick: (id: string) => void; onHover: (id: string | null) => void }) {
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
  const material = useMemo(() => (frosted ? cachedFrostedMaterial(finalColor) : cachedFinishMaterial(mat, finalColor, colors)), [frosted, mat, finalColor, colors]);
  const cast = !frosted && mat !== 'slot';
  const handlers = pickHandlers(frosted ? null : partId, onPick, onHover);
  if (bevelled)
    return (
      <>
        {(shapes as BoxShape[]).map((s, i) => (
          <mesh key={i} geometry={bevelGeometry(s.s[0], s.s[1], s.s[2], s.r ?? 0)} material={material} dispose={null} position={s.p} rotation={[0, s.ry ?? 0, s.rz ?? 0]} renderOrder={frosted ? 2 : 0} castShadow={cast} receiveShadow={!frosted} {...handlers} />
        ))}
      </>
    );
  return (
    <instancedMesh ref={ref} args={[cyl ? UNIT_CYL_28_GEO : UNIT_BOX_GEO, undefined, shapes.length]} material={material} dispose={null} renderOrder={frosted ? 2 : 0} castShadow={cast} receiveShadow={!frosted} {...handlers} />
  );
});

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
  const glideRef = useRef<CameraGlide | null>(null);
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
    const start = reduced ? final : center.clone().add(dir.clone().multiplyScalar(dist * 3.2));
    // Zoom in from a distance (the rack view); reduced motion starts at the final framing.
    camera.position.copy(start);
    glideRef.current = reduced ? null : createGlide([start.x, start.y, start.z], [final.x, final.y, final.z], [center.x, center.y, center.z], [center.x, center.y, center.z], 0.48);
    controls.update();
    const cancelGlide = () => {
      glideRef.current = null;
    };
    const onChange = () => invalidate();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelGlide();
    };
    const onVis = () => {
      if (document.visibilityState === 'visible' && glideRef.current) invalidate();
    };
    controls.addEventListener('change', onChange);
    controls.addEventListener('start', cancelGlide);
    gl.domElement.addEventListener('pointerdown', cancelGlide, { passive: true });
    gl.domElement.addEventListener('wheel', cancelGlide, { passive: true });
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVis);
    controlsRef.current = controls;
    invalidate();
    return () => {
      controls.removeEventListener('change', onChange);
      controls.removeEventListener('start', cancelGlide);
      gl.domElement.removeEventListener('pointerdown', cancelGlide);
      gl.domElement.removeEventListener('wheel', cancelGlide);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis);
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
    const controls = controlsRef.current;
    const toPos = center.clone().add(dir.clone().multiplyScalar(dist));
    const fromPos: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
    const fromTarget: [number, number, number] = controls
      ? [controls.target.x, controls.target.y, controls.target.z]
      : [center.x, center.y, center.z];
    glideRef.current = createGlide(fromPos, [toPos.x, toPos.y, toPos.z], fromTarget, [center.x, center.y, center.z], 0.42);
    invalidate();
  }, [fitToken, camera, invalidate]);

  useEffect(() => {
    if (!focus) return;
    const f = fitFor(focus, camera, aspect, 1.9);
    const { radius } = fitRef.current;
    // Keep the current viewing direction so the move reads as a zoom, not a cut.
    const controls = controlsRef.current;
    const dir = controls ? camera.position.clone().sub(controls.target).normalize() : ISO.clone();
    const dist = Math.max(f.dist, radius * 0.35);
    const toPos = f.center.clone().add(dir.multiplyScalar(dist));
    const fromPos: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
    const fromTarget: [number, number, number] = controls
      ? [controls.target.x, controls.target.y, controls.target.z]
      : [f.center.x, f.center.y, f.center.z];
    glideRef.current = createGlide(fromPos, [toPos.x, toPos.y, toPos.z], fromTarget, [f.center.x, f.center.y, f.center.z], 0.48);
    invalidate();
  }, [focus, camera, aspect, invalidate]);

  useFrame((state, dt) => {
    if (document.visibilityState === 'hidden') return;
    const controls = controlsRef.current;
    if (!controls) return;
    const g = glideRef.current;
    if (g) {
      const next = stepGlide(g, dt, reduced);
      state.camera.position.set(...next.pos);
      controls.target.set(...next.target);
      if (next.done) glideRef.current = null;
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

/** Lettering textures, shared by identical labels and kept warm across views. */
const letteringTextures = createTextureCache(
  async (spec: LabelSpec) => {
    const t = new THREE.CanvasTexture(await drawLabelCanvas(spec));
    t.anisotropy = 8; // clamped to the GPU's maximum; keeps lettering sharp at grazing angles
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  },
  (t) => t.dispose(),
  { graceMs: 60_000 },
);

const FACE_ROTATION: Record<TextFace, [number, number, number]> = { up: [-Math.PI / 2, 0, 0], '+x': [0, Math.PI / 2, 0], '-x': [0, -Math.PI / 2, 0], '+z': [0, 0, 0] };

/** Printed lettering on a plane: drawn once its font has loaded (`textures.ts`). */
const PrintedText = memo(function PrintedText({ s, color }: { s: TextShape; color: string }) {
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
});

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

export const InspectorContent = memo(function InspectorContent({ model, colors, selectedPart, hoveredPart, onSelectPart, onHoverPart, heat, mute, offsets, xray = false, dock, studio = false, replica, ledState, fitToken, reduced }: InspectorProps) {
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
            <ShapeInstances key={g.key} shapes={g.shapes} mat={g.mat} color={colors[matToken(g.mat)]} colors={colors} partId={g.partId} tint={g.frosted ? undefined : tintFor(g.partId)} frosted={g.frosted} onPick={pick} onHover={setHover} />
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
});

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
      gl={STUDIO_GL_OPTIONS}
      onPointerMissed={(e) => e.button === 0 && onSelectPart(null)}
      onCreated={({ gl }) => {
        cleanupRef.current?.();
        const unbind = bindWebglContextLoss(gl, () => mounted.current, () => {
          disposeStudioEnv(gl);
          onError();
        });
        cleanupRef.current = () => {
          unbind();
          disposeStudioEnv(gl);
        };
      }}
      aria-hidden="true"
    >
      <InspectorContent {...props} />
    </Canvas>
  );
}
