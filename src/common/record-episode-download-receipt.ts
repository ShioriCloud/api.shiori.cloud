import type { EntityManager, Repository } from 'typeorm';
import { UserEpisodeDownloadReceipt } from '../entities';

/** Idempotent: one receipt per user + episode. */
export async function recordEpisodeDownloadReceipt(
  repoOrManager: Repository<UserEpisodeDownloadReceipt> | EntityManager,
  input: {
    telegramUserId: string;
    episodeId: string;
    source: string;
  },
): Promise<void> {
  const repo =
    'getRepository' in repoOrManager
      ? repoOrManager.getRepository(UserEpisodeDownloadReceipt)
      : repoOrManager;

  const telegramUserId = String(input.telegramUserId);
  const episodeId = String(input.episodeId).trim();
  if (!episodeId) return;

  await repo
    .createQueryBuilder()
    .insert()
    .values({
      telegramUserId,
      episodeId,
      source: input.source,
    })
    .orIgnore()
    .execute();
}

// A pack reports each delivered file separately. Never infer the contents
// of a pack, or award multiple episodes for an ambiguous file key.
export async function recordBotEpisodeReceipt(
  manager: EntityManager,
  userId: string,
  fileKey: string,
): Promise<void> {
  await manager.query(
    `WITH matches AS (
       SELECT id FROM episodes
       WHERE (strpos(download_link, $2) > 0 AND
         substring(trim(download_link) FROM '(?i)(?:^|[?&]start=)get_([^&#]+)') = $2)
         OR (nullif(trim(download_link), '') IS NULL AND id::text = $2)
       LIMIT 2
     )
     INSERT INTO user_episode_download_receipts (telegram_user_id, episode_id, source)
     SELECT $1, id, 'bot_delivery' FROM matches
     WHERE (SELECT count(*) FROM matches) = 1
     ON CONFLICT (telegram_user_id, episode_id) DO NOTHING`,
    [userId, fileKey],
  );
}
