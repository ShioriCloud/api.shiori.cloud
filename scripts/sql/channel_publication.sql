-- Apply after media_assets and channel_post_drafts, before deploying the API.
BEGIN;
ALTER TABLE anime
  ADD COLUMN IF NOT EXISTS channel_poster_media_id uuid REFERENCES media_assets(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS channel_caption_template text;
ALTER TABLE channel_post_drafts
  ADD COLUMN IF NOT EXISTS poster_media_id uuid REFERENCES media_assets(id) ON DELETE RESTRICT;
COMMIT;
