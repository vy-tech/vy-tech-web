# Annotations

## Overview

The Annotations API lets you read and write timestamped notes associated with video content. Annotations are categorized markers tied to specific moments in a video — for example, game actions, highlights, or transcription entries. Annotations are shared across all cameras for an event.

Each annotation includes time-mapping fields so you can locate the corresponding video chunk:

| Field            | Description                                                        |
| ---------------- | ------------------------------------------------------------------ |
| `videoSeconds`   | Seconds from the start of the video                                |
| `minuteOfDay`    | The absolute minute of the day (UTC) that the annotation falls in  |
| `offsetSeconds`  | Remaining seconds within that minute (0–59)                        |

Every annotation also carries:

| Field    | Description                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------- |
| `data`   | Optional JSON object attached by the application that created it, or `null`                      |
| `group`  | The group label it was written under, or `null`                                                   |
| `source` | `{ "kind": "api", "application": "<name>" }` for annotations created through this API; `null` for ones added in the web UI |

> **Annotations are publicly readable**, including `data`, without an API key. Don't put secrets or personal information in `content` or `data`.

Base URL: `/api/v1`

---

## Authentication

Include your API key using either method:

```
X-API-Key: vyk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

or

```
Authorization: Bearer vyk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

---

## Event Annotations

### GET /event/:id/annotations

Returns all annotations for an event by document ID.

**Path parameters:**

| Param | Type   | Required | Description       |
| ----- | ------ | -------- | ----------------- |
| `:id` | string | yes      | Event document ID |

**Response `200`:**

```json
{
    "annotations": [
        {
            "id": "00W_jRjsoJXbXQRJqECC",
            "content": "Bases loaded. RBI Walk. Ballers go up 1-0 #ga #wga",
            "videoSeconds": 4146,
            "minuteOfDay": 1149,
            "offsetSeconds": 6,
            "type": "action",
            "importance": "critical",
            "tags": ["ga", "wga"],
            "data": null,
            "group": null,
            "source": null,
            "updated": "2025-10-14T14:26:56.000Z"
        }
    ]
}
```

**Errors:** `404` if the event is not found; `403` if it belongs to a different organization.

---

### GET /event/:location_token/:date/annotations

Returns all annotations for an event by location token and date.

**Path parameters:**

| Param             | Type   | Required | Description                                  |
| ----------------- | ------ | -------- | -------------------------------------------- |
| `:location_token` | string | yes      | The location's token (e.g. `"raimondi"`)     |
| `:date`           | string | yes      | Date in `YYYYMMDD` format (e.g. `"20250711"`)|

**Response:** Same shape as `GET /event/:id/annotations` above.

**Errors:** `404` if no event matches the location token and date; `403` if it belongs to a different organization.

---

## Video Annotations

### GET /video/:id/annotations

Returns all annotations for a video by file ID or file token.

The endpoint first looks up the file by document ID. If no match is found, it falls back to a hierarchy-based lookup using the file token.

**Path parameters:**

| Param | Type   | Required | Description                   |
| ----- | ------ | -------- | ----------------------------- |
| `:id` | string | yes      | File document ID or file token|

**Query parameters (optional):**

| Param   | Type   | Description                                         |
| ------- | ------ | --------------------------------------------------- |
| `group` | string | Only annotations in this group                      |
| `tag`   | string | Only annotations with this tag (a leading `#` is ignored) |

**Response:** Same shape as `GET /event/:id/annotations` above.

**Errors:** `404` if the file is not found or has been deleted; `403` if it belongs to a different organization; `400` if the file has no hierarchy (only very old files).

---

## Writing Video Annotations

Annotations you write through the API belong to your API key's **application**. You can only replace or delete annotations your application created; annotations added in the web UI or by other applications are never touched (except when the whole video is deleted).

You can write annotations as soon as `POST /video/upload/complete` returns — processing doesn't need to finish first.

