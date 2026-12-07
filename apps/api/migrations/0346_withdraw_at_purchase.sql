
create or replace function pg_temp.withdrawal_at_purchase(lang text, before text, after text) returns void
language sql as $$
  update platform_legal_texts set
    html = replace(html, before, replace(after, '&', '&amp;')),
    markdown = replace(markdown, before, after),
    updated_at = now()
  where key = 'withdrawal' and language = lang
    and (strpos(html, before) > 0 or strpos(markdown, before) > 0);
$$;

select pg_temp.withdrawal_at_purchase('en',
  '“My contracts” (for Pro also the Pro page) and choose',
  '“My contracts”, or the purchase itself under “Purchases & invoices” or on the Pro page, and choose');

select pg_temp.withdrawal_at_purchase('de',
  '„Meine Verträge“ (bei Pro auch die Pro-Seite) und wählen Sie',
  '„Meine Verträge“ oder den Kauf selbst unter „Käufe & Rechnungen“ bzw. auf der Pro-Seite und wählen Sie');

select pg_temp.withdrawal_at_purchase('fr',
  '« Mes contrats » (pour Pro, également la page Pro) et choisissez',
  '« Mes contrats », ou l''achat lui-même dans « Achats et factures » ou sur la page Pro, et choisissez');

select pg_temp.withdrawal_at_purchase('es',
  '«Mis contratos» (para Pro, también la página de Pro) y elija',
  '«Mis contratos», o la propia compra en «Compras y facturas» o en la página de Pro, y elija');

select pg_temp.withdrawal_at_purchase('it',
  '«I miei contratti» (per Pro anche la pagina Pro) e scegli',
  '«I miei contratti», oppure l’acquisto stesso in «Acquisti e fatture» o nella pagina Pro, e scegli');

select pg_temp.withdrawal_at_purchase('et',
  '„Minu lepingud” (Pro puhul ka Pro leht) ja valige',
  '„Minu lepingud” või ost ise jaotises „Ostud ja arved” või Pro lehel ja valige');
