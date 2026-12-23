'use client';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { HostView } from '@/lib/types';
import { CAMERA_DIRS, layoutScene, RACK_DIMS, U, type CameraView, type PlacedDevice, type PlacedRack, type SceneLayout } from '@/lib/layout';
import { detailFor, LED_SIZE, type Box, type Led } from './geometry';
import type { SceneColors } from './colors';

const tmpObj = new THREE.Object3D();
const tmpColor = new THREE.Color();

/** One InstancedMesh for many boxes of the same material. */
function BoxInstances({ boxes, color, roughness = 0.9, metalness = 0.1, basic }: { boxes: Box[]; color: string; roughness?: number; metalness?: number; basic?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    boxes.forEach((b, i) => {
      tmpObj.position.set(...b.p);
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
    <instancedMesh ref={ref} args={[undefined, undefined, boxes.length]} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      {basic ? <meshBasicMaterial color={color} /> : <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} />}
    </instancedMesh>
  );
}

type LedInstance = { p: [number, number, number]; color: string };

/** All LEDs in the scene in a single instanced draw call (unlit so they read as emitters). */
function LedInstances({ leds }: { leds: LedInstance[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const cap = Math.max(16, Math.ceil(leds.length / 64) * 64);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    leds.forEach((l, i) => {
      tmpObj.position.set(...l.p);
      tmpObj.scale.set(LED_SIZE, LED_SIZE, 0.02);
      tmpObj.updateMatrix();
      m.setMatrixAt(i, tmpObj.matrix);
      m.setColorAt(i, tmpColor.set(l.color));
    });
    m.count = leds.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
  }, [leds, invalidate]);
  return (
    <instancedMesh key={cap} ref={ref} args={[undefined, undefined, cap]} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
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
  const light = d.archetype === 'sbc' || d.archetype === 'minipc';
  const base = light ? colors['scene-chassis-light'] : colors['scene-chassis'];
  const chassis = useMemo(() => {
    // Subtle thermal tint: up to 30% toward the heat color at full load/temperature.
    const c = new THREE.Color(base);
    if (host.heat> 0) c.lerp(new THREE.Color(colors['scene-heat']), host.heat * 0.3);
    return `#${c.getHexString()}`;
  }, [base, colors, host.heat]);

  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta> 6) return; // was an orbit drag
    onSelect(host.id);
  };

  return (
    <group position={d.pos}>
      <mesh
        onClick={click}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(host.id);
        }}
        onPointerOut={() => onHover(null)}
     >
        <boxGeometry args={d.size} />
        <meshStandardMaterial color={chassis} roughness={0.85} metalness={0.15} />
      </mesh>
      {detail.bezel ? (
        <mesh position={detail.bezel.p} raycast={() => null}>
          <boxGeometry args={detail.bezel.s} />
          <meshStandardMaterial color={colors['scene-bezel']} roughness={0.95} metalness={0.05} />
        </mesh>
      ) : null}
      <BoxInstances boxes={detail.ears} color={colors['scene-rail']} metalness={0.3} roughness={0.6} />
      <BoxInstances boxes={detail.sleds} color={light ? colors['scene-bezel'] : colors['scene-chassis']} roughness={0.8} />
      <BoxInstances boxes={detail.vents} color={colors['scene-slot']} basic />
      <BoxInstances boxes={detail.slots} color={colors['scene-slot']} basic />
      {selected || hovered ? <Outline size={d.size} color={colors['scene-select']} opacity={selected ? 1 : 0.45} /> : null}
    </group>
  );
}

