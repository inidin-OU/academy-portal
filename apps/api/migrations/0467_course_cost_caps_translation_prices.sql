-- deploy: expand (data added; the code reads it with its own values as fallbacks)

update pricing_costs set costs = jsonb_build_object('translationCheckPerMillionChars', 0, 'languageAdaptPerMillionChars', 0) || costs;

insert into platform_settings (key, value) values ('courseCostCaps', '{"proSoftEur":0,"proHardEur":0,"blockEur":0}')
on conflict (key) do nothing;
