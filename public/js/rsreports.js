import { v as van } from './chunks/van-t8DywzvC.js';
import { M as Modal, T as Tabs } from './chunks/van-ui-YSP0ZuSh.js';
import { eventBus } from './chunks/eventbus-CgpxZhAr.js';
import { P as ProfilesData, b as progress, s as summarizer, d as activeBoxManager, e as scoring, g as geomUtil, f as demographics, p as profilesData } from './chunks/summarizer-DPrSsSEe.js';
import { e as events } from './chunks/events-C359rHKD.js';
import { d as database } from './chunks/apiUtil-DH-oTTpI.js';
import { t as timeUtil } from './chunks/time-9Nm7-07Z.js';
import { H as Hierarchy } from './chunks/hierarchy-HD-XXbBO.js';
import { A as AnnotationsData } from './chunks/annotations-CEVriSTX.js';
import { o as orgContext } from './chunks/orgContext-DDba4-FQ.js';
import { F as FilesData } from './chunks/files-DGpddDzV.js';
import { e as effectiveStatus } from './chunks/fileUpload-Db-dphHC.js';
import './chunks/storage-ClZQ8jst.js';
import './chunks/events-Bw-ENYaY.js';
import './chunks/jobs-SPxqEgdD.js';

class Profiles extends ProfilesData {
    constructor() {
        super();
    }

    async setSelectorToAll() {
        const profiles = await this.getAll();
        this.profileListState.val = profiles;
    }

    createOptionElement(profileData, selected) {
        const { option } = van.tags;

        const displayName = profileData.name || "Unnamed Profile";
        const displayDescription = profileData.description
            ? ` - ${profileData.description}`
            : "";
        const displayText = `${displayName}${displayDescription}`;

        return option(
            {
                value: profileData.id,
                selected: profileData.id == selected,
            },
            displayText
        );
    }

    createSelectorElement(selected) {
        const { div, select } = van.tags;
        this.profileListState = van.state([]);
        this.setSelectorToAll();

        const container = div({ class: "vyprofiles-selector" }, () => {
            const sel = select({
                id: "profile-select",
                class: "w-full text-black p-1",
            });

            this.profileListState.val.forEach((profileData) =>
                van.add(sel, this.createOptionElement(profileData, selected))
            );

            sel.addEventListener("change", (e) => {
                eventBus.dispatchEvent(
                    new CustomEvent("ui.requestProfile", {
                        detail: e.target.value,
                    })
                );
            });

            return sel;
        });

        return container;
    }
}

const profiles = new Profiles();

class Annotations extends AnnotationsData {
    constructor() {
        super();
        this.annotations = [];
        this.hierarchy = null;

        eventBus.addEventListener("ui.addAnnotation", async (e) => {
            this.addAnnotation(e.detail.hierarchy);
        });

        eventBus.addEventListener("ui.editAnnotation", async (e) => {
            const annotation = e.detail.annotation;
            await this.editAnnotation(annotation);
        });

        eventBus.addEventListener("ui.importTranscript", async (e) => {
            const offset =
                (e.detail.event &&
                    e.detail.event.embed &&
                    e.detail.event.embed.offset * -1) ||
                0;

            this.importTranscript(e.detail.hierarchy, offset);
        });
    }

    getCurrent() {
        if (this.annotations && this.hierarchy) {
            return this.annotations;
        }

        throw new Error("No hierarchy loaded");
    }

    async getByHierarchy(hierarchy) {
        let hier = new Hierarchy(hierarchy);
        let h = hier.toEventString();

        if (this.annotations && this.hierarchy === h) {
            return this.annotations;
        }

        this.hierarchy = h;
        this.annotations = await super.getByHierarchy(hierarchy);

        eventBus.fire("annotations.ready", { hierarchy: h });

        return this.annotations;
    }

    createElement(options = {}) {
        const { div } = van.tags;

        let merged = {
            id: "report-annotations",
            class: "w-full h-auto mt-2",
            ...options,
        };

        this.container = div(merged);

        return this.container;
    }

    async addAnnotation(hierarchy) {
        const result = await this.showAnnotationForm();
        if (!result) return;
        const { action, annotation } = result;

        if (action !== "create") {
            console.warn("Unknown action:", action);
            return;
        }

        await this.saveAnnotation(hierarchy, annotation);

        // Add the new annotation to the cache
        this.annotations.push(annotation);
        this.annotations.sort((a, b) => a.time - b.time);

        // Fire event to notify that annotations have been updated
        eventBus.fire("annotations.updated", {
            hierarchy: annotation.hierarchy,
        });

        return annotation;
    }

    async editAnnotation(existingAnnotation) {
        if (!existingAnnotation) {
            throw new Error("No annotation provided to edit");
        }

        const result = await this.showAnnotationForm(existingAnnotation);
        if (!result) return;
        const { action, annotation } = result;

        if (action === "update") {
            await this.saveAnnotation(existingAnnotation.hierarchy, annotation);
        } else if (action === "delete") {
            await this.deleteAnnotation(existingAnnotation.id);
        } else {
            console.warn("Unknown action:", action);
            return;
        }

        // Remove existing annotation from the cache
        this.annotations = this.annotations.filter(a => a.id !== existingAnnotation.id);

        // Add the edited annotation to the cache if it was updated
        if (action === "update") {
            this.annotations.push(annotation);
            this.annotations.sort((a, b) => a.time - b.time);
        }

        // Fire event to notify that annotations have been updated
        eventBus.fire("annotations.updated", {
            hierarchy: annotation.hierarchy,
        });
    }

    showAnnotationForm(existingAnnotation = null) {
        const defaultTime = timeUtil.playbackTime;
        const hasWallclockTime = timeUtil.wallclockStartTime !== null;

        return new Promise((resolve, reject) => {
            const { div, h3, form, label, input, select, button, option } =
                van.tags;

            // State to track which time mode is selected
            let timeMode = van.state("video"); // "video" or "wallclock"

            let closed = van.state(false);
            let formEl = form(
                { class: "space-y-4" },

                // Time mode selector - only show if wallclock time is available and not editing
                !existingAnnotation && hasWallclockTime
                    ? div(
                          { class: "flex flex-col space-y-1" },
                          label(
                              {
                                  for: "timeMode",
                                  class: "text-sm font-medium text-gray-700 w-20",
                              },
                              "Time Mode"
                          ),
                          select(
                              {
                                  name: "timeMode",
                                  class: "px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900 bg-white",
                                  onchange: (e) => {
                                      timeMode.val = e.target.value;
                                  },
                              },
                              option(
                                  { value: "video", selected: true },
                                  "Video Time (seconds)"
                              ),
                              option(
                                  { value: "wallclock" },
                                  "Wallclock Time (Pacific Time)"
                              )
                          )
                      )
                    : null,

                // Time input - changes based on mode and availability
                div(
                    { class: "flex flex-col space-y-1" },
                    label(
                        {
                            for: "time",
                            class: "text-sm font-medium text-gray-700 w-80",
                        },
                        () => {
                            if (existingAnnotation) return "Time (seconds)";
                            if (!hasWallclockTime) return "Time (seconds)";
                            return timeMode.val === "video"
                                ? "Time (seconds)"
                                : "Wallclock Time (Pacific Time)";
                        }
                    ),
                    input({
                        name: "time",
                        value: () => {
                            // If editing, always show as video time
                            if (existingAnnotation) {
                                return timeUtil.format(
                                    existingAnnotation.time,
                                    true
                                );
                            }

                            if (!hasWallclockTime || timeMode.val === "video") {
                                return timeUtil.format(defaultTime, true);
                            } else {
                                return timeUtil.playbackLocalString;
                            }
                        },
                        type: "text",
                        class: "px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900",
                        placeholder: () => {
                            if (existingAnnotation || !hasWallclockTime)
                                return "e.g., 125.5 or 2:05.5";
                            return timeMode.val === "video"
                                ? "e.g., 125.5 or 2:05.5"
                                : "e.g., 12/15/2023 14:30:00";
                        },
                    })
                ),

                // Helper text
                div({ class: "text-xs text-gray-500" }, () => {
                    if (existingAnnotation || !hasWallclockTime) {
                        return "Enter time in seconds (e.g., 125.5) or HH:MM:SS format (e.g., 2:05.5)";
                    }
                    return timeMode.val === "video"
                        ? "Enter time in seconds (e.g., 125.5) or MM:SS format (e.g., 2:05.5)"
                        : "Enter date/time in MM/DD/YYYY HH:MM:SS format (Pacific Time)";
                }),

                // Type of annotation (transcript, action, event, note)
                div(
                    { class: "flex flex-col space-y-1" },
                    label(
                        {
                            for: "type",
                            class: "text-sm font-medium text-gray-700 w-20",
                        },
                        "Type"
                    ),
                    select(
                        {
                            name: "type",
                            class: "px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900 bg-white",
                        },
                        option(
                            {
                                value: "transcript",
                                selected:
                                    existingAnnotation?.type === "transcript",
                            },
                            "Transcript"
                        ),
                        option(
                            {
                                value: "action",
                                selected: existingAnnotation?.type === "action",
                            },
                            "Game Action"
                        ),
                        option(
                            {
                                value: "event",
                                selected: existingAnnotation?.type === "event",
                            },
                            "Non-Game Event"
                        ),
                        option(
                            {
                                value: "note",
                                selected:
                                    !existingAnnotation ||
                                    existingAnnotation?.type === "note",
                            },
                            "Note"
                        )
                    )
                ),

                // Importance (low, medium, high, critical)
                div(
                    { class: "flex flex-col space-y-1" },
                    label(
                        {
                            for: "importance",
                            class: "text-sm font-medium text-gray-700 w-20",
                        },
                        "Importance"
                    ),
                    select(
                        {
                            name: "importance",
                            class: "px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900 bg-white",
                        },
                        option(
                            {
                                value: "low",
                                selected:
                                    existingAnnotation?.importance === "low",
                            },
                            "Low"
                        ),
                        option(
                            {
                                value: "medium",
                                selected:
                                    !existingAnnotation ||
                                    existingAnnotation?.importance === "medium",
                            },
                            "Medium"
                        ),
                        option(
                            {
                                value: "high",
                                selected:
                                    existingAnnotation?.importance === "high",
                            },
                            "High"
                        ),
                        option(
                            {
                                value: "critical",
                                selected:
                                    existingAnnotation?.importance ===
                                    "critical",
                            },
                            "Critical"
                        )
                    )
                ),

                // Text content (string)
                div(
                    { class: "flex flex-col space-y-1" },
                    label(
                        {
                            for: "content",
                            class: "text-sm font-medium text-gray-700 w-20",
                        },
                        "Content"
                    ),
                    input({
                        name: "content",
                        value: existingAnnotation?.content || "",
                        class: "px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900",
                    })
                ),

                // Submit and Cancel buttons
                div(
                    { class: "flex space-x-3 pt-4" },
                    button(
                        {
                            type: "button",
                            class: "px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2",
                            onclick: async () => {
                                try {
                                    if (existingAnnotation) {
                                        // Update existing annotation
                                        const updatedAnnotation =
                                            this.getAnnotationData(formEl);

                                        updatedAnnotation.id =
                                            existingAnnotation.id;
                                        closed.val = true;
                                        resolve({
                                            action: "update",
                                            annotation: updatedAnnotation,
                                        });
                                    } else {
                                        // Create new annotation
                                        const annotation =
                                            this.getAnnotationData(formEl);
                                        closed.val = true;
                                        resolve({
                                            action: "create",
                                            annotation,
                                        });
                                    }
                                } catch (error) {
                                    reject(error);
                                }
                            },
                        },
                        existingAnnotation
                            ? "Update Annotation"
                            : "Create Annotation"
                    ),
                    // Delete button (only when editing)
                    ...(existingAnnotation
                        ? [
                              button(
                                  {
                                      type: "button",
                                      class: "px-4 py-2 bg-red-500 text-white rounded hover:bg-red-600 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2",
                                      onclick: async () => {
                                          if (
                                              confirm(
                                                  "Are you sure you want to delete this annotation?"
                                              )
                                          ) {
                                              try {
                                                  closed.val = true;
                                                  resolve({
                                                      action: "delete",
                                                      annotation:
                                                          existingAnnotation,
                                                  });
                                              } catch (error) {
                                                  reject(error);
                                              }
                                          }
                                      },
                                  },
                                  "Delete"
                              ),
                          ]
                        : []),
                    button(
                        {
                            type: "button",
                            class: "px-4 py-2 bg-gray-300 text-gray-700 rounded hover:bg-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2",
                            onclick: () => {
                                closed.val = true;
                                resolve(null);
                            },
                        },
                        "Cancel"
                    )
                )
            );

            van.add(
                document.body,
                Modal(
                    {
                        closed,
                        backgroundStyleOverrides: {
                            "align-items": "flex-start", // Align to top instead of center
                            "padding-top": "15vh", // Add some padding from the top
                        },
                    },
                    div(
                        { class: "p-3 w-[750px] rounded-lg shadow-lg" },
                        h3(
                            {
                                class: "text-lg font-semibold text-gray-900 mb-4 border-b pb-2",
                            },
                            existingAnnotation
                                ? "Edit Annotation"
                                : "Create Annotation"
                        ),
                        formEl
                    )
                )
            );
        });
    }

