'use client';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { HostView } from '@/lib/types';
import type { Bounds } from '@/lib/hardware/shapes';
import { createGlide, stepGlide, type CameraGlide } from '@/lib/camera-glide';
import { createTextureCache, drawLabelCanvas, labelKey, type LabelSpec } from '@/lib/hardware/textures';
import { CAMERA_DIRS, layoutScene, RACK_DIMS, U, type CameraView, type PlacedDevice, type PlacedRack, type SceneLayout } from '@/lib/layout';
import { detailFor, frontBadgeText, LED_SIZE, type Box, type Foot, type Led, type PowerBtn } from './geometry';
import { grainMaps } from '../inspector/finish';
import { bevelGeometry, ContactShadowPlanes, disposeStudioEnv, STUDIO_GL_OPTIONS, StudioLights, UNIT_BOX_GEO, UNIT_CYL_16_GEO } from './studio';
import type { SceneColors } from './colors';
import { bindWebglContextLoss } from './webgl';

const tmpObj = new THREE.Object3D();
const tmpColor = new THREE.Color();

/** Ref-counted canvas textures for dynamic front-panel model silkscreen badges (kept warm across views). */
const badgeTextures = createTextureCache(
  async (spec: LabelSpec) => {
    const t = new THREE.CanvasTexture(await drawLabelCanvas(spec));
    t.anisotropy = 4;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  },
  (t) => t.dispose(),
  { graceMs: 60_000 },
);

/** One InstancedMesh for many boxes of the same material. */
function BoxInstances({
  boxes,
  color,
  roughness = 0.9,
  metalness = 0.1,
  basic,
  castShadow = false,
  receiveShadow = false,
  envMapIntensity = 0.65,
}: {
  boxes: Box[];
  color: string;
  roughness?: number;
  metalness?: number;
  basic?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  envMapIntensity?: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    boxes.forEach((b, i) => {
      tmpObj.position.set(...b.p);
      tmpObj.rotation.set(0, 0, 0);
      tmpObj.scale.set(...b.s);
      tmpObj.updateMatrix();
      m.setMatrixAt(i, tmpObj.matrix);
    });
    m.count = boxes.length;
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
  }, [boxes, invalidate]);
  if (!boxes.length) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[UNIT_BOX_GEO, undefined, boxes.length]}
      dispose={null}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      raycast={() => null}
    >
      {basic ? (
        <meshBasicMaterial color={color} />
      ) : (
        <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} envMapIntensity={envMapIntensity} />
      )}
    </instancedMesh>
  );
}

/** Rubber feet cylinders for grounded desk hardware. */
function RubberFeet({ feet, color }: { feet: Foot[]; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    feet.forEach((f, i) => {
      tmpObj.position.set(...f.p);
      tmpObj.rotation.set(0, 0, 0);
      tmpObj.scale.set(f.r, f.h, f.r);
      tmpObj.updateMatrix();
      m.setMatrixAt(i, tmpObj.matrix);
    });
    m.count = feet.length;
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
  }, [feet, invalidate]);
  if (!feet.length) return null;
  return (
    <instancedMesh ref={ref} args={[UNIT_CYL_16_GEO, undefined, feet.length]} dispose={null} castShadow receiveShadow raycast={() => null}>
      <meshStandardMaterial color={color} roughness={0.96} metalness={0} envMapIntensity={0.15} />
    </instancedMesh>
  );
}

/** Machined metallic power button ring with recessed matte dark tactile core. */
function PowerButton({ btn, ringColor, coreColor }: { btn: PowerBtn; ringColor: string; coreColor: string }) {
  const rot: [number, number, number] = btn.face === '+z' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
  return (
    <group position={btn.p} rotation={rot} raycast={() => null}>
      <mesh>
        <cylinderGeometry args={[btn.ringR, btn.ringR, 0.012, 20]} />
        <meshStandardMaterial color={ringColor} metalness={0.92} roughness={0.28} envMapIntensity={0.95} />
      </mesh>
      <mesh position={[0, 0.004, 0]}>
        <cylinderGeometry args={[btn.r, btn.r, 0.012, 20]} />
        <meshStandardMaterial color={coreColor} metalness={0.15} roughness={0.82} envMapIntensity={0.25} />
      </mesh>
    </group>
  );
}

