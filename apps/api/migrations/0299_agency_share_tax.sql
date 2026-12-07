update marketplace_entries c set share_cents = c.share_cents - e.tax_cents
from marketplace_entries e join orders o on o.id = e.order_id
where o.sale_model = 'agency' and e.tax_cents <> 0
  and e.kind in ('sale', 'refund', 'dispute', 'dispute_won')
  and c.source_id = case e.kind
    when 'sale' then 'settled:' || substring(e.source_id from 6)
    when 'dispute_won' then 'settled-dispute-won:' || substring(e.source_id from 13)
    else 'settled-' || e.source_id
  end;

update marketplace_entries e set share_cents = e.share_cents + e.tax_cents
from orders o
where o.id = e.order_id and o.sale_model = 'agency' and e.tax_cents <> 0
  and e.kind in ('sale', 'refund', 'dispute', 'dispute_won');

update orders set share_cents = share_cents + tax_cents
where sale_model = 'agency' and share_cents is not null and coalesce(tax_cents, 0) <> 0;
