# RetroBot Backend

This repository contains the backend API for the RetroBot Slack app and
retrospective web application.

## Status

The first implementation uses in-memory storage. All retrospectives and cards
are lost when the process stops. Use persistent storage before deploying this
service for production data.

## Requirements

- Node.js 22.19.0 or later

## Setup

```sh
npm install
cp .env.example .env
```

Set the values in `.env`:

| Variable                            | Purpose                                                |
| ----------------------------------- | ------------------------------------------------------ |
| `RETRO_API_PORT`                    | HTTP port for the backend                              |
| `RETRO_API_TOKEN`                   | Bearer token required by API callers                   |
| `RETRO_WEB_BASE_URL`                | Base URL used to build session links                   |
| `RETRO_SLACK_INTERNAL_API_BASE_URL` | Base URL of the Slack app's private integration server |
| `RETRO_INTERNAL_API_TOKEN`          | Bearer token used for the private Slack integration    |

## Run

```sh
npm start
```

For development with automatic restarts:

```sh
npm run dev
```

## API

Every request requires:

```text
Authorization: Bearer RETRO_API_TOKEN
```

The API provides:

- `POST /retros`
- `POST /retros/{retroId}/cards`
- `POST /retros/{retroId}/session`
- `GET /retros/{retroId}/counter`
- `POST /retros/{retroId}/counter`
- `GET /retros/{retroId}/export`
- `POST /retros/{retroId}/export-failure`
- `POST /retros/{retroId}/export` to trigger the Slack app's private export route

The complete contract is in [openapi.yaml](./openapi.yaml).

Successful card submissions are logged with the retro ID, card ID, category,
and anonymous flag. Card text, user IDs, and tokens are not logged.

## Checks

```sh
npm run lint
npm test
```
