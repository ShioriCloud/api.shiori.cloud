import type { Repository } from 'typeorm';
import type { Anime } from '../../entities';

/** Record availability consistently for manual, batch and automated releases.
 * Subscriber delivery is a separate, explicitly confirmed action.
 */
export async function recordEpisodePublication(
  animeRepo: Repository<Anime>,
  animeId: string,
  at = new Date(),
) {
  await animeRepo.query(
    `UPDATE anime
     SET last_episode_at = GREATEST(COALESCE(last_episode_at, TIMESTAMPTZ 'epoch'), $1::timestamptz),
         last_edited_at = NOW(), updated_at = NOW()
     WHERE id = $2::uuid`,
    [at.toISOString(), animeId],
  );
}
