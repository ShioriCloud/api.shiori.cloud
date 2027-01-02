import { airingSeason } from '../airing-season';

export const seasons = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
export function currentScope(now = new Date()) {
  const { year, season } = airingSeason(now);
  return year + '-' + season;
}

type Title = {
  year: number | null;
  season: string | null;
  airingStatus: string | null;
};
type Profile = { extra: Record<string, unknown> } | null;

export function seasonState(
  a: Title,
  profile: Profile,
  scope = currentScope(),
) {
  const [year, season] = scope.split('-');
  const index = seasons.indexOf(String(a.season).toUpperCase());
  const delta =
    !a.year || index < 0
      ? null
      : (a.year - Number(year)) * 4 + index - seasons.indexOf(season);
  const meta = profile?.extra ?? {};
  const archived = meta.automation_archived === true;
  const approved = meta.automation_scope === scope;
  const airing = a.airingStatus === 'RELEASING';
  const previous = delta !== null && delta < 0;
  let stage:
    | 'archived'
    | 'unknown'
    | 'future'
    | 'waiting'
    | 'ended'
    | 'approved'
    | 'continuing'
    | 'profile';
  if (archived) stage = 'archived';
  else if (delta === null) stage = 'unknown';
  else if (delta > 0) stage = 'future';
  else if (a.airingStatus === 'NOT_YET_RELEASED') stage = 'waiting';
  else if (!airing) stage = 'ended';
  else if (approved) stage = 'approved';
  else if (previous) stage = 'continuing';
  else stage = 'profile';
  const ready =
    !!profile &&
    meta.automation_draft !== true &&
    (stage !== 'profile' || meta.automation_configured === scope);
  return {
    stage,
    previous,
    has_profile: ready,
    can_archive: previous && !archived && !approved,
  };
}

export function scopeParams(scope = currentScope()) {
  const [year, season] = scope.split('-');
  return {
    automationScope: scope,
    scopeYear: Number(year),
    scopeIndex: seasons.indexOf(season) + 1,
  };
}

// Applied before LIMIT so ineligible legacy jobs cannot starve the queue.
export function seasonClaimFilter(column: string) {
  return `${column} IN (
    SELECT c.anime_id FROM anime_automation_configs c
    JOIN anime a ON a.id = c.anime_id
    JOIN anime_source_profiles p ON p.anime_id = c.anime_id
    WHERE c.status IN ('active','manual') AND a.airing_status = 'RELEASING'
      AND p.extra->>'automation_scope' = :automationScope
      AND (p.extra->>'automation_archived') IS DISTINCT FROM 'true'
      AND a.year IS NOT NULL AND upper(a.season) IN ('WINTER','SPRING','SUMMER','FALL')
      AND (a.year < :scopeYear OR (a.year = :scopeYear AND
        array_position(ARRAY['WINTER','SPRING','SUMMER','FALL'],upper(a.season)) <= :scopeIndex))
  )`;
}
