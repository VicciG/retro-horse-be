import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { createRetroServer } from '../src/server.js';
import { createRetroStore } from '../src/store.js';

const token = 'api-secret';

const request = (port, path, options = {}) =>
  fetch(`http://localhost:${port}${path}`, {
    ...options,
    headers: {
      authorization: `Bearer ${token}`,
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...options.headers,
    },
  });

const createServer = (options = {}) => {
  const server = createRetroServer({
    apiToken: token,
    logger: { error: mock.fn() },
    port: 0,
    store: createRetroStore({
      idFactory: (() => {
        let counter = 0;
        return () => String(++counter);
      })(),
    }),
    ...options,
  });
  return server;
};

describe('RetroHorse backend API', () => {
  it('does not expose counter endpoints', async () => {
    const server = createServer();
    await server.listen();
    const port = server.address().port;

    try {
      const getResponse = await request(port, '/retros/retro-1/counter');
      assert.equal(getResponse.status, 404);

      const postResponse = await request(port, '/retros/retro-1/counter', {
        method: 'POST',
      });
      assert.equal(postResponse.status, 404);
    } finally {
      await server.close();
    }
  });

  it('creates retros, stores anonymous cards, creates sessions, and returns export data', async () => {
    const logger = { error: mock.fn(), info: mock.fn() };
    const server = createServer({ logger, webBaseUrl: 'https://retro.example.test' });
    await server.listen();
    const port = server.address().port;

    try {
      const createResponse = await request(port, '/retros', {
        method: 'POST',
        body: JSON.stringify({
          teamId: 'T123',
          channelId: 'C123',
          canvasId: 'F123',
          date: '2026-12-18',
          style: 'liked-learned-lacked',
          theme: 'christmas',
          createdBy: 'U123',
        }),
      });

      assert.equal(createResponse.status, 201);
      assert.deepEqual(await createResponse.json(), { id: 'retro-1' });

      const cardResponse = await request(port, '/retros/retro-1/cards', {
        method: 'POST',
        body: JSON.stringify({
          category: 'liked',
          text: 'Helpful pairing',
          submittedBy: 'U456',
          anonymous: true,
        }),
      });

      assert.equal(cardResponse.status, 201);
      assert.deepEqual(await cardResponse.json(), { id: 'card-2' });
      assert.equal(
        logger.info.mock.calls[0].arguments[0],
        'Stored retro card card-2 for retro retro-1 (category=liked, anonymous=true)',
      );

      const sessionResponse = await request(port, '/retros/retro-1/session', {
        method: 'POST',
        body: JSON.stringify({ channelId: 'C123', userId: 'U123' }),
      });

      assert.equal(sessionResponse.status, 201);
      assert.deepEqual(await sessionResponse.json(), {
        url: 'https://retro.example.test/session/retro-1',
        date: '2026-12-18',
      });

      const exportResponse = await request(port, '/retros/retro-1/export');

      assert.equal(exportResponse.status, 200);
      assert.deepEqual(await exportResponse.json(), {
        retro: {
          id: 'retro-1',
          canvasId: 'F123',
          channelId: 'C123',
          date: '2026-12-18',
          theme: 'Christmas',
          style: 'Liked / Learned / Lacked',
        },
        cards: [{ category: 'liked', text: 'Helpful pairing' }],
        actions: [],
      });
    } finally {
      await server.close();
    }
  });

  it('persists actions in the retrospective export data', async () => {
    const server = createServer();
    await server.listen();
    const port = server.address().port;

    try {
      await request(port, '/retros', {
        method: 'POST',
        body: JSON.stringify({
          teamId: 'T123',
          channelId: 'C123',
          canvasId: 'F123',
          date: '2026-12-18',
          style: 'liked-learned-lacked',
          theme: 'christmas',
          createdBy: 'U123',
        }),
      });

      const actionResponse = await request(port, '/retros/retro-1/actions', {
        method: 'POST',
        body: JSON.stringify({
          category: 'actions-to-take-away',
          text: 'Keep pairing',
          completed: false,
        }),
      });

      assert.equal(actionResponse.status, 201);
      assert.deepEqual(await actionResponse.json(), { id: 'action-2' });

      const exportResponse = await request(port, '/retros/retro-1/export');

      assert.deepEqual((await exportResponse.json()).actions, [
        {
          category: 'actions-to-take-away',
          text: 'Keep pairing',
          completed: false,
        },
      ]);
    } finally {
      await server.close();
    }
  });

  it('requires the API token and validates request bodies', async () => {
    const server = createServer();
    await server.listen();
    const port = server.address().port;

    try {
      const unauthorised = await fetch(`http://localhost:${port}/retros`);
      assert.equal(unauthorised.status, 401);

      const invalid = await request(port, '/retros', {
        method: 'POST',
        body: JSON.stringify({ channelId: 'C123' }),
      });
      assert.equal(invalid.status, 400);
      assert.deepEqual(await invalid.json(), {
        error: 'invalid_request',
        message: 'teamId must be a non-empty string',
      });
    } finally {
      await server.close();
    }
  });

  it('records export failures', async () => {
    const server = createServer();
    await server.listen();
    const port = server.address().port;

    try {
      await request(port, '/retros', {
        method: 'POST',
        body: JSON.stringify({
          teamId: 'T123',
          channelId: 'C123',
          canvasId: 'F123',
          date: '2026-12-18',
          style: 'liked-learned-lacked',
          theme: 'christmas',
          createdBy: 'U123',
        }),
      });

      const response = await request(port, '/retros/retro-1/export-failure', {
        method: 'POST',
        body: JSON.stringify({ reason: 'Canvas unavailable', filename: 'retro-retro-1.md' }),
      });

      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), { status: 'recorded' });
    } finally {
      await server.close();
    }
  });

  it('triggers the Slack app private export endpoint', async () => {
    const calls = [];
    const fetchImplementation = mock.fn(async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify({ status: 'exported' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const server = createServer({
      fetchImplementation,
      internalApiToken: 'internal-secret',
      slackInternalApiBaseUrl: 'http://retro-horse:3001',
    });
    await server.listen();
    const port = server.address().port;

    try {
      const response = await request(port, '/retros/retro-1/export', { method: 'POST' });

      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: 'exported' });
    } finally {
      await server.close();
    }

    assert.equal(fetchImplementation.mock.callCount(), 1);
    assert.equal(calls[0].url, 'http://retro-horse:3001/internal/retros/retro-1/export');
    assert.equal(calls[0].options.headers.authorization, 'Bearer internal-secret');
  });
});
