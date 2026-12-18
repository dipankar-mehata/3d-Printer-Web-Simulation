use crate::contour_slicer::{ContourLoop, LayerSlice, Point2};
use crate::toolpath_planner::{FeatureType, ToolpathSegment};
use clipper2_rust::{
    difference_64, inflate_paths_64, make_path64, EndType, FillRule, JoinType, Path64, Paths64,
};
use serde::{Deserialize, Serialize};

const CLIP_SCALE: f64 = 1000.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TreeBranchSegment {
    pub x0: f32,
    pub y0: f32,
    pub z0: f32,
    pub r0: f32,
    pub x1: f32,
    pub y1: f32,
    pub z1: f32,
    pub r1: f32,
    pub layer_index: usize,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum SupportStyle {
    #[default]
    Tree,
    Standard,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TreeSupportConfig {
    pub max_lean_angle_deg: f32,
    pub merge_distance_mm: f32,
    pub tip_diameter_mm: f32,
    pub base_flare_diameter_mm: f32,
    pub overhang_threshold_deg: f32,
    #[serde(default)]
    pub support_style: SupportStyle,
    #[serde(default = "default_density")]
    pub support_density_percent: f32,
}

fn default_density() -> f32 {
    20.0
}

impl Default for TreeSupportConfig {
    fn default() -> Self {
        Self {
            max_lean_angle_deg: 40.0,
            merge_distance_mm: 4.5,
            tip_diameter_mm: 1.4,
            base_flare_diameter_mm: 5.5,
            overhang_threshold_deg: 45.0,
            support_style: SupportStyle::Tree,
            support_density_percent: 20.0,
        }
    }
}

/// Compact 2D Signed Distance Field per layer for O(1) tree branch collision avoidance.
struct LayerSdfGrid {
    min_x: f32,
    min_y: f32,
    cell_mm: f32,
    nx: usize,
    ny: usize,
    dist: Vec<f32>,
}

impl LayerSdfGrid {
    fn from_contours(
        contours: &[ContourLoop],
        min_x: f32,
        min_y: f32,
        max_x: f32,
        max_y: f32,
        cell_mm: f32,
    ) -> Self {
        let raw_nx = (((max_x - min_x) / cell_mm).ceil() as usize + 1).max(4);
        let raw_ny = (((max_y - min_y) / cell_mm).ceil() as usize + 1).max(4);
        let nx = raw_nx.min(256);
        let ny = raw_ny.min(256);
        let cell_mm = cell_mm
            .max((max_x - min_x).max(1.0) / (nx - 1) as f32)
            .max((max_y - min_y).max(1.0) / (ny - 1) as f32);
        let mut inside = vec![false; nx * ny];
        let mut dist = vec![1e6f32; nx * ny];

        if !contours.is_empty() {
            // Point-in-polygon + boundary rasterization
            for gy in 0..ny {
                let py = min_y + (gy as f32 + 0.5) * cell_mm;
                for gx in 0..nx {
                    let px = min_x + (gx as f32 + 0.5) * cell_mm;
                    let mut in_poly = false;
                    let mut min_edge_d = f32::INFINITY;

                    for loop_c in contours {
                        let pts = &loop_c.points;
                        let n = pts.len();
                        for i in 0..n {
                            let a = pts[i];
                            let b = pts[(i + 1) % n];
                            if ((a.y > py) != (b.y > py))
                                && (px < (b.x - a.x) * (py - a.y) / ((b.y - a.y) + 1e-12) + a.x)
                            {
                                in_poly = !in_poly;
                            }
                            let abx = b.x - a.x;
                            let aby = b.y - a.y;
                            let len2 = abx * abx + aby * aby;
                            let t = if len2 > 1e-8 {
                                (((px - a.x) * abx + (py - a.y) * aby) / len2).clamp(0.0, 1.0)
                            } else {
                                0.0
                            };
                            let cx = a.x + t * abx;
                            let cy = a.y + t * aby;
                            min_edge_d = min_edge_d.min(((px - cx).powi(2) + (py - cy).powi(2)).sqrt());
                        }
                    }

                    let idx = gy * nx + gx;
                    inside[idx] = in_poly;
                    dist[idx] = if in_poly { -min_edge_d } else { min_edge_d };
                }
            }
        }

        Self {
            min_x,
            min_y,
            cell_mm,
            nx,
            ny,
            dist,
        }
    }

    /// O(1) bilinear lookup of signed clearance from the model boundary.
    fn signed_distance(&self, x: f32, y: f32) -> f32 {
        let fx = ((x - self.min_x) / self.cell_mm - 0.5).clamp(0.0, (self.nx - 2) as f32);
        let fy = ((y - self.min_y) / self.cell_mm - 0.5).clamp(0.0, (self.ny - 2) as f32);
        let ix = fx as usize;
        let iy = fy as usize;
        let tx = fx - ix as f32;
        let ty = fy - iy as f32;

        let d00 = self.dist[iy * self.nx + ix];
        let d10 = self.dist[iy * self.nx + ix + 1];
        let d01 = self.dist[(iy + 1) * self.nx + ix];
        let d11 = self.dist[(iy + 1) * self.nx + ix + 1];

        (1.0 - tx) * (1.0 - ty) * d00
            + tx * (1.0 - ty) * d10
            + (1.0 - tx) * ty * d01
            + tx * ty * d11
    }

    /// Outward escape gradient pointing away from the model silhouette.
    fn outward_gradient(&self, x: f32, y: f32) -> (f32, f32) {
        let h = self.cell_mm;
        let gx = self.signed_distance(x + h, y) - self.signed_distance(x - h, y);
        let gy = self.signed_distance(x, y + h) - self.signed_distance(x, y - h);
        let mag = (gx * gx + gy * gy).sqrt();
        if mag > 1e-5 {
            (gx / mag, gy / mag)
        } else {
            (1.0, 0.0)
        }
    }
}

fn contour_to_path64(contour: &ContourLoop) -> Path64 {
    let mut coords = Vec::with_capacity(contour.points.len() * 2);
    for p in &contour.points {
        coords.push((p.x as f64 * CLIP_SCALE).round() as i64);
        coords.push((p.y as f64 * CLIP_SCALE).round() as i64);
    }
    make_path64(&coords)
}

fn contours_to_paths64(contours: &[ContourLoop]) -> Paths64 {
    contours.iter().map(contour_to_path64).collect()
}

fn path64_bbox(path: &Path64) -> (f32, f32, f32, f32) {
    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    for pt in path {
        let x = pt.x as f32 / CLIP_SCALE as f32;
        let y = pt.y as f32 / CLIP_SCALE as f32;
        min_x = min_x.min(x);
        min_y = min_y.min(y);
        max_x = max_x.max(x);
        max_y = max_y.max(y);
    }
    (min_x, min_y, max_x, max_y)
}

fn point_in_path64(x: f32, y: f32, path: &Path64) -> bool {
    let n = path.len();
    if n < 3 {
        return false;
    }
    let mut inside = false;
    for i in 0..n {
        let a = path[i];
        let b = path[(i + 1) % n];
        let ax = a.x as f32 / CLIP_SCALE as f32;
        let ay = a.y as f32 / CLIP_SCALE as f32;
        let bx = b.x as f32 / CLIP_SCALE as f32;
        let by = b.y as f32 / CLIP_SCALE as f32;
        if ((ay > y) != (by > y)) && (x < (bx - ax) * (y - ay) / ((by - ay) + 1e-12) + ax) {
            inside = !inside;
        }
    }
    inside
}

struct ActiveBranch {
    x: f32,
    y: f32,
    radius: f32,
}

pub struct TreeSupportPlan {
    pub segments: Vec<TreeBranchSegment>,
    pub layer_toolpaths: Vec<Vec<ToolpathSegment>>,
    pub tip_count: usize,
}

/// Generates Vanek/Rahm organic branching tree supports top-down with 2D clearance SDFs
/// and <= 45-degree lean angle constraint, emitting both 3D branch geometry and printable rings.
pub fn generate_tree_supports(
    slices: &[LayerSlice],
    positions: &[f32],
    indices: &[u32],
    config: &TreeSupportConfig,
    layer_height_mm: f32,
    line_width_mm: f32,
    support_speed_mm_s: f32,
) -> TreeSupportPlan {
    let num_layers = slices.len();
    if num_layers < 2 {
        return TreeSupportPlan {
            segments: Vec::new(),
            layer_toolpaths: vec![Vec::new(); num_layers],
            tip_count: 0,
        };
    }

    // Determine padded XY domain for clearance SDFs
    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    for chunk in positions.chunks_exact(3) {
        min_x = min_x.min(chunk[0]);
        min_y = min_y.min(chunk[1]);
        max_x = max_x.max(chunk[0]);
        max_y = max_y.max(chunk[1]);
    }
    let pad = 16.0;
    min_x -= pad;
    min_y -= pad;
    max_x += pad;
    max_y += pad;

    // Precompute O(1) 2D clearance SDF per layer (coarse 1.5-3.2 mm grid for rapid browser execution)
    let target_cells = if num_layers > 200 || indices.len() > 250_000 {
        44.0
    } else {
        60.0
    };
    let sdf_cell = ((max_x - min_x).max(max_y - min_y) / target_cells).clamp(1.35, 3.2);
    let sdfs: Vec<LayerSdfGrid> = slices
        .iter()
        .map(|s| LayerSdfGrid::from_contours(&s.contours, min_x, min_y, max_x, max_y, sdf_cell))
        .collect();

    // Step 1: Identify overhang tips per layer via both Clipper2 unsupported island delta & overhang normals
    // using an O(1) 2D spatial hash grid so heavy meshes stay O(N + grid).
    let mut spawn_at_layer: Vec<Vec<Point2>> = vec![Vec::new(); num_layers];
    let mut spawn_grid: Vec<std::collections::HashSet<(i32, i32)>> =
        vec![std::collections::HashSet::new(); num_layers];
    let density_scale = (20.0 / config.support_density_percent.clamp(5.0, 80.0)).clamp(0.45, 2.2);
    let tip_spacing = (config.tip_diameter_mm * 2.6 * density_scale).clamp(2.8, 12.0);
    let inv_tip_cell = 1.0 / (tip_spacing * 0.85);
    let overhang_tan = config.overhang_threshold_deg.clamp(10.0, 80.0).to_radians().tan();
    let support_offset_px =
        (layer_height_mm * overhang_tan).max(line_width_mm * 0.45) as f64 * CLIP_SCALE;

    for l in 1..num_layers {
        let cur_paths = contours_to_paths64(&slices[l].contours);
        let prev_paths = contours_to_paths64(&slices[l - 1].contours);
        if cur_paths.is_empty() {
            continue;
        }
        let supported_footprint = inflate_paths_64(
            &prev_paths,
            support_offset_px,
            JoinType::Round,
            EndType::Polygon,
            2.0,
            0.0,
        );
        let unsupported = difference_64(&cur_paths, &supported_footprint, FillRule::NonZero);
        let top_l = l - 1;

        for poly in &unsupported {
            let (bx0, by0, bx1, by1) = path64_bbox(poly);
            let mut y = by0 + tip_spacing * 0.5;
            while y <= by1 {
                let mut x = bx0 + tip_spacing * 0.5;
                while x <= bx1 {
                    if point_in_path64(x, y, poly) && sdfs[top_l].signed_distance(x, y) > -0.05 {
                        let key = ((x * inv_tip_cell).floor() as i32, (y * inv_tip_cell).floor() as i32);
                        if spawn_grid[top_l].insert(key) {
                            spawn_at_layer[top_l].push(Point2 { x, y });
                        }
                    }
                    x += tip_spacing;
                }
                y += tip_spacing;
            }
        }
    }

    // Include downward-facing overhang triangle centroids via O(1) spatial hashing per layer
    let cos_limit = (90.0f32 - config.overhang_threshold_deg.clamp(10.0, 80.0))
        .to_radians()
        .cos();
    let tri_count = indices.len() / 3;
    for t in 0..tri_count {
        let i0 = indices[t * 3] as usize;
        let i1 = indices[t * 3 + 1] as usize;
        let i2 = indices[t * 3 + 2] as usize;
        let p0 = [positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]];
        let p1 = [positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]];
        let p2 = [positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]];
        let cz = (p0[2] + p1[2] + p2[2]) / 3.0;
        if cz <= layer_height_mm * 2.0 {
            continue;
        }
        let ux = p1[0] - p0[0];
        let uy = p1[1] - p0[1];
        let uz = p1[2] - p0[2];
        let vx = p2[0] - p0[0];
        let vy = p2[1] - p0[1];
        let vz = p2[2] - p0[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        let len2 = nx * nx + ny * ny + nz * nz;
        if len2 < 1e-12 {
            continue;
        }
        if nz < 0.0 && (-nz) > cos_limit * len2.sqrt() {
            let cx = (p0[0] + p1[0] + p2[0]) / 3.0;
            let cy = (p0[1] + p1[1] + p2[1]) / 3.0;
            let top_l = (((cz / layer_height_mm) - 1.0).floor() as isize)
                .clamp(0, num_layers as isize - 2) as usize;
            let key = ((cx * inv_tip_cell).floor() as i32, (cy * inv_tip_cell).floor() as i32);
            if !spawn_grid[top_l].contains(&key) && sdfs[top_l].signed_distance(cx, cy) > 0.1 {
                spawn_grid[top_l].insert(key);
                spawn_at_layer[top_l].push(Point2 { x: cx, y: cy });
            }
        }
    }

    // Step 2: Top-down branch growth down to the build plate (z = 0.0) or onto lower model surfaces.
    let effective_lean = if config.support_style == SupportStyle::Standard {
        0.5f32
    } else {
        config.max_lean_angle_deg.clamp(5.0, 45.0)
    };
    let lean_rad = effective_lean.to_radians();
    let max_lateral_step = layer_height_mm * lean_rad.tan();
    let base_tip_r = (config.tip_diameter_mm * 0.5).max(0.45);
    let base_flare_r = if config.support_style == SupportStyle::Standard {
        base_tip_r * 1.15
    } else {
        (config.base_flare_diameter_mm * 0.5).max(1.5)
    };

    let mut branches: Vec<ActiveBranch> = Vec::new();
    let mut segments: Vec<TreeBranchSegment> = Vec::new();
    let mut layer_toolpaths: Vec<Vec<ToolpathSegment>> = vec![Vec::new(); num_layers];
    let mut total_tips = 0usize;

    for k in (0..num_layers - 1).rev() {
        let z_cur = slices[k].z_mm;

        // Spawn new support tips ending cleanly 1x layer height below their overhang at z_cur
        for tip in &spawn_at_layer[k] {
            let near_existing = branches
                .iter()
                .any(|b| (b.x - tip.x).powi(2) + (b.y - tip.y).powi(2) < (tip_spacing * 0.65).powi(2));
            if !near_existing && sdfs[k].signed_distance(tip.x, tip.y) > -0.15 {
                total_tips += 1;
                branches.push(ActiveBranch {
                    x: tip.x,
                    y: tip.y,
                    radius: base_tip_r,
                });
            }
        }

        let mut surviving: Vec<ActiveBranch> = Vec::with_capacity(branches.len());

        for b in &branches {
            let ring_r = if k == 0 { base_flare_r } else { b.radius };

            // Emit printable support toolpath at layer k (square pillars for Standard, cylindrical rings for Tree)
            let (ring_sides, angle_offset) = if config.support_style == SupportStyle::Standard {
                (4usize, std::f32::consts::FRAC_PI_4)
            } else if ring_r > 1.2 {
                (10usize, 0.0)
            } else {
                (7usize, 0.0)
            };
            for s in 0..ring_sides {
                let a0 = angle_offset + (s as f32 / ring_sides as f32) * std::f32::consts::TAU;
                let a1 = angle_offset + ((s + 1) as f32 / ring_sides as f32) * std::f32::consts::TAU;
                layer_toolpaths[k].push(ToolpathSegment {
                    x0: b.x + a0.cos() * ring_r,
                    y0: b.y + a0.sin() * ring_r,
                    z0: z_cur,
                    x1: b.x + a1.cos() * ring_r,
                    y1: b.y + a1.sin() * ring_r,
                    z1: z_cur,
                    width_mm: line_width_mm,
                    height_mm: layer_height_mm,
                    speed_mm_s: support_speed_mm_s,
                    feature: FeatureType::Support,
                    layer_idx: k,
                });
            }

            if k == 0 {
                // Ground bottom-most foot cleanly onto the build plate (strict z = 0.0)
                segments.push(TreeBranchSegment {
                    x0: b.x,
                    y0: b.y,
                    z0: z_cur,
                    r0: b.radius,
                    x1: b.x,
                    y1: b.y,
                    z1: 0.0,
                    r1: base_flare_r,
                    layer_index: 0,
                });
                continue;
            }

            let z_below = slices[k - 1].z_mm;
            let sdf_below = &sdfs[k - 1];
            let clearance = sdf_below.signed_distance(b.x, b.y);

            if config.support_style == SupportStyle::Standard {
                // Standard pillars terminate cleanly on top of lower model surfaces rather than piercing through
                if clearance < -0.15 {
                    continue;
                }
                let next_r = if k <= 4 {
                    (b.radius + (base_flare_r - b.radius) * 0.15).min(base_flare_r)
                } else {
                    b.radius
                };
                segments.push(TreeBranchSegment {
                    x0: b.x,
                    y0: b.y,
                    z0: z_cur,
                    r0: b.radius,
                    x1: b.x,
                    y1: b.y,
                    z1: z_below,
                    r1: next_r,
                    layer_index: k - 1,
                });
                surviving.push(ActiveBranch {
                    x: b.x,
                    y: b.y,
                    radius: next_r,
                });
            } else {
                let min_clear = b.radius + 0.9;
                let mut next_x = b.x;
                let mut next_y = b.y;
                if clearance < min_clear {
                    let (gx, gy) = sdf_below.outward_gradient(b.x, b.y);
                    let push = (min_clear - clearance).min(max_lateral_step);
                    next_x += gx * push;
                    next_y += gy * push;
                }

                // If the branch sits squarely above a wide horizontal lower shelf, rest cleanly on it
                if sdf_below.signed_distance(next_x, next_y) < -0.55 {
                    continue;
                }

                let flare_r = if k <= 4 {
                    (b.radius + (base_flare_r - b.radius) * (1.0 - (k - 1) as f32 / 4.0) * 0.4)
                        .min(base_flare_r)
                } else {
                    (b.radius + 0.015).min(2.6)
                };

                segments.push(TreeBranchSegment {
                    x0: b.x,
                    y0: b.y,
                    z0: z_cur,
                    r0: b.radius,
                    x1: next_x,
                    y1: next_y,
                    z1: z_below,
                    r1: flare_r,
                    layer_index: k - 1,
                });
                surviving.push(ActiveBranch {
                    x: next_x,
                    y: next_y,
                    radius: flare_r,
                });
            }
        }

        branches = surviving;

        // Rahm area-weighted branch merging (only in organic Tree mode)
        if k > 0 && config.support_style == SupportStyle::Tree && branches.len() > 1 {
            let sdf_below = &sdfs[k - 1];
            let merge_r2 = config.merge_distance_mm.powi(2);
            let mut merged_away = vec![false; branches.len()];
            let mut next_branches: Vec<ActiveBranch> = Vec::with_capacity(branches.len());

            for i in 0..branches.len() {
                if merged_away[i] {
                    continue;
                }
                let mut acc_x = branches[i].x * branches[i].radius.powi(2);
                let mut acc_y = branches[i].y * branches[i].radius.powi(2);
                let mut acc_area = branches[i].radius.powi(2);

                for j in (i + 1)..branches.len() {
                    if merged_away[j] {
                        continue;
                    }
                    let d2 = (branches[i].x - branches[j].x).powi(2)
                        + (branches[i].y - branches[j].y).powi(2);
                    if d2 <= merge_r2 {
                        // Only merge if resulting midpoint stays outside model clearance
                        let wj = branches[j].radius.powi(2);
                        let cand_x = (acc_x + branches[j].x * wj) / (acc_area + wj);
                        let cand_y = (acc_y + branches[j].y * wj) / (acc_area + wj);
                        if sdf_below.signed_distance(cand_x, cand_y) > 0.45 {
                            merged_away[j] = true;
                            acc_x += branches[j].x * wj;
                            acc_y += branches[j].y * wj;
                            acc_area += wj;
                        }
                    }
                }

                next_branches.push(ActiveBranch {
                    x: acc_x / acc_area,
                    y: acc_y / acc_area,
                    radius: acc_area.sqrt().min(base_flare_r),
                });
            }
            branches = next_branches;
        }
    }

    TreeSupportPlan {
        segments,
        layer_toolpaths,
        tip_count: total_tips,
    }
}
