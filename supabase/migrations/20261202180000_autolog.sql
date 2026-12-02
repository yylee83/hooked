-- Autolog (Erin, 2026-12-02): Hooked logs an episode for you near its end (4 minutes left, or the last 15% of a short
-- one, once you've heard half), then asks how it was. The on/off switch is under My log → the gear. On for everyone
-- to start. An autolog is an ordinary log without stars, so logs need nothing new.
alter table public.profiles add column if not exists autolog boolean not null default true;
-- Profiles already let people update their own row (and authenticated already has table access), so nothing else to
-- grant: the switch saves like email_notify does.
