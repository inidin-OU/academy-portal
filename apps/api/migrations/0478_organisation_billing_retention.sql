-- deploy: expand
update platform_retention_plan
set basis = 'applicable accounting requirements § 12: source documents seven years from the end of the financial year (Art. 17(3)(b) GDPR). Records of erased people and organisations are moved to the locked accounting archive, readable only for accounting; then deleted. An erased organisation''s plan, add-on and order rows stay ten years from the end of their financial year, like booking records, with no person in them.'
where kind = 'accounting_records';