/** Dynamic front/top silkscreen model badge derived from the host's detected model or name. */
function FrontBadge({
  text,
  position,
  w,
  d,
  color,
  rotation = [0, 0, 0],
}: {
  text: string;
  position: [number, number, number];
  w: number;
  d: number;
  color: string;
  rotation?: [number, number, number];
}) {
  const spec = useMemo<LabelSpec>(
    () => ({ role: 'mono', label: text, w: w * 100, d: d * 100, size: Math.min(d * 78, 4.2), color }),
    [text, w, d, color],
  );
  const key = labelKey(spec);
  const [ready, setReady] = useState<{ key: string; texture: THREE.Texture } | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let live = true;
    badgeTextures.acquire(spec).then(
      (texture) => {
        if (!live) return;
        setReady({ key, texture });
        invalidate();
      },
      () => undefined,
    );
    return () => {
      live = false;
      badgeTextures.release(spec);
    };
  }, [spec, key, invalidate]);
  if (!ready || ready.key !== key) return null;
  return (
    <mesh position={position} rotation={rotation} raycast={() => null}>
      <planeGeometry args={[w, d]} />
      <meshStandardMaterial map={ready.texture} transparent alphaTest={0.2} roughness={0.85} metalness={0} depthWrite={false} />
    </mesh>
  );
}

type LedInstance = { p: [number, number, number]; color: string };

/**
 * Status LEDs as recessed dark lens collars plus small crisp emitter cores (single draw call each).
 * Unbloomed and subtly toned so LEDs read cleanly in both dark and light themes without neon glow.
 */
function LedInstances({ leds, collarColor }: { leds: LedInstance[]; collarColor: string }) {
  const lensRef = useRef<THREE.InstancedMesh>(null);
  const collarRef = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const cap = Math.max(16, Math.ceil(leds.length / 64) * 64);
  useLayoutEffect(() => {
    const lens = lensRef.current;
    const collar = collarRef.current;
    if (!lens || !collar) return;
    leds.forEach((l, i) => {
      tmpObj.rotation.set(0, 0, 0);
      tmpObj.position.set(l.p[0], l.p[1], l.p[2] - 0.004);
      tmpObj.scale.set(LED_SIZE * 1.42, LED_SIZE * 1.42, 0.016);
      tmpObj.updateMatrix();
      collar.setMatrixAt(i, tmpObj.matrix);

      tmpObj.position.set(l.p[0], l.p[1], l.p[2] + 0.002);
      tmpObj.scale.set(LED_SIZE * 0.92, LED_SIZE * 0.92, 0.016);
      tmpObj.updateMatrix();
      lens.setMatrixAt(i, tmpObj.matrix);
      lens.setColorAt(i, tmpColor.set(l.color));
    });
    lens.count = leds.length;
    collar.count = leds.length;
    lens.instanceMatrix.needsUpdate = true;
    collar.instanceMatrix.needsUpdate = true;
    if (lens.instanceColor) lens.instanceColor.needsUpdate = true;
    lens.computeBoundingSphere();
    collar.computeBoundingSphere();
    invalidate();
  }, [leds, invalidate]);
  return (
    <group raycast={() => null}>
      <instancedMesh key={`c-${cap}`} ref={collarRef} args={[UNIT_BOX_GEO, undefined, cap]} dispose={null} raycast={() => null}>
        <meshStandardMaterial color={collarColor} roughness={0.85} metalness={0.2} />
      </instancedMesh>
      <instancedMesh key={`l-${cap}`} ref={lensRef} args={[UNIT_BOX_GEO, undefined, cap]} dispose={null} raycast={() => null}>
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

function Outline({ size, color, opacity = 1 }: { size: [number, number, number]; color: string; opacity?: number }) {
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0] + 0.08, size[1] + 0.08, size[2] + 0.08)), [size]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <lineSegments geometry={geo} raycast={() => null}>
      <lineBasicMaterial color={color} transparent opacity={opacity} />
    </lineSegments>
  );
}

