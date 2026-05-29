import { describe, expect, it } from "vitest";
import { createPayload, labelNames, matchesFilters, parseStoryId, searchPayload, statusFromStory, subjectFromStory, toIso, updatePayload } from "./index.js";

const config = {
  baseUrl: "https://api.app.shortcut.com/api/v3",
  token: "token",
  defaultWorkflowStateId: 10,
  defaultProjectId: undefined,
  statusStateIds: {
    ready: 10,
    "in-progress": 20,
    blocked: 30,
    done: 40,
    cancelled: 50,
  },
};

const story = {
  id: 123,
  app_url: "https://app.shortcut.com/acme/story/123",
  archived: false,
  blocked: false,
  completed: false,
  created_at: "2026-01-01T00:00:00Z",
  description: "Build the launch checklist.",
  estimate: 3,
  labels: [{ id: 1, name: "launch" }, { id: 2, name: "ops" }],
  name: "Launch checklist",
  owner_ids: ["12345678-9012-3456-7890-123456789012"],
  started: true,
  story_type: "chore",
  updated_at: "2026-01-02T00:00:00Z",
  workflow_id: 4,
  workflow_state_id: 20,
};

describe("Shortcut subject mapping", () => {
  it("parses canonical ids and raw ids", () => {
    expect(parseStoryId("shortcut.story:123")).toBe(123);
    expect(parseStoryId("123")).toBe(123);
    expect(() => parseStoryId("shortcut.story:abc")).toThrow(/expected id/);
  });

  it("maps native status flags", () => {
    expect(statusFromStory(story)).toBe("in-progress");
    expect(statusFromStory({ ...story, started: false })).toBe("ready");
    expect(statusFromStory({ ...story, blocked: true })).toBe("blocked");
    expect(statusFromStory({ ...story, completed: true })).toBe("done");
    expect(statusFromStory({ ...story, archived: true })).toBe("cancelled");
  });

  it("builds search, create, and update payloads", () => {
    expect(searchPayload({ updated_since: "2026-01-01T00:00:00Z", labels_any: ["launch"], assignee: ["12345678-9012-3456-7890-123456789012"] })).toMatchObject({
      includes_description: true,
      updated_at_start: "2026-01-01T00:00:00Z",
      label_name: "launch",
    });
    expect(createPayload(config, { kind: "shortcut.story", title: "New story", status: "done", labels: ["launch"], assignee: "12345678-9012-3456-7890-123456789012", priority: 2 })).toMatchObject({
      name: "New story",
      workflow_state_id: 40,
      owner_ids: ["12345678-9012-3456-7890-123456789012"],
      labels: [{ name: "launch" }],
      estimate: 2,
    });
    expect(updatePayload(config, { status: "blocked", labels_add: ["blocked"], custom: { name: "Blocked story" } }, story)).toMatchObject({
      workflow_state_id: 30,
      name: "Blocked story",
      labels: [{ name: "launch" }, { name: "ops" }, { name: "blocked" }],
    });
  });

  it("applies filters and date conversion", () => {
    expect(toIso("2026-01-01T00:00:00Z")).toBe("2026-01-01T00:00:00.000Z");
    expect(labelNames(story)).toEqual(["launch", "ops"]);
    expect(matchesFilters(story, { labels_all: ["launch"], assignee: ["12345678-9012-3456-7890-123456789012"] })).toBe(true);
    expect(matchesFilters(story, { labels_all: ["support"] })).toBe(false);
    expect(matchesFilters(story, { updated_since: "2026-02-01T00:00:00.000Z" })).toBe(false);
  });

  it("emits required Animus subject fields", () => {
    expect(subjectFromStory(story)).toMatchObject({
      id: "shortcut.story:123",
      kind: "shortcut.story",
      title: "Launch checklist",
      assignee: "12345678-9012-3456-7890-123456789012",
      native_status: "started",
      priority: 3,
    });
  });

  it("requires a configured creation target", () => {
    expect(() => createPayload({ ...config, defaultWorkflowStateId: undefined, defaultProjectId: undefined, statusStateIds: {} }, { kind: "shortcut.story", title: "No target" })).toThrow(/SHORTCUT_WORKFLOW_STATE_ID/);
  });
});
