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
