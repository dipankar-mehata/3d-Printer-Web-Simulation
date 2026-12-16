pub mod contour_slicer;
pub mod gcode_emitter;
pub mod mesh_repair;
pub mod toolpath_planner;
pub mod tree_support;

use contour_slicer::slice_mesh_contours;
use gcode_emitter::{emit_end_gcode, emit_layer_gcode, emit_start_gcode};
use js_sys::{Array, Float32Array, Function, Object, Reflect};
use serde::{Deserialize, Serialize};
use toolpath_planner::{plan_layer_toolpaths, AdhesionType, InfillPattern, LayerPlanParams};
use tree_support::{generate_tree_supports, SupportStyle, TreeSupportConfig};
use wasm_bindgen::prelude::*;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WasmSlicerConfig {
    pub layer_height_mm: f32,
    pub line_width_mm: f32,
    pub wall_count: usize,
    pub top_bottom_layers: usize,
    pub infill_density_percent: f32,
    pub infill_pattern: InfillPattern,
    #[serde(default = "default_infill_angle")]
    pub infill_angle_deg: f32,
    pub print_speed_mm_s: f32,
    pub travel_speed_mm_s: f32,
    pub first_layer_speed_mm_s: f32,
    pub nozzle_temp_c: f32,
    pub bed_temp_c: f32,
    pub fan_percent: f32,
    pub retraction_distance_mm: f32,
    pub retraction_speed_mm_s: f32,
    #[serde(default)]
    pub adhesion_type: AdhesionType,
    #[serde(default)]
    pub brim_width_mm: f32,
    pub supports_enabled: bool,
    #[serde(default)]
    pub support_style: SupportStyle,
    #[serde(default = "default_support_density")]
    pub support_density_percent: f32,
    pub overhang_threshold_deg: f32,
    pub tree_branch_angle_deg: f32,
    pub tree_merge_distance_mm: f32,
    pub tree_tip_diameter_mm: f32,
    pub filament_diameter_mm: f32,
    pub auto_bed_leveling_enabled: bool,
}

fn default_infill_angle() -> f32 {
    45.0
}