    getAnnotationData(formEl) {
        const hasWallclockTime = timeUtil.wallclockStartTime !== null;

        const formData = new FormData(formEl);
        const timeMode = formData.get("timeMode") || "video";
        const timeInput = formData.get("time") || "";
        const type = formData.get("type") || "note";
        const importance = formData.get("importance") || "medium";
        const content = formData.get("content") || "";

        let time = 0;

        if (timeMode === "video" || !hasWallclockTime) {
            // Parse as video time (seconds or MM:SS format)
            time = timeUtil.toSeconds(timeInput) || 0;
        } else {
            // Parse as wallclock time and convert to video time
            time = timeUtil.toSecondsFromLocalString(timeInput);
        }

        // Extract tags from content as an array
        const tags = content
            .split(/\s+/)
            .filter((word) => word.startsWith("#"))
            .map((tag) => tag.slice(1));

        const annotation = {
            time,
            type,
            importance,
            content,
            tags,
        };

        return annotation;
    }

    async importTranscript(hierarchy, defaultOffset = 0) {
        // Show the import transcript form
        const annotations = await this.showImportTranscriptForm(defaultOffset);

        // If we get annotations back, save them
        if (annotations && annotations.length > 0) {
            await this.deleteTranscript(hierarchy);
            await this.saveTranscript(hierarchy, annotations);

            this.annotations = annotations;
            // Fire event to notify that annotations have been updated
            eventBus.fire("annotations.updated", {
                hierarchy: hierarchy,
            });
        }
    }

    async showImportTranscriptForm(defaultOffset = 0) {
        return new Promise((resolve, reject) => {
            const { div, h3, form, label, input, button, textarea } = van.tags;

            let closed = van.state(false);
            let formEl = form(
                { class: "space-y-4" },

                // Time offset in seconds
                div(
                    { class: "flex flex-col space-y-1" },
                    label(
                        {
                            for: "offset",
                            class: "text-sm font-medium text-gray-700 w-20",
                        },
                        "Offset Time (seconds)"
                    ),
                    input({
                        name: "offset",
                        value: timeUtil.format(defaultOffset, true),
                        type: "text",
                        class: "px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900",
                    })
                ),

                // Text content (string)
                div(
                    { class: "flex flex-col space-y-1" },
                    label(
                        {
                            for: "transcript",
                            class: "text-sm font-medium text-gray-700 w-20",
                        },
                        "Transcript"
                    ),
                    textarea({
                        name: "transcript",
                        value: "",
                        class: "px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900",
                    })
                ),

                // Submit and Cancel buttons
                div(
                    { class: "flex space-x-3 pt-4" },
                    button(
                        {
                            type: "button",
                            class: "px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2",
                            onclick: async () => {
                                try {
                                    const transcript =
                                        this.getTranscriptData(formEl);
                                    closed.val = true;
                                    resolve(transcript);
                                } catch (error) {
                                    reject(error);
                                }
                            },
                        },
                        "Import Transcript"
                    ),
                    button(
                        {
                            type: "button",
                            class: "px-4 py-2 bg-gray-300 text-gray-700 rounded hover:bg-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2",
                            onclick: () => {
                                closed.val = true;
                                resolve(null);
                            },
                        },
                        "Cancel"
                    )
                )
            );

            van.add(
                document.body,
                Modal(
                    {
                        closed,
                        backgroundStyleOverrides: {
                            "align-items": "flex-start", // Align to top instead of center
                            "padding-top": "15vh", // Add some padding from the top
                        },
                    },
                    div(
                        { class: "p-3 w-[500px] rounded-lg shadow-lg" },
                        h3(
                            {
                                class: "text-lg font-semibold text-gray-900 mb-4 border-b pb-2",
                            },
                            "Import Transcript"
                        ),
                        formEl
                    )
                )
            );
        });
    }

    getTranscriptData(formEl) {
        const formData = new FormData(formEl);
        const offset = timeUtil.toSeconds(formData.get("offset")) || 0;
        const transcriptText = formData.get("transcript") || "";

        // Split transcriptText into lines, then parse each line for time and text
        const lines = transcriptText.split("\n");
        const annotations = [];
        let currentTime = offset;        

        lines.forEach((line) => {
            // Match [mm:ss] or [hh:mm:ss] at start of line
            const match = line.match(/^(\s*\d{1,2}:\d{2}(?::\d{2})?)/);

            // If we match set currentTime and strip the time part from the line
            if (match) {
                const timeStr = match[1];
                currentTime = timeUtil.toSeconds(timeStr, true) + offset;
                // Remove the time part from the line to get the actual content
                line = line.replace(timeStr, "").trim();

            } 
            
            // Match human-readable time formats like "1 hour, 30 minutes, 20 seconds" at start of line
            const match2 = line.match(
                /^(\s*(?:\d+ (?:hour|minute|second)s?,?\s*){1,3})/
            );
            
            // If we match set the current time and strip the time part from the line
            if (match2) {
                const timeStr2 = match2[1];
                currentTime = timeUtil.toSecondsFromHuman(timeStr2) + offset;
                // Remove the time part from the line to get the actual content
                line = line.replace(timeStr2, "").trim();
            } 
            
            // If there's any text left write it as an annotation
            if (line.trim() !== "") {
                annotations.push({
                    time: currentTime,
                    type: "transcript",
                    importance: "medium",
                    content: line.trim(),
                });

                console.log(currentTime, line.trim());
            }
        });

        return annotations;
    }

    async deleteTranscript(hierarchy) {
        const { closed, pct } = progress.show(
            "Deleting Existing Transcript..."
        );

        await super.deleteTranscript(hierarchy, pct, closed);

        closed.val = true;
    }

    async saveTranscript(hierarchy, annotations) {
        const { closed, pct } = progress.show("Importing Transcript...");

        await super.saveTranscript(hierarchy, annotations, pct, closed);

        closed.val = true;
    }

    // async getAvailable() {
    //     const events = await database.query(
    //         "events",
    //         { status: "available" },
    //         "begin"
    //     );
    //     return events;
    // }
}

const annotations = new Annotations();

class Exporter {
    constructor() {
        this.hierarchy = null;
        this.annotations = null;
        this.aidx = null;

        this.summaries = null;
        this.sidx = null;

        eventBus.on("ui.requestExport", () => {
            this.export();
        });

        eventBus.on("annotations.ready", () => {
            this.annotations = annotations.getCurrent();
            this.aidx = 0;
        });

        eventBus.on("summarizer.ready", () => {
            this.summaries = summarizer.getAll();
            this.sidx = 0;
        });

        eventBus.on("playback.ready", (e) => {
            this.hierarchy = new Hierarchy(e.detail.hierarchy);
        });
    }

    getRow() {
        let row = {};
        let hasData = false;
        let time = null;

        for (let i = 0; i < this.summaries.length; i++) {
            let camera = i + 1;
            let summary = this.summaries[i][this.sidx];

            if (summary) {
                hasData = true;
                time = summary.startTime;
                row[`score_${camera}`] = summary.score.toFixed(0);
                row[`people_${camera}`] = summary.people;
            } else {
                row[`score_${camera}`] = null;
                row[`people_${camera}`] = null;
            }
        }

        this.sidx++;

        if (!hasData) return null;

        row["location"] = this.hierarchy.location;
        row["date"] = this.hierarchy.date;
        row["time"] = Math.floor(time);
        row["wallclock_time"] = timeUtil.toLocalTimeStringFromSeconds(time);

        if (this.annotations && this.aidx < this.annotations.length) {
            let annotation = this.annotations[this.aidx];
            if (annotation.time <= Math.floor(time)) {
                row["annotation_type"] = annotation.type;
                row["annotation_importance"] = annotation.importance;
                row["annotation_content"] = annotation.content;
                this.aidx++;
            } else {
                row["annotation_type"] = null;
                row["annotation_importance"] = null;
                row["annotation_content"] = null;
            }
        }

        return row;
    }

    createCsvContent() {
        const columns = [
            "location",
            "date",
            "time",
            "wallclock_time",
            "score_1",
            "score_2",
            "score_3",
            "score_4",
            "score_5",
            "people_1",
            "people_2",
            "people_3",
            "people_4",
            "people_5",
            "annotation_type",
            "annotation_importance",
            "annotation_content",
        ];

        const rows = [columns.join(",")]; // Header row

        // Reset indices for fresh iteration
        this.sidx = 0;
        this.aidx = 0;

        let row;
        while ((row = this.getRow()) !== null) {
            const values = columns.map((column) => {
                const value = row[column];
                if (value === null || value === undefined) return "";

                const stringValue = String(value);
                // Escape CSV special characters
                if (
                    stringValue.includes(",") ||
                    stringValue.includes('"') ||
                    stringValue.includes("\n")
                ) {
                    return `"${stringValue.replace(/"/g, '""')}"`;
                }
                return stringValue;
            });

            rows.push(values.join(","));
        }

        return rows.join("\n");
    }

    downloadBlob(filename, content) {
        const blob = new Blob([content], {
            type: "text/csv;charset=utf-8;",
        });
        const link = document.createElement("a");
        const url = URL.createObjectURL(blob);

        link.setAttribute("href", url);
        link.setAttribute("download", filename);
        link.style.visibility = "hidden";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    getFilename() {
        let h = this.hierarchy;
        return `export-${h.location || h.org}-${h.date || h.file}.csv`;
    }

    async export() {
        console.log("Exporting data...");

        const filename = this.getFilename();
        const csvContent = this.createCsvContent();
        this.downloadBlob(filename, csvContent);

        console.log("Export complete.");
    }
}

new Exporter();

class Heatmap {
    constructor() {
        this.canvas = null;
        this.originalWidth = 3840;
        this.originalHeight = 2160;

        eventBus.addEventListener("playback.timeupdate", (e) => {
            this.paint();
        });

        eventBus.addEventListener("ui.hierarchyChanged", (e) => {
            this.paint();
        });

        eventBus.addEventListener("scoring.video", (e) => {
            const video = e.detail;
            if (video.width && video.height) {
                this.originalWidth = video.width;
                this.originalHeight = video.height;
            }
        });
    }

    createElement(options = {}) {
        const { canvas } = van.tags;

        let merged = {
            id: "report-viz-heatmap",
            width: 1280,
            height: 720,
            ...options,
        };

        this.canvas = canvas(merged);

        this.canvas.addEventListener("click", (e) => {
            eventBus.fire("heatmap.click", {});
        });
        this.canvas.addEventListener("mousemove", (e) => {
            const rect = this.canvas.getBoundingClientRect();
            // Calculate the mouse position relative to the canvas
            // and scale it to the original video resolution
            const x = Math.floor(
                ((e.clientX - rect.left) / rect.width) * this.originalWidth
            );
            const y = Math.floor(
                ((e.clientY - rect.top) / rect.height) * this.originalHeight
            );

            eventBus.fire("heatmap.mousemove", {
                x: x,
                y: y,
                clientX: e.clientX,
                clientY: e.clientY,
            });
        });

        return this.canvas;
    }

    paint() {
        if (!this.canvas) {
            console.error("Canvas element not found");
            return;
        }
        const ctx = this.canvas.getContext("2d");
        if (!ctx) {
            console.error("Failed to get canvas context");
            return;
        }

        // Clear the canvas
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        const activeBoxes = activeBoxManager.get();
        for (const box of activeBoxes) {
            const ox = box.x;
            const oy = box.y;
            const ow = box.w;
            const oh = box.h;
            const score = Math.floor(box.score);
            const expires = box.expires;

            // Scale the box coordinates to the canvas size
            const x = (ox / this.originalWidth) * this.canvas.width;
            const y = (oy / this.originalHeight) * this.canvas.height;
            const w = (ow / this.originalWidth) * this.canvas.width;
            const h = (oh / this.originalHeight) * this.canvas.height;

            // Calculate center and radiuses for the radial gradient
            const cx = x + w / 2;
            const cy = y + h / 2;
            const rw = w * 5.0;
            const rh = h * 5.0;
            const rx = cx - rw / 2;
            const ry = cy - rh / 2;
            const innerR = 1;
            const outerR = rh * 0.25;

            // Create the hue based on the score
            var hueOffset = (score / 1000.0) * 64;
            if (hueOffset < 0) hueOffset = Math.max(hueOffset, -64);
            else hueOffset = Math.min(hueOffset, 64);
            const hue = 64 + hueOffset;
            const gradient = ctx.createRadialGradient(
                cx,
                cy,
                innerR,
                cx,
                cy,
                outerR
            );
            const alpha = Math.floor((expires / 3000.0) * 80);
            gradient.addColorStop(0, `hsl(${hue}, 100%, 50%, ${alpha}%)`);
            gradient.addColorStop(1, `hsl(${hue}, 100%, 50%, 0%)`);
            ctx.fillStyle = gradient;

            ctx.fillRect(rx, ry, rw, rh);
        }
    }
}

const heatmap = new Heatmap();

const { div, table, tr, th, td, span } = van.tags;

class HeatmapDetail {
    constructor() {
        this.container = null;
        this.body = null;

        eventBus.addEventListener("heatmap.mousemove", (e) => {
            const box = scoring.boxAt(e.detail.x, e.detail.y);
            if (box) {
                this.show(box, e.detail.clientX, e.detail.clientY);
            } else {
                this.hide();
            }
        });
    }

