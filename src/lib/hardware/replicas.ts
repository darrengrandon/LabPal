/**
 * Drop-in replicas: licensed glTF / GLB models (optionally Draco-compressed) that replace a
 * profile's procedural assembly in the Inspector. Empty until an asset passes the checks in
 * `public/models/LICENSES.md`; the procedural model stays the default and the fallback.
 *
 * A replica is authored in the procedural model's frame: millimetres, y up, the same origin
 * (centre of the footprint at floor level) and +z towards the device's front, so camera framing,
 * exploded offsets and the parts list keep working. Nodes named after part ids (`soc`, `gpu`,
 * `usb3`, ...) are pickable as that part; everything else is structure.
 */
export type Replica = {
  /** File under `public/models/`, e.g. `raspberry-pi-5.glb`. */
  file: string;
  /** Uniform scale from the file's units to millimetres (1 when authored in mm, 1000 for metres). */
  scale: number;
  /** Draco-compressed geometry: the decoder is served from `public/models/draco/`. */
  draco?: boolean;
  /** Who made it and under which licence (shown in LICENSES.md and on the Inspector caption). */
  credit: string;
};

export const REPLICAS: Record<string, Replica> = {};

export const DRACO_PATH = '/models/draco/';

/** The replica for a hardware profile id, if one is installed. */
export const replicaFor = (profileId: string): Replica | undefined => REPLICAS[profileId];
