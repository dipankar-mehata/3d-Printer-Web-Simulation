use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Vec3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Aabb {
    pub min: Vec3,
    pub max: Vec3,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeshValidationReport {
    pub vertex_count: usize,
    pub triangle_count: usize,
    pub is_watertight: bool,
    pub degenerate_removed: usize,
    pub overhang_ratio: f32,
    pub bounds: Aabb,
}

/// Validates triangle buffers, drops degenerate triangles, aligns minZ to 0.0,
/// and computes overhang ratio against `overhang_threshold_deg`.
pub fn repair_and_align_mesh(
    positions: &[f32],
    indices: &[u32],
    overhang_threshold_deg: f32,
) -> (Vec<f32>, Vec<u32>, MeshValidationReport) {
    let vertex_count = positions.len() / 3;
    if vertex_count == 0 || indices.len() < 3 {
        let zero = Vec3 { x: 0.0, y: 0.0, z: 0.0 };
        return (
            Vec::new(),
            Vec::new(),
            MeshValidationReport {
                vertex_count: 0,
                triangle_count: 0,
                is_watertight: false,
                degenerate_removed: 0,
                overhang_ratio: 0.0,
                bounds: Aabb { min: zero, max: zero },
            },
        );
    }

    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut min_z = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut max_z = f32::NEG_INFINITY;

    for chunk in positions.chunks_exact(3) {
        min_x = min_x.min(chunk[0]);
        min_y = min_y.min(chunk[1]);
        min_z = min_z.min(chunk[2]);
        max_x = max_x.max(chunk[0]);
        max_y = max_y.max(chunk[1]);
        max_z = max_z.max(chunk[2]);
    }

    let mut aligned_positions = Vec::with_capacity(positions.len());
    for chunk in positions.chunks_exact(3) {
        aligned_positions.push(chunk[0]);
        aligned_positions.push(chunk[1]);
        aligned_positions.push(chunk[2] - min_z);
    }

    let mut clean_indices = Vec::with_capacity(indices.len());
    let mut degenerate_removed = 0usize;
    let mut total_area = 0.0f32;
    let mut overhang_area = 0.0f32;
    let cos_limit = (90.0f32 - overhang_threshold_deg.clamp(5.0, 85.0))
        .to_radians()
        .cos();

    // Directed half-edge check (skipped above 80k non-indexed tris to avoid giant HashMap allocations on heavy STLs)
    let raw_tri_count = indices.len() / 3;
    let check_edges = raw_tri_count <= 80_000;
    use std::collections::HashMap;
    let mut directed_edges: HashMap<(u32, u32), i32> = if check_edges {
        HashMap::with_capacity(indices.len())
    } else {
        HashMap::new()
    };

    for tri in indices.chunks_exact(3) {
        let i0 = tri[0] as usize;
        let i1 = tri[1] as usize;
        let i2 = tri[2] as usize;
        if i0 >= vertex_count || i1 >= vertex_count || i2 >= vertex_count {
            degenerate_removed += 1;
            continue;
        }
        if i0 == i1 || i1 == i2 || i2 == i0 {
            degenerate_removed += 1;
            continue;
        }
        let p0 = [
            aligned_positions[i0 * 3],
            aligned_positions[i0 * 3 + 1],
            aligned_positions[i0 * 3 + 2],
        ];
        let p1 = [
            aligned_positions[i1 * 3],
            aligned_positions[i1 * 3 + 1],
            aligned_positions[i1 * 3 + 2],
        ];
        let p2 = [
            aligned_positions[i2 * 3],
            aligned_positions[i2 * 3 + 1],
            aligned_positions[i2 * 3 + 2],
        ];
        let ux = p1[0] - p0[0];
        let uy = p1[1] - p0[1];
        let uz = p1[2] - p0[2];
        let vx = p2[0] - p0[0];
        let vy = p2[1] - p0[1];
        let vz = p2[2] - p0[2];

        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        let area2 = (nx * nx + ny * ny + nz * nz).sqrt();
        if area2 < 1e-8 {
            degenerate_removed += 1;
            continue;
        }

        let area = 0.5 * area2;
        total_area += area;
        let down_dot = -nz / area2;
        if down_dot > cos_limit && p0[2].min(p1[2]).min(p2[2]) > 0.25 {
            overhang_area += area;
        }

        clean_indices.push(tri[0]);
        clean_indices.push(tri[1]);
        clean_indices.push(tri[2]);

        if check_edges {
            for &(a, b) in &[(tri[0], tri[1]), (tri[1], tri[2]), (tri[2], tri[0])] {
                let key = if a < b { (a, b) } else { (b, a) };
                let delta = if a < b { 1 } else { -1 };
                *directed_edges.entry(key).or_insert(0) += delta;
            }
        }
    }

    let is_watertight = if check_edges {
        !clean_indices.is_empty() && directed_edges.values().all(|&v| v == 0)
    } else {
        !clean_indices.is_empty()
    };
    let overhang_ratio = if total_area > 0.0 {
        overhang_area / total_area
    } else {
        0.0
    };

    let report = MeshValidationReport {
        vertex_count,
        triangle_count: clean_indices.len() / 3,
        is_watertight,
        degenerate_removed,
        overhang_ratio,
        bounds: Aabb {
            min: Vec3 {
                x: min_x,
                y: min_y,
                z: 0.0,
            },
            max: Vec3 {
                x: max_x,
                y: max_y,
                z: max_z - min_z,
            },
        },
    };

    (aligned_positions, clean_indices, report)
}
