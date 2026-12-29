'use strict';
const T = ['marketplace_skus', 'tax_referral_rates', 'tax_rate_components', 'sku_details', 'product_series', 'marketplaces', 'company_legal_entities'];
const u = (note, refs = 'Q10') => ({ authority: 'UNKNOWN', refs, note });
module.exports = {
  id: 'B5', md: 'REGIONAL-TAX.md', csv: 'regional-tax-columns.csv', roles: { FINAL: '最終保留' },
  sourceTabs: T, legacyTables: T, tabs: Object.fromEntries(T.map(t => [t, { name: t, role: 'FINAL' }])),
  overrides: {
    marketplace_skus: {
      sku_id: { note: '同一站點同一 SKU 是否只有一列，待核' },
      fx_rate: { meaning: '每日匯率；不是稅率', note: '換算方向（哪一幣別除以哪一幣別）未知' }, fx_rate_date: { meaning: '匯率日期', note: '' },
      auto_regular_price: { note: '是否由匯率換算而來，只依欄名推定' }, auto_minimum_price: { note: '同上' }, auto_msrp: { note: '同上' },
      referral_fee_rate: { meaning: '平台佣金率；不是稅率', note: '與 tax_referral_rates 名稱相近但無關' }
    },
    tax_referral_rates: {
      duty_country: u('是否用它挑出目的地的稅率，待決'), hscode: u('是否為選擇條件待決；不同目的地的編碼可不同'), country_of_origin: u('是否為選擇條件待決'),
      duty_rate: u('與組成明細的關係未知；0.05 或 5 哪一種寫法未知'), vat_rate: u('同 duty_rate'), port_tax_rate: u('同 duty_rate'),
      effective_from: u('多期並存時怎麼選待決'), effective_to: u('截止日當天算不算待決'), declared_currency: { meaning: '申報幣別；不是匯率' },
      vat_no: { refs: 'P-T2', note: '一般畫面不顯示' }, eori_no: { refs: 'P-T2', note: '一般畫面不顯示' }
    },
    tax_rate_components: {
      rate_type: u('值域未知；決定看 rate_value 或 amount_per_unit'), rate_value: u('0.05 或 5 哪一種寫法未知'), effective_from: u('同代碼重疊時怎麼處理待決'), effective_to: u('截止日當天算不算待決'),
      source_url: { meaning: '這筆組成的依據來源' }, component_type: { note: '同類型可以有多列' }
    },
    sku_details: { series: { final: 'LEAVE_AFTER_GATE', gate: 'G-T1', to: 'product_series.series', authority: 'PROPOSAL', refs: 'P-T1' }, base_currency: { note: '價格基準幣別；換匯用，不是稅務用' } }
  },
  additions: {
    tax_referral_rates: [
      { column: 'source_url', final: 'OPTION', meaning: '這列稅率的依據來源；明細表已有同名欄，主表沒有', refs: 'P-T3' },
      { column: 'import_batch_id', final: 'OPTION', meaning: '由哪一次匯入寫入，供追溯', refs: 'P-T3' }
    ]
  }
};
