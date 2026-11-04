import { Router } from "express";

import { FilesData } from "../../../data/files.js";
import { JobsData } from "../../../data/jobs.js";
import { UploadsData } from "../../../data/uploads.js";
import { ChunksData } from "../../../data/chunk.js";
import { AnnotationsData } from "../../../data/annotations.js";
import { database } from "../../../data/db.js";
import Hierarchy from "../../../util/hierarchy.js";
import { orgContext } from "../../../data/orgContext.js";
import {
    getUploadStorage,
    guessMimeType,
    getFetchUrl,
    buildAnnotationsResponse,
    resolveFile,
    requireHierarchy,
} from "../helpers.js";
import {
    validateCreateRequest,
    buildAnnotationDoc,
    scopeOwned,
    isOwnedBy,
    planReplaceCleanup,
    filterVideos,
} from "../annotationsLogic.js";

const BATCH_SIZE = 500;

const router = Router();

// Lists all videos for the authenticated org (minimal metadata, no chunks).
router.get("/", async (req, res) => {
    try {
        const files = new FilesData();
        const videos = await files.getByOrgAndContext(req.apiKey.oid, "video");

        const includeDeleted = req.query.includeDeleted === "true";
        const result = filterVideos(videos || [], includeDeleted).map((file) => ({
            id: file.id,
            filename: file.filename,
            token: file.token,
            hierarchy: file.hierarchy,
            status: file.status ?? null,
            created: file.created?.toDate?.()?.toISOString() ?? file.created,
            updated: file.updated?.toDate?.()?.toISOString() ?? file.updated,
        }));

        return res.status(200).json(result);
    } catch (error) {
        console.error("Error listing videos:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to list videos",
        });
    }
});

// Returns a signed upload URL and an upload token for completing the upload.
router.post("/upload/request", async (req, res) => {
    let { filename, mimeType } = req.body || {};

    if (!filename) {
        return res
            .status(400)
            .json({ error: "Bad Request", message: "filename is required" });
    }

    mimeType = mimeType || guessMimeType(filename);
    if (!mimeType.startsWith("video/")) {
        return res.status(400).json({
            error: "Bad Request",
            message: "File does not appear to be a video",
        });
    }

    const oid = req.apiKey.oid;
    const destinationPath = "videos";
    const remotePath = `files/${oid}/${destinationPath}/${filename}`;

    try {
        const storage = getUploadStorage();
        const uploadUrl = await storage.createSignedUrl(
            remotePath,
            "PUT",
            15 * 60,
            mimeType
        );

        const uploads = new UploadsData();
        const uploadToken = await uploads.create({
            remotePath,
            filename,
            destinationPath,
            mimeType,
            oid,
            uid: req.apiKey.uid || "api:" + req.apiKey.id,
        });

        console.log(
            `Created upload URL for ${filename} (token: ${uploadToken}) by API key ${req.apiKey.id}`
        );

        return res.status(200).json({ uploadUrl, uploadToken });
    } catch (error) {
        console.error("Error creating upload URL:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to create upload URL",
        });
    }
});

// Completes an upload, saves a file record, and queues processing.
router.post("/upload/complete", async (req, res) => {
    const { uploadToken, location, betaPipeline } = req.body || {};

    if (!uploadToken) {
        return res.status(400).json({
            error: "Bad Request",
            message: "uploadToken is required",
        });
    }

    try {
        const uploads = new UploadsData();
        const upload = await uploads.getById(uploadToken);

        if (!upload) {
            return res
                .status(404)
                .json({ error: "Not Found", message: "Upload not found" });
        }

        if (upload.oid !== req.apiKey.oid) {
            return res.status(403).json({
                error: "Forbidden",
                message: "You do not have access to this upload",
            });
        }

        if (betaPipeline) {
            const org = orgContext.getCurrentOrg();
            if (!org?.flags?.betaPipeline) {
                return res.status(403).json({
                    error: "Forbidden",
                    message:
                        "Beta pipeline access is not enabled for your organization",
                });
            }
        }

        // Save file record — orgContext is set by requireApiKey middleware
        const files = new FilesData();
        const fileId = await files.save(
            upload.filename,
            upload.destinationPath,
            "video",
            upload.mimeType
        );

        // Queue processing job
        const uid = req.apiKey.uid || "api:" + req.apiKey.id;
        const jobs = new JobsData();
        const jobId = await jobs.queueJob(
            "file",
            fileId,
            "ProcessFootage",
            uid,
            upload.oid,
            location || null,
            betaPipeline ? { beta: true } : null
        );

        // Link job to file record
        await files.update(fileId, { job: jobId });

        // Clean up upload tracking record
        await uploads.delete(upload.id);

        console.log(
            `Completed upload for ${upload.filename}: fileId=${fileId}, jobId=${jobId}`
        );

        return res.status(200).json({
            fileId,
            jobId,
            message: "Upload complete, processing queued",
        });
    } catch (error) {
        console.error("Error completing upload:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to complete upload",
        });
    }
});