### POST /video/:id/annotations

Creates annotations on a video. With `replace: true`, it replaces your application's existing annotations in a group.

**Request body:**

```json
{
    "group": "captions:en",
    "replace": true,
    "annotations": [
        {
            "time": 12.5,
            "content": "Kickoff #start",
            "type": "transcript",
            "importance": "low",
            "data": { "speaker": "announcer" }
        }
    ]
}
```

| Field         | Type    | Required | Description |
| ------------- | ------- | -------- | ----------- |
| `group`       | string  | no       | Labels the annotations so you can replace or delete them later. Lowercase letters, digits, and `: . _ -`, starting with a letter or digit, at most 64 characters. |
| `replace`     | boolean | no       | Default `false`. When `true`, replaces your group (see below). Requires `group`. |
| `annotations` | array   | yes      | 1 to 5000 annotations. |

Each annotation:

| Field        | Type     | Required | Description |
| ------------ | -------- | -------- | ----------- |
| `time`       | number   | yes      | Seconds from the start of the video, `>= 0` |
| `content`    | string   | yes      | At most 2000 characters |
| `type`       | string   | no       | `transcript`, `action`, `event` or `note` (default `note`) |
| `importance` | string   | no       | `low`, `medium`, `high` or `critical` (default `medium`) |
| `tags`       | string[] | no       | Tags without `#`. If omitted, `#words` in `content` become tags. |
| `data`       | object   | no       | Any JSON object up to 4 KB. Arrays can't directly contain arrays, and field names can't look like `__name__`. |

The whole request is validated before anything is written. If any annotation is invalid, nothing is written and the response is `400` with an `itemErrors` list:

```json
{
    "error": "Bad Request",
    "message": "One or more annotations are invalid",
    "errors": [],
    "itemErrors": [{ "index": 3, "errors": ["time must be a number >= 0"] }]
}
```

**Size limit:** the request body may be at most 8 MB. Larger bodies get `413`. This limit, not the 5000-item count, is usually the real cap when annotations carry large `content` or `data`.

**Response `201`:**

```json
{
    "created": 1,
    "deleted": 0,
    "ids": ["0JKLxyz..."],
    "superseded": false
}
```

`deleted` is the number of annotations a replace removed (always `0` without `replace`).

#### Replacing a group

`replace: true` swaps your application's annotations in `group` for the new set. It writes the new annotations first, then deletes the old ones, so:

- Readers never see the group empty, but may briefly see old and new annotations together.
- When the new annotations plus the deletions total 500 or fewer, the swap is atomic. Larger replaces are written in steps.
- **If a replace fails partway (an error or timeout), retry it.** Until you do, the group may hold a mix of old and partial new annotations. The retry cleans everything up.
- If two replaces of the same group overlap, the one that **started** last wins. The other returns `201` with `"superseded": true` and its annotations are removed. Don't retry a superseded request — the newer set is already in place.
- Annotations added to a group without `replace` are removed by the next replace of that group.

To clear a group, use `DELETE /video/:id/annotations?group=<group>`; `replace: true` with an empty list is rejected.

**Errors:** `400` for an invalid body; `404` if the file is not found or has been deleted; `403` if it belongs to a different organization; `413` if the body is too large.

---

### DELETE /video/:id/annotations?group=:group

Deletes your application's annotations in one group. `group` is required.

**Response `200`:**

```json
{ "deleted": 12 }
```

Deleting a group that has no annotations still returns `200` with `"deleted": 0`.

**Errors:** `400` without `group`; `404` if the file is not found or has been deleted; `403` if the file belongs to a different organization.

---

### DELETE /video/:id/annotations/:annotationId

Deletes one annotation your application created.

**Response `200`:**

```json
{ "deleted": 1 }
```

**Errors:** `404` if the annotation isn't on this video, or the file is not found or deleted; `403` if the annotation was created in the web UI or by another application, or the file belongs to a different organization.
