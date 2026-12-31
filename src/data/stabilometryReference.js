/**
 * サンプリング周波数 100 Hz による重心動揺検査の基準値データ
 * 出典：浅井正嗣・上田直子・將積日出夫
 * 「サンプリング周波数 100 Hz による重心動揺検査の基準値設定の試み」
 * Equilibrium Res Vol. 80(3): 167-173, 2021（健常成人365名・男女混合・開眼/閉眼各60秒）
 */

export const STABILOMETRY_CITATION =
  '浅井正嗣・上田直子・將積日出夫（Equilibrium Res 80(3): 167-173, 2021 / 健常365名・100Hz・60秒）';

export const AGE_GROUPS = [
  { id: '20-29', label: '20〜29歳', short: '20代' },
  { id: '30-39', label: '30〜39歳', short: '30代' },
  { id: '40-49', label: '40〜49歳', short: '40代' },
  { id: '50-59', label: '50〜59歳', short: '50代' },
  { id: '60-69', label: '60〜69歳', short: '60代' },
  { id: '70-79', label: '70〜79歳', short: '70代' },
  { id: '80+', label: '80歳以上', short: '80代〜' }
];

// 表1・表2・表3（各項目：{ m, sd, upper2sd, lower2sd, p95, p5 }）
export const STABILOMETRY_REF = {
  '20-29': {
    eyes_open: {
      envArea: { m: 3.01, sd: 1.52, upper2sd: 6.04, lower2sd: -0.02, p95: 5.7, p5: 1.15 },
      rmsArea: { m: 1.59, sd: 1.08, upper2sd: 3.76, lower2sd: -0.57, p95: 3.64, p5: 0.49 },
      rectArea: { m: 6.3, sd: 2.99, upper2sd: 12.27, lower2sd: 0.33, p95: 11.38, p5: 2.23 },
      totalPath: { m: 65.41, sd: 16.5, upper2sd: 98.42, lower2sd: 32.41, p95: 89.34, p5: 43.54 },
      unitPath: { m: 1.09, sd: 0.28, upper2sd: 1.64, lower2sd: 0.54, p95: 1.49, p5: 0.73 },
      pathPerArea: { m: 26.32, sd: 12.26, upper2sd: 50.83, lower2sd: 1.81, p95: 48.49, p5: 12.06 }
    },
    eyes_closed: {
      envArea: { m: 4.15, sd: 2.04, upper2sd: 8.22, lower2sd: 0.08, p95: 8.2, p5: 1.61 },
      rmsArea: { m: 1.84, sd: 1.25, upper2sd: 4.33, lower2sd: -0.65, p95: 3.82, p5: 0.6 },
      rectArea: { m: 8.7, sd: 4.6, upper2sd: 17.91, lower2sd: -0.5, p95: 19.06, p5: 3.34 },
      totalPath: { m: 87.92, sd: 22.92, upper2sd: 133.75, lower2sd: 42.08, p95: 123.08, p5: 60.12 },
      unitPath: { m: 1.47, sd: 0.38, upper2sd: 2.23, lower2sd: 0.7, p95: 2.05, p5: 1.0 },
      pathPerArea: { m: 24.76, sd: 9.63, upper2sd: 44.01, lower2sd: 5.51, p95: 42.39, p5: 12.73 }
    },
    romberg: {
      envArea: { m: 1.51, sd: 0.63, upper2sd: 2.77, lower2sd: 0.26, p95: 2.71, p5: 0.72 },
      totalPath: { m: 1.36, sd: 0.24, upper2sd: 1.84, lower2sd: 0.88, p95: 1.78, p5: 1.03 }
    }
  },
  '30-39': {
    eyes_open: {
      envArea: { m: 2.97, sd: 1.2, upper2sd: 5.36, lower2sd: 0.57, p95: 5.07, p5: 1.54 },
      rmsArea: { m: 1.5, sd: 0.78, upper2sd: 3.05, lower2sd: -0.05, p95: 3.35, p5: 0.73 },
      rectArea: { m: 6.19, sd: 2.75, upper2sd: 11.69, lower2sd: 0.69, p95: 11.26, p5: 3.12 },
      totalPath: { m: 65.4, sd: 16.05, upper2sd: 97.51, lower2sd: 33.3, p95: 91.15, p5: 44.57 },
      unitPath: { m: 1.09, sd: 0.27, upper2sd: 1.63, lower2sd: 0.56, p95: 1.52, p5: 0.74 },
      pathPerArea: { m: 23.93, sd: 6.45, upper2sd: 36.83, lower2sd: 11.03, p95: 35.74, p5: 14.67 }
    },
    eyes_closed: {
      envArea: { m: 3.59, sd: 1.78, upper2sd: 7.14, lower2sd: 0.03, p95: 7.46, p5: 1.27 },
      rmsArea: { m: 1.5, sd: 0.72, upper2sd: 2.93, lower2sd: 0.06, p95: 3.0, p5: 0.59 },
      rectArea: { m: 7.25, sd: 3.64, upper2sd: 14.53, lower2sd: -0.04, p95: 14.16, p5: 2.26 },
      totalPath: { m: 86.1, sd: 27.47, upper2sd: 141.05, lower2sd: 31.15, p95: 132.2, p5: 47.51 },
      unitPath: { m: 1.44, sd: 0.46, upper2sd: 2.35, lower2sd: 0.52, p95: 2.2, p5: 0.79 },
      pathPerArea: { m: 26.87, sd: 7.84, upper2sd: 42.56, lower2sd: 11.18, p95: 40.64, p5: 17.24 }
    },
    romberg: {
      envArea: { m: 1.23, sd: 0.49, upper2sd: 2.22, lower2sd: 0.25, p95: 2.28, p5: 0.66 },
      totalPath: { m: 1.31, sd: 0.28, upper2sd: 1.87, lower2sd: 0.76, p95: 1.77, p5: 0.94 }
    }
  },
  '40-49': {
    eyes_open: {
      envArea: { m: 3.41, sd: 1.7, upper2sd: 6.81, lower2sd: 0.0, p95: 5.88, p5: 1.61 },
      rmsArea: { m: 1.59, sd: 0.8, upper2sd: 3.19, lower2sd: -0.02, p95: 3.16, p5: 0.72 },
      rectArea: { m: 6.88, sd: 3.31, upper2sd: 13.51, lower2sd: 0.25, p95: 13.37, p5: 2.95 },
      totalPath: { m: 79.34, sd: 24.92, upper2sd: 129.17, lower2sd: 29.5, p95: 115.68, p5: 46.98 },
      unitPath: { m: 1.32, sd: 0.42, upper2sd: 2.15, lower2sd: 0.49, p95: 1.93, p5: 0.78 },
      pathPerArea: { m: 25.73, sd: 7.58, upper2sd: 40.89, lower2sd: 10.56, p95: 41.62, p5: 16.02 }
    },
    eyes_closed: {
      envArea: { m: 4.35, sd: 2.24, upper2sd: 8.82, lower2sd: -0.12, p95: 8.86, p5: 1.69 },
      rmsArea: { m: 1.6, sd: 0.8, upper2sd: 3.21, lower2sd: 0.0, p95: 2.82, p5: 0.62 },
      rectArea: { m: 8.52, sd: 4.54, upper2sd: 17.6, lower2sd: -0.56, p95: 15.62, p5: 3.71 },
      totalPath: { m: 109.84, sd: 42.24, upper2sd: 194.31, lower2sd: 25.37, p95: 163.07, p5: 57.18 },
      unitPath: { m: 1.83, sd: 0.7, upper2sd: 3.24, lower2sd: 0.42, p95: 2.72, p5: 0.95 },
      pathPerArea: { m: 28.34, sd: 9.67, upper2sd: 47.67, lower2sd: 9.0, p95: 41.58, p5: 14.96 }
    },
    romberg: {
      envArea: { m: 1.36, sd: 0.64, upper2sd: 2.63, lower2sd: 0.09, p95: 2.33, p5: 0.7 },
      totalPath: { m: 1.4, sd: 0.38, upper2sd: 2.15, lower2sd: 0.64, p95: 2.24, p5: 1.01 }
    }
  },
  '50-59': {
    eyes_open: {
      envArea: { m: 3.24, sd: 1.51, upper2sd: 6.25, lower2sd: 0.22, p95: 5.86, p5: 1.39 },
      rmsArea: { m: 1.55, sd: 0.82, upper2sd: 3.2, lower2sd: -0.1, p95: 3.04, p5: 0.66 },
      rectArea: { m: 6.74, sd: 3.39, upper2sd: 13.53, lower2sd: -0.04, p95: 12.29, p5: 2.62 },
      totalPath: { m: 75.18, sd: 19.91, upper2sd: 115.0, lower2sd: 35.36, p95: 106.64, p5: 45.17 },
      unitPath: { m: 1.25, sd: 0.33, upper2sd: 1.92, lower2sd: 0.59, p95: 1.78, p5: 0.75 },
      pathPerArea: { m: 26.68, sd: 9.42, upper2sd: 45.53, lower2sd: 7.83, p95: 41.31, p5: 13.84 }
    },
    eyes_closed: {
      envArea: { m: 4.28, sd: 2.5, upper2sd: 9.27, lower2sd: -0.72, p95: 6.97, p5: 1.68 },
      rmsArea: { m: 1.62, sd: 0.88, upper2sd: 3.37, lower2sd: -0.14, p95: 2.57, p5: 0.69 },
      rectArea: { m: 8.92, sd: 5.65, upper2sd: 20.22, lower2sd: -2.37, p95: 17.93, p5: 3.28 },
      totalPath: { m: 104.13, sd: 31.3, upper2sd: 166.72, lower2sd: 41.53, p95: 154.72, p5: 59.12 },
      unitPath: { m: 1.74, sd: 0.52, upper2sd: 2.78, lower2sd: 0.69, p95: 2.58, p5: 0.99 },
      pathPerArea: { m: 28.39, sd: 9.66, upper2sd: 47.71, lower2sd: 9.06, p95: 46.81, p5: 17.02 }
    },
    romberg: {
      envArea: { m: 1.37, sd: 0.52, upper2sd: 2.41, lower2sd: 0.32, p95: 2.16, p5: 0.72 },
      totalPath: { m: 1.39, sd: 0.27, upper2sd: 1.93, lower2sd: 0.85, p95: 1.76, p5: 1.04 }
    }
  },
  '60-69': {
    eyes_open: {
      envArea: { m: 3.77, sd: 1.43, upper2sd: 6.63, lower2sd: 0.9, p95: 6.11, p5: 2.27 },
      rmsArea: { m: 1.71, sd: 0.75, upper2sd: 3.22, lower2sd: 0.2, p95: 2.94, p5: 1.02 },
      rectArea: { m: 7.7, sd: 3.35, upper2sd: 14.41, lower2sd: 0.99, p95: 13.36, p5: 4.28 },
      totalPath: { m: 87.87, sd: 23.49, upper2sd: 134.85, lower2sd: 40.89, p95: 116.76, p5: 59.93 },
      unitPath: { m: 1.46, sd: 0.39, upper2sd: 2.25, lower2sd: 0.68, p95: 1.95, p5: 1.0 },
      pathPerArea: { m: 25.25, sd: 8.13, upper2sd: 41.5, lower2sd: 9.0, p95: 35.23, p5: 13.89 }
    },
    eyes_closed: {
      envArea: { m: 5.3, sd: 2.46, upper2sd: 10.22, lower2sd: 0.38, p95: 9.83, p5: 2.42 },
      rmsArea: { m: 1.89, sd: 0.88, upper2sd: 3.64, lower2sd: 0.14, p95: 3.42, p5: 0.84 },
      rectArea: { m: 10.68, sd: 5.49, upper2sd: 21.67, lower2sd: -0.3, p95: 18.19, p5: 4.91 },
      totalPath: { m: 128.01, sd: 40.82, upper2sd: 209.65, lower2sd: 46.37, p95: 204.58, p5: 78.11 },
      unitPath: { m: 2.13, sd: 0.68, upper2sd: 3.49, lower2sd: 0.77, p95: 3.41, p5: 1.3 },
      pathPerArea: { m: 27.04, sd: 9.02, upper2sd: 45.08, lower2sd: 9.0, p95: 40.68, p5: 15.81 }
    },
    romberg: {
      envArea: { m: 1.44, sd: 0.51, upper2sd: 2.45, lower2sd: 0.42, p95: 2.22, p5: 0.78 },
      totalPath: { m: 1.46, sd: 0.28, upper2sd: 2.02, lower2sd: 0.9, p95: 1.95, p5: 1.05 }
    }
  },
  '70-79': {
    eyes_open: {
      envArea: { m: 4.84, sd: 2.6, upper2sd: 10.05, lower2sd: -0.36, p95: 9.87, p5: 1.89 },
      rmsArea: { m: 2.01, sd: 1.1, upper2sd: 4.22, lower2sd: -0.19, p95: 4.14, p5: 0.71 },
      rectArea: { m: 9.62, sd: 4.89, upper2sd: 19.39, lower2sd: -0.15, p95: 19.64, p5: 3.33 },
      totalPath: { m: 102.21, sd: 32.98, upper2sd: 168.18, lower2sd: 36.24, p95: 148.67, p5: 57.01 },
      unitPath: { m: 1.7, sd: 0.55, upper2sd: 2.8, lower2sd: 0.6, p95: 2.48, p5: 0.95 },
      pathPerArea: { m: 24.49, sd: 9.03, upper2sd: 42.55, lower2sd: 6.43, p95: 40.67, p5: 12.79 }
    },
    eyes_closed: {
      envArea: { m: 6.84, sd: 4.41, upper2sd: 15.66, lower2sd: -1.98, p95: 16.85, p5: 2.65 },
      rmsArea: { m: 2.6, sd: 1.64, upper2sd: 5.88, lower2sd: -0.68, p95: 6.0, p5: 0.95 },
      rectArea: { m: 13.83, sd: 8.97, upper2sd: 31.77, lower2sd: -4.1, p95: 33.45, p5: 5.39 },
      totalPath: { m: 141.24, sd: 56.33, upper2sd: 253.91, lower2sd: 28.57, p95: 257.39, p5: 68.01 },
      unitPath: { m: 2.35, sd: 0.94, upper2sd: 4.23, lower2sd: 0.48, p95: 4.29, p5: 1.13 },
      pathPerArea: { m: 23.97, sd: 7.65, upper2sd: 39.27, lower2sd: 8.67, p95: 39.27, p5: 13.48 }
    },
    romberg: {
      envArea: { m: 1.53, sd: 0.73, upper2sd: 2.99, lower2sd: 0.07, p95: 2.88, p5: 0.63 },
      totalPath: { m: 1.39, sd: 0.35, upper2sd: 2.1, lower2sd: 0.69, p95: 1.97, p5: 0.95 }
    }
  },
  '80+': {
    eyes_open: {
      envArea: { m: 6.07, sd: 2.81, upper2sd: 11.68, lower2sd: 0.45, p95: 10.23, p5: 3.21 },
      rmsArea: { m: 2.27, sd: 0.96, upper2sd: 4.19, lower2sd: 0.35, p95: 3.84, p5: 1.31 },
      rectArea: { m: 11.83, sd: 5.4, upper2sd: 22.64, lower2sd: 1.02, p95: 18.64, p5: 5.88 },
      totalPath: { m: 127.12, sd: 37.94, upper2sd: 203.0, lower2sd: 51.25, p95: 182.9, p5: 83.08 },
      unitPath: { m: 2.12, sd: 0.63, upper2sd: 3.38, lower2sd: 0.85, p95: 3.05, p5: 1.38 },
      pathPerArea: { m: 23.37, sd: 8.08, upper2sd: 39.52, lower2sd: 7.21, p95: 35.51, p5: 15.85 }
    },
    eyes_closed: {
      envArea: { m: 8.57, sd: 4.27, upper2sd: 17.12, lower2sd: 0.03, p95: 15.01, p5: 3.81 },
      rmsArea: { m: 3.19, sd: 1.49, upper2sd: 6.17, lower2sd: 0.22, p95: 5.55, p5: 1.48 },
      rectArea: { m: 16.44, sd: 8.04, upper2sd: 32.52, lower2sd: 0.36, p95: 29.52, p5: 8.56 },
      totalPath: { m: 184.95, sd: 82.86, upper2sd: 350.66, lower2sd: 19.24, p95: 292.83, p5: 114.22 },
      unitPath: { m: 3.08, sd: 1.38, upper2sd: 5.84, lower2sd: 0.32, p95: 4.88, p5: 1.9 },
      pathPerArea: { m: 23.33, sd: 7.34, upper2sd: 38.01, lower2sd: 8.65, p95: 29.46, p5: 16.54 }
    },
    romberg: {
      envArea: { m: 1.51, sd: 0.68, upper2sd: 2.87, lower2sd: 0.14, p95: 1.98, p5: 0.88 },
      totalPath: { m: 1.44, sd: 0.36, upper2sd: 2.16, lower2sd: 0.72, p95: 1.94, p5: 1.07 }
    }
  }
};