// Returns the status of a video file and its associated processing job(s).
router.get("/status/:id", async (req, res) => {
    const fileId = req.params.id;

    if (!fileId) {
        return res
            .status(400)
            .json({ error: "Bad Request", message: "File ID is required" });
    }

    try {
        const files = new FilesData();
        const file = await files.getById(fileId);

        if (!file) {
            return res
                .status(404)
                .json({ error: "Not Found", message: "File not found" });
        }

        if (file.oid !== req.apiKey.oid) {
            return res.status(403).json({
                error: "Forbidden",
                message: "You do not have access to this file",
            });
        }

        const jobs = new JobsData();
        const processJobs = await jobs.getByRef(
            "file",
            fileId,
            "ProcessFootage"
        );
        const rootJob = processJobs?.[0];

        let jobTree = [];
        if (rootJob) {
            jobTree = await jobs.getJobTree(rootJob.id);
        }

        return res.status(200).json({
            file: {
                id: file.id,
                filename: file.filename,
                context: file.context,
                type: file.type,
                created: file.created,
            },
            jobs: jobTree,
        });
    } catch (error) {
        console.error("Error fetching video status:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to fetch video status",
        });
    }
});

// Get annotations for a video by file ID or file token
router.get("/:id/annotations", async (req, res) => {
    try {
        const file = await resolveFile(req, res);
        if (!file || !requireHierarchy(file, res)) return;

        const result = await buildAnnotationsResponse(file.hierarchy, {
            group: req.query.group,
            tag: req.query.tag,
        });
        return res.status(200).json(result);
    } catch (error) {
        console.error("Error fetching annotations:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to fetch annotations",
        });
    }
});

// Creates annotations on a video, optionally replacing an existing group.
router.post("/:id/annotations", async (req, res) => {
    try {
        const file = await resolveFile(req, res);
        if (!file || !requireHierarchy(file, res)) return;

        const { errors, itemErrors, value } = validateCreateRequest(req.body);
        if (!value) {
            return res.status(400).json({
                error: "Bad Request",
                message: errors[0] || "One or more annotations are invalid",
                errors,
                itemErrors,
            });
        }

        const owner = {
            oid: req.apiKey.oid,
            application: req.apiKey.application,
        };
        const hierarchy = new Hierarchy(file.hierarchy).toFileOrEventString();
        const replaceId = value.replace ? database.pushid() : undefined;
        const docs = value.items.map((item) =>
            buildAnnotationDoc(item, {
                hierarchy,
                ...owner,
                group: value.group,
                replaceId,
            })
        );

        const annotationsData = new AnnotationsData();

        if (!value.replace) {
            const ids = await annotationsData.createMany(docs);
            return res.status(201).json({
                created: ids.length,
                deleted: 0,
                ids,
                superseded: false,
            });
        }

        const result = await replaceGroup(
            annotationsData,
            hierarchy,
            owner,
            value.group,
            replaceId,
            docs
        );
        return res.status(201).json(result);
    } catch (error) {
        console.error("Error creating annotations:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to create annotations",
        });
    }
});

/**
 * Bulk replace (spec §2). Writes the new set, then re-reads the group and
 * deletes everything older than the newest replaceId present. When the
 * whole swap fits in one batch it's done atomically first; the re-read
 * still runs to resolve overlap with other replaces.
 */
async function replaceGroup(annotationsData, hierarchy, owner, group, replaceId, docs) {
    const readGroup = async () =>
        scopeOwned(await annotationsData.getByHierarchy(hierarchy), owner, group);

    let ids = [];
    let deleted = 0;

    if (docs.length <= BATCH_SIZE) {
        const before = planReplaceCleanup(await readGroup(), replaceId);

        if (before.superseded) {
            // A newer replace has already written; ours would only be
            // deleted again, so skip writing it.
            await annotationsData.deleteMany(before.toDelete);
            return {
                created: 0,
                deleted: before.toDelete.length,
                ids: [],
                superseded: true,
            };
        }

        if (docs.length + before.toDelete.length <= BATCH_SIZE) {
            ids = await annotationsData.createAndDelete(docs, before.toDelete);
            deleted += before.toDelete.length;
        } else {
            ids = await annotationsData.createMany(docs);
        }
    } else {
        ids = await annotationsData.createMany(docs);
    }

    const after = planReplaceCleanup(await readGroup(), replaceId);
    deleted += await annotationsData.deleteMany(after.toDelete);

    return {
        created: ids.length,
        deleted,
        ids,
        superseded: after.superseded,
    };
}

// Deletes this application's annotations in one group.
router.delete("/:id/annotations", async (req, res) => {
    const group = req.query.group;
    if (!group || typeof group !== "string") {
        return res.status(400).json({
            error: "Bad Request",
            message: "group query parameter is required",
        });
    }

    try {
        const file = await resolveFile(req, res);
        if (!file || !requireHierarchy(file, res)) return;

        const annotationsData = new AnnotationsData();
        const owned = scopeOwned(
            await annotationsData.getByHierarchy(file.hierarchy),
            { oid: req.apiKey.oid, application: req.apiKey.application },
            group
        );
        const deleted = await annotationsData.deleteMany(owned.map((a) => a.id));

        return res.status(200).json({ deleted });
    } catch (error) {
        console.error("Error deleting annotation group:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to delete annotations",
        });
    }
});