    createElement(options = {}) {
        this.body = div();
        const merged = {
            id: "heatmap-detail",
            class:
                "hidden fixed z-[10000] pointer-events-none " +
                "text-xs text-gray-700 bg-white p-2 border " +
                "rounded shadow-lg",
            ...options,
        };
        this.container = div(merged, this.body);
        // Appended to <body> so it escapes any ancestor stacking context and
        // can float above the video.js control bar (z-index: 1000 !important).
        // A high z-index alone isn't enough if a parent forms its own stacking
        // context (transform, opacity, z-index, filter, etc.).
        document.body.appendChild(this.container);
        return this.container;
    }

    show(box, clientX, clientY) {
        const emotionRows = [];
        for (const emotion of box.row.emotions) {
            const score = emotion.score || 0;
            if (!score) continue;
            emotionRows.push(
                tr(
                    td({ class: "w-32" }, emotion.name),
                    td({ class: "w-16 text-right" }, emotion.confidence.toFixed(2)),
                    td({ class: "w-12 text-right" }, score.toFixed(0)),
                ),
            );
        }

        const personId = box.row.person ?? box.activeBox?.person;
        const header =
            personId !== undefined && personId !== null
                ? div({ class: "text-gray-500 mb-1" }, `Person ${personId}`)
                : null;

        let body;
        if (emotionRows.length === 0) {
            body = div(
                { class: "italic text-gray-500" },
                "No contributing emotions",
            );
        } else {
            body = table(
                { class: "table-fixed" },
                tr(
                    th({ class: "w-32 text-left" }, "Emotion"),
                    th({ class: "w-16 text-right" }, "Conf"),
                    th({ class: "w-12 text-right" }, "Score"),
                ),
                ...emotionRows,
                tr({ },
                    td({ class: "text-right pt-2", colspan: "2" }, "Weighted Avg."),
                    td(
                        {
                            class: "text-right pt-2",
                        },
                        span({ class: "font-bold" }, box.row.score.toFixed(0)),
                    ),
                ),
            );
        }

        this.body.replaceChildren(...(header ? [header, body] : [body]));

        const offset = 14;
        const w = this.container.offsetWidth || 240;
        const h = this.container.offsetHeight || 120;
        let left = clientX + offset;
        let top = clientY + offset;
        if (left + w > window.innerWidth) left = clientX - w - offset;
        if (top + h > window.innerHeight) top = clientY - h - offset;
        this.container.style.left = `${left}px`;
        this.container.style.top = `${top}px`;
        this.container.classList.remove("hidden");
    }

    hide() {
        if (this.container) this.container.classList.add("hidden");
    }
}

const heatmapDetail = new HeatmapDetail();

// Synthetic-view renderer (exploration x001). Replaces the video frame with
// a per-person silhouette polygon drawn from the 32-point outline the
// processing pipeline emits, filled with a color encoding the heatmap score.
// Real posture/shape is preserved, facial features are not — maximum PII
// obscuration with the score still readable.
//
// Mirrors the lifecycle pattern in src/viz/heatmap.js: a singleton class
// whose createElement() returns a canvas DOM node, subscribes to
// playback.timeupdate / ui.hierarchyChanged, and paints from
// activeBoxManager.get(). Mousemove/click on the canvas fire the same
// `heatmap.mousemove` / `heatmap.click` eventBus events the heatmap canvas
// fires, so heatmapDetail and the play/pause handler in rsreports.js
// (addHeatmapListeners) work unchanged.
//
// Boxes without a `silhouette` are skipped — this view requires pipeline
// output carrying the outline.
//
// Background: an optional "clean plate" — a frame from the same camera with
// no people in it — is composited under the silhouettes so they sit in the
// real scene rather than on flat color. It is not in any metadata; the URL is
// derived as a sibling of the expressions JSON (whose resolved storage
// endpoint arrives on `scoring.video`) named for the hierarchy (which arrives
// on `playback.ready`). Absent plate → flat BG_COLOR, which is the case for
// every video except vy:video:coke today.

const SRC_W = 3840;
const SRC_H = 2160;

// Minimum point count for a drawable polygon (3 points = 6 flat values).
const MIN_POINTS_LEN = 6;

// Fallback fill when no background plate is available.
const BG_COLOR = "#0e0e12";

// Outlines are interpolated between the detection behind us and the one ahead,
// across exactly the interval between them (Score.linkSilhouetteChain supplies
// the read-ahead). Not eased toward the latest: easing has to guess a duration,
// and the real gaps are too irregular for any guess — p50 0.33s, p90 ~1.7s — so
// a fixed time constant finishes early and sits, which reads as lerp-pause-lerp.
// Interpolating against the known next timestamp paces every morph exactly, and
// costs no lag, because the future rows are already loaded.

class SyntheticView {
    constructor() {
        this.canvas = null;
        this.active = false;

        // Background plate state. `_bgKey` is the URL we last tried, so the
        // per-chunk `scoring.video` cadence doesn't refetch or re-404.
        this.background = null;
        this._bgKey = null;
        this._exprUrl = null;
        this._hierarchy = null;

        // rAF handle. While the loop is running it owns painting; see _tick().
        this._raf = null;
        this._playing = false;

        // Per-track shape smoothing, keyed by the ActiveBoxManager box object
        // rather than by `person`. ActiveBoxManager reuses the same object for
        // the life of a track — including across a handoff, where the person ID
        // changes but the human doesn't — so the object is the more stable
        // identity, and a WeakMap drops the state when the box is expired
        // without us having to prune.
        this._morph = new WeakMap();

        // Video clock. `playback.timeupdate` fires ~4Hz, which is fine as a
        // sync point but far too coarse to interpolate against at 60fps, so we
        // extrapolate from the last sample with the wall clock and re-sync on
        // every tick. See _videoTime().
        this._clockVideo = null;
        this._clockWall = 0;

        // `playback.timeupdate` is far too slow to *drive* a view that replaces
        // the video rather than overlaying it. It only repaints here when the
        // rAF loop isn't running (paused, seeked), so a still frame refreshes.
        eventBus.addEventListener("playback.timeupdate", (e) => {
            const t = e.detail?.currentTime;
            if (Number.isFinite(t)) {
                this._clockVideo = t;
                this._clockWall = performance.now();
            }
            if (!this._raf) this.paint();
        });

        eventBus.addEventListener("playback.play", () => {
            this._playing = true;
            this._startLoop();
        });
        eventBus.addEventListener("playback.pause", () => {
            this._playing = false;
            this._stopLoop();
            this.paint();
        });

        eventBus.addEventListener("ui.hierarchyChanged", () => this.paint());

        eventBus.addEventListener("playback.ready", (e) => {
            // Dashed hierarchy, e.g. "vy-video-coke".
            this._hierarchy = e.detail?.hierarchy || null;
            this._resolveBackground();
        });

        eventBus.addEventListener("scoring.video", (e) => {
            this._exprUrl = e.detail?.url || null;
            this._resolveBackground();
        });
    }

    // Sibling of the expressions JSON, named for the hierarchy — mirrors the
    // `summary-${hierarchy}.json` convention in src/functions/v1/routes/video.js.
    _backgroundUrl() {
        if (!this._exprUrl || !this._hierarchy) return null;
        const slash = this._exprUrl.lastIndexOf("/");
        if (slash < 0) return null;
        const dir = this._exprUrl.slice(0, slash);
        return `${dir}/background-${this._hierarchy}.jpg`;
    }

    // Load the plate at most once per URL. A missing plate is expected, not an
    // error — most videos have none — so a failed load just leaves
    // `background` null and paint() falls back to the flat fill.
    _resolveBackground() {
        const url = this._backgroundUrl();
        if (!url || url === this._bgKey) return;

        this._bgKey = url;
        this.background = null;

        const img = new Image();
        img.onload = () => {
            // Ignore a late load for a plate we've since navigated away from.
            if (this._bgKey !== url) return;
            this.background = this._prescale(img);
            this.paint();
        };
        img.onerror = () => {
            if (this._bgKey !== url) return;
            this.background = null;
        };
        img.src = url;
    }

    // Downscale the plate once, into a canvas matching ours, and blit that 1:1
    // per frame. The plate is a 4K jpg against a 1280x720 canvas: rescaling it
    // was free at the old ~4Hz repaint rate, but the rAF loop would redo it 60
    // times a second for an image that never changes.
    _prescale(img) {
        const w = this.canvas?.width || 1280;
        const h = this.canvas?.height || 720;
        const off = document.createElement("canvas");
        off.width = w;
        off.height = h;
        const octx = off.getContext("2d");
        if (!octx) return img; // fall back to per-frame scaling
        octx.drawImage(img, 0, 0, w, h);
        return off;
    }

    createElement(options = {}) {
        const { canvas } = van.tags;
        const merged = {
            id: "report-viz-synthetic",
            width: 1280,
            height: 720,
            style: "display: none;",
            ...options,
        };
        this.canvas = canvas(merged);

        // Hover/click → reuse the heatmap event channel so heatmapDetail
        // (src/viz/heatmapDetail.js) and the play/pause handler in
        // rsreports.js (addHeatmapListeners) work without modification.
        this.canvas.addEventListener("mousemove", (e) => this._onMouseMove(e));
        this.canvas.addEventListener("mouseleave", () => {
            // Send out-of-bounds coords so the tooltip hides.
            eventBus.fire("heatmap.mousemove", {
                x: -1, y: -1, clientX: -1, clientY: -1,
            });
        });
        this.canvas.addEventListener("click", () => {
            eventBus.fire("heatmap.click", {});
        });

        return this.canvas;
    }

    setActive(on) {
        this.active = !!on;
        if (this.canvas) {
            this.canvas.style.display = this.active ? "" : "none";
        }
        if (this.active) {
            this.paint();
            this._startLoop();
        } else {
            // Toggled back to video — stop burning frames on a hidden canvas.
            this._stopLoop();
        }
        return Promise.resolve();
    }

    // Render loop. Runs only while the view is both visible and playing:
    // paused, nothing changes between frames, and while hidden there's nothing
    // to draw. Both those cases fall back to on-demand paints.
    _startLoop() {
        if (this._raf !== null) return;
        if (!this.active || !this._playing) return;
        const tick = () => {
            if (!this.active || !this._playing) {
                this._raf = null;
                return;
            }
            this._raf = requestAnimationFrame(tick);
            this.paint();
        };
        this._raf = requestAnimationFrame(tick);
    }

    _stopLoop() {
        if (this._raf !== null) {
            cancelAnimationFrame(this._raf);
            this._raf = null;
        }
    }

    _hasSilhouette(box) {
        return !!box.silhouette && box.silhouette.length >= MIN_POINTS_LEN;
    }

    // Rotate `sil` so its vertices line up with `smoothed`, and return the
    // rotated copy.
    //
    // The outlines are a contour walk with consistent winding, but the walk's
    // starting point drifts between frames: vertex i of one detection is best
    // matched by vertex i of the next only ~35% of the time (±2 covers ~77%).
    // Lerping without correcting that would drag every vertex around the
    // contour — a shape that visibly rotates while morphing. So pick the offset
    // that minimises total squared displacement first.
    //
    // O(n^2) at n=32 is ~1k distance terms per new detection per track; at ~48
    // silhouettes and 3 detections/sec that's negligible, and the early-out
    // below cuts most of it.
    _alignRotation(sil, smoothed) {
        const n = sil.length / 2;
        let bestK = 0;
        let bestCost = Infinity;

        for (let k = 0; k < n; k++) {
            let cost = 0;
            for (let i = 0; i < n; i++) {
                const j = (i + k) % n;
                const dx = smoothed[i * 2] - sil[j * 2];
                const dy = smoothed[i * 2 + 1] - sil[j * 2 + 1];
                cost += dx * dx + dy * dy;
                if (cost >= bestCost) break; // can't win; stop early
            }
            if (cost < bestCost) {
                bestCost = cost;
                bestK = k;
            }
        }

        const out = new Float64Array(sil.length);
        for (let i = 0; i < n; i++) {
            const j = ((i + bestK) % n) * 2;
            out[i * 2] = sil[j];
            out[i * 2 + 1] = sil[j + 1];
        }
        return out;
    }

    // Video clock, extrapolated between the ~4Hz timeupdate samples so
    // interpolation has something continuous to run against. Returns null
    // before the first sample.
    _videoTime() {
        if (!Number.isFinite(this._clockVideo)) return null;
        if (!this._playing) return this._clockVideo;
        return this._clockVideo + (performance.now() - this._clockWall) / 1000;
    }