export function getAgeGroupMeta(ageGroupId) {
  return AGE_GROUPS.find((g) => g.id === ageGroupId) || AGE_GROUPS[5];
}

/**
 * 浅井ら（2021）の併用基準（M±2SD および 95%/5%パーセンタイル）で判定
 * - 両基準の範囲内: good（基準範囲内）
 * - 一方のみ範囲外: warn（要注意）
 * - 両基準の範囲外: alert（基準上限超 / 基準下限未満）
 * @param {number} value 計測値
 * @param {{m:number, sd:number, upper2sd:number, lower2sd:number, p95:number, p5:number}} ref 基準オブジェクト
 * @param {'upper' | 'lower'} direction 'upper'＝大きい方が不良, 'lower'＝小さい方が不良
 */
export function evaluateAgainstRef(value, ref, direction = 'upper') {
  if (!ref || !Number.isFinite(value)) {
    return { rank: 'good', label: '参考', barPct: 50 };
  }

  let rank = 'good';
  let label = '基準範囲内';

  if (direction === 'lower') {
    const belowSd = value < ref.lower2sd;
    const belowP5 = value < ref.p5;
    if (belowSd && belowP5) {
      rank = 'alert';
      label = '基準下限未満';
    } else if (belowSd || belowP5) {
      rank = 'warn';
      label = '要注意';
    }
    const maxScale = Math.max(ref.m * 2, ref.p95 * 1.1, 1);
    const barPct = Math.max(0, Math.min(100, (value / maxScale) * 100));
    return { rank, label, barPct, meanPct: Math.max(0, Math.min(100, (ref.m / maxScale) * 100)) };
  }

  const overSd = value > ref.upper2sd;
  const overP95 = value > ref.p95;
  if (overSd && overP95) {
    rank = 'alert';
    label = '基準上限超';
  } else if (overSd || overP95) {
    rank = 'warn';
    label = '要注意';
  }

  const upperRef = Math.max(ref.upper2sd, ref.p95, ref.m * 1.5, 0.1);
  // 平均値 ref.m が 50% の位置になるように線形マッピング（上限付近は約 82%）
  const maxScale = Math.max(upperRef * 1.22, ref.m * 2, 0.2);
  const barPct = Math.max(0, Math.min(100, (value / maxScale) * 100));
  const meanPct = Math.max(0, Math.min(100, (ref.m / maxScale) * 100));
  return { rank, label, barPct, meanPct };
}
