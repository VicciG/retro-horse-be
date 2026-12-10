import { createServer } from "node:http";
import { ApiError, ValidationError } from "./errors.js";
import { createRetroStore } from "./store.js";

const MAX_REQUEST_BODY_LENGTH = 1024 * 1024;

const readRequestBody = async (request) => {
  const chunks = [];
  let length = 0;

  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_REQUEST_BODY_LENGTH) {
      throw new ValidationError("Request body is too large");
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ValidationError("Request body is invalid JSON", { cause: error });
  }
};

const sendJson = (response, statusCode, body) => {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
};

const requireString = (value, fieldName) => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ValidationError(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
};

const requireDate = (value) => {
  const date = requireString(value, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new ValidationError("date must use YYYY-MM-DD format");
  }
  return date;
};

const validateCreateRetro = (body) => ({
  teamId: requireString(body.teamId, "teamId"),
  channelId: requireString(body.channelId, "channelId"),
  canvasId: requireString(body.canvasId, "canvasId"),
  date: requireDate(body.date),
  style: requireString(body.style, "style"),
  theme: requireString(body.theme, "theme"),
  createdBy: requireString(body.createdBy, "createdBy"),
});

const validateCard = (body) => ({
  category: requireString(body.category, "category"),
  text: requireString(body.text, "text"),
  submittedBy: requireString(body.submittedBy, "submittedBy"),
  anonymous: body.anonymous === true,
});

const validateAction = (body) => ({
  category: requireString(body.category, "category"),
  text: requireString(body.text, "text"),
  completed: body.completed === true,
});

const validateSession = (body) => ({
  channelId: requireString(body.channelId, "channelId"),
  userId: requireString(body.userId, "userId"),
});

const validateExportFailure = (body) => ({
  reason: requireString(body.reason, "reason"),
  filename: requireString(body.filename, "filename"),
});

const decodePathValue = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new ValidationError("Resource identifier is invalid", {
      cause: error,
    });
  }
};

const parseRetroRoute = (pathname) => {
  const match = pathname.match(
    /^\/retros\/([^/]+)(?:\/(cards|actions|session|export|export-failure))?$/,
  );
  if (!match) {
    return undefined;
  }

  return {
    retroId: decodePathValue(match[1]),
    operation: match[2],
  };
};

const readUpstreamJson = async (response) => {
  const responseText = await response.text();
  if (!responseText) {
    return {};
  }

  try {
    return JSON.parse(responseText);
  } catch {
    throw new ApiError(
      502,
      "integration_failed",
      "Slack integration returned invalid JSON",
    );
  }
};

const triggerSlackExport = async ({
  fetchImplementation,
  internalApiToken,
  retroId,
  slackInternalApiBaseUrl,
}) => {
  if (!slackInternalApiBaseUrl || !internalApiToken) {
    throw new ApiError(
      503,
      "integration_unavailable",
      "Slack export integration is not configured",
    );
  }

  let response;
  try {
    response = await fetchImplementation(
      new URL(
        `/internal/retros/${encodeURIComponent(retroId)}/export`,
        slackInternalApiBaseUrl,
      ),
      {
        method: "POST",
        headers: {
          accept: "application/json",
          authorization: `Bearer ${internalApiToken}`,
        },
      },
    );
  } catch {
    throw new ApiError(
      502,
      "integration_failed",
      "Slack export integration could not be reached",
    );
  }

  const body = await readUpstreamJson(response);
  if (!response.ok) {
    throw new ApiError(
      502,
      "integration_failed",
      "Slack export integration rejected the request",
    );
  }

  return body;
};

const createRetroServer = ({
  apiToken = process.env.RETRO_API_TOKEN,
  fetchImplementation = globalThis.fetch,
  internalApiToken = process.env.RETRO_INTERNAL_API_TOKEN,
  logger = console,
  port = Number(process.env.RETRO_API_PORT ?? 3000),
  slackInternalApiBaseUrl = process.env.RETRO_SLACK_INTERNAL_API_BASE_URL,
  store = createRetroStore(),
  webBaseUrl = process.env.RETRO_WEB_BASE_URL,
  host = "0.0.0.0",
} = {}) => {
  if (!apiToken) {
    throw new Error("RETRO_API_TOKEN is required");
  }
  if (typeof fetchImplementation !== "function") {
    throw new Error("A fetch implementation is required");
  }

  const corsHeaders = webBaseUrl
    ? {
        "access-control-allow-headers": "authorization, content-type",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-origin": new URL(webBaseUrl).origin,
      }
    : {};

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");

      for (const [name, value] of Object.entries(corsHeaders)) {
        response.setHeader(name, value);
      }

      if (request.method === "OPTIONS") {
        response.writeHead(204);
        response.end();
        return;
      }

      if (request.headers.authorization !== `Bearer ${apiToken}`) {
        sendJson(response, 401, {
          error: "unauthorised",
          message: "A valid bearer token is required",
        });
        return;
      }

      if (request.method === "POST" && url.pathname === "/retros") {
        const body = await readRequestBody(request);
        sendJson(response, 201, store.createRetro(validateCreateRetro(body)));
        return;
      }

      const route = parseRetroRoute(url.pathname);
      if (!route) {
        sendJson(response, 404, {
          error: "not_found",
          message: "Route was not found",
        });
        return;
      }

      if (request.method === "GET" && route.operation === "export") {
        sendJson(response, 200, store.getExportData(route.retroId));
        return;
      }

      if (request.method !== "POST") {
        sendJson(response, 404, {
          error: "not_found",
          message: "Route was not found",
        });
        return;
      }

      const body = await readRequestBody(request);

      if (route.operation === "cards") {
        const card = validateCard(body);
        const result = store.addCard(route.retroId, card);
        logger.info?.(
          `Stored retro card ${result.id} for retro ${route.retroId} (category=${card.category}, anonymous=${card.anonymous}), body=${card.text}`,
        );
        sendJson(response, 201, result);
        return;
      }

      if (route.operation === "actions") {
        sendJson(
          response,
          201,
          store.addAction(route.retroId, validateAction(body)),
        );
        return;
      }

      if (route.operation === "session") {
        if (!webBaseUrl) {
          throw new ApiError(
            503,
            "configuration_error",
            "RETRO_WEB_BASE_URL is not configured",
          );
        }
        sendJson(
          response,
          201,
          store.createSession(route.retroId, validateSession(body), webBaseUrl),
        );
        return;
      }

      if (route.operation === "export-failure") {
        sendJson(
          response,
          201,
          store.recordExportFailure(route.retroId, validateExportFailure(body)),
        );
        return;
      }

      if (route.operation === "export") {
        sendJson(
          response,
          200,
          await triggerSlackExport({
            fetchImplementation,
            internalApiToken,
            retroId: route.retroId,
            slackInternalApiBaseUrl,
          }),
        );
        return;
      }

      sendJson(response, 404, {
        error: "not_found",
        message: "Route was not found",
      });
    } catch (error) {
      logger.error?.(error);
      if (error instanceof ApiError) {
        sendJson(response, error.status, {
          error: error.code,
          message: error.message,
        });
        return;
      }
      sendJson(response, 500, {
        error: "internal_error",
        message: "The request could not be completed",
      });
    }
  });

  return {
    address() {
      return server.address();
    },
    close() {
      return new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
    listen() {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server));
      });
    },
  };
};

export { createRetroServer, readRequestBody };
