import { AutomationService } from './automation.service';
import { ChannelDraftsService } from '../bot/channel-drafts.service';
import { AnimeAdminService } from '../anime-admin/anime-admin.service';

const lease = { worker_id: 'old', claim_id: 'fixture' };

function setup(state = 'ARCHIVING') {
  const job = {
    id: 'job',
    state,
    claimedBy: lease.worker_id,
    claimId: lease.claim_id,
    claimedAt: new Date(),
    animeId: 'anime',
    episodeNumber: 12,
    draftId: null,
    attemptCount: 0,
    downloadLink: 'link',
    downloadPath: 'video',
    outputPath: 'muxed',
  };
  const previews = {
    completeSoftsub: jest.fn(),
    createFromEpisode: jest.fn(),
  };
  const service: AutomationService = Object.assign(
    Object.create(AutomationService.prototype),
    {
      scoped: (): AutomationService => service,
      checkEligibility: async () => ({ ok: true, mode: 'active' }),
      jobRepo: {
        manager: {
          transaction: (run: (manager: object) => unknown) =>
            run({ getRepository: () => ({ findOne: () => ({ ...job }) }) }),
        },
        update: (_: unknown, patch: object) => {
          Object.assign(job, patch);
          return { affected: 1 };
        },
        findOne: async () => ({ ...job }),
        save: async (j: object) => Object.assign(job, j),
      },
      eventRepo: { create: (event: object) => event, save: jest.fn() },
      queueLiveStatus: async (j: object) => j,
      logger: { warn: jest.fn() },
      channelDrafts: previews,
    },
  );
  return { job, service, previews };
}

describe('automation release recovery', () => {
  it.each([true, false])(
    'queues a private preview only, retry=%s',
    async (retry) => {
      const { service, job, previews } = setup();
      const link = 'https://t.me/ShioriUploadBot?start=get_123';
      if (retry)
        previews.createFromEpisode.mockResolvedValueOnce({ skipped: true });
      previews.createFromEpisode.mockResolvedValue({
        preview: 'E25',
        poster: { media_id: 'photo' },
      });
      await service.workerProgress(job.id, {
        ...lease,
        state: 'LINKED',
        download_link: link,
        archive_file_key: '123',
      });
      if (retry) {
        expect(job).toMatchObject({
          state: 'NEEDS_REVIEW',
          errorCode: 'draft_failed',
        });
        await service.retryJob(job.id);
      }
      expect(job).toMatchObject({
        state: 'DRAFT_QUEUED',
        draftId: null,
        progress: { publication: { phase: 'preview', caption: 'E25' } },
      });
      expect(previews.completeSoftsub).not.toHaveBeenCalled();
      expect(previews.createFromEpisode).toHaveBeenCalledWith('anime', 12, {
        testLink: link,
      });
    },
  );

  it('blocks approval transitions without a draft', async () => {
    const { service } = setup('DRAFT_QUEUED');
    await expect(
      service.transitionJob('job', 'AWAITING_APPROVAL'),
    ).rejects.toThrow('draft required');
  });

  it.each([
    ['WAITING_FOR_SUBTITLE', 'MUXING'],
    ['AWAITING_MANUAL_ARCHIVE', 'ARCHIVING'],
  ])('resumes %s without another download', async (from, to) => {
    const { service, job } = setup(from);
    await service.retryJob(job.id);
    expect(job.state).toBe(to);
  });

  it('releases the linked job when the bot rejects a pending draft', async () => {
    const builder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn(),
    };
    const service: ChannelDraftsService = Object.assign(
      Object.create(ChannelDraftsService.prototype),
      {
        draftRepo: {
          findOne: async () => ({ id: 'preview', status: 'pending' }),
          save: jest.fn(),
        },
        automationJobRepo: { createQueryBuilder: () => builder },
        toDraftDto: jest.fn(),
      },
    );
    await service.rejectDraft('preview');
    expect(builder.where).toHaveBeenCalledWith(expect.any(String), {
      ids: ['preview'],
    });
    expect(builder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        draftId: null,
        state: 'NEEDS_REVIEW',
        errorCode: 'draft_failed',
      }),
    );
    expect(builder.execute).toHaveBeenCalledTimes(1);
  });

  it.each(['hardsub', 'free'])(
    'keeps %s links intact when adding a softsub',
    async (videoFileType) => {
      const existing = { id: 'other', videoFileType, downloadLink: 'original' };
      const repo = {
        findOne: jest.fn(({ where }) =>
          where.videoFileType ? null : existing,
        ),
        create: (row: object) => row,
        save: jest.fn(async (row) => ({ id: 'new', ...row })),
      };
      const service: ChannelDraftsService = Object.assign(
        Object.create(ChannelDraftsService.prototype),
        {
          resolveAnimeOptional: async () => ({ id: 'anime' }),
          episodeRepo: repo,
          animeRepo: { query: jest.fn() },
          createFromEpisode: jest.fn(),
        },
      );
      await service.completeSoftsub({
        anime_id: 'anime',
        episode_number: 12,
        download_link: 'new',
      });
      expect(existing.downloadLink).toBe('original');
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ videoFileType: 'softsub' }),
      );
      expect(service.createFromEpisode).toHaveBeenCalledWith('anime', 12, {
        episodeId: 'new',
      });
    },
  );

  it('does not initiate delivery on manual insertion', async () => {
    const notifyEpisodeRelease = jest.fn();
    const service: AnimeAdminService = Object.assign(
      Object.create(AnimeAdminService.prototype),
      {
        resolveAnimeRecordId: async () => 'anime',
        episodeRepo: {
          create: (row: object) => row,
          save: async (row: object) => row,
        },
        animeRepo: { query: jest.fn() },
        notificationsAdminService: { notifyEpisodeRelease },
      },
    );
    await service.insertEpisode({
      anime_id: 'anime',
      episode_number: 12,
      video_file_type: 'softsub',
      title: 'example',
    });
    expect(notifyEpisodeRelease).not.toHaveBeenCalled();
  });
});

