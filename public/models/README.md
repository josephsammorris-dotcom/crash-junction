# Vehicle models

`*.cjm` files are traffic vehicles converted from 3D models generated with Meshy (meshy.ai) from the
project's own concept art. Meshy free-plan outputs are licensed CC BY 4.0: credit "Vehicle models made with Meshy".

Format (CJM1): `CJM1`, u32 header length, JSON header, then 4-byte-aligned binary blobs (positions, normals, UVs and
indices for each part at two levels of detail, a front-left wheel centred on its hub, a JPEG colour texture and a JPEG
mask: red = paint, green = glass/gloss). Built by tools/model_prep (simplify with meshoptimizer, normals copied from
the full-resolution model, wheels/bumpers/mirrors split out, scaled to the game's vehicle box).

## racer.cjm (Riviera: the player's car)

Adapted from **Car Concept** by Eric Chadwick, (c) 2024 Darmstadt Graphics Group GmbH, licensed CC BY 4.0
(https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept), itself based on a public-domain
(CC0) concept car by Unity Fan. Changes: rescaled, simplified, cut into breakable parts, recoloured, new rear panel; the
Khronos and 3D Commerce logos were removed. Built by tools/model_prep/racer.py.
