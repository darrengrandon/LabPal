'use client';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { DRACO_PATH, type Replica } from '@/lib/hardware/replicas';

/**
 * A drop-in glTF / GLB replica (see `replicas.ts`), loaded on demand: this module is only
 * fetched when a profile has a replica. Until the file has loaded, or if it fails, the
 * procedural model (`fallback`) is shown. Meshes under a node named after a part id pick
 * that part.
 */
export default function ReplicaModel({ replica, partIds, onPick, onHover, fallback }: { replica: Replica; partIds: Set<string>; onPick: (id: string) => void; onHover: (id: string | null) => void; fallback: ReactNode }) {
  const invalidate = useThree((s) => s.invalidate);
  const [scene, setScene] = useState<THREE.Group | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const loader = new GLTFLoader();
    const draco = replica.draco ? new DRACOLoader().setDecoderPath(DRACO_PATH) : null;
    if (draco) loader.setDRACOLoader(draco);
    let loaded: THREE.Group | null = null;
    loader.load(
      `/models/${replica.file}`,
      (gltf) => {
        loaded = gltf.scene;
        loaded.scale.setScalar(replica.scale);
        if (live) {
          setScene(loaded);
          invalidate();
        }
      },
      undefined,
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      draco?.dispose();
      loaded?.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          for (const m of [o.material].flat() as THREE.Material[]) m.dispose();
        }
      });
    };
  }, [replica, invalidate]);
  if (failed || !scene) return <>{fallback}</>;
  const partOf = (o: THREE.Object3D | null): string | null => {
    for (let n = o; n; n = n.parent) if (partIds.has(n.name)) return n.name;
    return null;
  };
  return (
    <primitive
      object={scene}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        const id = partOf(e.object);
        if (!id || e.delta > 6) return;
        e.stopPropagation();
        onPick(id);
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        const id = partOf(e.object);
        if (!id) return;
        e.stopPropagation();
        onHover(id);
      }}
      onPointerOut={() => onHover(null)}
    />
  );
}
