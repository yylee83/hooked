-- "No longer free" (Erin, 2026-12-02): a listener couldn't play Hysterical. Its episodes 2-8 had moved to Audible, but
-- Podcast Index still listed them, so they showed on Hooked and their audio said "not found".
-- unavailable_at: when the server last found this episode's audio missing (404/410) or locked (401/403). Only the
-- server writes it (/api/episode/check-audio, with the service key), after checking the audio itself; it's cleared
-- when the audio plays again. Everyone can read it, like the rest of an episode. Show pages and episode pages show
-- "No longer free".
alter table public.episodes add column if not exists unavailable_at timestamptz;
