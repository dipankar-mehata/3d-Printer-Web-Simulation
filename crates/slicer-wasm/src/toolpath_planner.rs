use crate::contour_slicer::ContourLoop;
use clipper2_rust::{
    inflate_paths_64, make_path64, ClipType, Clipper64, EndType, FillRule, JoinType, Paths64,
};
use serde::{Deserialize, Serialize};

const CLIP_SCALE: f64 = 1000.0;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[repr(u8)]
pub enum FeatureType {
    WallOuter = 1,
    WallInner = 2,
    Infill = 3,
    Support = 4,
    Skirt = 5,
    Brim = 6,
    Prime = 7,
    Travel = 8,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum InfillPattern {
    Grid,
    Gyroid,
    Cubic,
    Lines,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AdhesionType {
    None,
    Skirt,
    Brim,
    Raft,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolpathSegment {
    pub x0: f32,
    pub y0: f32,
    pub z0: f32,
    pub x1: f32,
    pub y1: f32,
    pub z1: f32,
    pub width_mm: f32,
    pub height_mm: f32,
    pub speed_mm_s: f32,
    pub feature: FeatureType,
    pub layer_idx: usize,
}

pub fn extrusion_e_delta(
    length_mm: f32,
    width_mm: f32,
    height_mm: f32,
    filament_diameter_mm: f32,
) -> f32 {
    let filament_area = std::f32::consts::PI * (0.5 * filament_diameter_mm).powi(2);
    if filament_area <= 0.0 || length_mm <= 0.0 {
        return 0.0;
    }
    (length_mm * width_mm * height_mm) / filament_area
}

fn to_paths64(contours: &[ContourLoop]) -> Paths64 {
    contours
        .iter()
        .map(|c| {
            let mut coords = Vec::with_capacity(c.points.len() * 2);
            for p in &c.points {
                coords.push((p.x as f64 * CLIP_SCALE).round() as i64);
                coords.push((p.y as f64 * CLIP_SCALE).round() as i64);
            }
            make_path64(&coords)
        })
        .collect()
}

fn emit_closed_paths(
    paths: &Paths64,
    z_mm: f32,
    width_mm: f32,
    height_mm: f32,
    speed_mm_s: f32,
    feature: FeatureType,
    layer_idx: usize,
    out: &mut Vec<ToolpathSegment>,
) {
    for path in paths {
        if path.len() < 3 {
            continue;
        }
        for i in 0..path.len() {
            let a = path[i];
            let b = path[(i + 1) % path.len()];
            let x0 = a.x as f32 / CLIP_SCALE as f32;
            let y0 = a.y as f32 / CLIP_SCALE as f32;
            let x1 = b.x as f32 / CLIP_SCALE as f32;
            let y1 = b.y as f32 / CLIP_SCALE as f32;
            if (x1 - x0).powi(2) + (y1 - y0).powi(2) > 1e-6 {
                out.push(ToolpathSegment {
                    x0,
                    y0,
                    z0: z_mm,
                    x1,
                    y1,
                    z1: z_mm,
                    width_mm,
                    height_mm,
                    speed_mm_s,
                    feature,
                    layer_idx,
                });
            }
        }
    }
}

fn paths_bbox(paths: &Paths64) -> (f64, f64, f64, f64) {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for path in paths {
        for p in path {
            let x = p.x as f64 / CLIP_SCALE;
            let y = p.y as f64 / CLIP_SCALE;
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }
    (min_x, min_y, max_x, max_y)
}

fn clip_open_lines_to_region(
    open_paths: &Paths64,
    region: &Paths64,
    z_mm: f32,
    width_mm: f32,
    height_mm: f32,
    speed_mm_s: f32,
    layer_idx: usize,
    out: &mut Vec<ToolpathSegment>,
) {
    if open_paths.is_empty() || region.is_empty() {
        return;
    }
    let mut clipper = Clipper64::new();
    clipper.add_open_subject(open_paths);
    clipper.add_clip(region);
    let mut closed = Paths64::new();
    let mut open_sol = Paths64::new();
    clipper.execute(
        ClipType::Intersection,
        FillRule::NonZero,
        &mut closed,
        Some(&mut open_sol),
    );

    for path in open_sol {
        if path.len() < 2 {
            continue;
        }
        for i in 0..(path.len() - 1) {
            let a = path[i];
            let b = path[i + 1];
            let x0 = a.x as f32 / CLIP_SCALE as f32;
            let y0 = a.y as f32 / CLIP_SCALE as f32;
            let x1 = b.x as f32 / CLIP_SCALE as f32;
            let y1 = b.y as f32 / CLIP_SCALE as f32;
            if (x1 - x0).powi(2) + (y1 - y0).powi(2) > 1e-5 {
                out.push(ToolpathSegment {
                    x0,
                    y0,
                    z0: z_mm,
                    x1,
                    y1,
                    z1: z_mm,
                    width_mm,
                    height_mm,
                    speed_mm_s,
                    feature: FeatureType::Infill,
                    layer_idx,
                });
            }
        }
    }
}

fn generate_rotated_hatch_lines(
    cx: f64,
    cy: f64,
    radius: f64,
    spacing: f64,
    angle_deg: f64,
    gyroid_wave: bool,
    z_mm: f64,
) -> Paths64 {
    let rad = angle_deg.to_radians();
    let cos_a = rad.cos();
    let sin_a = rad.sin();
    let mut paths = Paths64::new();

    let count = ((radius * 2.0) / spacing).ceil() as i32;
    let step_u = if gyroid_wave { 1.6 } else { radius * 2.0 };
    let amp = spacing * 0.34;
    let freq = std::f64::consts::TAU / (spacing * 2.0).max(2.0);
    let z_phase = z_mm * 0.45;

    for idx in -count..=count {
        let v_base = idx as f64 * spacing;
        let mut coords: Vec<i64> = Vec::new();
        let mut u = -radius;
        let flip = if idx % 2 == 0 { 1.0 } else { -1.0 };
        while u <= radius + 1e-4 {
            let v = if gyroid_wave {
                v_base + amp * (u * freq + z_phase).sin() * flip
            } else {
                v_base
            };
            let wx = cx + u * cos_a - v * sin_a;
            let wy = cy + u * sin_a + v * cos_a;
            coords.push((wx * CLIP_SCALE).round() as i64);
            coords.push((wy * CLIP_SCALE).round() as i64);
            u += step_u;
        }
        if coords.len() >= 4 {
            paths.push(make_path64(&coords));
        }
    }
    paths
}

pub struct LayerPlanParams {
    pub layer_idx: usize,
    pub total_layers: usize,
    pub z_mm: f32,
    pub line_width_mm: f32,
    pub layer_height_mm: f32,
    pub wall_count: usize,
    pub top_bottom_layers: usize,
    pub infill_density_percent: f32,
    pub infill_pattern: InfillPattern,
    pub print_speed_mm_s: f32,
    pub first_layer_speed_mm_s: f32,
    pub adhesion_type: AdhesionType,
    pub brim_width_mm: f32,
}

/// Generates Clipper2-offset perimeter walls, solid skins/infill, and layer-0 bed adhesion.
pub fn plan_layer_toolpaths(
    contours: &[ContourLoop],
    params: &LayerPlanParams,
    out: &mut Vec<ToolpathSegment>,
) {
    if contours.is_empty() {
        return;
    }

    let base_paths = to_paths64(contours);
    let lw = params.line_width_mm.max(0.2);
    let speed = if params.layer_idx == 0 {
        params.first_layer_speed_mm_s
    } else {
        params.print_speed_mm_s
    };

    // Layer 0 Bed Adhesion (Skirt / Brim / Raft base)
    if params.layer_idx == 0 {
        match params.adhesion_type {
            AdhesionType::None => {}
            AdhesionType::Skirt => {
                let skirt = inflate_paths_64(
                    &base_paths,
                    4.0 * CLIP_SCALE,
                    JoinType::Round,
                    EndType::Polygon,
                    2.0,
                    0.0,
                );
                emit_closed_paths(
                    &skirt,
                    params.z_mm,
                    lw,
                    params.layer_height_mm,
                    params.first_layer_speed_mm_s,
                    FeatureType::Skirt,
                    0,
                    out,
                );
            }
            AdhesionType::Brim | AdhesionType::Raft => {
                let rings = ((params.brim_width_mm / lw).ceil() as usize).clamp(3, 18);
                for r in 1..=rings {
                    let brim = inflate_paths_64(
                        &base_paths,
                        (r as f64 * lw as f64) * CLIP_SCALE,
                        JoinType::Round,
                        EndType::Polygon,
                        2.0,
                        0.0,
                    );
                    emit_closed_paths(
                        &brim,
                        params.z_mm,
                        lw,
                        params.layer_height_mm,
                        params.first_layer_speed_mm_s,
                        FeatureType::Brim,
                        0,
                        out,
                    );
                }
            }
        }
    }

    // Perimeter Walls (Outer Wall + Inner Walls via Clipper2 inward offsetting)
    let wall_count = params.wall_count.max(1);
    let mut innermost_wall = base_paths.clone();
    for w in 0..wall_count {
        let inset = -((w as f64 + 0.5) * lw as f64) * CLIP_SCALE;
        let offset_paths = inflate_paths_64(
            &base_paths,
            inset,
            JoinType::Round,
            EndType::Polygon,
            2.0,
            0.0,
        );
        if offset_paths.is_empty() {
            break;
        }
        let feat = if w == 0 {
            FeatureType::WallOuter
        } else {
            FeatureType::WallInner
        };
        let wall_speed = if w == 0 { speed * 0.8 } else { speed };
        emit_closed_paths(
            &offset_paths,
            params.z_mm,
            lw,
            params.layer_height_mm,
            wall_speed,
            feat,
            params.layer_idx,
            out,
        );
        innermost_wall = offset_paths;
    }

    // Solid top/bottom skin vs sparse infill
    let is_solid_layer = params.layer_idx < params.top_bottom_layers
        || params.layer_idx + params.top_bottom_layers >= params.total_layers;

    let effective_density = if is_solid_layer {
        100.0
    } else {
        params.infill_density_percent.clamp(0.0, 100.0)
    };
    if effective_density < 1.0 {
        return;
    }

    let infill_region = inflate_paths_64(
        &innermost_wall,
        -(lw as f64 * 0.45) * CLIP_SCALE,
        JoinType::Miter,
        EndType::Polygon,
        2.0,
        0.0,
    );
    if infill_region.is_empty() {
        return;
    }

    let (min_x, min_y, max_x, max_y) = paths_bbox(&infill_region);
    let cx = 0.5 * (min_x + max_x);
    let cy = 0.5 * (min_y + max_y);
    let radius = 0.5 * ((max_x - min_x).hypot(max_y - min_y)) + 2.0;

    let spacing = if is_solid_layer {
        lw as f64 * 1.02
    } else {
        (lw as f64 / (effective_density as f64 / 100.0)).max(lw as f64 * 1.1)
    };

    if is_solid_layer {
        let angle = if params.layer_idx % 2 == 0 { 45.0 } else { -45.0 };
        let lines = generate_rotated_hatch_lines(cx, cy, radius, spacing, angle, false, params.z_mm as f64);
        clip_open_lines_to_region(
            &lines,
            &infill_region,
            params.z_mm,
            lw,
            params.layer_height_mm,
            speed,
            params.layer_idx,
            out,
        );
        return;
    }

    match params.infill_pattern {
        InfillPattern::Lines => {
            let angle = if params.layer_idx % 2 == 0 { 45.0 } else { -45.0 };
            let lines =
                generate_rotated_hatch_lines(cx, cy, radius, spacing, angle, false, params.z_mm as f64);
            clip_open_lines_to_region(
                &lines,
                &infill_region,
                params.z_mm,
                lw,
                params.layer_height_mm,
                speed,
                params.layer_idx,
                out,
            );
        }
        InfillPattern::Grid => {
            for angle in [45.0, -45.0] {
                let lines = generate_rotated_hatch_lines(
                    cx,
                    cy,
                    radius,
                    spacing * 2.0,
                    angle,
                    false,
                    params.z_mm as f64,
                );
                clip_open_lines_to_region(
                    &lines,
                    &infill_region,
                    params.z_mm,
                    lw,
                    params.layer_height_mm,
                    speed,
                    params.layer_idx,
                    out,
                );
            }
        }
        InfillPattern::Cubic => {
            let angle = ((params.layer_idx % 3) as f64) * 60.0;
            let lines =
                generate_rotated_hatch_lines(cx, cy, radius, spacing, angle, false, params.z_mm as f64);
            clip_open_lines_to_region(
                &lines,
                &infill_region,
                params.z_mm,
                lw,
                params.layer_height_mm,
                speed,
                params.layer_idx,
                out,
            );
        }
        InfillPattern::Gyroid => {
            let angle = if params.layer_idx % 2 == 0 { 0.0 } else { 90.0 };
            let lines =
                generate_rotated_hatch_lines(cx, cy, radius, spacing, angle, true, params.z_mm as f64);
            clip_open_lines_to_region(
                &lines,
                &infill_region,
                params.z_mm,
                lw,
                params.layer_height_mm,
                speed,
                params.layer_idx,
                out,
            );
        }
    }
}
