---
doc_id: kb-04-overhangs-tree-supports
title: Overhang Angle Physics & Organic Tree Support Generation
category: tree_supports
tags: [overhang, theta-crit, sagging, tree-support, vanek, rahm, sdf, lean-angle, bvh]
---

# Overhang Angle Physics & Organic Tree Support Generation

## Critical Overhang Angle (θ_crit) and Stair-Stepping Support
In FDM printing, each new layer must overlap and rest upon the solidified bead underneath it. Measured from vertical (`0°` = vertical wall, `90°` = flat horizontal ceiling), moderate overhangs (`<= 45°`) retain at least `50%` overlap with the preceding layer and print cleanly with good part cooling. Once the downward surface normal satisfies:
$$\mathbf{n} \cdot (0, 0, -1) > \sin(\theta_{\text{crit}})$$
above the build plate (`z > 0.25 mm`), insufficient underlying bead support causes extruded molten loops to droop downward under gravity (**overhang sagging**) or curl upward at sharp corners. Adjusting the **Critical Overhang Threshold ($\theta_{\text{crit}}$)** slider dynamically updates the GPU overhang shader and `three-mesh-bvh` area calculator to inspect unsupported faces in real time.

## Why Organic Tree Supports Outperform Grid Pillars
Traditional rectangular grid supports waste filament, mar vertical wall surfaces, and create huge vertical columns under small upper cantilevers. **Organic Tree Supports** (implementing the Vanek Clever Support and Rahm branch-merging algorithms inside `crates/slicer-wasm`) grow hollow, tapered cylindrical trunks starting from the build plate and branching upward only where overhang tips require support—saving up to `40–60%` support material and leaving clean contact points.

## Top-Down Branch Growth, 2D Clearance SDFs & Lean Constraints
Inside `crates/slicer-wasm/src/tree_support.rs`, tree generation executes four deterministic stages:
1. **Unsupported Island Isolation & Poisson Tip Sampling:** Comparing each slice layer $L$ against the dilated contour footprint of layer $L-1$ (`Clipper2` boolean difference) plus downward overhang face centroids locates exact overhang zones. Tips are distributed evenly via Poisson spacing (`tip_diameter * 2.6`).
2. **2D Layer Clearance Signed Distance Fields (SDFs):** Every slice layer precomputes a 2D signed clearance field allowing **$O(1)$ collision lookups**. Whenever a descending branch approaches within `radius + 0.9 mm` of the part silhouette, it follows the outward SDF gradient to snake cleanly around the model instead of intersecting solid walls.
3. **Max Lean Angle ($\le 45^\circ$):** Horizontal step size per layer is strictly clamped to $\Delta xy \le h_{\text{layer}} \cdot \tan(\alpha_{\text{lean}})$ with $\alpha_{\text{lean}} \le 45^\circ$, ensuring every support branch itself remains self-supporting without drooping.
4. **Rahm Area-Weighted Branch Merging & Base Flares:** Neighboring descending branches within `treeMergeDistanceMm` (`~4.5 mm`) merge smoothly at their area-weighted centroid ($r_{\text{merged}} = \sqrt{r_1^2 + r_2^2}$) whenever the merged trunk preserves safe SDF clearance. Near $z = 0$, root trunks flare out to `5.5 mm` diameter for rock-solid PEI bed adhesion.

## Resolving Overhang Sagging Faults (Lab 4)
If telemetry detects `overhang_sag` (`overhangRatio > 0.08` without supports):
1. Inspect the red highlighted overhang faces in the 3D viewport using the $\theta_{\text{crit}}$ slider (`45°` default).
2. Enable **Organic Tree Supports** (`supportsEnabled = true`) in the Slicer drawer, keeping `treeBranchAngleDeg <= 45°`.
3. Alternatively, use **Lay Flat on Face** in the Model tab if reorienting the part places its largest flat face on the build plate and eliminates steep overhangs altogether.
4. Ensure part cooling fan is adequate (`100%` for PLA) so bridged strands freeze immediately upon extrusion.