/** Creates a procedural rack-scale PBR chassis material using finish.ts maps on standard UVs. */
function useChassisMaterial(color: string, grain: 'brushed' | 'bead' | 'grain', roughness: number, metalness: number, bump: number) {
  const mat = useMemo(() => {
    const { bump: bumpMap, rough: roughMap } = grainMaps(grain);
    return new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      envMapIntensity: metalness > 0.5 ? 0.8 : 0.45,
      bumpMap,
      bumpScale: bump,
      roughnessMap: roughMap,
    });
  }, [color, grain, roughness, metalness, bump]);
  useEffect(() => () => mat.dispose(), [mat]);
  return mat;
}

function Device({
  d,
  host,
  colors,
  selected,
  hovered,
  onSelect,
  onHover,
  ports,
}: {
  d: PlacedDevice;
  host: HostView;
  colors: SceneColors;
  selected: boolean;
  hovered: boolean;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  ports: number;
}) {
  const detail = useMemo(() => detailFor(d.archetype, d.size, d.rackWidth === '10', ports), [d.archetype, d.size, d.rackWidth, ports]);
  const metallic = d.archetype === 'sbc' || d.archetype === 'minipc' || d.archetype === 'switch';
  const light = d.archetype === 'sbc' || d.archetype === 'minipc';
  const base = light ? colors['scene-chassis-light'] : colors['scene-chassis'];
  const chassis = useMemo(() => {
    // Subtle thermal tint: up to 30% toward the heat color at full load/temperature.
    const c = new THREE.Color(base);
    if (host.heat > 0) c.lerp(new THREE.Color(colors['scene-heat']), host.heat * 0.3);
    return `#${c.getHexString()}`;
  }, [base, colors, host.heat]);

  // Raise body slightly when rubber feet are present so total footprint height stays unchanged.
  const footH = detail.feet[0]?.h ?? 0;
  const bodyH = Math.max(0.08, d.size[1] - footH);
  const bodyGeo = useMemo(
    () => bevelGeometry(d.size[0], bodyH, d.size[2], detail.bevelRadius, 3),
    [d.size, bodyH, detail.bevelRadius],
  );
  const bezelGeo = useMemo(
    () => (detail.bezel ? bevelGeometry(detail.bezel.s[0], detail.bezel.s[1], detail.bezel.s[2], Math.min(detail.bevelRadius * 0.55, 0.022), 2) : null),
    [detail.bezel, detail.bevelRadius],
  );

  const bodyMat = useChassisMaterial(
    chassis,
    metallic ? 'brushed' : 'bead',
    metallic ? 0.38 : 0.62,
    metallic ? 0.62 : 0.32,
    metallic ? 0.004 : 0.006,
  );
  const bezelMat = useChassisMaterial(colors['scene-bezel'], 'grain', 0.78, 0.14, 0.004);

  const badge = useMemo(() => frontBadgeText(host.model, host.name), [host.model, host.name]);
  const badgePlacement = useMemo(() => {
    const [W, H, D] = d.size;
    if (d.archetype === 'sbc') {
      return {
        pos: [0, H / 2 + 0.004, D * 0.24] as [number, number, number],
        w: Math.min(0.68, W * 0.72),
        d: 0.1,
        rot: [-Math.PI / 2, 0, 0] as [number, number, number],
      };
    }
    if (d.archetype === 'nas') {
      return {
        pos: [-W * 0.04, H * 0.42, D / 2 + 0.032] as [number, number, number],
        w: Math.min(0.95, W * 0.6),
        d: 0.12,
        rot: [0, 0, 0] as [number, number, number],
      };
    }
    if (d.archetype === 'tower') {
      return {
        pos: [W * 0.08, H * 0.43, D / 2 + 0.04] as [number, number, number],
        w: Math.min(1.05, W * 0.56),
        d: 0.14,
        rot: [0, 0, 0] as [number, number, number],
      };
    }
    if (d.archetype === 'rack1u' || d.archetype === 'rack2u' || d.archetype === 'rack4u') {
      return {
        pos: [W * 0.3, H * 0.32, D / 2 + 0.05] as [number, number, number],
        w: Math.min(0.9, W * 0.24),
        d: Math.min(0.11, H * 0.28),
        rot: [0, 0, 0] as [number, number, number],
      };
    }
    if (d.archetype === 'switch') {
      return {
        pos: [-W * 0.36, H * 0.25, D / 2 + 0.05] as [number, number, number],
        w: Math.min(0.85, W * 0.2),
        d: Math.min(0.1, H * 0.28),
        rot: [0, 0, 0] as [number, number, number],
      };
    }
    // minipc / generic fallback
    return {
      pos: [W * 0.22, -H * 0.26, D / 2 + 0.03] as [number, number, number],
      w: Math.min(0.66, W * 0.38),
      d: Math.min(0.085, H * 0.26),
      rot: [0, 0, 0] as [number, number, number],
    };
  }, [d.archetype, d.size]);

  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return; // was an orbit drag
    onSelect(host.id);
  };

  return (
    <group position={d.pos}>
      <mesh
        geometry={bodyGeo}
        material={bodyMat}
        dispose={null}
        position={[0, footH / 2, 0]}
        castShadow
        receiveShadow
        onClick={click}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(host.id);
        }}
        onPointerOut={() => onHover(null)}
      />
      {detail.bezel && bezelGeo ? (
        <mesh geometry={bezelGeo} material={bezelMat} dispose={null} position={detail.bezel.p} receiveShadow raycast={() => null} />
      ) : null}
      <RubberFeet feet={detail.feet} color={colors['scene-slot']} />
      <BoxInstances boxes={detail.ears} color={colors['scene-hw-steel']} metalness={0.86} roughness={0.34} receiveShadow envMapIntensity={0.85} />
      <BoxInstances boxes={detail.seams} color={colors['scene-slot']} roughness={0.95} metalness={0.05} envMapIntensity={0.1} />
      <BoxInstances boxes={detail.sleds} color={light ? colors['scene-bezel'] : colors['scene-chassis']} roughness={0.72} metalness={0.22} receiveShadow />
      <BoxInstances boxes={detail.latches} color={colors['scene-hw-steel']} metalness={0.88} roughness={0.32} envMapIntensity={0.9} />
      <BoxInstances boxes={detail.collars} color={colors['scene-hw-steel']} metalness={0.9} roughness={0.28} envMapIntensity={0.95} />
      <BoxInstances boxes={detail.accents} color={colors['scene-hw-usb3']} roughness={0.5} metalness={0.05} envMapIntensity={0.3} />
      <BoxInstances boxes={detail.ventBacks} color={colors['scene-slot']} roughness={0.98} metalness={0} envMapIntensity={0.05} />
      <BoxInstances boxes={detail.vents} color={colors['scene-hw-anodized']} roughness={0.58} metalness={0.45} envMapIntensity={0.45} />
      <BoxInstances boxes={detail.slots} color={colors['scene-slot']} basic />
      {detail.powerBtn ? <PowerButton btn={detail.powerBtn} ringColor={colors['scene-hw-steel']} coreColor={colors['scene-slot']} /> : null}
      <FrontBadge text={badge} position={badgePlacement.pos} w={badgePlacement.w} d={badgePlacement.d} color={colors['scene-hw-silk']} rotation={badgePlacement.rot} />
      {selected || hovered ? <Outline size={d.size} color={colors['scene-select']} opacity={selected ? 1 : 0.45} /> : null}
    </group>
  );
}

