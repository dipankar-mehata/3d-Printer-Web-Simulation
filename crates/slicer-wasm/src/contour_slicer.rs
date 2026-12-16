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

fn point_segment_dist_sq(p: Point2, a: Point2, b: Point2) -> f32 {
    let abx = b.x - a.x;
    let aby = b.y - a.y;
    let len2 = abx * abx + aby * aby;
    if len2 <= 1e-12 {
        return (p.x - a.x).powi(2) + (p.y - a.y).powi(2);
    }
    let t = (((p.x - a.x) * abx + (p.y - a.y) * aby) / len2).clamp(0.0, 1.0);
    let px = a.x + t * abx;
    let py = a.y + t * aby;
    (p.x - px).powi(2) + (p.y - py).powi(2)
}

fn rdp_open_chain(pts: &[Point2], eps_sq: f32) -> Vec<Point2> {
    if pts.len() <= 2 {
        return pts.to_vec();
    }
    let mut keep = vec![false; pts.len()];
    keep[0] = true;
    keep[pts.len() - 1] = true;
    let mut stack: Vec<(usize, usize)> = vec![(0, pts.len() - 1)];

    while let Some((start, end)) = stack.pop() {
        if end <= start + 1 {
            continue;
        }
        let a = pts[start];
        let b = pts[end];
        let mut best_idx = start;
        let mut best_d2 = -1.0f32;
        for i in (start + 1)..end {
            let d2 = point_segment_dist_sq(pts[i], a, b);
            if d2 > best_d2 {
                best_d2 = d2;
                best_idx = i;
            }
        }
        if best_d2 > eps_sq && best_idx > start && best_idx < end {
            keep[best_idx] = true;
            stack.push((start, best_idx));
            stack.push((best_idx, end));
        }
    }

    pts.iter()
        .enumerate()
        .filter_map(|(idx, &pt)| if keep[idx] { Some(pt) } else { None })
        .collect()
}

/// Ramer-Douglas-Peucker closed polygon simplification (epsilon ~0.04 mm) to remove
/// dense collinear vertices on high-poly 100k-1M+ STL slices without losing accuracy.
pub fn simplify_rdp_closed(pts: &[Point2], epsilon_mm: f32) -> Vec<Point2> {
    if pts.len() <= 10 || epsilon_mm <= 0.0 {
        return pts.to_vec();
    }
    let eps_sq = epsilon_mm * epsilon_mm;
    let mut i_min = 0usize;
    let mut i_max = 0usize;
    for (i, p) in pts.iter().enumerate() {
        if p.x < pts[i_min].x || (p.x == pts[i_min].x && p.y < pts[i_min].y) {
            i_min = i;
        }
        if p.x > pts[i_max].x || (p.x == pts[i_max].x && p.y > pts[i_max].y) {
            i_max = i;
        }
    }
    if i_min == i_max {
        return pts.to_vec();
    }

    let n = pts.len();
    let mut chain_a = Vec::new();
    let mut idx = i_min;
    loop {
        chain_a.push(pts[idx]);
        if idx == i_max {
            break;
        }
        idx = (idx + 1) % n;
    }

    let mut chain_b = Vec::new();
    let mut idx2 = i_max;
    loop {
        chain_b.push(pts[idx2]);
        if idx2 == i_min {
            break;
        }
        idx2 = (idx2 + 1) % n;
    }

    let sim_a = rdp_open_chain(&chain_a, eps_sq);
    let sim_b = rdp_open_chain(&chain_b, eps_sq);

    let mut out = Vec::with_capacity(sim_a.len() + sim_b.len());
    out.extend_from_slice(&sim_a[..sim_a.len().saturating_sub(1)]);
    out.extend_from_slice(&sim_b[..sim_b.len().saturating_sub(1)]);
    if out.len() >= 4 && signed_area_2d(&out).abs() > 0.05 {
        out
    } else {
        pts.to_vec()
    }
}

fn coarse_key(p: Point2) -> (i32, i32) {
    ((p.x / 0.15).floor() as i32, (p.y / 0.15).floor() as i32)
}

