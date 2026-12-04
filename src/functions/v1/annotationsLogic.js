// Pure logic for the v1 annotations write API: request validation, doc
// construction, ownership scoping and replace cleanup. No Firebase imports,
// so tests/v1-annotations.test.js can run it with plain node.

export const MAX_ANNOTATIONS = 5000;
export const MAX_CONTENT_LENGTH = 2000;
export const MAX_DATA_BYTES = 4096;
// Firestore allows maps/arrays nested at most 20 levels deep.
export const MAX_DATA_DEPTH = 20;

export const TYPES = ["transcript", "action", "event", "note"];
export const IMPORTANCES = ["low", "medium", "high", "critical"];
export const GROUP_PATTERN = /^[a-z0-9][a-z0-9:._-]{0,63}$/;
const RESERVED_FIELD = /^__.*__$/;

/** Same rule as the web UI's annotation form (src/ui/annotations.js). */
export function extractTags(content) {
    return content
        .split(/\s+/)
        .filter((word) => word.startsWith("#"))
        .map((tag) => tag.slice(1))
        .filter((tag) => tag.length > 0);
}

function isPlainObject(value) {
    return (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.getPrototypeOf(value) === Object.prototype
    );
}

/**
 * Returns a list of reasons `data` can't be stored in Firestore as given:
 * arrays directly inside arrays, reserved or empty field names, or nesting
 * deeper than Firestore allows.
 */
export function checkFirestoreValue(value, path = "data", depth = 0) {
    const errors = [];
    if (depth > MAX_DATA_DEPTH) {
        errors.push(`${path} is nested more than ${MAX_DATA_DEPTH} levels`);
        return errors;
    }
    if (Array.isArray(value)) {
        value.forEach((item, i) => {
            if (Array.isArray(item)) {
                errors.push(`${path}[${i}] is an array inside an array`);
            } else {
                errors.push(
                    ...checkFirestoreValue(item, `${path}[${i}]`, depth + 1)
                );
            }
        });
    } else if (value !== null && typeof value === "object") {
        for (const [key, item] of Object.entries(value)) {
            if (key === "") {
                errors.push(`${path} has an empty field name`);
            } else if (RESERVED_FIELD.test(key)) {
                errors.push(`${path}.${key} uses a reserved field name`);
            }
            errors.push(
                ...checkFirestoreValue(item, `${path}.${key}`, depth + 1)
            );
        }
    }
    return errors;
}

/** Validates one annotation item. Returns { errors, value }. */
export function validateAnnotation(item) {
    const errors = [];
    if (!isPlainObject(item)) {
        return { errors: ["annotation must be an object"], value: null };
    }

    const { time, content, type, importance, tags, data } = item;

    if (typeof time !== "number" || !Number.isFinite(time) || time < 0) {
        errors.push("time must be a number >= 0");
    }

    if (typeof content !== "string" || content.trim().length === 0) {
        errors.push("content is required");
    } else if (content.length > MAX_CONTENT_LENGTH) {
        errors.push(`content must be at most ${MAX_CONTENT_LENGTH} characters`);
    }

    if (type !== undefined && !TYPES.includes(type)) {
        errors.push(`type must be one of ${TYPES.join(", ")}`);
    }

    if (importance !== undefined && !IMPORTANCES.includes(importance)) {
        errors.push(`importance must be one of ${IMPORTANCES.join(", ")}`);
    }

    if (tags !== undefined) {
        if (
            !Array.isArray(tags) ||
            !tags.every(
                (t) => typeof t === "string" && t.length > 0 && !t.includes("#")
            )
        ) {
            errors.push('tags must be an array of non-empty strings without "#"');
        }
    }

    if (data !== undefined) {
        if (!isPlainObject(data)) {
            errors.push("data must be a JSON object");
        } else {
            const bytes = Buffer.byteLength(JSON.stringify(data), "utf8");
            if (bytes > MAX_DATA_BYTES) {
                errors.push(`data must be at most ${MAX_DATA_BYTES} bytes`);
            }
            errors.push(...checkFirestoreValue(data));
        }
    }

    if (errors.length) return { errors, value: null };

    const value = {
        time,
        content,
        type: type ?? "note",
        importance: importance ?? "medium",
        tags: tags ?? extractTags(content),
    };
    if (data !== undefined) value.data = data;

    return { errors: [], value };
}