// Deletes one annotation created by this application.
router.delete("/:id/annotations/:annotationId", async (req, res) => {
    try {
        const file = await resolveFile(req, res);
        if (!file || !requireHierarchy(file, res)) return;

        const annotationsData = new AnnotationsData();
        const annotation = await annotationsData.getById(req.params.annotationId);
        const hierarchy = new Hierarchy(file.hierarchy).toFileOrEventString();

        if (!annotation || annotation.hierarchy !== hierarchy) {
            return res
                .status(404)
                .json({ error: "Not Found", message: "Annotation not found" });
        }

        if (
            !isOwnedBy(annotation, {
                oid: req.apiKey.oid,
                application: req.apiKey.application,
            })
        ) {
            return res.status(403).json({
                error: "Forbidden",
                message: "This annotation was not created by your application",
            });
        }

        await annotationsData.deleteAnnotation(annotation.id);
        return res.status(200).json({ deleted: 1 });
    } catch (error) {
        console.error("Error deleting annotation:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to delete annotation",
        });
    }
});

// Deletes a video: marks it deleted, removes every annotation on it, then
// queues DeleteFootage. Safe to retry: sweeps again, queues at most one job.
router.delete("/:id", async (req, res) => {
    try {
        const file = await resolveFile(req, res, { allowDeleted: true });
        if (!file) return;

        const files = new FilesData();
        if (file.status !== "deleted") {
            await files.update(file.id, {
                status: "deleted",
                deletedAt: Date.now(),
            });
        }

        let annotationsDeleted = 0;
        if (file.hierarchy) {
            const annotationsData = new AnnotationsData();
            const all = await annotationsData.getByHierarchy(file.hierarchy);
            annotationsDeleted = await annotationsData.deleteMany(
                all.map((a) => a.id)
            );
        }

        const jobs = new JobsData();
        const existing = await jobs.getByRef("file", file.id, "DeleteFootage");
        let jobId = existing?.[0]?.id;
        if (!jobId) {
            jobId = await jobs.queueJob(
                "file",
                file.id,
                "DeleteFootage",
                "api:" + req.apiKey.id,
                file.oid
            );
        }

        console.log(
            `Deleted video ${file.id} via API key ${req.apiKey.id}: job=${jobId}, annotations=${annotationsDeleted}`
        );

        return res.status(200).json({ jobId, annotationsDeleted });
    } catch (error) {
        console.error("Error deleting video:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to delete video",
        });
    }
});

// Gets the results of a processed video
router.get("/:id", async (req, res) => {
    try {
        const file = await resolveFile(req, res);
        if (!file || !requireHierarchy(file, res)) return;

        const hierarchy = new Hierarchy(file.hierarchy);
        const chunkData = new ChunksData();
        const chunks = await chunkData.getByHierarchy(hierarchy);
        const chunkResult = chunks.map((chunk) => ({
            id: chunk.id,
            date: chunk.date,
            minuteOfDay: chunk.minuteOfDay,
            duration: chunk.duration,
            startTime: chunk.startTime,
            playbackMetadata: {
                segments: chunk.playbackSegments,
                durations: chunk.playbackDurations,
                bitrates: chunk.playbackBitrates,
                qualities: chunk.playbackQualities,
                prefix: chunk.playbackPrefix,
            },
            expressionsUrl: getFetchUrl(chunk.storage, chunk.expressionsPath),
            demographicsUrl: getFetchUrl(chunk.storage, chunk.demographicsPath),
            videoUrl: getFetchUrl(chunk.storage, chunk.path),
        }));

        const summaryPath =
            `summaries/${hierarchy.toFileOrEventString("/")}` +
            `/summary-${hierarchy.toString("-")}.json`;

        const summaryUrl = getFetchUrl("firebase", summaryPath);

        const result = {
            ...file,
            created: file.created?.toDate().toISOString(),
            updated: file.updated.toDate().toISOString(),
            playlists: {
                "360p": `/playlist/${hierarchy.toString("-")}-360p.m3u8`,
                "720p": `/playlist/${hierarchy.toString("-")}-720p.m3u8`,
                "1080p": `/playlist/${hierarchy.toString("-")}-1080p.m3u8`,
                "4k": `/playlist/${hierarchy.toString("-")}-4k.m3u8`,
            },
            chunks: chunkResult,
            summaryUrl,
        };

        return res.status(200).json(result);
    } catch (error) {
        console.error("Error fetching video results:", error);
        return res.status(500).json({
            error: "Internal Server Error",
            message: "Failed to fetch video results",
        });
    }
});

export default router;
