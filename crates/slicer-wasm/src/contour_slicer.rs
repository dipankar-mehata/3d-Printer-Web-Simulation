use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Point2 {
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContourLoop {
    pub points: Vec<Point2>,
    pub is_hole: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayerSlice {
    pub layer_index: usize,
    pub z_mm: f32,
    pub contours: Vec<ContourLoop>,
}

pub fn signed_area_2d(pts: &[Point2]) -> f32 {
    if pts.len() < 3 {
        return 0.0;
    }
    let mut sum = 0.0f32;
    for i in 0..pts.len() {
        let a = pts[i];
        let b = pts[(i + 1) % pts.len()];
        sum += a.x * b.y - b.x * a.y;
    }
    0.5 * sum
}

#[derive(Clone, Copy)]
struct Seg2 {
    p0: Point2,
    p1: Point2,
}

fn quantize_pt(p: Point2) -> (i64, i64) {
    ((p.x * 1000.0).round() as i64, (p.y * 1000.0).round() as i64)
}

fn intersect_triangle_z(
    v0: [f32; 3],
    v1: [f32; 3],
    v2: [f32; 3],
    z: f32,
) -> Option<Seg2> {
    let verts = [v0, v1, v2];
    let d = [v0[2] - z, v1[2] - z, v2[2] - z];

    // Perturb vertices lying exactly on plane z by tiny epsilon to avoid edge degeneracies
    let eps = 1e-5f32;
    let ds = [
        if d[0].abs() < eps { eps } else { d[0] },
        if d[1].abs() < eps { eps } else { d[1] },
        if d[2].abs() < eps { eps } else { d[2] },
    ];

    let mut crossings: [Point2; 2] = [Point2 { x: 0.0, y: 0.0 }; 2];
    let mut count = 0usize;

    for e in 0..3 {
        let a = e;
        let b = (e + 1) % 3;
        if (ds[a] > 0.0) != (ds[b] > 0.0) {
            let t = ds[a] / (ds[a] - ds[b]);
            let px = verts[a][0] + t * (verts[b][0] - verts[a][0]);
            let py = verts[a][1] + t * (verts[b][1] - verts[a][1]);
            if count < 2 {
                crossings[count] = Point2 { x: px, y: py };
                count += 1;
            }
        }
    }

    if count != 2 {
        return None;
    }

    let p0 = crossings[0];
    let p1 = crossings[1];
    if (p1.x - p0.x).powi(2) + (p1.y - p0.y).powi(2) < 1e-8 {
        return None;
    }

    // Orient segment so outward 2D normal (dy, -dx) aligns with triangle XY normal
    let ux = v1[0] - v0[0];
    let uy = v1[1] - v0[1];
    let vx = v2[0] - v0[0];
    let vy = v2[1] - v0[1];
    let uz = v1[2] - v0[2];
    let vz = v2[2] - v0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;

    let seg_dx = p1.x - p0.x;
    let seg_dy = p1.y - p0.y;
    // For CCW contour, outward normal is (seg_dy, -seg_dx)
    if seg_dy * nx + (-seg_dx) * ny >= 0.0 {
        Some(Seg2 { p0, p1 })
    } else {
        Some(Seg2 { p0: p1, p1: p0 })
    }
}

fn chain_segments_into_loops(segments: &[Seg2]) -> Vec<ContourLoop> {
    if segments.is_empty() {
        return Vec::new();
    }

    let mut start_map: HashMap<(i64, i64), Vec<usize>> = HashMap::with_capacity(segments.len());
    for (idx, seg) in segments.iter().enumerate() {
        start_map.entry(quantize_pt(seg.p0)).or_default().push(idx);
    }

    let mut used = vec![false; segments.len()];
    let mut loops = Vec::new();

    for i in 0..segments.len() {
        if used[i] {
            continue;
        }
        used[i] = true;
        let start_key = quantize_pt(segments[i].p0);
        let mut pts = vec![segments[i].p0, segments[i].p1];
        let mut cur_key = quantize_pt(segments[i].p1);

        let max_iters = segments.len() + 2;
        for _ in 0..max_iters {
            if cur_key == start_key {
                break;
            }
            let next_idx = start_map
                .get(&cur_key)
                .and_then(|cands| cands.iter().copied().find(|&idx| !used[idx]));
            if let Some(idx) = next_idx {
                used[idx] = true;
                let seg = segments[idx];
                pts.push(seg.p1);
                cur_key = quantize_pt(seg.p1);
            } else {
                // Nearest small gap fallback within 0.05 mm
                let last = *pts.last().unwrap();
                let mut best: Option<(usize, f32)> = None;
                for (j, cand) in segments.iter().enumerate() {
                    if used[j] {
                        continue;
                    }
                    let d2 = (cand.p0.x - last.x).powi(2) + (cand.p0.y - last.y).powi(2);
                    if d2 < 0.01 && best.map_or(true, |(_, bd)| d2 < bd) {
                        best = Some((j, d2));
                    }
                }
                if let Some((idx, _)) = best {
                    used[idx] = true;
                    pts.push(segments[idx].p1);
                    cur_key = quantize_pt(segments[idx].p1);
                } else {
                    break;
                }
            }
        }

        if pts.len() >= 4 && cur_key == quantize_pt(pts[0]) {
            pts.pop();
        }
        if pts.len() >= 3 {
            let area = signed_area_2d(&pts);
            if area.abs() > 0.05 {
                loops.push(ContourLoop {
                    points: pts,
                    is_hole: area < 0.0,
                });
            }
        }
    }

    loops
}

/// O(N + K) edge-bucket Z-plane slicer across all triangles and layers.
pub fn slice_mesh_contours(
    positions: &[f32],
    indices: &[u32],
    layer_height_mm: f32,
    max_z_mm: f32,
) -> Vec<LayerSlice> {
    let lh = layer_height_mm.max(0.05);
    let num_layers = ((max_z_mm / lh).ceil() as usize).max(1);
    let tri_count = indices.len() / 3;

    // Step 1: O(N) triangle-to-layer bucket assignment
    let mut layer_buckets: Vec<Vec<usize>> = vec![Vec::new(); num_layers];
    for t in 0..tri_count {
        let i0 = indices[t * 3] as usize;
        let i1 = indices[t * 3 + 1] as usize;
        let i2 = indices[t * 3 + 2] as usize;
        let z0 = positions[i0 * 3 + 2];
        let z1 = positions[i1 * 3 + 2];
        let z2 = positions[i2 * 3 + 2];

        let min_z = z0.min(z1).min(z2);
        let max_z = z0.max(z1).max(z2);
        if max_z - min_z < 1e-6 {
            continue;
        }
        let l_start = ((min_z / lh - 0.5).ceil() as isize).max(0) as usize;
        let l_end = ((max_z / lh - 0.5).floor() as isize)
            .min(num_layers as isize - 1)
            .max(-1);
        if l_end >= l_start as isize {
            for l in l_start..=(l_end as usize) {
                layer_buckets[l].push(t);
            }
        }
    }

    // Step 2: O(K) plane intersection and contour chaining per layer
    let mut slices = Vec::with_capacity(num_layers);
    for (layer_index, bucket) in layer_buckets.iter().enumerate() {
        let z_mm = (layer_index as f32 + 0.5) * lh;
        let mut segs = Vec::with_capacity(bucket.len());
        for &t in bucket {
            let i0 = indices[t * 3] as usize;
            let i1 = indices[t * 3 + 1] as usize;
            let i2 = indices[t * 3 + 2] as usize;
            let v0 = [positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]];
            let v1 = [positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]];
            let v2 = [positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]];
            if let Some(seg) = intersect_triangle_z(v0, v1, v2, z_mm) {
                segs.push(seg);
            }
        }
        let contours = chain_segments_into_loops(&segs);
        slices.push(LayerSlice {
            layer_index,
            z_mm,
            contours,
        });
    }

    slices
}
