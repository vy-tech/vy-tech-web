// v1 annotations API logic tests. Run with: node tests/v1-annotations.test.js
//
// Covers src/functions/v1/annotationsLogic.js, which has no Firebase
// dependency:
//   1. Request and per-item validation
//   2. Doc construction (server-set fields)
//   3. Ownership / group scoping
//   4. Replace cleanup (maxRid), including every interleaving of two
//      overlapping replaces against an in-memory store
//   5. GET filters

import {
    validateCreateRequest,
    validateAnnotation,
    extractTags,
    buildAnnotationDoc,
    isOwnedBy,
    scopeOwned,
    planReplaceCleanup,
    filterAnnotations,
    filterVideos,
    MAX_ANNOTATIONS,
} from "../src/functions/v1/annotationsLogic.js";

let failed = 0;
let passed = 0;

function check(cond, msg) {
    if (cond) {
        passed++;
        console.log(`  ✓ ${msg}`);
    } else {
        failed++;
        console.error(`  ✗ ${msg}`);
    }
}

const ok = (item) => ({ time: 1, content: "hello", ...item });
const itemErr = (item) => validateAnnotation(item).errors;

// ── 1. Validation ───────────────────────────────────────────────────────────

console.log("Item validation");
{
    const { errors, value } = validateAnnotation(ok({}));
    check(errors.length === 0, "minimal item is valid");
    check(value.type === "note" && value.importance === "medium", "defaults to note/medium");
    check(Array.isArray(value.tags) && value.tags.length === 0, "no tags when content has none");
    check(!("data" in value), "data omitted when not given");

    check(itemErr({ content: "x" }).length > 0, "missing time rejected");
    check(itemErr(ok({ time: -1 })).length > 0, "negative time rejected");
    check(itemErr(ok({ time: "5" })).length > 0, "string time rejected");
    check(itemErr(ok({ time: 0 })).length === 0, "time 0 accepted");
    check(itemErr(ok({ time: 12.75 })).length === 0, "fractional time accepted");
    check(itemErr({ time: 1 }).length > 0, "missing content rejected");
    check(itemErr(ok({ content: "   " })).length > 0, "blank content rejected");
    check(itemErr(ok({ content: "a".repeat(2000) })).length === 0, "2000-char content accepted");
    check(itemErr(ok({ content: "a".repeat(2001) })).length > 0, "2001-char content rejected");
    check(itemErr(ok({ type: "transcript" })).length === 0, "type transcript accepted");
    check(itemErr(ok({ type: "caption" })).length > 0, "unknown type rejected");
    check(itemErr(ok({ importance: "critical" })).length === 0, "importance critical accepted");
    check(itemErr(ok({ importance: "urgent" })).length > 0, "unknown importance rejected");
    check(itemErr(ok({ tags: ["a", "b"] })).length === 0, "tags array accepted");
    check(itemErr(ok({ tags: ["#a"] })).length > 0, "tag with # rejected");
    check(itemErr(ok({ tags: "a" })).length > 0, "non-array tags rejected");
    check(itemErr(ok({ tags: [""] })).length > 0, "empty tag rejected");
    check(itemErr(null).length > 0, "null item rejected");
    check(itemErr([]).length > 0, "array item rejected");
}

console.log("Tag extraction");
{
    check(
        JSON.stringify(extractTags("Goal #ga #wga by #7")) === '["ga","wga","7"]',
        "extracts #words like the UI"
    );
    check(extractTags("lone # sign").length === 0, "bare # yields no empty tag");
    const { value } = validateAnnotation(ok({ content: "x #a", tags: ["b"] }));
    check(JSON.stringify(value.tags) === '["b"]', "explicit tags win over content");
}