    // The shape to draw: this box's outline interpolated toward the next one
    // due, positioned by the video clock. Returns a flat [x0,y0,...] array in
    // source-pixel space.
    _shapeFor(box) {
        const now = this._videoTime();
        let fromRow = box.silhouetteRow;
        if (!fromRow || now === null) return box.silhouette;

        // Walk to the detection pair bracketing `now`. The box only refreshes
        // on the ~4Hz timeupdate tick, so by the time we draw, one or more
        // detections it hasn't seen may already be due — walking here keeps
        // the shape on the video clock instead of on ActiveBoxManager's.
        while (
            fromRow.nextSilhouetteRow &&
            fromRow.nextSilhouetteRow.time <= now
        ) {
            fromRow = fromRow.nextSilhouetteRow;
        }
        const toRow = fromRow.nextSilhouetteRow;
        const from = fromRow.silhouette || box.silhouette;

        // Nothing ahead to interpolate toward — end of a track or of a chunk,
        // or older pipeline output. Hold what we have.
        if (
            !toRow ||
            !toRow.silhouette ||
            toRow.silhouette.length !== from.length ||
            !(toRow.time > fromRow.time)
        ) {
            return from;
        }

        let u = (now - fromRow.time) / (toRow.time - fromRow.time);
        if (u <= 0) return from;
        if (u > 1) u = 1;

        // Align once per (from, to) pair, not per frame — the rotation is a
        // property of the pair, and it's the expensive part.
        let st = this._morph.get(box);
        if (!st || st.fromRow !== fromRow || st.toRow !== toRow) {
            st = {
                fromRow,
                toRow,
                aligned: this._alignRotation(toRow.silhouette, from),
                out: new Float64Array(from.length),
            };
            this._morph.set(box, st);
        }

        const out = st.out;
        const aligned = st.aligned;
        for (let i = 0; i < out.length; i++) {
            out[i] = from[i] + (aligned[i] - from[i]) * u;
        }
        return out;
    }

    // HSL→RGB. h in [0,360), s/l in [0,1]. Returns 0..255 ints.
    _hslToRgb(h, s, l) {
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = l - c / 2;
        let r, g, b;
        if (h < 60) { r = c; g = x; b = 0; }
        else if (h < 120) { r = x; g = c; b = 0; }
        else if (h < 180) { r = 0; g = c; b = x; }
        else if (h < 240) { r = 0; g = x; b = c; }
        else if (h < 300) { r = x; g = 0; b = c; }
        else { r = c; g = 0; b = x; }
        return [
            Math.round((r + m) * 255),
            Math.round((g + m) * 255),
            Math.round((b + m) * 255),
        ];
    }

    // Fill + contrast-picked outline for a given heatmap score. Mirrors the
    // hue mapping in src/viz/heatmap.js:91-94 so a person's color in
    // synthetic view matches the heatmap glow color it would have replaced.
    _colorsForScore(score) {
        const finite = Number.isFinite(score) ? score : 0;
        let hueOffset = (finite / 1000) * 64;
        if (hueOffset < 0) hueOffset = Math.max(hueOffset, -64);
        else hueOffset = Math.min(hueOffset, 64);
        const hue = 64 + hueOffset; // 0 (red) .. 128 (green)
        const [r, g, b] = this._hslToRgb(hue, 1.0, 0.5);
        // Perceptual luminance (sRGB coefficients). Threshold tuned so red
        // and deep green get a light outline, yellow/lime get a dark one.
        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const dark = lum > 0.55;
        return {
            bg: `rgb(${r},${g},${b})`,
            outline: dark ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.55)",
        };
    }

    // Draw a closed silhouette polygon from a flat [x0,y0,x1,y1,...] array
    // of source-pixel coordinates.
    _drawSilhouette(ctx, points, sx, sy, colors) {
        ctx.fillStyle = colors.bg;
        ctx.strokeStyle = colors.outline;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(points[0] * sx, points[1] * sy);
        for (let i = 2; i < points.length; i += 2) {
            ctx.lineTo(points[i] * sx, points[i + 1] * sy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    }

    // Ray-casting point-in-polygon for the silhouette hit test. `points` is
    // the flat source-pixel array; `x`, `y` are also in source-pixel space.
    _pointInSilhouette(points, x, y) {
        let inside = false;
        const n = points.length;
        for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
            const xi = points[i], yi = points[i + 1];
            const xj = points[j], yj = points[j + 1];
            const intersect =
                (yi > y) !== (yj > y) &&
                x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
            if (intersect) inside = !inside;
        }
        return inside;
    }

    // Hit-test against the rendered silhouette polygons. Returns the active
    // box whose polygon contains the pointer and whose center is closest to
    // it, or null.
    _hitTest(canvasX, canvasY) {
        if (!this.canvas) return null;
        const sx = this.canvas.width / SRC_W;
        const sy = this.canvas.height / SRC_H;
        // Convert to source-pixel space for the polygon tests.
        const srcX = canvasX / sx;
        const srcY = canvasY / sy;
        let best = null;
        let bestDist = Infinity;
        for (const box of activeBoxManager.get()) {
            if (!this._hasSilhouette(box)) continue;
            // Hit-test the interpolated outline, not the raw detection —
            // mid-morph they differ, and the pointer should hit what's drawn.
            if (!this._pointInSilhouette(this._shapeFor(box), srcX, srcY)) {
                continue;
            }
            const cx = (box.x + box.w / 2) * sx;
            const cy = (box.y + box.h / 2) * sy;
            const d = Math.hypot(canvasX - cx, canvasY - cy);
            if (d < bestDist) {
                bestDist = d;
                best = box;
            }
        }
        return best;
    }

    _onMouseMove(e) {
        const rect = this.canvas.getBoundingClientRect();
        const canvasX = ((e.clientX - rect.left) / rect.width) * this.canvas.width;
        const canvasY = ((e.clientY - rect.top) / rect.height) * this.canvas.height;
        const hit = this._hitTest(canvasX, canvasY);
        if (hit) {
            // Fire with the box center in source-pixel coords so
            // scoring.boxAt() (which delegates to activeBoxManager.getAt()
            // point-in-rect) finds the same box.
            eventBus.fire("heatmap.mousemove", {
                x: hit.x + hit.w / 2,
                y: hit.y + hit.h / 2,
                clientX: e.clientX,
                clientY: e.clientY,
            });
        } else {
            eventBus.fire("heatmap.mousemove", {
                x: -1, y: -1,
                clientX: e.clientX, clientY: e.clientY,
            });
        }
    }

    paint() {
        if (!this.active || !this.canvas) return;
        const ctx = this.canvas.getContext("2d");
        if (!ctx) return;

        const W = this.canvas.width;
        const H = this.canvas.height;

        // Synthetic view is a *replacement* for the video frame, not an
        // overlay: paint the clean plate if we have one, else flat color.
        // The plate is 16:9 in the same source space as the boxes, so it
        // stretches to the canvas without letterboxing.
        if (this.background) {
            ctx.drawImage(this.background, 0, 0, W, H);
        } else {
            ctx.fillStyle = BG_COLOR;
            ctx.fillRect(0, 0, W, H);
        }

        const sx = W / SRC_W;
        const sy = H / SRC_H;

        // A shape is held while its track is alive and drops when
        // ActiveBoxManager expires the box. There's no staleness fade: it keyed
        // on time-since-detection, so a chunk load stall — clock advancing, no
        // rows yet — dimmed the entire crowd in unison. Departures are rare
        // enough (the `person` track is stable) not to need one.
        for (const box of activeBoxManager.get()) {
            if (!this._hasSilhouette(box)) continue;
            this._drawSilhouette(
                ctx,
                this._shapeFor(box),
                sx,
                sy,
                this._colorsForScore(box.score),
            );
        }
    }
}

const syntheticView = new SyntheticView();

class CameraMap {
    constructor() {
        this.canvas = null;
        this.second = null;

        eventBus.addEventListener("playback.timeupdate", (e) => {
            this.second = Math.floor(e.detail.currentTime);
            this.paint();
        });
    }

    createElement(options = {}) {
        const { canvas } = van.tags;

        let merged = {
            id: "report-viz-cameramap",
            class: "w-full h-full",
            width: 500,
            height: 250,
            ...options,
        };

        this.canvas = canvas(merged);

        this.init();

        return this.canvas;
    }

    scoreToHue(score) {
        let hueOffset = (score / 1000.0) * 64;
        if (hueOffset < 0) hueOffset = Math.max(hueOffset, -64);
        else hueOffset = Math.min(hueOffset, 64);
        const hue = 64 + hueOffset;
        return hue;
    }

    findTrangleFromMouse(clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        // Calculate the mouse position relative to the canvas
        const x = clientX - rect.left;
        const y = clientY - rect.top;

        // Scale coordinates to match canvas internal dimensions
        const scaleX = this.canvas.width / rect.width;
        const scaleY = this.canvas.height / rect.height;
        const scaledX = Math.floor(x * scaleX);
        const scaledY = Math.floor(y * scaleY);

        // Find the triangle that contains the mouse position
        const point = geomUtil.findTriangleContainingPoint(
            scaledX,
            scaledY,
            this.triangles
        );

        return point;
    }

    init() {
        this.active = 1;
        this.hover = null;

        this.triangles = [
            [390, 84, 499, 7, 499, 125],
            [-20, -40, 107, 80, 0, 103],
            [303, 180, 376, 249, 279, 249],
            [195, 180, 172, 249, 250, 249],
            [479, 145, 407, 233, 360, 180],
        ];

        this.labels = [
            [408, 87, 1],
            [83, 79, 2],
            [301, 200, 3],
            [192, 202, 4],
            [452, 166, 5],
        ];

        this.summaryLabels = [
            [408, 87, 1],
            [83, 79, 2],
            [301, 200, 3],
            [192, 202, 4],
            [452, 166, 5],
        ];

        // Load /img/raimondi-seat-map.png
        this.img = new Image();
        this.img.src = "/img/raimondi-seat-map.png";
        this.img.onload = () => {
            this.paint();
        };
        this.img.onerror = () => {
            console.error("Failed to load the seat map image.");
        };

        this.canvas.addEventListener("mousemove", (event) => {
            const point = this.findTrangleFromMouse(
                event.clientX,
                event.clientY
            );
            this.hover = point;
            this.paint();

            // Set mouse pointer if hovering over a triangle
            this.canvas.style.cursor = point ? "pointer" : "default";
        });

        this.canvas.addEventListener("mouseout", () => {
            this.hover = null;
            this.paint();
        });

        this.canvas.addEventListener("click", (event) => {
            const point = this.findTrangleFromMouse(
                event.clientX,
                event.clientY
            );

            if (point) {
                this.active = point;
                this.paint();
                eventBus.fire("ui.requestCamera", { camera: point });
            }
        });
    }

    paint() {
        let second = this.second;
        let summaries = summarizer.getAll();

        var ctx = this.canvas.getContext("2d");
        ctx.drawImage(this.img, 0, 0, this.canvas.width, this.canvas.height);

        ctx.fillStyle = "rgba(200,200,200,0.5)";
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        ctx.lineWidth = 2;
        for (let i = 0; i < this.triangles.length; i++) {
            let score =
                summaries &&
                summaries[i] &&
                summaries[i][second] &&
                summaries[i][second].score;

            if (this.hover === i + 1) {
                ctx.strokeStyle = "#00eeffff";
            } else if (this.active === i + 1) {
                ctx.strokeStyle = "#3fa7d7ff";
            } else {
                ctx.strokeStyle = "#999";
            }

            if (score) {
                const hue = this.scoreToHue(score);
                ctx.fillStyle = `hsl(${hue}, 100%, 50%, 0.5)`;
            } else {
                ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
            }
            const triangle = this.triangles[i];
            const [x1, y1, x2, y2, x3, y3] = triangle;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.lineTo(x3, y3);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            const label = this.labels[i];
            const [lx, ly, ltext] = label;
            ctx.font = "16px Arial";
            ctx.fillStyle = "rgba(0, 0, 0, 0.8)";
            ctx.fillText(ltext, lx, ly);
        }
    }
}

const cameramap = new CameraMap();

class Ekg {
    constructor() {
        this.showSummary = false;
        this.canvas = null;
        this.container = null;
        this.score = null;
        this.sumScore = null;

        eventBus.addEventListener("playback.timeupdate", (e) => {
            this.score = scoring.currentScore;

            const second = Math.floor(e.detail.currentTime);
            const summary = summarizer.getCurrent();
            if (summary) {
                this.sumScore = summary[second].score || 0;
            }

            this.paint();
        });

        eventBus.addEventListener("playback.pause", () => {
            this.smoothie.stop();
        });

        eventBus.addEventListener("playback.play", () => {
            this.smoothie.start();
        });

        eventBus.addEventListener("playback.timeseek", () => {
            this.timeSeries.clear();
        });

        eventBus.addEventListener("ui.hierarchyChanged", (e) => {
            this.score = 0;
            this.sumScore = 0;
            this.timeSeries.clear();
            this.paint();
            this.smoothie.stop();
        });
    }

    createElement(options = {}) {
        const { canvas, div } = van.tags;

        let merged = { ...options };

        this.canvas = canvas({
            id: "report-viz-ekg",
            class: "w-full h-full",
            width: 500,
            height: 250,
        });
        this.label = div(
            {
                id: "report-viz-ekg-score",
                class: "absolute top-0 left-0 p-1 text-xl text-black",
            },
            "0"
        );
        this.container = div(merged, this.canvas, this.label);

        this.init();

        return this.container;
    }

