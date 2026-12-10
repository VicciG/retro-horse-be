import { randomUUID } from 'node:crypto';
import { NotFoundError } from './errors.js';

const STYLE_LABELS = {
  'liked-learned-lacked': 'Liked / Learned / Lacked',
};

const THEME_LABELS = {
  christmas: 'Christmas',
};

const copy = (value) => structuredClone(value);

const createRetroStore = ({ idFactory = randomUUID, now = () => new Date().toISOString() } = {}) => {
  const retros = new Map();

  const getStoredRetro = (retroId) => {
    const retro = retros.get(retroId);
    if (!retro) {
      throw new NotFoundError();
    }
    return retro;
  };

  return {
    createRetro(input) {
      const id = `retro-${idFactory()}`;
      const retro = {
        id,
        teamId: input.teamId,
        channelId: input.channelId,
        canvasId: input.canvasId,
        date: input.date,
        theme: input.theme,
        style: input.style,
        createdBy: input.createdBy,
        createdAt: now(),
        cards: [],
        actions: [],
        sessions: [],
        exportFailures: [],
      };

      retros.set(id, retro);
      return { id };
    },

    addCard(retroId, input) {
      const retro = getStoredRetro(retroId);
      const card = {
        id: `card-${idFactory()}`,
        category: input.category,
        text: input.text,
        submittedBy: input.submittedBy,
        anonymous: input.anonymous,
        submittedAt: now(),
      };

      retro.cards.push(card);
      return { id: card.id };
    },

    addAction(retroId, input) {
      const retro = getStoredRetro(retroId);
      const action = {
        id: `action-${idFactory()}`,
        category: input.category,
        text: input.text,
        completed: input.completed,
        createdAt: now(),
      };

      retro.actions.push(action);
      return { id: action.id };
    },

    createSession(retroId, input, webBaseUrl) {
      const retro = getStoredRetro(retroId);
      const session = {
        channelId: input.channelId,
        userId: input.userId,
        createdAt: now(),
      };

      retro.sessions.push(session);
      return {
        url: new URL(`/session/${encodeURIComponent(retroId)}`, webBaseUrl).toString(),
        date: retro.date,
      };
    },

    getExportData(retroId) {
      const retro = getStoredRetro(retroId);
      return {
        retro: {
          id: retro.id,
          canvasId: retro.canvasId,
          channelId: retro.channelId,
          date: retro.date,
          theme: THEME_LABELS[retro.theme] ?? retro.theme,
          style: STYLE_LABELS[retro.style] ?? retro.style,
        },
        cards: retro.cards.map(({ category, text }) => ({ category, text })),
        actions: retro.actions.map(({ category, text, completed }) => ({
          category,
          text,
          completed,
        })),
      };
    },

    recordExportFailure(retroId, input) {
      const retro = getStoredRetro(retroId);
      retro.exportFailures.push({
        reason: input.reason,
        filename: input.filename,
        recordedAt: now(),
      });
      return { status: 'recorded' };
    },

    getRetro(retroId) {
      return copy(getStoredRetro(retroId));
    },
  };
};

export { createRetroStore };