function RackFrame({ r, colors }: { r: PlacedRack; colors: SceneColors }) {
  const dims = RACK_DIMS[r.width];
  const [W, H, D] = r.size;
  const post = 0.16;
  const posts: Box[] = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      posts.push({ p: [sx * (W / 2 - post / 2), H / 2, sz * (D / 2 - post / 2)], s: [post, H, post] });
  const frame: Box[] = [
    { p: [0, H - 0.15, 0], s: [W, 0.3, D] },
    { p: [0, 0.175, 0], s: [W, 0.35, D] },
  ];
  const railX = dims.inner / 2 + 0.12;
  const rails: Box[] = [-1, 1].map((sx) => ({ p: [sx * railX, H / 2, D / 2 - 0.25], s: [0.14, H - 0.6, 0.06] }));
  const holes: Box[] = [];
  for (let u = 0; u < r.units; u++)
    for (const sx of [-1, 1])
      for (const k of [0.25, 0.75])
        holes.push({ p: [sx * railX, 0.35 + u * U + k * U, D / 2 - 0.215], s: [0.04, 0.04, 0.01] });
  return (
    <group position={r.pos}>
      <BoxInstances boxes={posts} color={colors['scene-rail']} metalness={0.58} roughness={0.44} castShadow receiveShadow envMapIntensity={0.7} />
      <BoxInstances boxes={frame} color={colors['scene-bezel']} roughness={0.82} metalness={0.2} castShadow receiveShadow />
      <BoxInstances boxes={rails} color={colors['scene-hw-steel']} metalness={0.72} roughness={0.36} castShadow receiveShadow envMapIntensity={0.8} />
      <BoxInstances boxes={holes} color={colors['scene-slot']} basic />
    </group>
  );
}

