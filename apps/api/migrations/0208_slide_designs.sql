
alter table users add column slide_design text check (slide_design is null or length(slide_design) between 1 and 64);
alter table tenants add column slide_design text check (slide_design is null or length(slide_design) between 1 and 64);
grant update (slide_design) on tenants to academy_app;
