import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  color,
  dot,
  float,
  mix,
  normalWorld,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';

export interface OverhangMaterialBundle {
  material: MeshStandardNodeMaterial;
  uOverhangSinLimit: { value: number };
  uOverhangEnabled: { value: number };
  uBaseColor: { value: THREE.Color };
  uWarpFactor: { value: number };
  uSagFactor: { value: number };
  setThresholdDeg: (deg: number) => void;
  setOverhangHighlight: (enabled: boolean) => void;
  setPolymerColor: (hex: number) => void;
}

/**
 * Studio matte resin / monochromatic overhang shader (TSL WebGPU + WebGL2).
 * Displays clean studio clay by default in Prepare mode, revealing subtle muted
 * terracotta overhang zones only when overhang/support inspection is active.
 */
export function createPartOverhangMaterial(initialThresholdDeg = 45): OverhangMaterialBundle {
  const sinLimit = Math.sin(
    THREE.MathUtils.degToRad(THREE.MathUtils.clamp(initialThresholdDeg, 5, 85)),
  );
  const uOverhangSinLimit = uniform(sinLimit);
  const uOverhangEnabled = uniform(0.0);
  const uBaseColor = uniform(new THREE.Color(0xd4d4d8));
  const uWarpFactor = uniform(0.0);
  const uSagFactor = uniform(0.0);

  const downDir = vec3(0, -1, 0);
  const overhangDot = dot(normalWorld.normalize(), downDir);

  // Exclude flat underside sitting directly on the build plate (y <= 0.35 mm)
  const aboveBedMask = smoothstep(float(0.25), float(0.65), positionWorld.y);
  const overhangRaw = smoothstep(
    uOverhangSinLimit.sub(float(0.03)),
    uOverhangSinLimit.add(float(0.03)),
    overhangDot,
  );
  const overhangMask = overhangRaw.mul(aboveBedMask).mul(uOverhangEnabled);

  // Restrained desaturated amber/terracotta tone (no neon highlights)
  const alertColor = color(0xb45309);
  const blendedColor = mix(uBaseColor, alertColor, overhangMask.mul(0.62));

  const cornerDist = positionLocal.x.mul(positionLocal.x).add(positionLocal.z.mul(positionLocal.z)).sqrt();
  const baseDecay = smoothstep(float(12.0), float(0.0), positionWorld.y);
  const warpLift = cornerDist.mul(float(0.08)).mul(uWarpFactor).mul(baseDecay);
  const sagDrop = sin(positionLocal.x.mul(0.35))
    .mul(float(0.45))
    .mul(overhangRaw)
    .mul(aboveBedMask)
    .mul(uSagFactor);

  const displacedPosition = positionLocal.add(vec3(0, warpLift.sub(sagDrop.abs()), 0));

  const material = new MeshStandardNodeMaterial({
    roughness: 0.48,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  material.colorNode = blendedColor;
  material.emissiveNode = alertColor.mul(overhangMask.mul(0.06));
  material.positionNode = displacedPosition;

  return {
    material,
    uOverhangSinLimit,
    uOverhangEnabled,
    uBaseColor,
    uWarpFactor,
    uSagFactor,
    setThresholdDeg: (deg: number) => {
      uOverhangSinLimit.value = Math.sin(
        THREE.MathUtils.degToRad(THREE.MathUtils.clamp(deg, 5, 85)),
      );
    },
    setOverhangHighlight: (enabled: boolean) => {
      uOverhangEnabled.value = enabled ? 1.0 : 0.0;
    },
    setPolymerColor: (hex: number) => {
      uBaseColor.value.setHex(hex);
    },
  };
}

export const POLYMER_COLORS: Record<string, number> = {
  PLA: 0xd4d4d8,
  PETG: 0xcbd5e1,
  ABS: 0xd6d3d1,
  TPU: 0xa1a1aa,
};
