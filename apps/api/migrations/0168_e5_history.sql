do $$ declare c record; begin
  for c in select conrelid::regclass::text as tab, conname from pg_constraint
    where contype = 'f' and confrelid = 'learning_objects'::regclass
      and conrelid in ('lti_resource_attempts'::regclass, 'learning_packages'::regclass)
  loop
    execute format('alter table %s drop constraint %I', c.tab, c.conname);
  end loop;
end $$;
comment on column lti_resource_attempts.learning_object_id is 'The learning object as it was in course_version_id; it may since have been removed from the course.';
comment on column learning_packages.learning_object_id is 'The learning object the package was imported for; it may since have been removed from the course.';
