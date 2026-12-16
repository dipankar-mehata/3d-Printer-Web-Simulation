---
doc_id: kb-05-infill-slicing-theory
title: Slicing Geometry, Infill Patterns & Volumetric Flow Theory
category: slicing
tags: [infill, gyroid, grid, cubic, lines, walls, perimeters, clipper2, manifold, volumetric-flow]
---

# Slicing Geometry, Infill Patterns & Volumetric Flow Theory

## Watertight Manifold Topology & Bed-Drop Alignment
Valid FDM slicing requires a closed, consistently oriented 2-manifold surface where every edge belongs to exactly two opposing half-edges. Non-manifold cracks, inverted normals, or floating components produce broken contour loops and missing infill. Before slicing, `slicer.worker.ts` runs `manifold-3d` repair followed by `mesh_repair.rs` validation and automatic `minZ = 0` bed-drop alignment so Layer 0 starts cleanly on the PEI sheet.

## O(N + K) Edge-Bucket Slicing and Clipper2 Offsetting
Rather than scanning all $N$ mesh triangles at every layer $Z$, `contour_slicer.rs` assigns each triangle once to its spanning Z-layer buckets (`O(N + K)` total cost) and chains oriented intersections on a micron integer grid into closed outer contours and CW holes. Next, `toolpath_planner.rs` invokes `clipper2-rust` (`BSL-1.0`) inward offsetting (`inflate_paths_64`) by `-(w + 0.5) * lineWidth` to produce smooth outer walls (`WALL-OUTER`) and inner walls (`WALL-INNER`).

## Wall Count vs Infill Density for Mechanical Strength
Increasing **Wall Perimeters (`wallCount`)** from `2` to `3–4` adds dramatically more bending stiffness per gram of polymer than simply cranking internal infill from `20%` to `60%`, because bending stress concentrates near outer skins. Solid top and bottom shell layers (`topBottomLayers = 4`) cap the internal sparse matrix with `100%` rectilinear skins.

## Comparing Infill Patterns (Grid, Gyroid, Cubic, Lines)
- **Lines (`45° / -45°` alternating):** Fastest print time and lowest filament mass; uniaxial per layer. Best for rapid non-structural prototypes.
- **Grid (`45° + 135°` every layer):** Strong vertical compression rigidity, prints quickly, though perpendicular crossovers create tiny nozzle bumps at intersections.
- **Cubic (`0° / 60° / 120°` rotated phases):** Balanced 3D compression strength across XYZ axes without repeating single-plane weak shear lines.
- **Gyroid (Sinusoidal TPMS Wave):** Continuous non-self-intersecting sinusoidal curves alternating `0° / 90°` across Z layers. Delivers near-isotropic multi-axial shear strength, zero nozzle crossing collisions, smooth volumetric flow, and high strength-to-weight efficiency at `15–25%` density.

## Volumetric Flow Rate Equation (Q) and Speed Limits
Hotend melting capacity sets an upper ceiling on volumetric extrusion flow:
$$Q = w \cdot h \cdot v \quad (\text{mm}^3/\text{s})$$
where $w$ is line width (`0.44 mm`), $h$ is layer height (`0.20 mm`), and $v$ is printhead speed (`mm/s`). For a standard brass `0.4 mm` hotend printing PLA at `60 mm/s` and `0.20 mm` height, $Q = 0.44 \times 0.20 \times 60 = 5.28\text{ mm}^3/\text{s}$, safely below PLA's `15 mm³/s` limit. Pushing `160 mm/s` at `0.32 mm` layer height yields $Q = 22.5\text{ mm}^3/\text{s}$, exceeding melt capacity and triggering a `volumetric_flow` warning in telemetry due to under-extrusion.