function RackFrame({ r, colors }: { r: PlacedRack; colors: SceneColors }) {
  const dims = RACK_DIMS[r.width];
  const [W, H, D] = r.size;
  const post = 0.16;
  const posts: Box[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) posts.push({ p: [sx * (W / 2 - post / 2), H / 2, sz * (D / 2 - post / 2)], s: [post, H, post] });
  const frame: Box[] = [
    { p: [0, H - 0.15, 0], s: [W, 0.3, D] },
    { p: [0, 0.175, 0], s: [W, 0.35, D] },
  ];
  // Front mounting rails with U holes
  const railX = dims.inner / 2 + 0.12;
  const rails: Box[] = [-1, 1].map((sx) => ({ p: [sx * railX, H / 2, D / 2 - 0.25], s: [0.14, H - 0.6, 0.06] }));
  const holes: Box[] = [];
  for (let u = 0; u < r.units; u++)
    for (const sx of [-1, 1]) for (const k of [0.25, 0.75]) holes.push({ p: [sx * railX, 0.35 + u * U + k * U, D / 2 - 0.215], s: [0.04, 0.04, 0.01] });
  return (
    <group position={r.pos}>
      <BoxInstances boxes={posts} color={colors['scene-rail']} metalness={0.35} roughness={0.55} />
      <BoxInstances boxes={frame} color={colors['scene-bezel']} roughness={0.9} />
      <BoxInstances boxes={rails} color={colors['scene-rail']} metalness={0.4} roughness={0.5} />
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
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  // Fit-all framing
  const fit = useMemo(() => {
    const min = new THREE.Vector3(...layout.min);
    const max = new THREE.Vector3(...layout.max);
    const center = min.clone().add(max).multiplyScalar(0.5);
    const radius = Math.max(2, max.clone().sub(min).length() / 2);
    const aspect = size.width / Math.max(1, size.height);
    const vfov = (camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    // Portrait stages need extra room: the camera looks in from the side, so the near rack corner
    // projects wider than the bounding sphere suggests.
    const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) * (aspect < 1 ? 1.12 : 0.95);
    const dir = new THREE.Vector3(...CAMERA_DIRS[view.preset]).normalize();
    return { target: center, pos: center.clone().add(dir.multiplyScalar(dist)) };
  }, [layout.min, layout.max, size.width, size.height, camera.fov, view.preset]);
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
    controls.minDistance = 2;
    controls.maxDistance = 120;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    const prev = controlsRef.current;
    if (prev) controls.target.copy(prev.target);
    else {
      camera.position.copy(fitRef.current.pos);
      controls.target.copy(fitRef.current.target);
    }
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

  const firstFit = useRef(true);
  useEffect(() => {
    if (firstFit.current) {
      firstFit.current = false;
      return;
    }
    goal.current = { pos: fitRef.current.pos.clone(), target: fitRef.current.target.clone() };
    invalidate();
  }, [view.token, view.preset, invalidate]);

  useEffect(() => {
    if (!focus) return;
    const target = new THREE.Vector3(...focus.pos);
    const extent = Math.max(focus.size[0], focus.size[1] * 1.6, 1.2);
    const dist = extent * 2.4 + 2.2;
    const dir = new THREE.Vector3(0.32, 0.34, 1).normalize();
    goal.current = { pos: target.clone().add(dir.multiplyScalar(dist)), target };
    invalidate();
  }, [focus, invalidate]);

  useFrame((state, dt) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const g = goal.current;
    const cam = state.camera;
    if (g) {
      if (reduced) {
        cam.position.copy(g.pos);
        controls.target.copy(g.target);
        goal.current = null;
      } else {
        const k = 1 - Math.exp(-dt * 7);
        cam.position.lerp(g.pos, k);
        controls.target.lerp(g.target, k);
        if (cam.position.distanceTo(g.pos) < 0.01 && controls.target.distanceTo(g.target) < 0.01) goal.current = null;
      }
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
    const t = setInterval(() => document.visibilityState === 'visible' && setOn((v) => !v), 700);
    return () => clearInterval(t);
  }, [enabled]);
  return enabled ? on : true;
}

function SceneContent({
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
  const busy = hosts.some((h) => h.telemetry && h.status !== 'down' && h.telemetry.rx + h.telemetry.tx> 1024);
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
      const traffic = !!t && t.rx + t.tx> 1024;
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

  const focus = layout.devices.find((d) => d.id === selectedId) ?? null;
  const span = Math.max(layout.max[0] - layout.min[0], layout.max[2] - layout.min[2]) + 30;
  const center: [number, number, number] = [(layout.min[0] + layout.max[0]) / 2, 0, (layout.min[2] + layout.max[2]) / 2];

  return (
    <>
      <color attach="background" args={[colors['scene-bg']]} />
      <hemisphereLight args={[0xffffff, colors['scene-floor'], 1.25]} />
      <directionalLight position={[8, 14, 10]} intensity={1.35} />
      <directionalLight position={[-10, 6, -4]} intensity={0.35} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -0.001, center[2]]} raycast={() => null}>
        <planeGeometry args={[span, span]} />
        <meshStandardMaterial color={colors['scene-floor']} roughness={1} metalness={0} />
      </mesh>
      <gridHelper args={[span, Math.round(span / 2), colors['scene-grid'], colors['scene-grid']]} position={[center[0], 0.002, center[2]]} raycast={() => null} />
      {layout.racks.map((r) => (
        <RackFrame key={r.id} r={r} colors={colors} />
      ))}
      {layout.devices.map((d) => {
        const h = byId.get(d.id);
        return h ? (
          <Device key={d.id} d={d} host={h} colors={colors} selected={selectedId === d.id} hovered={hovered === d.id} onSelect={onSelect} onHover={setHovered} ports={hosts.length} />
        ) : null;
      })}
      <LedInstances leds={leds} />
      <CameraRig layout={layout} focus={focus} reduced={reduced} view={view} />
    </>
  );
}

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
      camera={{ fov: 32, near: 0.1, far: 400, position: [10, 10, 30] }}
      gl={{ antialias: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          // Unmount calls forceContextLoss, which on an already lost context only warns.
          gl.forceContextLoss = () => undefined;
          // Unmounting (e.g. switching to 2D) disposes the context on purpose: not a failure.
          if (mounted.current) onError();
        });
      }}
      aria-hidden="true"
   >
      <SceneContent hosts={hosts} layout={layout} colors={colors} selectedId={selectedId} onSelect={onSelect} reduced={reduced} view={view} />
    </Canvas>
  );
}
