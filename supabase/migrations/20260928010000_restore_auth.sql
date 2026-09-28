begin;

-- The existing NOT NULL role already defaults to cashier. Signup supplies no role
-- or tenant: trusted trigger values, never user-editable auth metadata.
create function public.create_signup_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.user_profiles(id, tenant_id, role)
  values (new.id, '5c14b48a-1db6-4953-8f1a-d8e1835ef593', 'cashier');
  return new;
end;
$$;
revoke all on function public.create_signup_profile() from public, anon, authenticated;

create trigger create_signup_profile
after insert on auth.users
for each row execute function public.create_signup_profile();

alter table public.staff add column user_profile_id uuid
  references public.user_profiles(id) on delete set null;

commit;