describe('isolated test pipeline', () => {
  function testJob(state = 'ARCHIVING') {
    const ctx = setup(state);
    Object.assign(ctx.job, { idempotencyKey: 'test:sub', progress: {} });
    return ctx;
  }

  it('renders the real template without writing episodes, anime, publish queue or notifications', async () => {
    const { service, job, previews } = testJob();
    const write = jest.fn();
    const renderer: ChannelDraftsService = Object.assign(
      Object.create(ChannelDraftsService.prototype),
      {
        animeRepo: {
          findOne: async () => ({
            id: 'anime',
            channelCoverFileId: 'cover',
            channelCaptionHtml: '<b>Title</b>',
          }),
          save: write,
        },
        episodeRepo: { find: async () => [], save: write },
        subtitleRepo: { find: async () => [] },
        draftRepo: { createQueryBuilder: write, save: write },
        miniAppBotUsername: () => 'TestBot',
        logger: { log: jest.fn(), warn: jest.fn() },
      },
    );
    previews.createFromEpisode.mockImplementation(
      renderer.createFromEpisode.bind(renderer),
    );
    const result = await service.workerProgress(job.id, {
      ...lease,
      test_mode: true,
      state: 'LINKED',
      download_link: 'https://t.me/TestBot?start=test',
      create_draft: true,
    });
    expect(result.job.state).toBe('TEST_COMPLETED');
    expect(result.job.progress.test_preview).toContain('Title');
    expect(result.job.draft_id).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(previews.completeSoftsub).not.toHaveBeenCalled();
    await expect(service.requestPublish(job.id)).rejects.toThrow(
      'cannot publish',
    );
  });

  it('keeps the first episode poster with the test caption, independent of worker input', async () => {
    const { service, job, previews } = testJob();
    job.episodeNumber = 1;
    const poster = {
      media_id: 'photo',
      url: 'https://media.example/first.jpg',
    };
    await expect(
      service.workerProgress(job.id, {
        ...lease,
        test_mode: true,
        progress: { test_poster: poster },
      }),
    ).rejects.toThrow('server managed');
    previews.createFromEpisode.mockResolvedValue({ preview: 'E01', poster });
    const result = await service.workerProgress(job.id, {
      ...lease,
      test_mode: true,
      state: 'LINKED',
      download_link: 'https://t.me/TestBot?start=test',
    });
    expect(result.job.state).toBe('TEST_COMPLETED');
    expect(result.job.progress).toMatchObject({
      test_preview: 'E01',
      test_poster: poster,
    });
    expect(result.job.draft_id).toBeNull();
    expect(previews.completeSoftsub).not.toHaveBeenCalled();
  });

  it('retries missing templates without invoking production completion', async () => {
    const { service, job, previews } = testJob();
    previews.createFromEpisode
      .mockResolvedValueOnce({ reason: 'no_channel_template' })
      .mockResolvedValueOnce({ preview: 'caption' });
    await service.workerProgress(job.id, {
      ...lease,
      test_mode: true,
      state: 'LINKED',
      download_link: 'link',
    });
    expect(job.state).toBe('NEEDS_REVIEW');
    await service.retryJob(job.id);
    expect(job.state).toBe('TEST_COMPLETED');
    expect(previews.completeSoftsub).not.toHaveBeenCalled();
  });

  it('blocks mismatched workers and forged approval even with a draft ID', async () => {
    const { service, job } = testJob('AWAITING_APPROVAL');
    Object.assign(job, { draftId: 'fake' });
    await expect(service.workerProgress(job.id, {})).rejects.toThrow(
      'mode mismatch',
    );
    await expect(
      setup().service.workerProgress(job.id, { test_mode: true }),
    ).rejects.toThrow('mode mismatch');
    await expect(service.requestPublish(job.id)).rejects.toThrow(
      'cannot publish',
    );
    await expect(service.transitionJob(job.id, 'PUBLISHED')).rejects.toThrow(
      'cannot publish',
    );
  });
});

