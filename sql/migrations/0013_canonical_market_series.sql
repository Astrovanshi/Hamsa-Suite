-- Migration 0013: Canonical Market Series, Corporate Action Adjustments, Cap Tiers & Benchmark Indices
-- Invariant: NSE + BSE Cash Mainboard ordinary equity only (`INE` with `substr(isin, 8, 2) == '01'`)

CREATE TABLE IF NOT EXISTS eligible_universe (
    isin VARCHAR PRIMARY KEY,
    symbol VARCHAR NOT NULL UNIQUE,
    company_name VARCHAR NOT NULL,
    exchange VARCHAR NOT NULL,
    series VARCHAR NOT NULL,
    issued_shares BIGINT NOT NULL,
    face_value_inr DOUBLE NOT NULL,
    first_session_date DATE,
    latest_session_date DATE,
    history_sessions INTEGER NOT NULL,
    min_history_ok BOOLEAN NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_elig_univ_sym ON eligible_universe(symbol, min_history_ok);

CREATE TABLE IF NOT EXISTS corporate_action_events (
    event_id VARCHAR PRIMARY KEY,
    symbol VARCHAR NOT NULL,
    isin VARCHAR NOT NULL,
    ex_date DATE NOT NULL,
    prior_date DATE,
    prior_close DOUBLE,
    bhav_prev_close DOUBLE,
    ex_open DOUBLE NOT NULL,
    ex_close DOUBLE NOT NULL,
    raw_open_ratio DOUBLE,
    snapped_ratio DOUBLE,
    resolution_status VARCHAR NOT NULL,
    master_note VARCHAR
);

CREATE INDEX IF NOT EXISTS idx_ca_events_sym_dt ON corporate_action_events(symbol, ex_date);

CREATE TABLE IF NOT EXISTS daily_adjusted_series (
    symbol VARCHAR NOT NULL,
    isin VARCHAR NOT NULL,
    trade_date DATE NOT NULL,
    raw_open DOUBLE NOT NULL,
    raw_high DOUBLE NOT NULL,
    raw_low DOUBLE NOT NULL,
    raw_close DOUBLE NOT NULL,
    bhav_prev_close DOUBLE,
    adj_factor DOUBLE NOT NULL,
    adj_open DOUBLE NOT NULL,
    adj_high DOUBLE NOT NULL,
    adj_low DOUBLE NOT NULL,
    adj_close DOUBLE NOT NULL,
    adj_vwap DOUBLE NOT NULL,
    daily_return_pct DOUBLE,
    event_status VARCHAR NOT NULL,
    volume BIGINT NOT NULL,
    turnover_cr DOUBLE NOT NULL,
    delivery_qty BIGINT,
    delivery_value_cr DOUBLE,
    issued_shares BIGINT NOT NULL,
    daily_market_cap_cr DOUBLE NOT NULL,
    PRIMARY KEY (symbol, trade_date)
);

CREATE INDEX IF NOT EXISTS idx_adj_series_dt ON daily_adjusted_series(trade_date, symbol);

CREATE TABLE IF NOT EXISTS daily_cap_tiers (
    symbol VARCHAR NOT NULL,
    isin VARCHAR NOT NULL,
    as_of_date DATE NOT NULL,
    mcap_20d_avg_cr DOUBLE NOT NULL,
    mcap_rank INTEGER NOT NULL,
    prior_mcap_rank INTEGER NOT NULL,
    cap_tier VARCHAR NOT NULL CHECK (cap_tier IN ('LARGECAP_100', 'MIDCAP_150', 'SMALLCAP_250', 'MICROCAP_250', 'NANO_TAIL')),
    median_turnover_20d_cr DOUBLE NOT NULL,
    min_history_ok BOOLEAN NOT NULL,
    PRIMARY KEY (symbol, as_of_date)
);

CREATE INDEX IF NOT EXISTS idx_cap_tiers_tier ON daily_cap_tiers(as_of_date, cap_tier, mcap_rank);

CREATE TABLE IF NOT EXISTS benchmark_index_series (
    benchmark_code VARCHAR NOT NULL,
    trade_date DATE NOT NULL,
    constituent_count INTEGER NOT NULL,
    null_return_count INTEGER NOT NULL,
    daily_return_pct DOUBLE NOT NULL,
    index_level DOUBLE NOT NULL,
    PRIMARY KEY (benchmark_code, trade_date)
);
