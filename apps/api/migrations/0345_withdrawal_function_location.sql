
create or replace function pg_temp.fill_withdrawal_place(lang text, before text, after text) returns void
language sql as $$
  update platform_legal_texts set
    html = replace(html, before, after),
    markdown = replace(replace(markdown, before, after),
      replace(replace(before, '[', '\['), ']', '\]'), after),
    updated_at = now()
  where key = 'withdrawal' and language = lang
    and (strpos(html, before) > 0 or strpos(markdown, before) > 0
      or strpos(markdown, replace(replace(before, '[', '\['), ']', '\]')) > 0);
$$;

select pg_temp.fill_withdrawal_place('en',
  ' at [insert URL or exact location of the withdrawal function]',
  ' in your account: sign in, open “My account” → “My contracts” (for Pro also the Pro page) and choose “Withdraw from contract here”');

select pg_temp.fill_withdrawal_place('de',
  ' unter [URL oder genaue Position der Widerrufsfunktion einfügen] ausüben',
  ' in Ihrem Konto ausüben: Melden Sie sich an, öffnen Sie „Mein Konto“ → „Meine Verträge“ (bei Pro auch die Pro-Seite) und wählen Sie „Vertrag hier widerrufen“');

select pg_temp.fill_withdrawal_place('fr',
  ' disponible à l''adresse [insérer l''URL ou l''emplacement exact de la fonction de rétractation]',
  ' de votre compte : connectez-vous, ouvrez « Mon compte » → « Mes contrats » (pour Pro, également la page Pro) et choisissez « Exercer le droit de rétractation ici »');

select pg_temp.fill_withdrawal_place('es',
  ' disponible en [insertar URL o ubicación exacta de la función de desistimiento]',
  ' de su cuenta: inicie sesión, abra «Mi cuenta» → «Mis contratos» (para Pro, también la página de Pro) y elija «Desistir del contrato aquí»');

select pg_temp.fill_withdrawal_place('it',
  ' disponibile all’indirizzo [inserire l’URL o l’ubicazione esatta della funzione di recesso]',
  ' del tuo account: accedi, apri «Il mio account» → «I miei contratti» (per Pro anche la pagina Pro) e scegli «Recedi dal contratto qui»');
select pg_temp.fill_withdrawal_place('et',
  ' taganemisfunktsiooni aadressil [sisestage URL või taganemisfunktsiooni täpne asukoht]',
  ' oma konto taganemisfunktsiooni: logige sisse, avage „Minu konto” → „Minu lepingud” (Pro puhul ka Pro leht) ja valige „Taganen lepingust”');
