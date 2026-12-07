alter table portal_branding
  add column accent_color text check (accent_color ~ '^#[0-9a-f]{6}$'),
  add column nav_color text check (nav_color ~ '^#[0-9a-f]{6}$'),
  add column header_color text check (header_color ~ '^#[0-9a-f]{6}$'),
  add column portal_logo_key text check (portal_logo_key ~ '^logos/[0-9a-f-]{36}/[A-Za-z0-9_-]{16,}\.(jpg|png|webp)$');