    init() {
        this.smoothie = new SmoothieChart({
            responsive: true,
            interpolation: "bezier",
            minValue: -1e3,
            maxValue: 1000,
            grid: {
                strokeStyle: "rgb(200, 200, 200)",
                fillStyle: "rgb(255,255,255)",
                lineWidth: 1,
                millisPerLine: 1000,
                verticalSections: 4,
            },
            labels: {
                fillStyle: "rgb(0, 0, 0)",
                strokeStyle: "rgb(255, 255, 0)",
                fontFamily: "Arial",
                fontSize: 16,
                precision: 0,
                showIntermediateLabels: true,
            },
        });

        this.smoothie.streamTo(this.canvas, 1000);
        window.setTimeout(() => this.smoothie.stop(), 10);
        this.timeSeries = new TimeSeries();

        this.smoothie.addTimeSeries(this.timeSeries, {
            strokeStyle: "rgb(0, 0, 255)",
            fillStyle: "rgba(0,0,255, 0.4)",
            lineWidth: 3,
        });
    }

    paint() {
        this.timeSeries.append(Date.now(), this.score);
        this.label.innerText = this.score.toFixed(0);

        if (this.sumScore && this.showSummary) {
            this.label.innerText += ` (${this.sumScore.toFixed(0)})`;
        }
    }
}

const ekg = new Ekg();

class Spider {
    constructor() {
        this.canvas = null;

        eventBus.addEventListener("playback.timeupdate", (e) => {
            this.paint();
        });
    }

    createElement(options = {}) {
        const { canvas } = van.tags;

        let merged = {
            id: "report-viz-spider",
            class: "w-full h-full",
            width: 500,
            height: 500,
            ...options,
        };

        this.canvas = canvas(merged);

        this.init();

        return this.canvas;
    }

    init() {
        var ctx = this.canvas.getContext("2d");

        var labels = [
            "Anger", //0
            "Disgust", //1
            "Fear", //2
            "Happiness", //3
            "Sadness", //4
            "Surprise", //5
            "Neutral", //6
        ];

        // GROSS TODO FIXME (this is a hack to reorder the labels)
        let d = labels.splice(3, 1);
        labels.splice(6, 0, ...d);
        d = labels.splice(4, 1);
        labels.splice(0, 0, ...d);
        d = labels.splice(4, 1);
        labels.splice(1, 0, ...d);
        d = labels.splice(5, 1);
        labels.splice(4, 0, ...d);

        this.spiderDataMap = {};
        for (var i = 0; i < labels.length; i++) {
            this.spiderDataMap[labels[i]] = i;
        }

        if (this.spiderChart) this.spiderChart.destroy();

        this.spiderChart = new Chart(ctx, {
            type: "radar",
            data: {
                labels: labels,
                datasets: [
                    {
                        label: "T=0",
                        data: labels.map(() => 0),
                        fill: true,
                        backgroundColor: "rgba(0, 0, 255, 0.2)",
                        borderColor: "rgb(0, 0, 255)",
                        pointBackgroundColor: "rgb(0, 0, 255)",
                        pointBorderColor: "#fff",
                        pointHoverBackgroundColor: "#fff",
                        pointHoverBorderColor: "rgb(0, 0, 255)",
                    },
                ],
            },
            options: {
                responsive: true,
                plugins: {
                    legend: {
                        display: false,
                    },
                },
                scales: {
                    r: {
                        beginAtZero: true,
                        suggestedMin: 0,
                        suggestedMax: 1000,
                        pointLabels: {
                            font: {
                                size: 16,
                                family: "Arial",
                            },
                        },
                    },
                },
            },
        });
        this.spiderChart.update();
    }

    paint() {
        if (!this.spiderChart) return;
        let cores = scoring.currentCores;
        let data = cores.map((c) => Math.min(1000, Math.abs(c)));

        let d = data.splice(3, 1);
        data.splice(6, 0, ...d);
        d = data.splice(4, 1);
        data.splice(0, 0, ...d);
        d = data.splice(4, 1);
        data.splice(1, 0, ...d);
        d = data.splice(5, 1);
        data.splice(4, 0, ...d);

        // Update the spider chart data
        this.spiderChart.data.datasets[0].data = data;
        this.spiderChart.update();
    }
}

const spider = new Spider();

class SummaryGraph {
    constructor() {
        this.canvas = null;
        this.ctx = null;
        this.isStale = true;
        this.currentTime = 0;
        this.firstBucketTime = 0;
        this.lastBucketTime = 0;

        eventBus.addEventListener("playback.ready", (e) => {
            this.paint();
            this.isStale = false;
        });

        eventBus.addEventListener("playback.timeupdate", (e) => {
            //if (this.isStale) this.paint();
            //this.isStale = false;
            if (!e.detail.currentTime || !e.detail.duration) return;
            this.currentTime = e.detail.currentTime;
            this.paint();
        });

        eventBus.addEventListener("playback.cameraChanged", (e) => {
            this.isStale = true;
        });

        eventBus.addEventListener("ui.hierarchyChanged", (e) => {
            this.resetData();
        });
    }

    createElement(options = {}) {
        const { canvas } = van.tags;

        let merged = {
            id: "report-viz-ppl",
            class: "w-full h-auto aspect-[calc(16/4.5)] mt-2",
            width: 1280,
            height: 360,
            ...options,
        };

        this.canvas = canvas(merged);

        this.init();

        return this.canvas;
    }

    resetData() {
        const labels = [];
        const peopleData = [];
        const scoreData = [];

        for (let i = 0; i < 100; i++) {
            labels.push(`${i + 1}%`);
            peopleData.push(0);
            scoreData.push(0);
        }

        // Update the chart data
        this.chart.data.labels = labels;
        this.chart.data.datasets[0].data = peopleData;
        this.chart.data.datasets[1].data = scoreData;
        this.chart.update();
    }

    init() {
        this.ctx = this.canvas.getContext("2d");

        const labels = [];
        const peopleColors = [];
        const scoreColors = [];

        for (let i = 0; i < 100; i++) {
            labels.push(`${i + 1}%`);
            peopleColors.push("#3fa7d7");
            scoreColors.push("#fdb080");
        }

        if (this.chart) this.chart.destroy();

        // Plugin to draw the time indicator line
        const timeLinePlugin = {
            id: "timeLine",
            afterDraw: (chart) => {
                if (this.currentTime && this.lastBucketTime > this.firstBucketTime) {
                    const ctx = chart.ctx;
                    const chartArea = chart.chartArea;
                    const fraction =
                        (this.currentTime - this.firstBucketTime) /
                        (this.lastBucketTime - this.firstBucketTime);
                    const clamped = Math.max(0, Math.min(1, fraction));
                    const currentX =
                        chartArea.left +
                        clamped * (chartArea.right - chartArea.left);

                    ctx.save();
                    ctx.beginPath();
                    ctx.moveTo(currentX, chartArea.top);
                    ctx.lineTo(currentX, chartArea.bottom);
                    ctx.lineWidth = 2;
                    ctx.strokeStyle = "red";
                    ctx.stroke();
                    ctx.restore();
                }
            },
        };

        this.chart = new Chart(this.ctx, {
            type: "line",
            data: {
                labels: labels,
                datasets: [
                    {
                        label: "People",
                        data: labels.map(() => 0),
                        fill: false,
                        borderColor: peopleColors,
                        borderWidth: 1,
                    },
                    {
                        label: "Score",
                        data: labels.map(() => 0),
                        fill: false,
                        borderColor: scoreColors,
                        borderWidth: 1,
                    },
                ],
            },
            options: {
                responsive: true,
                plugins: {
                    legend: {
                        display: true,
                    },
                },
            },
            plugins: [timeLinePlugin],
        });
        this.chart.update();

        this.canvas.addEventListener("click", (evt) => {
            const points = this.chart.getElementsAtEventForMode(
                evt,
                "nearest",
                { intersect: true },
                true
            );

            if (points.length) {
                const firstPoint = points[0];
                const label = this.chart.data.labels[firstPoint.index];
                // const value =
                //     this.pplChart.data.datasets[firstPoint.datasetIndex].data[
                //         firstPoint.index
                //     ];
                eventBus.fire("ui.requestTimeSeek", { time: label });
            }
        });
    }

