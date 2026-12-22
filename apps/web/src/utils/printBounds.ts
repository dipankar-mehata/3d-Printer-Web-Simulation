import type { PrinterProcessType } from '@lab/protocol';

export interface PrintBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  height: number;
  marginMm: number;
}

export const PRINT_BOUNDS: Record<PrinterProcessType, PrintBounds> = {
  fdm: {
    minX: 0,
    maxX: 220,
    minY: 0,
    maxY: 220,
    minZ: 0,
    maxZ: 250,
    width: 220,
    depth: 220,
    height: 250,
    marginMm: 5,
  },
  sls: {
    minX: 0,
    maxX: 200,
    minY: 0,
    maxY: 200,
    minZ: 0,
    maxZ: 220,
    width: 200,
    depth: 200,
    height: 220,
    marginMm: 5,
  },
  sla: {
    minX: 0,
    maxX: 192,
    minY: 0,
    maxY: 120,
    minZ: 0,
    maxZ: 200,
    width: 192,
    depth: 120,
    height: 200,
    marginMm: 4,
  },
};

export function getSafePrintBounds(process: PrinterProcessType): PrintBounds {
  return PRINT_BOUNDS[process] ?? PRINT_BOUNDS.fdm;
}

export function isBoxInsidePrintBounds(
  boundsMm: [number, number, number, number, number, number],
  process: PrinterProcessType,
  tol = 0.5,
): boolean {
  const b = getSafePrintBounds(process);
  return (
    boundsMm[0] >= b.minX - tol &&
    boundsMm[3] <= b.maxX + tol &&
    boundsMm[1] >= b.minY - tol &&
    boundsMm[4] <= b.maxY + tol &&
    boundsMm[2] >= b.minZ - tol &&
    boundsMm[5] <= b.maxZ + tol
  );
}

export function clampAxisPosition(
  x: number,
  y: number,
  z: number,
  process: PrinterProcessType,
): [number, number, number] {
  const b = getSafePrintBounds(process);
  return [
    Math.max(b.minX + b.marginMm, Math.min(b.maxX - b.marginMm, x)),
    Math.max(b.minY + b.marginMm, Math.min(b.maxY - b.marginMm, y)),
    Math.max(b.minZ, Math.min(b.maxZ, z)),
  ];
}

export function computeAutoFitTransform(
  boundsMm: [number, number, number, number, number, number],
  process: PrinterProcessType,
): { positionMm: [number, number, number]; uniformScale: number } {
  const b = getSafePrintBounds(process);
  const sizeX = Math.max(0.1, boundsMm[3] - boundsMm[0]);
  const sizeY = Math.max(0.1, boundsMm[4] - boundsMm[1]);
  const sizeZ = Math.max(0.1, boundsMm[5] - boundsMm[2]);
  const maxW = b.width * 0.95;
  const maxD = b.depth * 0.95;
  const maxH = b.height * 0.95;
  const uniformScale = Math.min(1, maxW / sizeX, maxD / sizeY, maxH / sizeZ);
  return {
    positionMm: [b.width * 0.5, b.depth * 0.5, 0],
    uniformScale,
  };
}
