update pricing_costs set costs = jsonb_set(costs, '{deeplPerMillionChars}', '0'::jsonb), updated_at = now();