console.log("data validation");
{
    check(itemErr(ok({ data: { a: 1, b: [1, { c: 2 }] } })).length === 0, "nested object/array data accepted");
    check(itemErr(ok({ data: [1, 2] })).length > 0, "array data rejected");
    check(itemErr(ok({ data: "x" })).length > 0, "string data rejected");
    check(itemErr(ok({ data: null })).length > 0, "null data rejected");
    check(itemErr(ok({ data: { a: [[1]] } })).length > 0, "array inside array rejected");
    check(itemErr(ok({ data: { a: [{ b: [[1]] }] } })).length > 0, "deep array inside array rejected");
    check(itemErr(ok({ data: { __name__: 1 } })).length > 0, "__x__ field rejected");
    check(itemErr(ok({ data: { a: { __x__: 1 } } })).length > 0, "nested __x__ field rejected");
    check(itemErr(ok({ data: { _a_: 1, __a: 1 } })).length === 0, "non-reserved underscores accepted");
    check(itemErr(ok({ data: { "": 1 } })).length > 0, "empty field name rejected");
    check(itemErr(ok({ data: { s: "a".repeat(4000) } })).length === 0, "~4 KB data accepted");
    check(itemErr(ok({ data: { s: "a".repeat(4100) } })).length > 0, "> 4 KB data rejected");
    // Multi-byte characters count by UTF-8 bytes, not string length
    check(itemErr(ok({ data: { s: "é".repeat(2100) } })).length > 0, "4 KB limit counts UTF-8 bytes");
    let deep = {};
    let cur = deep;
    for (let i = 0; i < 25; i++) cur = cur.n = {};
    check(itemErr(ok({ data: deep })).length > 0, "nesting deeper than 20 rejected");
}

console.log("Request validation");
{
    const r = validateCreateRequest({ annotations: [ok({})] });
    check(r.value && r.value.replace === false && r.value.group === undefined, "plain append is valid");

    check(validateCreateRequest(null).value === null, "null body rejected");
    check(validateCreateRequest({}).value === null, "missing annotations rejected");
    check(validateCreateRequest({ annotations: [] }).value === null, "empty annotations rejected");

    const replaceEmpty = validateCreateRequest({ group: "g", replace: true, annotations: [] });
    check(
        replaceEmpty.value === null && /DELETE/.test(replaceEmpty.errors[0]),
        "replace with empty list rejected, pointing to DELETE"
    );
    check(
        validateCreateRequest({ replace: true, annotations: [ok({})] }).value === null,
        "replace without group rejected"
    );
    check(
        validateCreateRequest({ replace: "yes", group: "g", annotations: [ok({})] }).value === null,
        "non-boolean replace rejected"
    );

    for (const g of ["captions", "captions:en", "a", "v1.2_x-y", "0abc"]) {
        check(validateCreateRequest({ group: g, annotations: [ok({})] }).value !== null, `group "${g}" accepted`);
    }
    for (const g of ["", "Captions", "-x", ":x", "a b", "a/b", "a".repeat(65), 5]) {
        check(validateCreateRequest({ group: g, annotations: [ok({})] }).value === null, `group ${JSON.stringify(g)} rejected`);
    }
    check(validateCreateRequest({ group: "a".repeat(64), annotations: [ok({})] }).value !== null, "64-char group accepted");

    const many = Array.from({ length: MAX_ANNOTATIONS }, (_, i) => ok({ time: i }));
    check(validateCreateRequest({ annotations: many }).value?.items.length === MAX_ANNOTATIONS, "5000 annotations accepted");
    check(validateCreateRequest({ annotations: [...many, ok({})] }).value === null, "5001 annotations rejected");

    // One bad item anywhere fails the whole request, with its index
    const mixed = Array.from({ length: 1200 }, (_, i) => ok({ time: i }));
    mixed[901] = { time: -1 };
    mixed[1100] = ok({ type: "bogus" });
    const bad = validateCreateRequest({ group: "g", replace: true, annotations: mixed });
    check(bad.value === null, "one invalid item fails a 1200-item request");
    check(
        bad.itemErrors.length === 2 && bad.itemErrors[0].index === 901 && bad.itemErrors[1].index === 1100,
        "itemErrors report each failing index"
    );
}

// ── 2. Doc construction ─────────────────────────────────────────────────────

