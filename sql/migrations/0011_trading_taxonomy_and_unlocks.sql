-- Migration 0011: Trading Dashboard Taxonomy, 197 Industry Groups & Structural Unlocks
-- Invariant: NSE + BSE Cash Mainboard ordinary equity only (No SME, No ETF)

CREATE TABLE IF NOT EXISTS industry_group_definition (
    group_id VARCHAR PRIMARY KEY,
    group_code VARCHAR NOT NULL UNIQUE,
    group_name VARCHAR NOT NULL,
    parent_sector VARCHAR NOT NULL,
    taxonomy_type VARCHAR NOT NULL CHECK (taxonomy_type IN ('SECTORAL_INDEX', 'INDUSTRY_197', 'THEMATIC_CLUSTER')),
    oneil_group_number INTEGER,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_group_tax ON industry_group_definition(taxonomy_type, parent_sector);

CREATE TABLE IF NOT EXISTS security_industry_group_mapping (
    mapping_id VARCHAR PRIMARY KEY,
    isin VARCHAR NOT NULL REFERENCES security_universe_registry(isin),
    symbol VARCHAR NOT NULL,
    group_id VARCHAR NOT NULL REFERENCES industry_group_definition(group_id),
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    thematic_tags JSON,
    effective_from DATE NOT NULL,
    effective_to DATE,
    reviewed_by VARCHAR NOT NULL DEFAULT 'hamsa-taxonomy-engine',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sec_group ON security_industry_group_mapping(isin, group_id);
CREATE INDEX IF NOT EXISTS idx_sec_group_grp ON security_industry_group_mapping(group_id);

CREATE TABLE IF NOT EXISTS structural_unlock_ledger (
    unlock_id VARCHAR PRIMARY KEY,
    isin VARCHAR NOT NULL REFERENCES security_universe_registry(isin),
    symbol VARCHAR NOT NULL,
    unlock_category VARCHAR NOT NULL CHECK (unlock_category IN (
        'BE_TO_EQ', 'INDEX_INCLUSION', 'SME_TO_MAINBOARD', 'BAND_EXPANSION',
        'ASM_EXIT', 'BSE_TO_NSE_LISTING', 'FNO_INCLUSION', 'LOCKIN_ABSORPTION'
    )),
    from_state VARCHAR NOT NULL,
    to_state VARCHAR NOT NULL,
    circular_date DATE NOT NULL,
    effective_date DATE NOT NULL,
    status VARCHAR NOT NULL CHECK (status IN ('LIVE_UNLOCKED', 'UPCOMING', 'RECENT_ABSORBED')),
    catalyst_note TEXT NOT NULL,
    group_id VARCHAR REFERENCES industry_group_definition(group_id),
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_unlock_date ON structural_unlock_ledger(effective_date, unlock_category);
