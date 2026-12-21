-- Migration 0012: Quarterly Shareholding Pattern (SHP) & Real Loose Float Forensics Ledger
-- Supports Check #4 (Days of Real Loose Float Remaining) and Check #5 (Public Shareholder Count Trend)
-- Invariant: NSE + BSE Cash Mainboard ordinary equity only (No SME, No ETF)

CREATE TABLE IF NOT EXISTS shareholding_pattern_revision (
    shp_revision_id VARCHAR PRIMARY KEY,
    isin VARCHAR NOT NULL REFERENCES security_universe_registry(isin),
    symbol VARCHAR NOT NULL,
    quarter_end DATE NOT NULL,
    total_outstanding_shares BIGINT NOT NULL CHECK (total_outstanding_shares > 0),
    promoter_shares BIGINT NOT NULL CHECK (promoter_shares >= 0),
    promoter_pledged_shares BIGINT NOT NULL DEFAULT 0 CHECK (promoter_pledged_shares >= 0),
    fii_fpi_shares BIGINT NOT NULL DEFAULT 0 CHECK (fii_fpi_shares >= 0),
    dii_mf_insurance_shares BIGINT NOT NULL DEFAULT 0 CHECK (dii_mf_insurance_shares >= 0),
    sticky_anchor_body_corp_shares BIGINT NOT NULL DEFAULT 0 CHECK (sticky_anchor_body_corp_shares >= 0),
    real_loose_float_shares BIGINT NOT NULL CHECK (real_loose_float_shares >= 0),
    public_retail_hni_shareholders_count INTEGER NOT NULL CHECK (public_retail_hni_shareholders_count >= 0),
    published_at TIMESTAMP WITH TIME ZONE NOT NULL,
    source_document_id VARCHAR REFERENCES source_document_revision(source_document_id),
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shp_isin_quarter ON shareholding_pattern_revision(isin, quarter_end);
CREATE INDEX IF NOT EXISTS idx_shp_symbol_quarter ON shareholding_pattern_revision(symbol, quarter_end);
