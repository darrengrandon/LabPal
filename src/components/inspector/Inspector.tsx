'use client';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { modelBounds, partBounds, type AssemblyModel, type Bounds, type Mat, type Shape, type TextFace, type V3 } from '@/lib/hardware/shapes';
import { shifted } from '@/lib/hardware/views';
import { createTextureCache, drawLabelCanvas, labelKey, type LabelSpec } from '@/lib/hardware/textures';
import { matToken, type SceneColors } from '../rack/colors';
import type { LedState } from '@/lib/hardware/live';

const tmpObj = new THREE.Object3D();
const Y_UP = new THREE.Vector3(0, 1, 0);
const AXIS_ROT: Record<'x' | 'y' | 'z', THREE.Quaternion> = {
  y: new THREE.Quaternion(),
  x: new THREE.Quaternion().setFromUnitVectors(Y_UP, new THREE.Vector3(1, 0, 0)),
  z: new THREE.Quaternion().setFromUnitVectors(Y_UP, new THREE.Vector3(0, 0, 1)),
};

const MAT_FINISH: Partial<Record<Mat, { roughness: number; metalness: number }>> = {
  gold: { roughness: 0.45, metalness: 0.7 },
  metal: { roughness: 0.4, metalness: 0.75 },
  metalDark: { roughness: 0.5, metalness: 0.6 },
  pcb: { roughness: 0.7, metalness: 0.05 },
};

export type Tint = { color: string; amount: number };

/** One instanced mesh: all shapes of one part, one material, one primitive. */
function ShapeInstances({ shapes, color, mat, partId, tint, onPick, onHover }: { shapes: Shape[]; color: string; mat: Mat; partId: string | null; tint?: Tint; onPick: (id: string) => void; onHover: (id: string | null) => void }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const cyl = shapes[0]?.t === 'cyl';
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    shapes.forEach((s, i) => {
      tmpObj.position.set(...s.p);
      if (s.t === 'box') {
        tmpObj.quaternion.identity();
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
  const finish = MAT_FINISH[mat] ?? { roughness: 0.85, metalness: 0.1 };
  const pickable = partId !== null;
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, shapes.length]}
      raycast={pickable ? undefined : () => null}
      onClick={
        pickable
          ? (e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              if (e.delta > 6) return; // orbit drag, not a click
              onPick(partId);
            }
          : undefined
      }
      onPointerOver={
        pickable
          ? (e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              onHover(partId);
            }
          : undefined
      }
      onPointerOut={pickable ? () => onHover(null) : undefined}
    >
      {cyl ? <cylinderGeometry args={[1, 1, 1, 20]} /> : <boxGeometry args={[1, 1, 1]} />}
      <meshStandardMaterial color={finalColor} roughness={finish.roughness} metalness={finish.metalness} />
    </instancedMesh>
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

type Group = { key: string; partId: string | null; mat: Mat; shapes: Shape[] };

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

function groupShapes(model: AssemblyModel): Group[] {
  const map = new Map<string, Group>();
  for (const part of model.parts)
    for (const s of part.shapes) {
      if (s.t === 'text') continue;
      const key = `${part.id ?? '-'}|${s.m}|${s.t}`;
      const g = map.get(key) ?? { key, partId: part.id, mat: s.m, shapes: [] };
      g.shapes.push(s);
      map.set(key, g);
    }
  return [...map.values()];
}

/** Lettering textures, shared by identical labels and disposed when the last one unmounts. */
const letteringTextures = createTextureCache(
  async (spec: LabelSpec) => {
    const t = new THREE.CanvasTexture(await drawLabelCanvas(spec));
    t.anisotropy = 4;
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
  ledState?: (part: string, role: string, i: number) => LedState;
  fitToken: number;
  reduced: boolean;
  onError: () => void;
};

function InspectorContent({ model, colors, selectedPart, hoveredPart, onSelectPart, onHoverPart, heat, mute, offsets, ledState, fitToken, reduced }: InspectorProps) {
  const groups = useMemo(() => groupShapes(model), [model]);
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
  const tintFor = (id: string | null): Tint | undefined => {
    const h = id ? heat?.[id] : undefined;
    if (h) return { color: colors['scene-heat'], amount: h };
    return mute ? { color: colors['scene-bg'], amount: 0.6 } : undefined;
  };
  return (
    <>
      <color attach="background" args={[colors['scene-bg']]} />
      <hemisphereLight args={[0xffffff, colors['scene-floor'], 1.2]} />
      <directionalLight position={[bounds.max[0] * 2 + 40, bounds.max[1] * 4 + 120, bounds.max[2] * 2 + 80]} intensity={1.4} />
      <directionalLight position={[-bounds.max[0] * 3 - 60, 60, -bounds.max[2] * 2 - 40]} intensity={0.4} />
      {byPart.map(([id, p]) => (
        <PartGroup key={id || '-'} offset={(id && offsets?.[id]) || ZERO} reduced={reduced}>
          {p.groups.map((g) => (
            <ShapeInstances key={g.key} shapes={g.shapes} mat={g.mat} color={colors[matToken(g.mat)]} partId={g.partId} tint={tintFor(g.partId)} onPick={pick} onHover={setHover} />
          ))}
          {p.texts.map((s, i) => (
            <PrintedText key={i} s={s} color={colors[matToken(s.m)]} />
          ))}
        </PartGroup>
      ))}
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
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      flat
      camera={{ fov: 30, near: Math.max(0.1, radius / 200), far: radius * 60, position: [radius * 3, radius * 3, radius * 6] }}
      gl={{ antialias: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false }}
      onPointerMissed={(e) => e.button === 0 && onSelectPart(null)}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          // Unmount calls forceContextLoss, which on an already lost context only warns.
          gl.forceContextLoss = () => undefined;
          if (mounted.current) onError();
        });
      }}
      aria-hidden="true"
    >
      <InspectorContent {...props} />
    </Canvas>
  );
}