it('isolates a test subtitle even when re-submitted through normal intake', async () => {
  const sub = { id: 'sub' };
  const subRepo = {
    create: (data: object) => Object.assign(sub, data),
    save: async () => sub,
    findOne: jest.fn().mockResolvedValueOnce(null).mockResolvedValue(sub),
  };
  const jobRepo = {
    manager: {
      transaction: (run: (manager: object) => unknown) =>
        run({
          getRepository: () => ({ find: jobRepo.find, findOne: jobRepo.findOne, save: async () => [] }),
        }),
    },
    create: (data: object) => ({ id: 'test-job', ...data }),
    save: async (data: object) => data,
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue([]),
  };
  const service: AutomationService = Object.assign(
    Object.create(AutomationService.prototype),
    {
      findPairedJob: async () => null,
      subRepo,
      jobRepo,
      eventRepo: { create: (e: object) => e, save: jest.fn() },
      checkEligibility: async () => ({ ok: true, mode: 'active' }),
      requireAnime: async () => ({ id: 'anime' }),
    },
  );
  const body = {
    telegram_chat_id: '1',
    telegram_message_id: 2,
    original_file_name: 'Title - 02 [Shiori].ass',
    anime_id: 'anime',
    episode_number: 2,
  };
  const result = await service.ingestSubtitleSubmission(body, true);
  expect(result.job).toMatchObject({
    test_mode: true,
    state: 'ELIGIBLE',
    idempotency_key: 'test:sub',
  });
  expect(jobRepo.find).not.toHaveBeenCalled();
  await expect(service.ingestSubtitleSubmission(body)).rejects.toThrow(
    'Duplicate test',
  );
  await service.claimJobs('real', 1);
  await service.claimJobs('test', 1, true);
  const filters = jobRepo.find.mock.calls.map(
    ([opts]) => opts.where[0].idempotencyKey,
  );
  for (const [opts] of jobRepo.find.mock.calls) {
    expect(opts.where[0].state.value).not.toContain('WAITING_FOR_RELEASE');
    expect(opts.where[1].state).toBe('WAITING_FOR_RELEASE');
    expect(opts.where[1].idempotencyKey).toEqual(opts.where[0].idempotencyKey);
    // TypeORM needs whitespace before the JSON operator to quote the table alias.
    expect(opts.where[1].progress.getSql('Job.progress')).toContain(
      "Job.progress ->> 'nyaa_next_at'",
    );
  }
  expect(filters.map((f) => f.type)).toEqual(['not', 'like']);
  expect(filters[1].value).toBe('test:%');
});

describe('scheduled release search', () => {
  const clock = Date.now();
  const progress = {
    nyaa_wait_started_at: clock,
    nyaa_next_at: clock + 120000,
    nyaa_misses: 6,
    judas_seen_at: clock,
  };
  it('resumes the same test job on demand without restarting the grace window', async () => {
    const { service, job } = setup('SEARCHING');
    Object.assign(job, { idempotencyKey: 'test:episode', claimedBy: 'old' });
    await service.workerProgress(job.id, {
      ...lease,
      state: 'WAITING_FOR_RELEASE',
      progress,
      test_mode: true,
    });
    expect(job).toMatchObject({
      state: 'WAITING_FOR_RELEASE',
      claimedBy: null,
    });
    await service.retryJob(job.id);
    expect(job).toMatchObject({
      state: 'ELIGIBLE',
      idempotencyKey: 'test:episode',
      progress: { nyaa_next_at: 0, judas_seen_at: clock, nyaa_misses: 6 },
    });
  });
  it('supports manual selection and cancellation but never produces a test publication', async () => {
    const { service, job } = setup('WAITING_FOR_RELEASE');
    Object.assign(job, { idempotencyKey: 'test:episode', progress });
    await expect(
      service.workerProgress(job.id, { state: 'SEARCHING' }),
    ).rejects.toThrow('mode mismatch');
    await expect(service.transitionJob(job.id, 'PUBLISHED')).rejects.toThrow();
    await service.selectRelease(job.id, { magnet: 'manual' });
    expect(job).toMatchObject({
      state: 'DOWNLOAD_QUEUED',
      selectedMagnet: 'manual',
    });
    const other = setup('WAITING_FOR_RELEASE');
    await other.service.cancelJob(other.job.id);
    await expect(
      other.service.transitionJob(other.job.id, 'SEARCHING'),
    ).rejects.toThrow();
  });
  it('rejects a missing deadline', async () => {
    const { service, job } = setup('SEARCHING');
    await expect(
      service.workerProgress(job.id, { ...lease, state: 'WAITING_FOR_RELEASE' }),
    ).rejects.toThrow('Invalid release schedule');
  });
});
