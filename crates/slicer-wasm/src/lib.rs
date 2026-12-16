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
use tree_support::{generate_tree_supports, TreeSupportConfig};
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
    pub print_speed_mm_s: f32,
    pub travel_speed_mm_s: f32,
    pub first_layer_speed_mm_s: f32,
    pub nozzle_temp_c: f32,
    pub bed_temp_c: f32,
    pub fan_percent: f32,
    pub retraction_distance_mm: f32,
    pub retraction_speed_mm_s: f32,
    pub adhesion_type: AdhesionType,
    pub brim_width_mm: f32,
    pub supports_enabled: bool,
    pub overhang_threshold_deg: f32,
    pub tree_branch_angle_deg: f32,
    pub tree_merge_distance_mm: f32,
    pub tree_tip_diameter_mm: f32,
    pub filament_diameter_mm: f32,
    pub auto_bed_leveling_enabled: bool,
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

            for seg in &segs {
                let d = ((seg.x1 - seg.x0).powi(2) + (seg.y1 - seg.y0).powi(2)).sqrt();
                est_duration_sec += d / seg.speed_mm_s.max(5.0);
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

        let max_tan = (cfg.max_lean_angle_deg + 0.5).to_radians().tan();
        for seg in &plan.segments {
            let dz = (seg.z0 - seg.z1).abs().max(0.05);
            let dxy = ((seg.x1 - seg.x0).powi(2) + (seg.y1 - seg.y0).powi(2)).sqrt();
            assert!(dxy / dz <= max_tan + 0.05, "lean angle exceeded limit");
        }
    }

    #[test]
    fn extrusion_volume_matches_filament_cross_section() {
        let e = extrusion_e_delta(10.0, 0.44, 0.2, 1.75);
        assert!(e > 0.35 && e < 0.38);
    }
}