function CameraRig({ layout, focus, reduced, view }: { layout: SceneLayout; focus: PlacedDevice | null; reduced: boolean; view: CameraView }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const size = useThree((s) => s.size);
  const controlsRef = useRef<OrbitControls | null>(null);
  const glideRef = useRef<CameraGlide | null>(null);

  // Tightened fit-all framing so 1–3 devices fill the canvas confidently without feeling lost.
  const fit = useMemo(() => {
    const min = new THREE.Vector3(...layout.min);
    const max = new THREE.Vector3(...layout.max);
    const center = min.clone().add(max).multiplyScalar(0.5);
    const radius = Math.max(0.65, max.clone().sub(min).length() / 2);
    const aspect = size.width / Math.max(1, size.height);
    const vfov = (camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const compact = layout.devices.length <= 3;
    const margin = aspect < 1 ? (compact ? 0.98 : 1.08) : compact ? 0.8 : 0.9;
    const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) * margin;
    const dir = new THREE.Vector3(...CAMERA_DIRS[view.preset]).normalize();
    return { target: center, pos: center.clone().add(dir.multiplyScalar(dist)), radius };
  }, [layout.min, layout.max, layout.devices.length, size.width, size.height, camera.fov, view.preset]);
  const fitRef = useRef(fit);
  useEffect(() => {
    fitRef.current = fit;
  }, [fit]);

  // Controls live outside React state: created and configured here, disposed on cleanup.
  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enableDamping = !reduced;
    controls.dampingFactor = 0.12;
    controls.rotateSpeed = 0.6;
    controls.zoomSpeed = 0.8;
    controls.minDistance = Math.max(0.8, fitRef.current.radius * 0.25);
    controls.maxDistance = 120;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    camera.position.copy(fitRef.current.pos);
    controls.target.copy(fitRef.current.target);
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

  const firstFit = useRef(true);
  useEffect(() => {
    if (firstFit.current) {
      firstFit.current = false;
      return;
    }
    const controls = controlsRef.current;
    const fromPos: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
    const fromTarget: [number, number, number] = controls
      ? [controls.target.x, controls.target.y, controls.target.z]
      : [fitRef.current.target.x, fitRef.current.target.y, fitRef.current.target.z];
    glideRef.current = createGlide(
      fromPos,
      [fitRef.current.pos.x, fitRef.current.pos.y, fitRef.current.pos.z],
      fromTarget,
      [fitRef.current.target.x, fitRef.current.target.y, fitRef.current.target.z],
      0.42,
    );
    invalidate();
  }, [view.token, view.preset, camera, invalidate]);

  useEffect(() => {
    if (!focus) return;
    const controls = controlsRef.current;
    const target = new THREE.Vector3(...focus.pos);
    const extent = Math.max(focus.size[0], focus.size[1] * 1.6, 1.2);
    const dist = extent * 2.2 + 1.8;
    const dir = new THREE.Vector3(0.32, 0.34, 1).normalize();
    const toPos = target.clone().add(dir.multiplyScalar(dist));
    const fromPos: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
    const fromTarget: [number, number, number] = controls
      ? [controls.target.x, controls.target.y, controls.target.z]
      : [fitRef.current.target.x, fitRef.current.target.y, fitRef.current.target.z];
    glideRef.current = createGlide(fromPos, [toPos.x, toPos.y, toPos.z], fromTarget, [target.x, target.y, target.z], 0.42);
    invalidate();
  }, [focus, camera, invalidate]);

  useFrame((state, dt) => {
    if (document.visibilityState === 'hidden') return;
    const controls = controlsRef.current;
    if (!controls) return;
    const g = glideRef.current;
    const cam = state.camera;
    if (g) {
      const next = stepGlide(g, dt, reduced);
      cam.position.set(...next.pos);
      controls.target.set(...next.target);
      if (next.done) glideRef.current = null;
      state.invalidate();
    }
    controls.update();
  });
  return null;
}

