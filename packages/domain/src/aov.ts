/**
 * HAMSA-Suite — 5-Check Anatomy of Volume (AOV) Forensics Domain Model
 * Direct TypeScript equivalent of `src/hamsa/domain/aov_forensics.py`.
 */

export interface StockAovInput {
  readonly isin: string;
  readonly symbol: string;
  readonly closePrice: number;
  readonly vwapPrice: number;
  readonly totalTradedShares: number;
  readonly deliverableShares: number;
  readonly avgDeliverableShares20d: number;
  readonly realLooseFloatShares: number;
  readonly prevQuarterPublicShareholders: number;
  readonly currQuarterPublicShareholders: number;
  readonly isCircuitLocked?: boolean;
}

export interface ComputedStockAovMetrics extends StockAovInput {
  readonly closeAboveVwap: boolean;
  readonly realDeliveryValueCr: number;
  readonly deliveryMultiple20d: number;
  readonly rejectedFakeVolumeShares: number;
  readonly fakeVolumeRatioPct: number;
  readonly daysOfLooseFloatRemaining: number;
  readonly shareholderCountTrend: 'decreasing' | 'increasing' | 'stable';
}

export interface GroupAovSummary {
  readonly groupId: string;
  readonly constituentCount: number;
  readonly totalRealDeliveryValueCr: number;
  readonly avgDeliveryMultiple20d: number;
  readonly pctStocksClosingAboveVwap: number;
  readonly avgRejectedFakeVolumePct: number;
  readonly medianDaysOfLooseFloat: number;
}

export function computeStockAovMetrics(input: StockAovInput): ComputedStockAovMetrics {
  const closeAboveVwap = input.closePrice >= input.vwapPrice;
  const realDeliveryValueCr = Number(
    ((input.deliverableShares * input.vwapPrice) / 10_000_000).toFixed(2),
  );
  const deliveryMultiple20d =
    input.avgDeliverableShares20d > 0
      ? Number((input.deliverableShares / input.avgDeliverableShares20d).toFixed(2))
      : 0.0;
  const rejectedFakeVolumeShares = Math.max(0, input.totalTradedShares - input.deliverableShares);
  const fakeVolumeRatioPct =
    input.totalTradedShares > 0
      ? Number(((rejectedFakeVolumeShares / input.totalTradedShares) * 100.0).toFixed(1))
      : 0.0;
  const daysOfLooseFloatRemaining =
    input.deliverableShares > 0
      ? Number((input.realLooseFloatShares / input.deliverableShares).toFixed(1))
      : 999.0;

  let shareholderCountTrend: 'decreasing' | 'increasing' | 'stable' = 'stable';
  if (input.prevQuarterPublicShareholders > 0) {
    const changePct =
      ((input.currQuarterPublicShareholders - input.prevQuarterPublicShareholders) /
        input.prevQuarterPublicShareholders) *
      100.0;
    if (changePct < -1.0) {
      shareholderCountTrend = 'decreasing';
    } else if (changePct > 1.0) {
      shareholderCountTrend = 'increasing';
    }
  }

  return {
    ...input,
    isCircuitLocked: input.isCircuitLocked ?? false,
    closeAboveVwap,
    realDeliveryValueCr,
    deliveryMultiple20d,
    rejectedFakeVolumeShares,
    fakeVolumeRatioPct,
    daysOfLooseFloatRemaining,
    shareholderCountTrend,
  };
}

export function aggregateGroupAov(
  groupId: string,
  stocks: readonly ComputedStockAovMetrics[],
): GroupAovSummary {
  const active = stocks.filter((s) => !s.isCircuitLocked);
  if (active.length === 0) {
    return {
      groupId,
      constituentCount: 0,
      totalRealDeliveryValueCr: 0.0,
      avgDeliveryMultiple20d: 0.0,
      pctStocksClosingAboveVwap: 0.0,
      avgRejectedFakeVolumePct: 0.0,
      medianDaysOfLooseFloat: 0.0,
    };
  }

  const n = active.length;
  const totalDelivCr = active.reduce((acc, s) => acc + s.realDeliveryValueCr, 0);
  const avgMult = active.reduce((acc, s) => acc + s.deliveryMultiple20d, 0) / n;
  const aboveVwapCount = active.filter((s) => s.closeAboveVwap).length;
  const pctAboveVwap = (aboveVwapCount / n) * 100.0;
  const avgFakePct = active.reduce((acc, s) => acc + s.fakeVolumeRatioPct, 0) / n;

  const sortedFloatDays = active
    .map((s) => s.daysOfLooseFloatRemaining)
    .sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  const medianFloat =
    n % 2 === 1
      ? sortedFloatDays[mid]!
      : (sortedFloatDays[mid - 1]! + sortedFloatDays[mid]!) / 2.0;

  return {
    groupId,
    constituentCount: n,
    totalRealDeliveryValueCr: Number(totalDelivCr.toFixed(2)),
    avgDeliveryMultiple20d: Number(avgMult.toFixed(2)),
    pctStocksClosingAboveVwap: Number(pctAboveVwap.toFixed(1)),
    avgRejectedFakeVolumePct: Number(avgFakePct.toFixed(1)),
    medianDaysOfLooseFloat: Number(medianFloat.toFixed(1)),
  };
}