fn default_support_density() -> f32 {
    20.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SliceSummary {
    pub total_layers: usize,
    pub estimated_duration_sec: f32,
    pub estimated_filament_mm: f32,
    pub overhang_ratio: f32,
    pub is_watertight: bool,
    pub tree_tip_count: usize,
    pub full_gcode: String,
}

#[wasm_bindgen]
pub fn slicer_abi_version() -> String {
    "0.2.0".to_string()
}

#[wasm_bindgen]
pub fn slicer_simd_enabled() -> bool {
    cfg!(target_feature = "simd128")
}

#[wasm_bindgen]
pub fn validate_and_align_mesh(
    positions: &[f32],
    indices: &[u32],
    overhang_threshold_deg: f32,
) -> Result<JsValue, JsValue> {
    let (_pos, _idx, report) =
        mesh_repair::repair_and_align_mesh(positions, indices, overhang_threshold_deg);
    serde_wasm_bindgen::to_value(&report)
        .map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

#[wasm_bindgen]
pub fn slice_mesh_streaming(
    positions: &[f32],
    indices: &[u32],
    config_js: JsValue,
    on_batch: &Function,
) -> Result<JsValue, JsValue> {
    let cfg: WasmSlicerConfig = serde_wasm_bindgen::from_value(config_js)
        .map_err(|e| JsValue::from_str(&format!("Invalid slicer config: {e}")))?;

    let (aligned_pos, clean_idx, report) =
        mesh_repair::repair_and_align_mesh(positions, indices, cfg.overhang_threshold_deg);

    if clean_idx.is_empty() {
        return Err(JsValue::from_str("Mesh contains no valid non-degenerate triangles"));
    }

    let slices = slice_mesh_contours(
        &aligned_pos,
        &clean_idx,
        cfg.layer_height_mm,
        report.bounds.max.z,
    );
    let total_layers = slices.len();

    let tree_plan = if cfg.supports_enabled {
        generate_tree_supports(
            &slices,
            &aligned_pos,
            &clean_idx,
            &TreeSupportConfig {
                max_lean_angle_deg: cfg.tree_branch_angle_deg,
                merge_distance_mm: cfg.tree_merge_distance_mm,
                tip_diameter_mm: cfg.tree_tip_diameter_mm,
                base_flare_diameter_mm: 5.5,
                overhang_threshold_deg: cfg.overhang_threshold_deg,
                support_style: cfg.support_style,
                support_density_percent: cfg.support_density_percent,
            },
            cfg.layer_height_mm,
            cfg.line_width_mm,
            cfg.print_speed_mm_s * 0.85,
        )
    } else {
        tree_support::TreeSupportPlan {
            segments: Vec::new(),
            layer_toolpaths: vec![Vec::new(); total_layers],
            tip_count: 0,
        }
    };

    // Group 3D tree branch segments by layer for progressive ~10-layer streaming
    let mut tree_by_layer: Vec<Vec<usize>> = vec![Vec::new(); total_layers];
    for (idx, seg) in tree_plan.segments.iter().enumerate() {
        let l = seg.layer_index.min(total_layers.saturating_sub(1));
        tree_by_layer[l].push(idx);
    }

    let mut full_gcode = emit_start_gcode(
        cfg.nozzle_temp_c,
        cfg.bed_temp_c,
        cfg.auto_bed_leveling_enabled,
    );
    let mut e_cursor = 0.0f32;
    let mut est_duration_sec = 32.0f32; // start G-code + prime line

    let batch_size = 10usize;
    let fan_pwm = ((cfg.fan_percent.clamp(0.0, 100.0) / 100.0) * 255.0).round() as u32;

    for batch_start in (0..total_layers).step_by(batch_size) {
        let batch_end = (batch_start + batch_size).min(total_layers);
        let mut batch_tree_floats: Vec<f32> = Vec::new();
        let mut batch_toolpath_floats: Vec<f32> = Vec::new();
        let mut batch_gcode = String::new();

        for l in batch_start..batch_end {
            if l == 2 && fan_pwm > 0 {
                batch_gcode.push_str(&format!("M106 S{fan_pwm}\n"));
            }

            let mut segs = Vec::new();
            if l < tree_plan.layer_toolpaths.len() && !tree_plan.layer_toolpaths[l].is_empty() {
                segs.extend_from_slice(&tree_plan.layer_toolpaths[l]);
            }
            plan_layer_toolpaths(
                &slices[l].contours,
                &LayerPlanParams {
                    layer_idx: l,
                    total_layers,
                    z_mm: slices[l].z_mm,
                    line_width_mm: cfg.line_width_mm,
                    layer_height_mm: cfg.layer_height_mm,
                    wall_count: cfg.wall_count,
                    top_bottom_layers: cfg.top_bottom_layers,
                    infill_density_percent: cfg.infill_density_percent,
                    infill_pattern: cfg.infill_pattern,
                    infill_angle_deg: cfg.infill_angle_deg,
                    print_speed_mm_s: cfg.print_speed_mm_s,
                    first_layer_speed_mm_s: cfg.first_layer_speed_mm_s,
                    adhesion_type: cfg.adhesion_type,
                    brim_width_mm: cfg.brim_width_mm,
                },
                &mut segs,
            );

            for &t_idx in &tree_by_layer[l] {
                let ts = &tree_plan.segments[t_idx];
                batch_tree_floats.extend_from_slice(&[
                    ts.x0, ts.y0, ts.z0, ts.r0, ts.x1, ts.y1, ts.z1, ts.r1,
                ]);
            }

            est_duration_sec += 0.55; // Per-layer Z-step & settle overhead
            let mut prev_x = f32::NAN;
            let mut prev_y = f32::NAN;
            for seg in &segs {
                if !prev_x.is_nan() {
                    let jump = ((seg.x0 - prev_x).powi(2) + (seg.y0 - prev_y).powi(2)).sqrt();
                    if jump > 0.6 {
                        est_duration_sec += jump / cfg.travel_speed_mm_s.max(20.0);
                        if jump > 2.5 && cfg.retraction_distance_mm > 0.05 {
                            est_duration_sec += 2.0
                                * (cfg.retraction_distance_mm / cfg.retraction_speed_mm_s.max(10.0));
                        }
                    }
                }
                let d = ((seg.x1 - seg.x0).powi(2) + (seg.y1 - seg.y0).powi(2)).sqrt();
                est_duration_sec += (d / seg.speed_mm_s.max(5.0)) + 0.012;
                prev_x = seg.x1;
                prev_y = seg.y1;
                batch_toolpath_floats.extend_from_slice(&[
                    seg.x0,
                    seg.y0,
                    seg.z0,
                    seg.x1,
                    seg.y1,
                    seg.z1,
                    seg.width_mm,
                    seg.height_mm,
                    seg.feature as u8 as f32,
                    seg.layer_idx as f32,
                ]);
            }

            batch_gcode.push_str(&emit_layer_gcode(
                l,
                &segs,
                cfg.filament_diameter_mm,
                cfg.travel_speed_mm_s,
                cfg.retraction_distance_mm,
                cfg.retraction_speed_mm_s,
                &mut e_cursor,
            ));
        }

        full_gcode.push_str(&batch_gcode);

        // Emit progressive batch back to worker/UI
        let batch_obj = Object::new();
        let tree_arr = Float32Array::from(batch_tree_floats.as_slice());
        let tp_arr = Float32Array::from(batch_toolpath_floats.as_slice());
        let progress = batch_end as f32 / total_layers as f32;

        let _ = Reflect::set(&batch_obj, &JsValue::from_str("progress"), &JsValue::from_f64(progress as f64));
        let _ = Reflect::set(&batch_obj, &JsValue::from_str("layerStart"), &JsValue::from_f64(batch_start as f64));
        let _ = Reflect::set(&batch_obj, &JsValue::from_str("layerEnd"), &JsValue::from_f64((batch_end - 1) as f64));
        let _ = Reflect::set(&batch_obj, &JsValue::from_str("totalLayers"), &JsValue::from_f64(total_layers as f64));
        let _ = Reflect::set(&batch_obj, &JsValue::from_str("treeSegments"), &tree_arr);
        let _ = Reflect::set(&batch_obj, &JsValue::from_str("toolpathSegments"), &tp_arr);
        let _ = Reflect::set(&batch_obj, &JsValue::from_str("gcodeChunk"), &JsValue::from_str(&batch_gcode));

        let args = Array::of1(&batch_obj);
        let _ = on_batch.apply(&JsValue::NULL, &args);
    }

    full_gcode.push_str(emit_end_gcode());

    let summary = SliceSummary {
        total_layers,
        estimated_duration_sec: est_duration_sec,
        estimated_filament_mm: e_cursor + 24.0,
        overhang_ratio: report.overhang_ratio,
        is_watertight: report.is_watertight,
        tree_tip_count: tree_plan.tip_count,
        full_gcode,
    };

    serde_wasm_bindgen::to_value(&summary)
        .map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
}

#[cfg(test)]
mod tests {
    use super::contour_slicer::slice_mesh_contours;
    use super::gcode_emitter::emit_layer_gcode;
    use super::mesh_repair::repair_and_align_mesh;
    use super::toolpath_planner::{
        extrusion_e_delta, plan_layer_toolpaths, AdhesionType, InfillPattern, LayerPlanParams,
    };
    use super::tree_support::{generate_tree_supports, TreeSupportConfig};

    fn make_box_mesh(x0: f32, y0: f32, z0: f32, x1: f32, y1: f32, z1: f32) -> (Vec<f32>, Vec<u32>) {
        let positions = vec![
            x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0,
            x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
        ];
        let indices = vec![
            0, 2, 1, 0, 3, 2,
            4, 5, 6, 4, 6, 7,
            0, 1, 5, 0, 5, 4,
            1, 2, 6, 1, 6, 5,
            2, 3, 7, 2, 7, 6,
            3, 0, 4, 3, 4, 7,
        ];
        (positions, indices)
    }

    #[test]
    fn slices_cube_and_generates_gyroid_infill() {
        let (pos, idx) = make_box_mesh(100.0, 100.0, 0.0, 120.0, 120.0, 10.0);
        let (aligned, clean, report) = repair_and_align_mesh(&pos, &idx, 45.0);
        assert!(report.is_watertight);
        let slices = slice_mesh_contours(&aligned, &clean, 0.2, report.bounds.max.z);
        assert_eq!(slices.len(), 50);
        assert_eq!(slices[10].contours.len(), 1);

        let mut segs = Vec::new();
        plan_layer_toolpaths(
            &slices[10].contours,
            &LayerPlanParams {
                layer_idx: 10,
                total_layers: 50,
                z_mm: slices[10].z_mm,
                line_width_mm: 0.44,
                layer_height_mm: 0.2,
                wall_count: 2,
                top_bottom_layers: 4,
                infill_density_percent: 20.0,
                infill_pattern: InfillPattern::Gyroid,
                infill_angle_deg: 45.0,
                print_speed_mm_s: 60.0,
                first_layer_speed_mm_s: 25.0,
                adhesion_type: AdhesionType::Skirt,
                brim_width_mm: 5.0,
            },
            &mut segs,
        );
        assert!(segs.len() > 20);
    }

    #[test]
    fn generates_organic_tree_supports_under_t_cantilever_within_lean_angle() {
        // L/T cantilever: narrow column [104..116] from z=0..20, wide roof [85..135] at z=14..18
        let (p_col, i_col) = make_box_mesh(104.0, 104.0, 0.0, 116.0, 116.0, 14.0);
        let (p_roof, i_roof) = make_box_mesh(86.0, 102.0, 14.0, 134.0, 118.0, 18.0);
        let mut pos = p_col;
        let offset = (pos.len() / 3) as u32;
        pos.extend(p_roof);
        let mut idx = i_col;
        idx.extend(i_roof.iter().map(|&v| v + offset));

        let (aligned, clean, report) = repair_and_align_mesh(&pos, &idx, 45.0);
        let slices = slice_mesh_contours(&aligned, &clean, 0.4, report.bounds.max.z);
        let cfg = TreeSupportConfig::default();
        let plan = generate_tree_supports(&slices, &aligned, &clean, &cfg, 0.4, 0.44, 50.0);

        assert!(plan.tip_count >= 2);
        assert!(!plan.segments.is_empty());
        assert!(
            plan.segments.iter().any(|seg| seg.z1 == 0.0),
            "at least one support foot must ground strictly on build plate z=0.0"
        );

        let max_tan = (cfg.max_lean_angle_deg + 0.5).to_radians().tan();
        for seg in &plan.segments {
            assert!(
                seg.z0 <= 13.9 && seg.z1 >= 0.0,
                "support segment must maintain Z-gap below roof (z=14) and never sink below bed z=0"
            );
            let dz = (seg.z0 - seg.z1).abs().max(0.05);
            let dxy = ((seg.x1 - seg.x0).powi(2) + (seg.y1 - seg.y0).powi(2)).sqrt();
            assert!(dxy / dz <= max_tan + 0.05, "lean angle exceeded limit");
        }
    }

    #[test]
    fn extrusion_volume_matches_filament_cross_section() {
        let e = extrusion_e_delta(10.0, 0.44, 0.2, 1.75);
        // Stadium bead area: ((0.44 - 0.2)*0.2 + pi*0.1^2) * 10 / (pi*0.875^2) ~= 0.3302 mm
        assert!(e > 0.32 && e < 0.34, "unexpected stadium E delta: {e}");
    }

    #[test]
    fn infill_density_scales_monotonically_for_all_patterns() {
        let (pos, idx) = make_box_mesh(95.0, 95.0, 0.0, 125.0, 125.0, 10.0);
        let (aligned, clean, report) = repair_and_align_mesh(&pos, &idx, 45.0);
        let slices = slice_mesh_contours(&aligned, &clean, 0.2, report.bounds.max.z);

        for pattern in [
            InfillPattern::Grid,
            InfillPattern::Honeycomb,
            InfillPattern::Gyroid,
        ] {
            let mut lengths = Vec::new();
            for density in [0.0f32, 20.0, 50.0, 100.0] {
                let mut segs = Vec::new();
                plan_layer_toolpaths(
                    &slices[15].contours,
                    &LayerPlanParams {
                        layer_idx: 15,
                        total_layers: slices.len(),
                        z_mm: slices[15].z_mm,
                        line_width_mm: 0.44,
                        layer_height_mm: 0.2,
                        wall_count: 2,
                        top_bottom_layers: 3,
                        infill_density_percent: density,
                        infill_pattern: pattern,
                        infill_angle_deg: 30.0,
                        print_speed_mm_s: 60.0,
                        first_layer_speed_mm_s: 25.0,
                        adhesion_type: AdhesionType::None,
                        brim_width_mm: 0.0,
                    },
                    &mut segs,
                );
                let infill_len: f32 = segs
                    .iter()
                    .filter(|s| s.feature == super::toolpath_planner::FeatureType::Infill)
                    .map(|s| ((s.x1 - s.x0).powi(2) + (s.y1 - s.y0).powi(2)).sqrt())
                    .sum();
                lengths.push(infill_len);
            }
            assert_eq!(lengths[0], 0.0, "0% infill must emit zero infill paths");
            assert!(
                lengths[1] > lengths[0] && lengths[2] > lengths[1] && lengths[3] > lengths[2],
                "infill path length must increase strictly for {pattern:?}: {lengths:?}"
            );
        }
    }

    #[test]
    fn infill_angle_rotates_emitted_segments_and_gcode_tags_fill() {
        let (pos, idx) = make_box_mesh(95.0, 95.0, 0.0, 125.0, 125.0, 10.0);
        let (aligned, clean, report) = repair_and_align_mesh(&pos, &idx, 45.0);
        let slices = slice_mesh_contours(&aligned, &clean, 0.2, report.bounds.max.z);

        let mut e_cursor = 0.0f32;
        for pattern in [
            InfillPattern::Grid,
            InfillPattern::Honeycomb,
            InfillPattern::Gyroid,
        ] {
            let mut segs0 = Vec::new();
            let mut segs45 = Vec::new();
            let mk_params = |angle_deg: f32| LayerPlanParams {
                layer_idx: 14,
                total_layers: slices.len(),
                z_mm: slices[14].z_mm,
                line_width_mm: 0.44,
                layer_height_mm: 0.2,
                wall_count: 2,
                top_bottom_layers: 3,
                infill_density_percent: 30.0,
                infill_pattern: pattern,
                infill_angle_deg: angle_deg,
                print_speed_mm_s: 60.0,
                first_layer_speed_mm_s: 25.0,
                adhesion_type: AdhesionType::None,
                brim_width_mm: 0.0,
            };
            plan_layer_toolpaths(&slices[14].contours, &mk_params(0.0), &mut segs0);
            plan_layer_toolpaths(&slices[14].contours, &mk_params(45.0), &mut segs45);

            let infill0: Vec<_> = segs0
                .iter()
                .filter(|s| s.feature == super::toolpath_planner::FeatureType::Infill)
                .collect();
            let infill45: Vec<_> = segs45
                .iter()
                .filter(|s| s.feature == super::toolpath_planner::FeatureType::Infill)
                .collect();
            assert!(!infill0.is_empty() && !infill45.is_empty());

            // Check segment set rotates measurably (not identical vertex sets)
            let sig0: f32 = infill0.iter().map(|s| (s.x0 + s.y0 * 1.7).abs()).sum();
            let sig45: f32 = infill45.iter().map(|s| (s.x0 + s.y0 * 1.7).abs()).sum();
            assert!(
                (sig0 - sig45).abs() > 1.0,
                "rotating infill angle must change segment geometry for {pattern:?}"
            );

            let layer_gcode = emit_layer_gcode(14, &segs45, 1.75, 150.0, 4.0, 45.0, &mut e_cursor);
            assert!(
                layer_gcode.contains(";TYPE:FILL"),
                "emitted G-code must tag infill moves with ;TYPE:FILL"
            );
        }
    }

    #[test]
    fn rdp_simplifies_dense_collinear_contours() {
        let mut pts = Vec::new();
        for i in 0..100 {
            pts.push(super::contour_slicer::Point2 {
                x: 90.0 + (i as f32) * 0.4,
                y: 90.0,
            });
        }
        for i in 0..100 {
            pts.push(super::contour_slicer::Point2 {
                x: 130.0,
                y: 90.0 + (i as f32) * 0.4,
            });
        }
        for i in 0..100 {
            pts.push(super::contour_slicer::Point2 {
                x: 130.0 - (i as f32) * 0.4,
                y: 130.0,
            });
        }
        for i in 0..100 {
            pts.push(super::contour_slicer::Point2 {
                x: 90.0,
                y: 130.0 - (i as f32) * 0.4,
            });
        }
        let simplified = super::contour_slicer::simplify_rdp_closed(&pts, 0.04);
        assert!(
            simplified.len() <= 16,
            "RDP must shrink 400 collinear vertices down to sharp corners, got {}",
            simplified.len()
        );
    }

    #[test]
    fn layer_height_controls_exact_layer_count() {
        let (pos, idx) = make_box_mesh(100.0, 100.0, 0.0, 120.0, 120.0, 19.2);
        let (aligned, clean, report) = repair_and_align_mesh(&pos, &idx, 45.0);
        let fine = slice_mesh_contours(&aligned, &clean, 0.12, report.bounds.max.z);
        let coarse = slice_mesh_contours(&aligned, &clean, 0.32, report.bounds.max.z);
        assert_eq!(fine.len(), 160);
        assert_eq!(coarse.len(), 60);
        assert!(!fine.last().unwrap().contours.is_empty());
        assert!(!coarse.last().unwrap().contours.is_empty());
    }
}
