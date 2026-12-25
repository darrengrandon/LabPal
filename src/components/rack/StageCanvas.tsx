'use client';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { HostView, RackView } from '@/lib/types';
import { layoutScene, type CameraView } from '@/lib/layout';
import { modelBounds } from '@/lib/hardware/shapes';
import { InspectorContent, type InspectorProps } from '../inspector/Inspector';
import type { SceneColors } from './colors';
import { SceneContent } from './Scene';
import { disposeStudioEnv, STUDIO_GL_OPTIONS } from './studio';
import { bindWebglContextLoss } from './webgl';

export type StageCanvasProps = {
  hosts: HostView[];
  racks: RackView[];
  colors: SceneColors;
  selectedId: string | null;
  onSelect: (id: string) => void;
  reduced: boolean;
  view: CameraView;
  onError: () => void;
  inspector: (InspectorProps & { key: string }) | null;
};

/** Keeps the single shared PerspectiveCamera's projection matched to Rack vs Inspector scale. */
function CameraProjectionSync({ fov, near, far }: { fov: number; near: number; far: number }) {
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const cam = get().camera as THREE.PerspectiveCamera;
    if (cam.fov === fov && cam.near === near && cam.far === far) return;
    cam.fov = fov;
    cam.near = near;
    cam.far = far;
    cam.updateProjectionMatrix();
    invalidate();
  }, [get, fov, near, far, invalidate]);
  return null;
}

/**
 * Persistent WebGL canvas shared between the Rack overview and Hardware Inspector.
 * Switching views swaps scene contents inside the same WebGL context so PMREM, textures,
 * materials, and unit geometries stay warm with zero context teardown.
 */
export default function StageCanvas({
  hosts,
  racks,
  colors,
  selectedId,
  onSelect,
  reduced,
  view,
  onError,
  inspector,
}: StageCanvasProps) {
  const layout = useMemo(() => layoutScene(hosts, racks), [hosts, racks]);
  const inspectRadius = useMemo(() => {
    if (!inspector) return 0;
    const b = modelBounds(inspector.model);
    return Math.max(1, Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2);
  }, [inspector]);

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

  const fov = inspector ? 30 : 32;
  const near = inspector ? Math.max(0.1, inspectRadius / 200) : 0.1;
  const far = inspector ? inspectRadius * 60 : 400;
  const inspectorOnSelect = inspector?.onSelectPart;

  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      shadows="percentage"
      camera={{ fov: 32, near: 0.1, far: 400, position: [10, 10, 30] }}
      gl={STUDIO_GL_OPTIONS}
      onPointerMissed={(e) => {
        if (inspectorOnSelect && e.button === 0) inspectorOnSelect(null);
      }}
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
      <CameraProjectionSync fov={fov} near={near} far={far} />
      {inspector ? (
        <InspectorContent {...inspector} key={inspector.key} />
      ) : (
        <SceneContent
          hosts={hosts}
          layout={layout}
          colors={colors}
          selectedId={selectedId}
          onSelect={onSelect}
          reduced={reduced}
          view={view}
        />
      )}
    </Canvas>
  );
}
