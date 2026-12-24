# 3D model assets

LabPal currently ships **no third-party 3D model files**. Every model in the 3D Inspector is
procedural geometry written for this project (`src/lib/hardware/`, MIT like the rest of LabPal).

## Search record (2026-12-23)

An asset qualifies only if all of these hold: the licence is CC0, CC BY or MIT and is stated on the
source page; the file can be downloaded without an account (so builds are reproducible); it is
glTF/GLB or convertible without new build dependencies; and it depicts the hardware it would
replace.

| Candidate | Source | Licence on the page | Result |
| --- | --- | --- | --- |
| "Raspberry Pi" by Aleksander Buzlaev | sketchfab.com/3d-models/raspberry-pi-dd04d376b5c24f2a98f4c5dd3ce576a5 | CC Attribution (CC BY 4.0) | Not used: board version not stated (published Dec 2022, before the Pi 5); Sketchfab downloads need an account |
| "Raspberry Pi 5" by F2A | sketchfab.com/3d-models/raspberry-pi-5-aa1652bd5f344b2baae8d239c8fe4bda | None stated, plus a NoAI notice | Not used: no licence |
| "Raspberry Pi 5 Reference Model" | printables.com/model/637328 | Could not be read (HTTP 403) | Not used: licence unverified |
| Pi 5, 1U server and rack listings | cgtrader.com, turbosquid.com, superhivemarket.com, artstation.com | Paid / "Royalty Free" store licences | Not used: not an open licence |
| AI-generated rackmount models | meshy.ai | CC0 under the site's terms | Not used: generated, not a depiction of a specific device |

## Adding an asset later

Record it here before committing the file: title, author, source URL, licence with a link to its
text, the date it was checked, and any changes made (decimation, compression, renamed nodes).
CC BY assets also need the attribution shown in the app where the model is used.

## Drop-in replicas (GLB loader)

The Inspector can show a licensed glTF / GLB replica in place of a procedural model. Nothing is
installed today, so the loader costs nothing: its code is a separate chunk fetched only when a
profile has a replica, and no model files or Draco decoder ship.

To add one:

1. Check the asset against the rules above and record it in the table, with the file name.
2. Author or convert it into the procedural model's frame: millimetres (or set `scale`), y up,
   origin at the centre of the footprint on the floor, +z towards the front of the device. Name
   the nodes that are parts after their part ids (`soc`, `ram`, `gpu`, `usb3`, ...) so they stay
   pickable; see the profile in `src/lib/hardware/catalog/`.
3. Put the file in this folder and add it to `REPLICAS` in `src/lib/hardware/replicas.ts`.
4. Draco-compressed files: set `draco: true` and copy `draco_decoder.wasm` and
   `draco_wasm_wrapper.js` from `node_modules/three/examples/jsm/libs/draco/gltf/` into
   `public/models/draco/` (Apache-2.0, from the three.js distribution; about 250 KB).

`tests/replicas.test.ts` fails if a replica's file, credit or decoder is missing, or if a model
file ships that no replica uses.