console.log("Doc construction");
{
    const { value } = validateCreateRequest({ group: "g", annotations: [ok({ data: { k: 1 } })] });
    const owner = { oid: "org1", application: "hdhr-capture" };
    const d = buildAnnotationDoc(value.items[0], { hierarchy: "tok:video:f", ...owner, group: "g", replaceId: "R1" });
    check(d.hierarchy === "tok:video:f" && d.oid === "org1", "hierarchy and oid set by server");
    check(
        JSON.stringify(d.source) === '{"kind":"api","application":"hdhr-capture"}',
        "source is { kind, application } with no apiKeyId"
    );
    check(d.group === "g" && d.replaceId === "R1" && d.data.k === 1, "group, replaceId and data stored");
    const plain = buildAnnotationDoc(value.items[0], { hierarchy: "h", ...owner });
    check(!("group" in plain) && !("replaceId" in plain), "no group/replaceId fields when not given");
}

// ── 3. Scoping ──────────────────────────────────────────────────────────────

console.log("Ownership scoping");
{
    const me = { oid: "org1", application: "hdhr-capture" };
    const anns = [
        { id: "mine-g", oid: "org1", group: "g", source: { kind: "api", application: "hdhr-capture" } },
        { id: "mine-h", oid: "org1", group: "h", source: { kind: "api", application: "hdhr-capture" } },
        { id: "other-app", oid: "org1", group: "g", source: { kind: "api", application: "other" } },
        { id: "ui", oid: "org1", group: "g" },
        { id: "other-org", oid: "org2", group: "g", source: { kind: "api", application: "hdhr-capture" } },
        { id: "not-api", oid: "org1", group: "g", source: { kind: "ui", application: "hdhr-capture" } },
    ];
    check(isOwnedBy(anns[0], me), "own annotation is owned");
    check(!isOwnedBy(anns[2], me), "other application's is not owned");
    check(!isOwnedBy(anns[3], me), "web UI annotation (no source) is not owned");
    check(!isOwnedBy(anns[4], me), "other org's is not owned");
    check(!isOwnedBy(anns[5], me), "non-api source is not owned");
    check(
        JSON.stringify(scopeOwned(anns, me, "g").map((a) => a.id)) === '["mine-g"]',
        "group scope touches only own annotations in that group"
    );
    check(scopeOwned(anns, me).length === 2, "no group: all own annotations");
}

// ── 4. Replace cleanup ──────────────────────────────────────────────────────

console.log("planReplaceCleanup");
{
    const docs = [
        { id: "append", replaceId: undefined },
        { id: "r1", replaceId: "R1" },
        { id: "r2", replaceId: "R2" },
    ];
    const p2 = planReplaceCleanup(docs, "R2");
    check(!p2.superseded && JSON.stringify(p2.toDelete) === '["append","r1"]', "newest keeps own, deletes older + appends");
    const p1 = planReplaceCleanup(docs, "R1");
    check(p1.superseded && p1.maxRid === "R2", "older replace sees it is superseded");
    check(JSON.stringify(p1.toDelete) === '["append","r1"]', "superseded replace deletes its own set");
    check(planReplaceCleanup([], "R1").toDelete.length === 0, "empty group: nothing to delete");
}

// In-memory model of the route's replaceGroup(): writes in chunks, then
// re-reads the group and runs planReplaceCleanup. Each step is a separate
// function so two replaces can be interleaved in every possible order.
function replaceSteps(store, rid, n, chunks) {
    const ids = Array.from({ length: n }, (_, i) => `${rid}-${i}`);
    const size = Math.ceil(n / chunks);
    const steps = [];
    for (let c = 0; c < chunks; c++) {
        steps.push(() => {
            for (const id of ids.slice(c * size, (c + 1) * size)) {
                store.set(id, { id, replaceId: rid });
            }
        });
    }
    const result = {};
    steps.push(() => {
        const plan = planReplaceCleanup([...store.values()], rid);
        plan.toDelete.forEach((id) => store.delete(id));
        result.superseded = plan.superseded;
    });
    return { steps, ids, result };
}