function statusColor(c: SceneColors, s: string) {
  return s === 'up' ? c.up : s === 'degraded' ? c.degraded : s === 'down' ? c.down : c['scene-led-off'];
}

function useBlink(enabled: boolean) {
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    let t: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (t !== null || document.visibilityState !== 'visible') return;
      t = setInterval(() => setOn((v) => !v), 700);
    };
    const stop = () => {
      if (t !== null) {
        clearInterval(t);
        t = null;
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') start();
      else stop();
    };
    start();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled]);
  return enabled ? on : true;
}

export const SceneContent = memo(function SceneContent({
  hosts,
  layout,
  colors,
  selectedId,
  onSelect,
  reduced,
  view,
}: {
  hosts: HostView[];
  layout: SceneLayout;
  colors: SceneColors;
  selectedId: string | null;
  onSelect: (id: string) => void;
  reduced: boolean;
  view: CameraView;
}) {
  const [hovered, setHoveredState] = useState<string | null>(null);
  const setHovered = useCallback((id: string | null) => {
    setHoveredState(id);
    document.body.style.cursor = id ? 'pointer' : '';
  }, []);
  useEffect(() => () => {
    document.body.style.cursor = '';
  }, []);
  const byId = useMemo(() => new Map(hosts.map((h) => [h.id, h])), [hosts]);
  const busy = hosts.some((h) => h.telemetry && h.status !== 'down' && h.telemetry.rx + h.telemetry.tx > 1024);
  const blink = useBlink(busy && !reduced);

  const leds = useMemo(() => {
    const out: LedInstance[] = [];
    const linked = hosts.filter((h) => h.status !== 'down').length;
    for (const d of layout.devices) {
      const h = byId.get(d.id);
      if (!h) continue;
      const det = detailFor(d.archetype, d.size, d.rackWidth === '10', linked);
      const t = h.telemetry;
      const down = h.status === 'down';
      const traffic = !!t && t.rx + t.tx > 1024;
      for (const l of det.leds as Led[]) {
        let color = colors['scene-led-off'];
        if (l.role === 'power') color = down ? colors.down : colors.up;
        else if (l.role === 'status') color = statusColor(colors, h.status);
        else if (!down && t?.linkUp) {
          if (l.role === 'link') color = traffic && !blink ? colors['scene-led-off'] : colors.up;
          else if (l.role === 'port') color = colors.up;
          else if (l.role === 'drive') color = h.status === 'degraded' ? colors.degraded : colors.up;
        }
        out.push({ p: [d.pos[0] + l.p[0], d.pos[1] + l.p[1], d.pos[2] + l.p[2]], color });
      }
    }
    return out;
  }, [layout.devices, byId, colors, blink, hosts]);

  const sceneBounds = useMemo<Bounds>(() => ({ min: layout.min, max: layout.max }), [layout.min, layout.max]);
  const footprints = useMemo<Bounds[]>(() => {
    const list: Bounds[] = [];
    for (const r of layout.racks) {
      list.push({
        min: [r.pos[0] - r.size[0] / 2, 0, r.pos[2] - r.size[2] / 2],
        max: [r.pos[0] + r.size[0] / 2, 0, r.pos[2] + r.size[2] / 2],
      });
    }
    for (const d of layout.devices) {
      if (d.rackWidth !== null) continue;
      list.push({
        min: [d.pos[0] - d.size[0] / 2, 0, d.pos[2] - d.size[2] / 2],
        max: [d.pos[0] + d.size[0] / 2, 0, d.pos[2] + d.size[2] / 2],
      });
    }
    return list;
  }, [layout.racks, layout.devices]);

  const focus = layout.devices.find((d) => d.id === selectedId) ?? null;
  const span = Math.max(layout.max[0] - layout.min[0], layout.max[2] - layout.min[2]) + 30;
  const center: [number, number, number] = [(layout.min[0] + layout.max[0]) / 2, 0, (layout.min[2] + layout.max[2]) / 2];

  return (
    <>
      <color attach="background" args={[colors['scene-bg']]} />
      <StudioLights
        bounds={sceneBounds}
        colors={colors}
        studio={false}
        envIntensity={0.55}
        shadowIntensity={0.48}
        keyIntensity={1.25}
        rimIntensity={0.78}
        fillIntensity={0.34}
        hemiIntensity={0.52}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -0.002, center[2]]} receiveShadow raycast={() => null}>
        <planeGeometry args={[span, span]} />
        <meshStandardMaterial color={colors['scene-floor']} roughness={1} metalness={0} envMapIntensity={0.18} />
      </mesh>
      <ContactShadowPlanes footprints={footprints} floorY={0.001} color={colors['scene-shadow']} opacity={0.38} marginRatio={0.2} />
      <gridHelper args={[span, Math.round(span / 2), colors['scene-grid'], colors['scene-grid']]} position={[center[0], 0.003, center[2]]} raycast={() => null} />
      {layout.racks.map((r) => (
        <RackFrame key={r.id} r={r} colors={colors} />
      ))}
      {layout.devices.map((d) => {
        const h = byId.get(d.id);
        return h ? (
          <Device key={d.id} d={d} host={h} colors={colors} selected={selectedId === d.id} hovered={hovered === d.id} onSelect={onSelect} onHover={setHovered} ports={hosts.length} />
        ) : null;
      })}
      <LedInstances leds={leds} collarColor={colors['scene-slot']} />
      <CameraRig layout={layout} focus={focus} reduced={reduced} view={view} />
    </>
  );
});

export default function Scene({
  hosts,
  racks,
  colors,
  selectedId,
  onSelect,
  reduced,
  view,
  onError,
}: {
  hosts: HostView[];
  racks: import('@/lib/types').RackView[];
  colors: SceneColors;
  selectedId: string | null;
  onSelect: (id: string) => void;
  reduced: boolean;
  view: CameraView;
  onError: () => void;
}) {
  const layout = useMemo(() => layoutScene(hosts, racks), [hosts, racks]);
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
      shadows="percentage"
      camera={{ fov: 32, near: 0.1, far: 400, position: [10, 10, 30] }}
      gl={STUDIO_GL_OPTIONS}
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
      <SceneContent hosts={hosts} layout={layout} colors={colors} selectedId={selectedId} onSelect={onSelect} reduced={reduced} view={view} />
    </Canvas>
  );
}
