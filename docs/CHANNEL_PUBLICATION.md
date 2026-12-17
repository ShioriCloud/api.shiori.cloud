# Channel posters and captions

Apply `scripts/sql/channel_publication.sql` before starting the new API against an existing PostgreSQL database. The script assumes `anime`, `media_assets` and `channel_post_drafts` already exist. It adds three nullable columns and leaves the Telegram bindings intact. The same additions are in `production_schema_catchup.sql`. An application rollback can leave these columns in place.

Set `MEDIA_PUBLIC_BASE_URL` to the externally reachable HTTPS origin of the API and persist `MEDIA_STORAGE_PATH` across deployments. Verify that a poster can be read from the worker host at `/api/v1/media/serve/<id>`. The existing media library serves public files. Only upload artwork intended for publication.

## Admin workflow

All paths below are relative to `/api/v1`. Template endpoints require a full portal admin. The anime reference accepts a UUID or slug.

1. Use the existing `POST /media-admin` multipart field `file` for a JPEG or PNG of at most 10 MiB, or select an existing asset. Use a distinct upload name or omit `name`. Uploading a replacement under the name of a referenced poster returns 409.
2. Read `GET /anime-admin/anime/:ref/channel-template`. The response includes `ready`, `poster_source`, `poster`, `caption_source`, `caption_template`, `default_template`, `has_legacy_template` and `legacy_caption_html`. Readiness indicates template configuration only. It does not confirm Telegram delivery.
3. Replace the override using `PUT /anime-admin/anime/:ref/channel-template`.

```json
{
  "poster_media_id": "8a1fe9db-9944-4d05-b97e-0384aeda7441",
  "caption_template": "☄️ {title}\n{title_romaji}\n\n{episode_list}\n\n#Shiori"
}
```

The optional caption is plain text. The renderer escapes markup, formats titles and inserts generated episode links at the single required `{episode_list}` token. Known emoji use the existing Premium mapping. The final caption still has to fit the Telegram photo budget.

| PUT body | Effective poster | Effective caption |
|---|---|---|
| Media ID and custom text | Media library | Custom |
| Media ID only | Media library | Bound caption if present, otherwise the built-in template |
| `{"poster_media_id":null}` | Original Telegram photo if present | Original bound caption if present |

Omitting the caption on PUT clears any custom text. Preserve it in the request when changing only the poster. A reset without a previous binding leaves the anime unconfigured. The catalog cover is independent.

4. Call `POST /anime-admin/anime/:ref/channel-template/preview` with `{"episode_number":1}`. The episode defaults to 1. This reads saved settings, uses a sample mini-app link for the selected episode and creates no episode, draft, notification or Telegram post. A successful response contains `reason: "test_preview"`, `preview` (HTML) and `poster`. The shared renderer returns `skipped: true` because it skips production writes. Missing settings return `reason: "no_channel_template"`.

## Automation and delivery

For new test jobs, `GET /bot/automation/jobs/:id` returns the rendered HTML in `job.progress.test_preview`. The new sibling `job.progress.test_poster` contains `media_id`, `url` and `mime_type` for a library poster. Legacy jobs can have a null or missing poster. A configured poster removes the API's dependency on any Telegram post, even for episode one.

The Windows worker still needs to consume this field before it can send a new poster automatically. It should fetch the approved media by ID from its configured API, preserve private destination checks and reuse the per-job delivery markers. Keep the existing Telegram lookup only for legacy jobs. No test job is promoted to a production draft.

Production drafts retain their selected media ID when settings change. Existing bot clients receive the public image URL in the photo argument `cover_file_id` for media-backed drafts, or the original Telegram file ID for legacy drafts. Publishing a media-backed draft never replaces the bound Telegram template. Old assets remain protected while referenced by an anime or a stored draft.

## انتقال پوسترهای قدیمی

ابزار scripts/import-channel-posters.cjs را با تنظیمات کانتینر API و از مسیر /app اجرا کنید. حالت --plan فقط تعداد قالب‌های قدیمی و موارد باقی‌مانده را می‌خواند. حالت --hotaru فقط پوستر firefly-wedding را وارد می‌کند. پس از تطبیق تصویر واقعی و پیش‌نمایش قسمت ۱۰ با کپشن قبلی، حالت --remaining همراه UUID رسانهٔ تأییدشدهٔ Hotaru و با شرط وجود ۵۳ قالب قابل اجراست.

هر انیمه تراکنش مستقل دارد. ابزار موارد دارای پوستر یا قالب سفارشی را رد می‌کند و در حالت گروهی خطاهای مربوط به عکس نامعتبر یا غیرقابل دریافت را با Skipped ثبت می‌کند. در صورت وجود موارد ردشده کد خروج ۲ است. خطاهای پایگاه داده یا عدم تطابق قالب همچنان اجرا را متوقف می‌کنند. اجرای مجدد موارد تکمیل‌شده را رد می‌کند. شناسهٔ عکس تلگرام برای مراجعات بعدی حفظ می‌شود. تست با node --test scripts/import-channel-posters.test.cjs و POSTER_TEST_URL متصل به PostgreSQL آزمایشی اجرا می‌شود.
