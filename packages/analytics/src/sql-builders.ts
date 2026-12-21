/**
 * HAMSA-Suite — Canonical SQL Window & Deduplication CTE Builders
 * Direct TypeScript equivalent of:
 * - `src/hamsa/screening/canonical_market_series.py:45-143`
 */

/**
 * Return an explicit SQL allowlist predicate of verified continuous event statuses.
 * Reference: `src/hamsa/screening/canonical_market_series.py:45-61`
 */
export function validRollingEventStatusSql(col = 'event_status'): string {
  const allowed = [
    `${col} = 'NORMAL'`,
    `${col} = 'FIRST_DAY_NORMAL'`,
    `${col} LIKE 'VERIFIED_MASTER_EX_DATE(%'`,
    `${col} LIKE 'VERIFIED_ISIN_AND_EXACT_CAPITAL_SPLIT(%'`,
    `${col} LIKE 'SNAPPED_MASTER(%'`,
  ];
  return `(${col} IS NOT NULL AND (${allowed.join(' OR ')}))`;
}

/**
 * Return a deterministic deduplication + conflict-detection SQL CTE fragment producing `deduped_series`.
 * - Enforces at most one row per `(symbol, trade_date)` before any rolling window runs.
 * - If duplicate rows for `(symbol, trade_date)` have conflicting prices (`min <> max`),
 *   flags `event_status = 'CONFLICTING_DUPLICATE_OBSERVATION'` and `daily_return_pct = NULL`.
 * Reference: `src/hamsa/screening/canonical_market_series.py:83-143`
 */
export function deduplicateAdjustedSeriesCteSql(tableName = 'daily_adjusted_series'): string {
  return `
    raw_dedup_ranked AS (
      SELECT
        *,
        count(*) OVER (PARTITION BY symbol, trade_date) AS _dup_cnt,
        min(adj_close) OVER (PARTITION BY symbol, trade_date) AS _min_ac,
        max(adj_close) OVER (PARTITION BY symbol, trade_date) AS _max_ac,
        min(raw_close) OVER (PARTITION BY symbol, trade_date) AS _min_rc,
        max(raw_close) OVER (PARTITION BY symbol, trade_date) AS _max_rc,
        ROW_NUMBER() OVER (
          PARTITION BY symbol, trade_date
          ORDER BY
            CASE WHEN ${validRollingEventStatusSql('event_status')} THEN 1 ELSE 2 END ASC,
            isin ASC,
            adj_close ASC,
            volume DESC
        ) AS _dup_rn
      FROM ${tableName}
    ),
    deduped_series AS (
      SELECT
        symbol,
        isin,
        trade_date,
        raw_open,
        raw_high,
        raw_low,
        raw_close,
        bhav_prev_close,
        adj_factor,
        adj_open,
        adj_high,
        adj_low,
        adj_close,
        adj_vwap,
        CASE
          WHEN _dup_cnt > 1 AND (_min_ac <> _max_ac OR _min_rc <> _max_rc) THEN NULL
          ELSE daily_return_pct
        END AS daily_return_pct,
        CASE
          WHEN _dup_cnt > 1 AND (_min_ac <> _max_ac OR _min_rc <> _max_rc) THEN 'CONFLICTING_DUPLICATE_OBSERVATION'
          ELSE event_status
        END AS event_status,
        volume,
        turnover_cr,
        delivery_qty,
        delivery_value_cr,
        issued_shares,
        daily_market_cap_cr
      FROM raw_dedup_ranked
      WHERE _dup_rn = 1
    )
  `;
}