fn chain_segments_into_loops(segments: &[Seg2]) -> Vec<ContourLoop> {
    if segments.is_empty() {
        return Vec::new();
    }

    let mut start_map: HashMap<(i64, i64), Vec<usize>> = HashMap::with_capacity(segments.len());
    for (idx, seg) in segments.iter().enumerate() {
        start_map.entry(quantize_pt(seg.p0)).or_default().push(idx);
    }

    // Lazily populate coarse 0.15mm grid ONLY if a non-watertight gap fallback is needed -> O(M) worst-case
    let mut coarse_map: Option<HashMap<(i32, i32), Vec<usize>>> = None;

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
                // O(1) 3x3 spatial-grid fallback within 0.1 mm for slightly noisy non-watertight scans
                let last = *pts.last().unwrap();
                let grid = coarse_map.get_or_insert_with(|| {
                    let mut gm: HashMap<(i32, i32), Vec<usize>> = HashMap::with_capacity(segments.len());
                    for (idx_g, seg_g) in segments.iter().enumerate() {
                        if !used[idx_g] {
                            gm.entry(coarse_key(seg_g.p0)).or_default().push(idx_g);
                        }
                    }
                    gm
                });
                let (gx, gy) = coarse_key(last);
                let mut best: Option<(usize, f32)> = None;
                for dy in -1..=1 {
                    for dx in -1..=1 {
                        if let Some(cands) = grid.get(&(gx + dx, gy + dy)) {
                            for &j in cands {
                                if used[j] {
                                    continue;
                                }
                                let cand = segments[j];
                                let d2 = (cand.p0.x - last.x).powi(2) + (cand.p0.y - last.y).powi(2);
                                if d2 < 0.015 && best.map_or(true, |(_, bd)| d2 < bd) {
                                    best = Some((j, d2));
                                }
                            }
                        }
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
                let simplified = simplify_rdp_closed(&pts, 0.04);
                let s_area = signed_area_2d(&simplified);
                if simplified.len() >= 3 && s_area.abs() > 0.05 {
                    loops.push(ContourLoop {
                        points: simplified,
                        is_hole: s_area < 0.0,
                    });
                } else {
                    loops.push(ContourLoop {
                        points: pts,
                        is_hole: area < 0.0,
                    });
                }
            }
        }
    }

    loops
}

/// True O(N + K) Z-interval sweep-line slicer: stores each triangle ONCE in its starting
/// layer bucket and sweeps bottom-up with an O(active) working set + RDP simplification.
pub fn slice_mesh_contours(
    positions: &[f32],
    indices: &[u32],
    layer_height_mm: f32,
    max_z_mm: f32,
) -> Vec<LayerSlice> {
    let lh = layer_height_mm.max(0.05);
    let num_layers = (((max_z_mm as f64 / lh as f64) - 1e-5).ceil() as usize).max(1);
    let tri_count = indices.len() / 3;
    let top_probe_z = (max_z_mm - 0.002).max(0.05 * lh);

    let mut probe_zs = Vec::with_capacity(num_layers);
    for l in 0..num_layers {
        let z_mm = (l as f32 + 0.5) * lh;
        let pz = if l + 1 == num_layers && z_mm >= max_z_mm - 1e-4 {
            top_probe_z.min(z_mm)
        } else {
            z_mm
        };
        probe_zs.push(pz);
    }

    // Step 1: O(N) single insertion into starting layer bucket (never duplicated across all spanned layers)
    let mut start_buckets: Vec<Vec<(f32, usize)>> = vec![Vec::new(); num_layers];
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
        let mut l_start = ((min_z / lh - 0.5).ceil() as isize).max(0) as usize;
        if l_start >= num_layers {
            l_start = num_layers - 1;
        }
        while l_start > 0 && probe_zs[l_start - 1] >= min_z {
            l_start -= 1;
        }
        while l_start < num_layers && probe_zs[l_start] < min_z {
            l_start += 1;
        }
        if l_start < num_layers && max_z >= probe_zs[l_start] {
            start_buckets[l_start].push((max_z, t));
        }
    }

    // Step 2: Bottom-up sweep keeping active triangles in place and swap-removing retired ones
    let mut active: Vec<(f32, usize)> = Vec::new();
    let mut slices = Vec::with_capacity(num_layers);

    for layer_index in 0..num_layers {
        let z_mm = (layer_index as f32 + 0.5) * lh;
        let probe_z = probe_zs[layer_index];

        let arriving = std::mem::take(&mut start_buckets[layer_index]);
        if !arriving.is_empty() {
            active.extend(arriving);
        }

        let mut segs = Vec::with_capacity(active.len().min(4096));
        let mut i = 0usize;
        while i < active.len() {
            let (tri_max_z, t) = active[i];
            if tri_max_z < probe_z {
                active.swap_remove(i);
                continue;
            }
            let i0 = indices[t * 3] as usize;
            let i1 = indices[t * 3 + 1] as usize;
            let i2 = indices[t * 3 + 2] as usize;
            let v0 = [positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]];
            let v1 = [positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]];
            let v2 = [positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]];
            if let Some(seg) = intersect_triangle_z(v0, v1, v2, probe_z) {
                segs.push(seg);
            }
            i += 1;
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