    paint() {
        let summary = summarizer.getCurrent();
        if (!summary) return;
        if (!this.chart) return;

        // // Only paint it when the summary changes..
        // if (this.lastSummary === summary) return;
        // this.lastSummary = summary;

        let peopleData = [];
        let scoreData = [];
        let labels = [];

        // for (let i = 0; i < 100; i++) {
        //     let idx = Math.floor(i * (summary.length / 100));
        //     labels.push(this.formatTime(summary[idx].startTime));
        //     data.push(summary[idx].people);
        // }

        const totalDuration = parseInt(summary[summary.length - 1].startTime);
        const useMMSS = totalDuration < 3600;

        let firstBucketTime = 0;
        let lastBucketTime = 0;

        for (let i = 0; i < 100; i++) {
            const startIdx = Math.floor((i * summary.length) / 100);
            const endIdx = Math.max(
                startIdx + 1,
                Math.floor(((i + 1) * summary.length) / 100)
            );
            const count = endIdx - startIdx;

            let people = 0;
            let score = 0;
            let elapsedTime = 0;

            for (let j = startIdx; j < endIdx; j++) {
                people += summary[j].people;
                score += summary[j].score;
                elapsedTime += parseInt(summary[j].startTime);
            }

            peopleData.push(people / count);
            scoreData.push(score / count);

            const avgTime = elapsedTime / count;
            if (i === 0) firstBucketTime = avgTime;
            if (i === 99) lastBucketTime = avgTime;

            if (useMMSS) {
                const mins = Math.floor(avgTime / 60);
                const secs = Math.floor(avgTime % 60);
                labels.push(
                    `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
                );
            } else {
                labels.push(timeUtil.format(avgTime));
            }
        }

        this.firstBucketTime = firstBucketTime;
        this.lastBucketTime = lastBucketTime;

        // Update the chart data
        this.chart.data.labels = labels;
        this.chart.data.datasets[0].data = peopleData;
        this.chart.data.datasets[1].data = scoreData;
        this.chart.update();
    }
}

const summaryGraph = new SummaryGraph();

class Demographics {
    constructor(title, labels, data) {
        this.canvas = null;
        this.title = title;
        this.labels = labels;
        this.data = data;

        eventBus.on("playback.timeupdate", (e) => {
            const v1 = demographics.current[this.labels[0]];
            const v2 = demographics.current[this.labels[1]];
            const tot = v1 + v2;

            if (tot === 0) return;
            this.data[0] = Math.floor((v1 / tot) * 100);
            this.data[1] = Math.floor((v2 / tot) * 100);

            this.update();
        });
    }

    createElement(options = {}) {
        const { canvas } = van.tags;
        let merged = {
            id: "report-viz-demo",
            width: 448,
            height: 126,
            ...options,
        };

        this.canvas = canvas(merged);

        this.init();

        return this.canvas;
    }

    update() {
        this.chart.data.datasets[0].data = [this.data[0]];
        this.chart.data.datasets[1].data = [this.data[1]];
        this.chart.update();
    }

    init() {
        const ctx = this.canvas.getContext("2d");

        this.chart = new Chart(ctx, {
            type: "bar",
            data: {
                labels: [this.title],
                datasets: [
                    {
                        label: this.labels[0],
                        data: [this.data[0]],
                        fill: true,
                        borderWidth: 1,
                        borderColor: ["#d94d507f"],
                        backgroundColor: ["#d94d50"],
                    },

                    {
                        label: this.labels[1],
                        data: [this.data[1]],
                        fill: true,
                        borderWidth: 1,
                        borderColor: ["#3fa7d77f"],
                        backgroundColor: ["#3fa7d7"],
                    },
                ],
            },
            options: {
                indexAxis: "y",
                responsive: true,
                plugins: {
                    legend: {
                        display: false,
                    },
                },
                scale: {
                    x: {
                        stacked: true,
                    },
                    y: {
                        stacked: true,
                    },
                },
            },
        });
        this.chart.update();
    }
}

const genderDemo = new Demographics("Gender", ["male", "female"], [0, 0]);
const ageDemo = new Demographics("Age Group", ["adult", "child"], [0, 0]);

class LinkedPlayer {
    constructor() {
        this.container = null;
        this.embedPlayer = null;

        eventBus.addEventListener("playback.play", () => {
            if (this.embedPlayer) {
                this.embedPlayer.playVideo();
            }
        });

        eventBus.addEventListener("playback.pause", () => {
            if (this.embedPlayer) {
                this.embedPlayer.pauseVideo();
            }
        });

        eventBus.addEventListener("playback.timeupdate", (e) => {
            this.sync(e.detail.currentTime);
        });

        eventBus.addEventListener("ui.hierarchyChanged", (e) => {
            console.log("Hierarchy changed, reinitializing linked player...");
            this.container.innerHTML = "";
            this.embedPlayer = null;
            this.init();
        });
    }

    createElement(options = {}) {
        const { div } = van.tags;

        let merged = { ...options };

        this.container = div(merged);

        return this.container;
    }

    init() {
        eventBus.on("reports.eventLoaded", (e) => {
            const event = e.detail.event;
            const embedVideo = event?.embed;

            if (!embedVideo) {
                this.container.innerHTML = "";
                console.error("No embed available");
                return;
            }

            this.embedVideoId = embedVideo.id;
            this.embedOffset = embedVideo.offset;

            const videoId = this.embedVideoId;
            const origin = window.location.origin;
            this.container.innerHTML =
                '<iframe id="report-embed-player" width="500" height="281" ' +
                'class="w-full h-auto aspect-video" ' +
                `src="https://www.youtube.com/embed/${videoId}?enablejsapi=1&origin=${origin}"` +
                ' title="YouTube video player" frameborder="0" allow="web-share"' +
                ' referrerpolicy="strict-origin-when-cross-origin" ' +
                "allowfullscreen></iframe>";
            this.embedPlayer = new YT.Player("report-embed-player");
        });
    }

    sync(currentTime) {
        if (this.embedPlayer) {
            let embedTime = this.embedPlayer.getCurrentTime();
            let embedState = this.embedPlayer.getPlayerState();
            let duration = this.embedPlayer.getDuration();
            let targetTime = currentTime + this.embedOffset;

            if (targetTime < 0 || targetTime > duration) {
                if (embedState == 1) {
                    console.log(
                        `Target time is ${targetTime}, pausing embed..`
                    );
                    this.embedPlayer.pauseVideo();
                    this.embedPlayer.mute();
                }
            } else {
                if (Math.abs(targetTime - embedTime) > 1) {
                    console.log(`Seeking embed to ${targetTime}..`);
                    this.embedPlayer.seekTo(targetTime, true);
                }
                if (embedState != 1) {
                    console.log(`Playing embedded video..`);
                    this.embedPlayer.playVideo();
                }
                if (this.embedPlayer.isMuted()) {
                    this.embedPlayer.unMute();
                }
            }
        }
    }
}

const linkedPlayer = new LinkedPlayer();

class AnnotationLog {
    /**
     * The annotation log displays a chat-like view of annotations associated with an event.
     * Annotations scroll automatically as the video time progresses.
     * It listens for "playback.ready" to load annotations for the current hierarchy
     * and "playback.timeupdate" to refresh the display.
     *
     * Annotations are marked with an importance of "low", "medium", "high" or "critical".
     *   * When importance="low" show a grey background
     *   * When importance="medium" show a blue background
     *   * When importance="high" show a yellow background
     *   * When importance="critical" show a red background and stick to the top or bottom of the log
     *
     * Annotations are marked with a type of "note", "transcript", "action" or "event".
     *   * When type="note" show a pencil emoji ✏️
     *   * When type="transcript" show a speech balloon emoji 💬
     *   * When type="action" show a baseball emoji ⚾
     *   * When type="event" show a party popper emoji 🎉
     *
     * Annotations have a format like: "✏️ This is a note annotation (hh:mm:ss)"
     * Annotations use the timeUtil.format function to format the time as hh:mm:ss
     **/
    constructor() {
        this.container = null;
        this.currentTime = 0;
        this.visibleElements = new Set(); // Track currently visible annotation IDs
        this.userScrollPaused = false; // Track if auto-scrolling is paused
        this.scrollPauseTimer = null; // Timer for auto-scroll pause
        this.isProgrammaticScroll = false; // Flag to distinguish programmatic vs user scrolling
        this.searchTerm = van.state(""); // Search filter for annotation content

        eventBus.on("playback.ready", async (e) => {
            this.hierarchy = new Hierarchy(e.detail.hierarchy);
            this.annotations = await annotations.getByHierarchy(this.hierarchy);
            this.createAnnotationElements();
        });

        eventBus.on("playback.timeupdate", (e) => {
            this.currentTime = e.detail.currentTime;
            this.paint();
        });

        eventBus.on("annotations.updated", async (e) => {
            console.log(
                "Annotations updated for current hierarchy, reinitializing..."
            );
            // Reload annotations and recreate elements
            this.annotations = await annotations.getByHierarchy(this.hierarchy);
            this.reinitializeContainers();
        });

        eventBus.on("ui.hierarchyChanged", async (e) => {
            this.hierarchy = new Hierarchy(e.detail.hierarchy);
            this.annotations = await annotations.getByHierarchy(this.hierarchy);
            this.reinitializeContainers();
        });
    }

    createElement(options = {}) {
        const { div, a, i, input } = van.tags;

        let merged = {
            id: "report-annotation-log",
            class: "w-full h-[90vh] flex flex-col",
            ...options,
        };

        this.container = div(merged);

        this.buttonContainer = div(
            {
                class: "flex-none flex justify-end items-center gap-2 mb-1",
            },
            // Search box to filter annotations by content text
            input({
                type: "text",
                placeholder: "Search...",
                value: this.searchTerm,
                class:
                    "w-60 mr-4 px-2 py-1 border border-gray-300 rounded text-xs " +
                    "focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white text-gray-900",
                oninput: (e) => {
                    this.searchTerm.val = e.target.value;
                    this.reinitializeContainers();
                },
            }),
            a(
                {
                    href: "#",
                    title: "Import Transcript",
                    onclick: () => {
                        console.log("Import Transcript");
                        eventBus.fire("ui.importTranscript", {
                            hierarchy: this.hierarchy.toString(":"),
                            event: this.event,
                        });
                    },
                },
                i({ class: "las la-file-import mr-2" })
            ),
            a(
                {
                    href: "#",
                    title: "Add Annotation",
                    onclick: () => {
                        eventBus.fire("ui.addAnnotation", {
                            hierarchy: this.hierarchy.toString(":"),
                        });
                    },
                },
                i({ class: "las la-plus-circle mr-2" })
            )
        );

        // Create the three main containers with proper flex constraints
        this.topStickyContainer = div({
            class: "flex-none max-h-[20vh] overflow-auto",
        });

        this.middleContainer = div({
            class: "flex-1 min-h-0 overflow-auto",
        });

        this.bottomStickyContainer = div({
            class: "flex-none max-h-[20vh] overflow-auto",
        });

        // Add all containers to main container
        van.add(
            this.container,
            this.buttonContainer,
            this.topStickyContainer,
            this.middleContainer,
            this.bottomStickyContainer
        );

        this.setupVisibilityObserver();
        this.setupScrollListener();

        return this.container;
    }

    setStickyElementVisibility(container, dataId, isVisible) {
        if (!container) return;

        const element = container.querySelector(`[data-id="${dataId}"]`);
        if (element) {
            if (isVisible) {
                element.classList.remove("hidden");
            } else {
                element.classList.add("hidden");
            }
        }
    }

    // Add this method to your AnnotationLog class
    setupVisibilityObserver() {
        if (
            !this.middleContainer ||
            !this.topStickyContainer ||
            !this.bottomStickyContainer
        )
            return;

        // Track currently visible elements
        this.visibleElements = new Set();

        // Disconnect existing observer if it exists
        if (this.visibilityObserver) {
            this.visibilityObserver.disconnect();
        }

        this.visibilityObserver = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    const element = entry.target;
                    const annotationId = element.dataset.id;

                    if (entry.isIntersecting) {
                        this.visibleElements.add(annotationId);
                    } else {
                        this.visibleElements.delete(annotationId);
                    }

                    // Only handle critical annotations
                    if (element.dataset.importance === "critical") {
                        this.updateCriticalAnnotationVisibility();
                    }
                });
            },
            {
                root: this.middleContainer,
                rootMargin: "0px",
                threshold: 0.1,
            }
        );
    }

    setupScrollListener() {
        if (!this.middleContainer) return;

        // Use scrollend event to detect when programmatic scrolling completes
        this.middleContainer.addEventListener("scrollend", () => {
            this.isProgrammaticScroll = false;
        });

        this.middleContainer.addEventListener("scroll", (event) => {
            // Ignore programmatic scrolling
            if (this.isProgrammaticScroll) {
                return;
            }

            // User initiated scroll detected
            this.userScrollPaused = true;

            // Clear any existing timer
            if (this.scrollPauseTimer) {
                clearTimeout(this.scrollPauseTimer);
            }

            // Set timer to resume auto-scrolling after 5 seconds
            this.scrollPauseTimer = setTimeout(() => {
                this.userScrollPaused = false;
                console.log("Auto-scrolling resumed after user scroll pause");
            }, 5000); // 5 seconds

            console.log(
                "User scroll detected - pausing auto-scroll for 5 seconds"
            );
        });
    }

    updateCriticalAnnotationVisibility() {
        // Get all critical annotations
        const criticalAnnotations = this.annotations.filter(
            (a) => a.importance === "critical"
        );

        // Get the times of all currently visible annotations
        const visibleTimes = this.getVisibleAnnotationTimes();

        criticalAnnotations.forEach((annotation) => {
            const isVisible = this.visibleElements.has(annotation.id);

            if (isVisible) {
                // Hide from both sticky containers
                this.setStickyElementVisibility(
                    this.topStickyContainer,
                    annotation.id,
                    false
                );
                this.setStickyElementVisibility(
                    this.bottomStickyContainer,
                    annotation.id,
                    false
                );
            } else {
                // Determine if this annotation should go in top or bottom container
                // If the critical annotation's time is less than any visible annotation's time,
                // it should go in the top container, otherwise in the bottom container
                const shouldGoInTop = this.shouldCriticalAnnotationGoInTop(
                    annotation,
                    visibleTimes
                );

                if (shouldGoInTop) {
                    // Show in top sticky, hide from bottom
                    this.setStickyElementVisibility(
                        this.topStickyContainer,
                        annotation.id,
                        true
                    );
                    this.setStickyElementVisibility(
                        this.bottomStickyContainer,
                        annotation.id,
                        false
                    );
                    // Scroll top sticky to the bottom to show latest annotations
                    this.topStickyContainer.scrollTo({
                        top: this.topStickyContainer.scrollHeight,
                        behavior: "smooth",
                    });
                } else {
                    // Show in bottom sticky, hide from top
                    this.setStickyElementVisibility(
                        this.topStickyContainer,
                        annotation.id,
                        false
                    );
                    this.setStickyElementVisibility(
                        this.bottomStickyContainer,
                        annotation.id,
                        true
                    );
                }
            }
        });
    }

    getVisibleAnnotationTimes() {
        const visibleTimes = [];

        // Get times from all visible annotations
        this.visibleElements.forEach((annotationId) => {
            const annotation = this.annotations.find(
                (a) => a.id === annotationId
            );
            if (annotation) {
                visibleTimes.push(annotation.time);
            }
        });

        return visibleTimes;
    }

    shouldCriticalAnnotationGoInTop(criticalAnnotation, visibleTimes) {
        // If no annotations are visible, we can't determine position reliably
        // Default to bottom container
        if (visibleTimes.length === 0) {
            return false;
        }

        // If the critical annotation's time is less than ANY of the visible times,
        // it should go in the top container (it's "before" the visible content)
        return visibleTimes.some(
            (visibleTime) => criticalAnnotation.time < visibleTime
        );
    }

    getTypeEmoji(type) {
        switch (type) {
            case "note":
                return "✏️";
            case "transcript":
                return "💬";
            case "action":
                return "⚾";
            case "event":
                return "🎉";
            default:
                return "✏️";
        }
    }

    getImportanceClass(importance) {
        switch (importance) {
            case "low":
                return "bg-gray-200 text-gray-800";
            case "medium":
                return "bg-blue-200 text-blue-800";
            case "high":
                return "bg-yellow-200 text-yellow-800";
            case "critical":
                return "bg-red-200 text-red-800";
            default:
                return "bg-gray-200 text-gray-800";
        }
    }

    createAnnotationElement(annotation, addClass = "") {
        const { div, span, button } = van.tags;
        const timeStr = timeUtil.format(annotation.time, true);
        const emoji = this.getTypeEmoji(annotation.type);
        const bgClass = this.getImportanceClass(annotation.importance);

        const result = div(
            {
                class: `relative group p-2 m-1 rounded text-sm ${bgClass} border-l-4 ${
                    annotation.importance === "critical"
                        ? "border-red-500"
                        : "border-gray-300"
                } ${addClass}`,
            },
            div(
                {
                    class: "cursor-pointer",
                    onclick: () => {
                        eventBus.fire("ui.requestTimeSeek", {
                            seconds: annotation.time,
                        });
                        this.userScrollPaused = false; // Resume auto-scrolling on click
                    },
                },
                span(`${emoji} ${annotation.content}`),
                span({ class: "text-gray-500 text-xs ml-1" }, `(${timeStr})`)
            ),
            // Three dots menu button - hidden by default, shown on group hover
            button(
                {
                    class: "absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200 w-6 h-6 rounded-full bg-gray-600 bg-opacity-75 hover:bg-opacity-90 text-white text-xs flex items-center justify-center",
                    onclick: (e) => {
                        e.stopPropagation(); // Prevent the seek action
                        eventBus.fire("ui.editAnnotation", {
                            annotation: annotation,
                        });
                    },
                    title: "Edit annotation",
                },
                "⋯" // Three dots character
            )
        );

        result.dataset.id = annotation.id;
        result.dataset.importance = annotation.importance;
        result.dataset.time = annotation.time;

        return result;
    }

    createAnnotationElements() {
        if (!this.middleContainer || !this.annotations) return;

        const { div } = van.tags;

        // Apply the search filter (case-insensitive substring on content)
        const term = this.searchTerm.val.trim().toLowerCase();
        const list = term
            ? this.annotations.filter((a) =>
                  (a.content || "").toLowerCase().includes(term)
              )
            : this.annotations;

        // Create and add annotation elements
        if (list.length > 0) {
            const elements = list.map((annotation) =>
                this.createAnnotationElement(annotation)
            );

            // Add elements to DOM first
            van.add(this.middleContainer, ...elements);

            // Then observe them (after they're in the DOM)
            if (this.visibilityObserver) {
                elements.forEach((element) => {
                    this.visibilityObserver.observe(element);
                });
            }

            let criticalElements = list.filter(
                (a) => a.importance === "critical"
            );

            van.add(
                this.topStickyContainer,
                ...criticalElements.map((annotation) =>
                    this.createAnnotationElement(annotation, "hidden")
                )
            );

            van.add(
                this.bottomStickyContainer,
                ...criticalElements.map((annotation) =>
                    this.createAnnotationElement(annotation)
                )
            );

            eventBus.fire("ui.annotations.ready");
        } else {
            // No annotations available (or none match the search filter)
            van.add(
                this.middleContainer,
                div(
                    { class: "p-4 text-center text-gray-500 text-sm" },
                    term
                        ? "No matching annotations"
                        : "No annotations for this event"
                )
            );
        }
    }

    reinitializeContainers() {
        if (
            !this.middleContainer ||
            !this.topStickyContainer ||
            !this.bottomStickyContainer
        ) {
            return;
        }

        // Clear all containers
        this.middleContainer.innerHTML = "";
        this.topStickyContainer.innerHTML = "";
        this.bottomStickyContainer.innerHTML = "";

        // Reset the visibility observer
        if (this.visibilityObserver) {
            this.visibilityObserver.disconnect();
        }
        this.visibleElements.clear();

        // Recreate all annotation elements
        this.createAnnotationElements();

        console.log("Annotation containers reinitialized");
    }

    // async editAnnotation(annotation) {
    //     try {
    //         // Show the annotation form pre-populated with existing data
    //         const updatedAnnotation = await annotations.showAnnotationForm(
    //             annotation.time,
    //             null, // No wallclock time for editing existing annotations
    //             annotation // Pass existing annotation for pre-population
    //         );

    //         if (updatedAnnotation) {
    //             console.log("Annotation updated:", updatedAnnotation);
    //             // The form will handle the update/delete, no need to do anything here
    //         }
    //     } catch (error) {
    //         console.error("Error editing annotation:", error);
    //         alert("Failed to edit annotation. Please try again.");
    //     }
    // }

    paint() {
        if (
            !this.middleContainer ||
            !this.annotations ||
            this.annotations.length === 0
        )
            return;

        // Find the annotation with the greatest time that is less than current time
        const lastPassedAnnotation = this.annotations
            .filter((annotation) => annotation.time <= this.currentTime)
            .pop(); // Since array is sorted, pop() gets the last (greatest time) element

        if (lastPassedAnnotation) {
            // Find the DOM element for this annotation and scroll it to the bottom
            const annotationElements = this.middleContainer.children;
            const annotationIndex =
                this.annotations.indexOf(lastPassedAnnotation);

            if (
                annotationIndex >= 0 &&
                annotationIndex < annotationElements.length
            ) {
                const targetElement = annotationElements[annotationIndex];

                // Use getBoundingClientRect for accurate positioning
                const containerRect =
                    this.middleContainer.getBoundingClientRect();
                const elementRect = targetElement.getBoundingClientRect();

                // Calculate how much we need to scroll to get the element at the bottom
                const containerBottom = containerRect.bottom;
                const elementBottom = elementRect.bottom;

                // If element is below the visible area, scroll down to show it at bottom
                if (elementBottom > containerBottom) {
                    // Check if user scroll is paused
                    if (!this.userScrollPaused) {
                        const scrollAmount = elementBottom - containerBottom;
                        const currentScrollTop = this.middleContainer.scrollTop;

                        // Set flag to indicate this is programmatic scrolling
                        this.isProgrammaticScroll = true;

                        this.middleContainer.scrollTo({
                            top: currentScrollTop + scrollAmount,
                            behavior: "smooth",
                        });
                    }
                }
                // If element is above the visible area, scroll up to show it at bottom
                else if (elementRect.top < containerRect.top) {
                    // Check if user scroll is paused
                    if (!this.userScrollPaused) {
                        const elementTop = elementRect.top;
                        const containerTop = containerRect.top;
                        const containerHeight = containerRect.height;
                        const elementHeight = elementRect.height;

                        const scrollAmount =
                            elementTop -
                            containerTop +
                            elementHeight -
                            containerHeight;
                        const currentScrollTop = this.middleContainer.scrollTop;

                        // Set flag to indicate this is programmatic scrolling
                        this.isProgrammaticScroll = true;

                        this.middleContainer.scrollTo({
                            top: Math.max(0, currentScrollTop + scrollAmount),
                            behavior: "smooth",
                        });
                    }
                }
            }
        }
    }
}

const annotationLog = new AnnotationLog();

class VideoFiles extends FilesData {
    /**
     * Selector for video files in the reports UI. Upload and management now
     * live in the top-level /uploads view (src/rsuploads.js).
     */
    constructor() {
        super();

        this.fileMap = new Map();
        this.files = van.state([]);
        this.selectedFile = van.state(null);
        this.unsubscribe = null;
        this.subscribedOrg = null;

        eventBus.on("org.changed", () => {
            this.subscribe();
        });

        this.subscribe();
    }

    async subscribe() {
        const orgId = orgContext.getCurrentOrgId();
        if (!orgId) return;
        if (this.subscribedOrg === orgId && this.unsubscribe) return;

        if (this.unsubscribe) {
            try {
                this.unsubscribe();
            } catch (err) {
                console.warn("Error tearing down videofiles listener:", err);
            }
            this.unsubscribe = null;
        }

        this.fileMap = new Map();
        this.files.val = [];
        this.subscribedOrg = orgId;

        try {
            this.unsubscribe = await database.listen(
                "files",
                (changed) => {
                    for (const doc of changed) {
                        this.fileMap.set(doc.id, doc);
                    }
                    this.files.val = Array.from(this.fileMap.values()).filter(
                        (f) => effectiveStatus(f) === "available"
                    );
                },
                { oid: orgId, context: "video" }
            );
        } catch (err) {
            console.error("Failed to subscribe to video files:", err);
        }
    }

    createNavigationElement(options = {}) {
        const { div, a, i, span } = van.tags;

        const merged = {
            id: "report-annotation-log",
            class: "w-full h-[90vh] flex flex-col",
            ...options,
        };

        const container = div(merged);

        const fileRowsContainer = div(
            { class: "flex-1 min-h-0 overflow-auto mt-1" },
            () => {
                const files = this.files.val;
                if (files.length === 0) {
                    return div(
                        { class: "p-4 text-sm text-gray-500" },
                        "No videos available. Go to ",
                        a(
                            {
                                href: "/uploads",
                                class: "text-blue-500 hover:underline",
                            },
                            "Uploads"
                        ),
                        " to add your first video."
                    );
                }
                return div(
                    ...files.map((file) =>
                        div(
                            {
                                class: () =>
                                    `relative group flex items-center p-2 rounded cursor-pointer text-sm hover:bg-blue-600${
                                        this.selectedFile.val?.id === file.id
                                            ? " bg-blue-500 font-semibold"
                                            : ""
                                    }`,
                                onclick: () => {
                                    this.selectedFile.val = file;
                                    eventBus.fire(
                                        "ui.requestEvent",
                                        file.hierarchy
                                    );
                                },
                            },
                            i({ class: "las la-video mr-2 flex-shrink-0" }),
                            span({ class: "flex-1 truncate" }, file.filename)
                        )
                    )
                );
            }
        );

        van.add(container, fileRowsContainer);
        return container;
    }
}

const videoFiles = new VideoFiles();

class Reports {
    constructor() {
        this.quality = "720p";
        this.hierarchy = this.getHierarchyFromPath() || null;
        this.currentCamera = 1;
        this.startTimeOffset = this.getTimeOffsetFromHash() || 0;
        this.profileId = "BkBUQq4GiSfuwHN7YrK3";
        this.playlistUrl = this.hierarchy
            ? `/playlist/${this.hierarchy.toString("-")}-${this.quality}.m3u8`
            : null;

        this.score = scoring;

        this.transcript = [];
        this.tsIndex = 0;

        //this.event = null;
        this.wallclockStartTimeUTC = null;

        this.isEventContext = van.state(this.hierarchy?.type === "event");
    }

    updateLocationBar() {
        // Rewrite the URL to reflect the current hierarchy so the page can be
        // reloaded or shared as a permalink. Uses replaceState so we don't
        // push a new history entry on every click (and so we don't have to
        // handle popstate). Preserves the first two path segments (e.g.
        // "/reports") — see getHierarchyFromPath() which expects the
        // hierarchy to begin at parts[2].
        const parts = window.location.pathname.split("/");
        const prefix = parts.slice(0, 2).join("/");
        const url = this.hierarchy
            ? `${prefix}/${this.hierarchy.toString("/")}`
            : prefix;
        window.history.replaceState({}, "", url + window.location.hash);
    }

    async changeHierarchy(hierarchy) {
        console.log("Changing hierarchy to:", hierarchy);

        this.player.pause();

        // TODO FIXME This is super brittle please refactor
        if (!hierarchy) {
            this.hierarchy = null;
            this.playlistUrl = null;
            this.hls.loadSource("");
            activeBoxManager.reset();
            this.score.resetWindow();
            //this.event = events.current = null;
        } else {
            this.hierarchy = new Hierarchy(hierarchy);
            this.playlistUrl = `/playlist/${this.hierarchy.toString("-")}-${this.quality}.m3u8`;
            this.startTimeOffset = 0;

            this.hierarchy.camera = 1;
            // this.event = await events.getByHierarchy(
            //     this.hierarchy.toString(":")
            // );
            await summarizer.ensure(this.hierarchy.toString("-"));
            this.changeCamera(1);
        }

        this.isEventContext.val = this.hierarchy?.type === "event";

        this.resetTitle();
        this.loadSource();
        this.updateLocationBar();

        eventBus.fire("ui.hierarchyChanged", {
            hierarchy: this.hierarchy,
        });
    }

    async init() {
        this.initListeners();

        await profiles.getById(this.profileId);
        // This is kind of hacky, todo fixme
        profilesData.profile = profiles.profile;

        //this.event = await events.getByHierarchy(this.hierarchy?.toString(":"));

        this.addElements();

        await summarizer.ensure(this.hierarchy?.toString("-"));

        eventBus.fire("playback.ready", {
            hierarchy: this.hierarchy?.toString("-"),
        });

        this.resetTitle();
        this.loadSource();

        if (this.hierarchy) {
            this.setActiveTab();
        }
    }

    setActiveTab() {
        if (!this.hierarchy) return;

        const type = this.hierarchy.type;
        if (type === "event") {
            this.activeNavTab.val = "Events";
        } else if (type === "file") {
            this.activeNavTab.val = "Videos";
        }
    }

    async loadSource() {
        if (this.hierarchy) {
            if (this.hierarchy.type === "event") {
                const event = await events.getByHierarchy(this.hierarchy);
                eventBus.fire("reports.eventLoaded", { event });
            } else if (this.hierarchy.type === "file") {
                const file = await videoFiles.getByHierarchy(this.hierarchy);
                eventBus.fire("reports.fileLoaded", { file });
            }
        }
    }

    changeCamera(camera) {
        console.log("Camera change requested:", camera);

        this.currentCamera = camera;
        this.hierarchy.camera = camera;
        this.startTimeOffset = this.player.currentTime();
        console.log("Time offset set to:", this.startTimeOffset);
        this.playlistUrl = `/playlist/${this.hierarchy.toString("-")}-${this.quality}.m3u8`;
        activeBoxManager.reset();
        this.score.resetWindow();
        this.hls.loadSource(this.playlistUrl);
        this.player.play();

        eventBus.fire("playback.cameraChanged", {
            camera: camera,
            hierarchy: this.hierarchy.toString("-"),
        });
    }

    resetTitle() {
        document.title = "Vy - No Event Selected";
        document.getElementById("report-title").innerText = "No Event Selected";
    }
    setTitle(title) {
        document.title = `Vy - ${title}`;
        document.getElementById("report-title").innerText = title;
    }

    async toggleSynthetic() {
        const next = !syntheticView.active;
        const videoEl = document.getElementById("report-video");
        const heatmapEl = document.getElementById("report-viz-heatmap");
        const btn = document.getElementById("synthetic-toggle");
        if (videoEl) videoEl.style.visibility = next ? "hidden" : "";
        if (heatmapEl) heatmapEl.style.display = next ? "none" : "";
        if (btn) btn.innerText = next ? "Video" : "Synthetic";
        await syntheticView.setActive(next);
    }

    initListeners() {
        eventBus.addEventListener("ui.requestTimeSeek", (e) => {
            let seconds = e.detail.seconds;

            if (!seconds) {
                const requestedTime = e.detail.time;
                seconds = timeUtil.toSeconds(requestedTime);
            }

            this.player.currentTime(seconds);
        });

        eventBus.addEventListener("ui.requestEvent", (e) => {
            const hierarchy = e.detail;
            console.log("Event selected:", hierarchy);

            this.changeHierarchy(hierarchy);
        });

        eventBus.on("ui.requestEditMode", (e) => {
            const editContainer = document.getElementById("report-mode-edit");
            const viewContainer = document.getElementById("report-mode-view");
            editContainer.classList.remove("hidden");
            viewContainer.classList.add("hidden");
        });
        eventBus.on("ui.requestViewMode", (e) => {
            const editContainer = document.getElementById("report-mode-edit");
            const viewContainer = document.getElementById("report-mode-view");

            editContainer.classList.add("hidden");
            viewContainer.classList.remove("hidden");
        });

        eventBus.on("ui.annotations.ready", (e) => {
            this.activeNavTab.val = "Annotations";
        });

        eventBus.on("reports.eventLoaded", (e) => {
            const event = e.detail.event;
            const title = event ? events.getTitle(event) : "Event Not Found";
            document.title = `Vy - ${title}`;
            document.getElementById("report-title").innerText = title;
        });

        eventBus.on("reports.fileLoaded", (e) => {
            const file = e.detail.file;
            const title = file ? file.filename : "File Not Found";
            document.title = `Vy - ${title}`;
            document.getElementById("report-title").innerText = title;
        });

        eventBus.on("scoring.capabilities", (e) => {
            const btn = document.getElementById("synthetic-toggle");
            if (!btn) return;
            const synthetic = !!(e.detail && e.detail.synthetic);
            // TEMP: force-on for vy:video:coke until capabilities are deployed
            const hierarchyOverride = this.hierarchy
                ?.toString(":")
                .startsWith("vy:video:coke");
            btn.classList.toggle("hidden", !(synthetic || hierarchyOverride));
        });
    }

    getHierarchyFromPath() {
        /**
         * Get the hierarchy from the URL path, if present.
         */
        const path = window.location.pathname;
        const parts = path.split("/");
        const hstr = parts.length > 4 ? parts.slice(2).join(":") : null; // returns the hierarchy if present, otherwise null

        return hstr ? new Hierarchy(hstr) : null;
    }

    getTimeOffsetFromHash() {
        if (window.location.hash) {
            const hash = window.location.hash.substring(1); // Remove the '#'
            const parts = hash.split(":");
            let result = 0;
            let multiplier = 1;

            for (let i = parts.length - 1; i >= 0; i--) {
                const value = parseInt(parts[i], 10);
                if (!isNaN(value)) {
                    result += value * multiplier;
                    multiplier *= 60;

                    if (multiplier > 3600) {
                        break; // Limit to 1 hour
                    }
                }
            }
            return result;
        }

        return 0;
    }

    getLeftColumnElements() {
        const { div } = van.tags;

        this.activeNavTab = van.state("Events");

        const tabsElement = Tabs(
            {
                tabButtonRowClass: "flex",
                tabButtonRowStyleOverrides: { "background-color": "none" },
                tabButtonClass:
                    "px-3 py-1.5 text-sm font-medium text-white rounded hover:bg-blue-600",
                tabButtonStyleOverrides: {
                    "border-style": "none none none none",
                },
                tabButtonActiveColor: "rgb(59, 130, 246)",
                tabButtonHoverColor: "rgb(29, 78, 216)",
                tabContentClass: "mt-2",
                activeTab: this.activeNavTab,
            },
            {
                Events: events.createNavigationElement(
                    this.hierarchy?.toString(":")
                ),
                Videos: videoFiles.createNavigationElement(),
                Annotations: annotationLog.createElement(),
            }
        );

        // Hide Events/Videos tab buttons when their lists are empty. Tabs
        // renders [buttonRow, ...contentPanels]; skip the auto-switch on the
        // first (synchronous) run since both lists start empty while fetches
        // are in flight — otherwise we'd always jump to Annotations at boot.
        const buttonRow = tabsElement.firstElementChild;
        const [eventsBtn, videosBtn] = buttonRow.children;
        const prev = { hasEvents: false, hasVideos: false };
        let initialRun = true;

        van.derive(() => {
            const hasEvents = events.list.val.length > 0;
            const hasVideos = videoFiles.files.val.length > 0;
            eventsBtn.style.display = hasEvents ? "" : "none";
            videosBtn.style.display = hasVideos ? "" : "none";

            if (!initialRun) {
                const current = this.activeNavTab.rawVal;
                if (current === "Annotations") {
                    // A content tab just became available while we were on
                    // the Annotations fallback (e.g. after an org change) —
                    // promote the newly-available tab.
                    if (!prev.hasEvents && hasEvents) {
                        this.activeNavTab.val = "Events";
                    } else if (!prev.hasVideos && hasVideos) {
                        this.activeNavTab.val = "Videos";
                    }
                } else if (current === "Events" && !hasEvents) {
                    this.activeNavTab.val = hasVideos
                        ? "Videos"
                        : "Annotations";
                } else if (current === "Videos" && !hasVideos) {
                    this.activeNavTab.val = hasEvents
                        ? "Events"
                        : "Annotations";
                }
            }

            prev.hasEvents = hasEvents;
            prev.hasVideos = hasVideos;
            initialRun = false;
        });

        return div(
            {
                id: "report-left",
                class: "w-full md:w-auto md:flex-grow min-w-[250px] max-w-[350px]",
            },
            tabsElement
        );
    }

    getCenterColumnElements() {
        const { div, main, video, canvas, button } = van.tags;

        // heatmapDetail appends itself to document.body so it can float above
        // the video.js control bar (escapes the video player stacking context).
        heatmapDetail.createElement();

        // Video plus bottom metadata
        return div(
            {
                id: "report-center",
                class: "w-full max-w-8xl flex flex-col",
            },

            div({ id: "report-title" }, "No Event Selected"),

            // Video section
            div(
                {
                    id: "report-video-container",
                    class: "relative w-full pt-[62.8125%] mt-4",
                },
                video({
                    id: "report-video",
                    class: "!absolute !top-0 !left-0 !w-full !h-auto !aspect-video video-js video-js-default-skin",
                    controls: true,
                    muted: true,
                }),

                // SYNTHETIC VIEW (x001) — z-5: above the video, below the heatmap
                syntheticView.createElement({
                    class: "absolute top-0 left-0 w-full h-auto aspect-video z-[5]",
                }),

                // HEATMAP
                heatmap.createElement({
                    class: "absolute top-0 left-0 w-full h-auto aspect-video z-10",
                }),

                div(
                    {
                        id: "video-controls",
                        class: "absolute bottom-0 left-0 w-full h-[30px] flex items-center px-2 z-20",
                    },
                    button(
                        {
                            id: "synthetic-toggle",
                            type: "button",
                            class: "ml-auto text-xs px-2 py-1 rounded bg-gray-800/70 text-white hover:bg-gray-700 hidden",
                            onclick: () => this.toggleSynthetic(),
                        },
                        "Synthetic"
                    )
                )
            ),
            div(
                {
                    id: "report-mode-view",
                    class: "text-sm text-gray-700",
                },

                div({ class: "" }, summaryGraph.createElement()),

                div(
                    {
                        class: "w-full h-auto aspect-[calc(16/2.5)] mt-2",
                    },
                    div(
                        {
                            class: "w-[50%] h-auto aspect-[calc(8/2.5)] inline-block",
                        },

                        genderDemo.createElement({
                            id: "report-viz-demo-gender ",
                        })
                    ),

                    div(
                        {
                            class: "w-[50%] h-auto aspect-[calc(8/2.5)] inline-block",
                        },

                        ageDemo.createElement({
                            id: "report-viz-demo-age",
                        })
                    )
                )
            )

            /*
            div(
                {
                    class: "text-sm text-gray-700",
                },


                button(
                    {
                        type: "button",
                        class: "mt-2 p-2 bg-blue-500 text-white rounded hover:bg-blue-600 ml-4",
                        onclick: () => {
                            eventBus.fire("ui.requestExport");
                        },
                    },
                    "Export as CSV"
                )
            )
            */
        );
    }

    getRightColumnElements() {
        const { div, main, video, canvas, button } = van.tags;

        return div(
            {
                id: "report-right",
                class: "w-full md:w-auto md:flex-grow min-w-[250px] max-w-[350px]",
            },

            // Camera map section — only meaningful in an event context where
            // multiple camera angles exist.
            div(
                {
                    class: "w-full h-auto aspect-[2] relative bg-white",
                    style: () =>
                        this.isEventContext.val ? "" : "display: none;",
                },

                // CAMERA MAP
                cameramap.createElement()
            ),
            // EKG section
            div(
                {
                    class: "w-full h-auto aspect-[2] mt-4 relative",
                },

                ekg.createElement()
            ),

            // Spider chart section
            div(
                {
                    class: "w-full h-auto aspect-square mt-4 relative bg-white",
                },

                spider.createElement()
            ),

            // Linked player
            div(
                {
                    id: "report-embed",
                    class: "w-full h-auto aspect-video mt-4 relative",
                },
                linkedPlayer.createElement()
            )
        );
    }

    addElements(parentElement) {
        const { div, main } = van.tags;
        parentElement =
            parentElement ||
            document.getElementById("main-content") ||
            document.getElementById("container") ||
            document.body;

        van.add(
            parentElement,
            main(
                { class: "w-full p-4 overflow-auto" },
                div(
                    {
                        id: "report-container",
                        class: "flex flex-col md:flex-row gap-4 items-start",
                    },

                    this.getLeftColumnElements(),

                    this.getCenterColumnElements(),

                    this.getRightColumnElements()
                )
            )
        );

        this.addPlayer();
        this.addHeatmapListeners();
        this.addCameraMapListeners();

        // TODO Move to event (DOM needs to be added before initializing YT)
        linkedPlayer.init();
    }

    addPlayer() {
        this.player = videojs("report-video");
        this.player.ready(() => {
            this.video = this.player.tech_.el_;

            this.hls = new Hls();
            this.hls.attachMedia(this.player.tech_.el_);

            if (this.playlistUrl) this.hls.loadSource(this.playlistUrl);

            this.hls.on(Hls.Events.LEVEL_LOADED, async (event, data) => {
                const fragments = data.details.fragments;
                this.fragments = fragments;

                this.wallclockStartTimeUTC = fragments[0].programDateTime;

                await this.score.initLoadSchedule(fragments);

                eventBus.fire("playback.loaded", {
                    duration: data.details.totalduration,
                    fragments: fragments,
                    wallclockStartTimeUTC: this.wallclockStartTimeUTC,
                });
            });

            // Correct Video.js event for when video starts playing
            this.player.on("play", () => {
                console.log("Video started playing");
                eventBus.fire("playback.play");

                if (this.startTimeOffset > 0) {
                    window.setTimeout(() => {
                        this.player.currentTime(this.startTimeOffset);
                        this.startTimeOffset = 0; // Reset after applying
                    }, 10);
                }
            });

            // Optional: Hide overlay when video is paused
            this.player.on("pause", () => {
                console.log("Video paused");
                eventBus.fire("playback.pause");
            });

            // Video.js time events
            this.player.on("timeupdate", async () => {
                if (this.isSeeking) return;

                const detail = {
                    currentTime: this.player.currentTime(),
                    duration: this.player.duration(),
                };

                eventBus.fire("playback.timeupdate", detail);

                await this.score.handleTimeUpdate(detail.currentTime);

                this.player.userActive(true); // Ensure active state
                this.player.controlBar.show(); // Force control bar to show
            });

            // Alternative: seeked event (when user seeks to a new position)
            this.player.on("seeked", async () => {
                this.isSeeking = false;
                const currentTime = this.player.currentTime();
                console.log("Seeked to time:", currentTime);
                await this.score.handleTimeSeek(currentTime);
                eventBus.fire("playback.timeseek", {
                    currentTime: currentTime,
                });
            });

            // Alternative: seeking event (while user is seeking)
            this.player.on("seeking", () => {
                this.isSeeking = true;
                const currentTime = this.player.currentTime();
                console.log("Seeking to time:", currentTime);
            });

            this.player.userActive(true); // Ensure active state
            this.player.controlBar.show(); // Force control bar to show
        });
    }

    // updateTranscript() {
    //     const currentTime = this.player.currentTime();
    //     if (!this.transcript || !this.transcript.length) return;

    //     if (
    //         this.transcript &&
    //         this.transcript[this.tsIndex].time > currentTime
    //     ) {
    //         this.tsIndex = 0;
    //     }

    //     while (
    //         this.transcript &&
    //         this.tsIndex < this.transcript.length - 1 &&
    //         this.transcript[this.tsIndex].time <= currentTime
    //     ) {
    //         this.tsIndex += 1;
    //     }

    //     if (
    //         this.transcript &&
    //         this.transcript[this.tsIndex] &&
    //         this.tsIndex > 0
    //     ) {
    //         const ts = this.transcript[this.tsIndex - 1];
    //         document.getElementById("report-current-play").innerText =
    //             "⚾️ " + timeUtil.format(ts.time, true) + " - " + ts.msg;
    //     }
    // }

    addHeatmapListeners() {
        eventBus.addEventListener("heatmap.click", (e) => {
            if (this.player.paused()) {
                this.player.play();
            } else {
                this.player.pause();
            }
        });
    }

    addCameraMapListeners() {
        eventBus.addEventListener("ui.requestCamera", (e) => {
            this.changeCamera(e.detail.camera);
        });
    }
}

const reports = new Reports();

if (typeof window !== "undefined") {
    window._vy_reports = reports;
}

export { Reports, reports };
//# sourceMappingURL=rsreports.js.map