/**
 * Validates a whole POST body. Nothing is written unless this returns no
 * errors. Returns { errors, itemErrors, value }.
 */
export function validateCreateRequest(body) {
    const errors = [];
    const itemErrors = [];

    if (!isPlainObject(body)) {
        return {
            errors: ["body must be a JSON object"],
            itemErrors,
            value: null,
        };
    }

    const { group, replace, annotations } = body;

    if (group !== undefined && (typeof group !== "string" || !GROUP_PATTERN.test(group))) {
        errors.push(`group must match ${GROUP_PATTERN}`);
    }

    if (replace !== undefined && typeof replace !== "boolean") {
        errors.push("replace must be a boolean");
    }

    if (replace === true && group === undefined) {
        errors.push("replace requires group");
    }

    if (!Array.isArray(annotations)) {
        errors.push("annotations must be an array");
    } else if (annotations.length === 0) {
        errors.push(
            replace === true
                ? "replace with no annotations is not allowed; use DELETE /video/:id/annotations?group=<group> to clear a group"
                : "annotations must not be empty"
        );
    } else if (annotations.length > MAX_ANNOTATIONS) {
        errors.push(`at most ${MAX_ANNOTATIONS} annotations per request`);
    }

    const items = [];
    if (Array.isArray(annotations) && annotations.length <= MAX_ANNOTATIONS) {
        annotations.forEach((item, index) => {
            const result = validateAnnotation(item);
            if (result.errors.length) {
                itemErrors.push({ index, errors: result.errors });
            } else {
                items.push(result.value);
            }
        });
    }

    if (errors.length || itemErrors.length) {
        return { errors, itemErrors, value: null };
    }

    return {
        errors,
        itemErrors,
        value: { group, replace: replace === true, items },
    };
}

/** Builds the stored doc for a validated item. */
export function buildAnnotationDoc(item, { hierarchy, oid, application, group, replaceId }) {
    const doc = {
        ...item,
        hierarchy,
        oid,
        source: { kind: "api", application },
    };
    if (group !== undefined) doc.group = group;
    if (replaceId !== undefined) doc.replaceId = replaceId;
    return doc;
}

/** True when an API key's application created this annotation. */
export function isOwnedBy(annotation, { oid, application }) {
    return (
        annotation.oid === oid &&
        annotation.source?.kind === "api" &&
        annotation.source?.application === application
    );
}

/** Annotations owned by this key's application, optionally in one group. */
export function scopeOwned(annotations, owner, group = undefined) {
    return annotations.filter(
        (a) => isOwnedBy(a, owner) && (group === undefined || a.group === group)
    );
}

/**
 * Replace cleanup (spec §2 step 2). Given the group's current docs and this
 * request's replaceId, finds the newest replaceId present (a missing one
 * counts as the oldest) and marks every doc older than it for deletion —
 * including this request's own docs if a newer replace has written.
 * Push ids are timestamp-prefixed, so string order is start-time order.
 */
export function planReplaceCleanup(groupDocs, replaceId) {
    let maxRid = replaceId;
    for (const doc of groupDocs) {
        if (doc.replaceId && doc.replaceId > maxRid) maxRid = doc.replaceId;
    }

    const toDelete = groupDocs
        .filter((doc) => !doc.replaceId || doc.replaceId < maxRid)
        .map((doc) => doc.id);

    return { maxRid, toDelete, superseded: maxRid !== replaceId };
}

/** In-memory filters for GET /video/:id/annotations. */
export function filterAnnotations(annotations, { group, tag } = {}) {
    let result = annotations;
    if (group) result = result.filter((a) => a.group === group);
    if (tag) {
        const t = tag.replace(/^#/, "");
        result = result.filter((a) => (a.tags || []).includes(t));
    }
    return result;
}

/** GET /videos: hide deleted files unless asked; missing status = live. */
export function filterVideos(files, includeDeleted = false) {
    if (includeDeleted) return files;
    return files.filter((f) => f.status !== "deleted");
}
