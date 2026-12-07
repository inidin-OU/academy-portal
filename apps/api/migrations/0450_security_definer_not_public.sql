revoke all on function companion_erase(uuid) from public;
grant execute on function companion_erase(uuid) to academy_app;

revoke all on function mentoring_can_see(uuid) from public;
grant execute on function mentoring_can_see(uuid) to academy_app;

revoke all on function mentor_slot_taken(uuid) from public;
grant execute on function mentor_slot_taken(uuid) to academy_app;