function interleavings(a, b) {
    if (!a.length) return [b];
    if (!b.length) return [a];
    return [
        ...interleavings(a.slice(1), b).map((rest) => [a[0], ...rest]),
        ...interleavings(a, b.slice(1)).map((rest) => [b[0], ...rest]),
    ];
}

console.log("Overlapping replaces (all interleavings)");
{
    let orders = 0;
    let allGood = true;
    let neverEmpty = true;
    let olderSuperseded = true;

    // A starts first (smaller replaceId); each writes in 3 chunks.
    const tagged = (side, n) => Array.from({ length: n }, (_, i) => `${side}${i}`);
    for (const order of interleavings(tagged("A", 4), tagged("B", 4))) {
        orders++;
        const store = new Map();
        store.set("old-append", { id: "old-append" });
        store.set("old-0", { id: "old-0", replaceId: "R0" });
        const A = replaceSteps(store, "R1", 6, 3);
        const B = replaceSteps(store, "R2", 5, 3);
        const counters = { A: 0, B: 0 };
        for (const s of order) {
            const side = s[0];
            (side === "A" ? A : B).steps[counters[side]++]();
            if (store.size === 0) neverEmpty = false;
        }
        const final = [...store.keys()].sort().join(",");
        if (final !== [...B.ids].sort().join(",")) allGood = false;
        // A is superseded exactly when B wrote before A's cleanup ran
        const bWroteFirst = order.indexOf("A3") > order.indexOf("B0");
        if (A.result.superseded !== bWroteFirst || B.result.superseded) olderSuperseded = false;
    }
    check(orders === 70, `checked ${orders} interleavings`);
    check(allGood, "every interleaving ends with exactly the newer replace's set");
    check(neverEmpty, "the group is never empty at any step");
    check(olderSuperseded, "older reports superseded exactly when the newer wrote first; newer never does");
}

console.log("Partial failure and retry");
{
    const store = new Map([["old", { id: "old", replaceId: "R0" }]]);
    const A = replaceSteps(store, "R1", 6, 3);
    A.steps[0](); // first chunk written, then the request dies
    check(store.has("old") && store.size === 3, "after failure: old set plus partial new set");
    const retry = replaceSteps(store, "R2", 6, 3);
    retry.steps.forEach((s) => s());
    check(
        [...store.keys()].sort().join(",") === [...retry.ids].sort().join(","),
        "retry leaves only the retry's full set"
    );
}

console.log("Single-batch pre-read path");
{
    // Mirrors replaceGroup's <=500 branch: plan before writing; if a newer
    // replace is already present, skip writing and report superseded.
    const store = new Map([
        ["old", { id: "old", replaceId: "R0" }],
        ["newer", { id: "newer", replaceId: "R5" }],
    ]);
    const before = planReplaceCleanup([...store.values()], "R3");
    check(before.superseded && JSON.stringify(before.toDelete) === '["old"]', "pre-read sees newer replace, deletes only older");
}

// ── 5. GET filters ──────────────────────────────────────────────────────────

console.log("GET filters");
{
    const anns = [
        { id: 1, group: "g", tags: ["a", "b"] },
        { id: 2, group: "h", tags: ["a"] },
        { id: 3, tags: [] },
        { id: 4 },
    ];
    check(filterAnnotations(anns, {}).length === 4, "no filters returns all");
    check(filterAnnotations(anns, { group: "g" }).map((a) => a.id).join() === "1", "?group= filters");
    check(filterAnnotations(anns, { tag: "a" }).map((a) => a.id).join() === "1,2", "?tag= filters");
    check(filterAnnotations(anns, { tag: "#b" }).map((a) => a.id).join() === "1", "?tag= ignores leading #");
    check(filterAnnotations(anns, { group: "h", tag: "a" }).map((a) => a.id).join() === "2", "filters combine");

    const files = [
        { id: 1, status: "available" },
        { id: 2, status: "deleted" },
        { id: 3 },
    ];
    check(filterVideos(files).map((f) => f.id).join() === "1,3", "deleted hidden; missing status kept");
    check(filterVideos(files, true).length === 3, "includeDeleted shows all");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
