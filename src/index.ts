import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectCreateRequest, type SubjectListParams, type SubjectPatch, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-shortcut";
const VERSION = "0.1.0";
const SUBJECT_KIND = "shortcut.story";

interface Config {
  baseUrl: string;
  token: string;
  defaultWorkflowStateId?: number;
  defaultProjectId?: number;
  statusStateIds: Partial<Record<SubjectStatus, number>>;
}

interface ShortcutLabel {
  id?: number;
  name?: string;
  color?: string;
  description?: string;
  external_id?: string;
}

interface ShortcutStory {
  id: number;
  app_url?: string;
  archived?: boolean;
  blocked?: boolean;
  completed?: boolean;
  completed_at?: string | null;
  created_at?: string;
  deadline?: string | null;
  description?: string;
  epic_id?: number | null;
  estimate?: number | null;
  external_id?: string;
  external_links?: string[];
  group_id?: string | null;
  iteration_id?: number | null;
  labels?: ShortcutLabel[];
  label_ids?: number[];
  name?: string;
  owner_ids?: string[];
  parent_story_id?: number | null;
  project_id?: number | null;
  requested_by_id?: string;
  started?: boolean;
  started_at?: string | null;
  story_type?: string;
  updated_at?: string;
  workflow_id?: number;
  workflow_state_id?: number;
}

function readNumberEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) throw new Error(`${name} must be an integer`);
  return parsed;
}

function readConfig(): Config {
  const token = process.env.SHORTCUT_TOKEN ?? process.env.SHORTCUT_API_TOKEN;
  if (!token) throw new Error("SHORTCUT_TOKEN is required");
  const defaultWorkflowStateId = readNumberEnv("SHORTCUT_WORKFLOW_STATE_ID");
  const defaultProjectId = readNumberEnv("SHORTCUT_PROJECT_ID");
  return {
    baseUrl: (process.env.SHORTCUT_BASE_URL ?? "https://api.app.shortcut.com/api/v3").replace(/\/+$/, ""),
    token,
    defaultWorkflowStateId,
    defaultProjectId,
    statusStateIds: {
      ready: readNumberEnv("SHORTCUT_READY_STATE_ID") ?? defaultWorkflowStateId,
      "in-progress": readNumberEnv("SHORTCUT_IN_PROGRESS_STATE_ID"),
      blocked: readNumberEnv("SHORTCUT_BLOCKED_STATE_ID"),
      done: readNumberEnv("SHORTCUT_DONE_STATE_ID"),
      cancelled: readNumberEnv("SHORTCUT_CANCELLED_STATE_ID"),
    },
  };
}

function storyId(id: string | number): string {
  return `${SUBJECT_KIND}:${id}`;
}

function parseStoryId(id: string): number {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  if (/^\d+$/.test(raw)) return Number(raw);
  throw new Error(`expected id '${SUBJECT_KIND}:<story-id>', got '${id}'`);
}

function toIso(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : undefined;
}

function statusFromStory(story: ShortcutStory): SubjectStatus {
  if (story.archived) return "cancelled";
  if (story.completed) return "done";
  if (story.blocked) return "blocked";
  if (story.started) return "in-progress";
  return "ready";
}

function nativeStatus(story: ShortcutStory): string {
  if (story.archived) return "archived";
  if (story.completed) return "completed";
  if (story.blocked) return "blocked";
  if (story.started) return "started";
  return story.workflow_state_id === undefined ? "unstarted" : `workflow_state:${story.workflow_state_id}`;
}

function labelNames(story: ShortcutStory): string[] {
  const seen = new Set<string>();
  for (const label of story.labels ?? []) {
    const name = label.name?.trim();
    if (name) seen.add(name);
  }
  return [...seen];
}

function subjectFromStory(story: ShortcutStory): Subject {
  const created = toIso(story.created_at) ?? toIso(story.updated_at) ?? new Date().toISOString();
  const updated = toIso(story.updated_at) ?? created;
  return {
    id: storyId(story.id),
    kind: SUBJECT_KIND,
    title: story.name ?? String(story.id),
    description: story.description || undefined,
    status: statusFromStory(story),
    created_at: created,
    updated_at: updated,
    labels: labelNames(story),
    assignee: story.owner_ids?.[0],
    url: story.app_url,
    native_status: nativeStatus(story),
    priority: story.estimate ?? undefined,
    custom: {
      shortcut_id: story.id,
      workflow_id: story.workflow_id,
      workflow_state_id: story.workflow_state_id,
      story_type: story.story_type,
      project_id: story.project_id,
      epic_id: story.epic_id,
      iteration_id: story.iteration_id,
      group_id: story.group_id,
      parent_story_id: story.parent_story_id,
      requested_by_id: story.requested_by_id,
      external_id: story.external_id,
      external_links: story.external_links,
      deadline: story.deadline,
      completed_at: story.completed_at,
      started_at: story.started_at,
      label_ids: story.label_ids,
      owner_ids: story.owner_ids,
    },
  };
}

function labelObjects(labels: string[]): ShortcutLabel[] {
  return labels.filter((label) => label.trim() !== "").map((name) => ({ name }));
}

function matchesFilters(story: ShortcutStory, params: SubjectListParams): boolean {
  if (params.status && params.status.length > 0 && !params.status.includes(statusFromStory(story))) return false;
  if (params.assignee && params.assignee.length > 0) {
    const owners = new Set(story.owner_ids ?? []);
    if (!params.assignee.some((owner) => owners.has(owner))) return false;
  }
  const labels = new Set(labelNames(story));
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  const updated = toIso(story.updated_at);
  if (params.updated_since && updated && new Date(updated) < new Date(params.updated_since)) return false;
  return true;
}

function searchPayload(params: SubjectListParams): Record<string, unknown> {
  const body: Record<string, unknown> = { includes_description: true };
  if (params.updated_since) body.updated_at_start = params.updated_since;
  if (params.assignee?.length === 1) body.owner_ids = params.assignee;
  if (params.labels_any?.length === 1) body.label_name = params.labels_any[0];
  return body;
}

function statusStateId(config: Config, status: SubjectStatus | undefined): number | undefined {
  if (!status) return undefined;
  return config.statusStateIds[status];
}

function createPayload(config: Config, params: SubjectCreateRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: params.title,
    description: params.description,
  };
  const stateId = statusStateId(config, params.status) ?? config.defaultWorkflowStateId;
  if (stateId !== undefined) body.workflow_state_id = stateId;
  else if (config.defaultProjectId !== undefined) body.project_id = config.defaultProjectId;
  else throw new Error("SHORTCUT_WORKFLOW_STATE_ID or SHORTCUT_PROJECT_ID is required for create");
  if (params.assignee) body.owner_ids = [params.assignee];
  if (params.labels && params.labels.length > 0) body.labels = labelObjects(params.labels);
  if (typeof params.priority === "number") body.estimate = params.priority;
  if (params.custom && typeof params.custom.story_type === "string") body.story_type = params.custom.story_type;
  if (params.custom && typeof params.custom.deadline === "string") body.deadline = params.custom.deadline;
  if (params.custom && typeof params.custom.external_id === "string") body.external_id = params.custom.external_id;
  if (params.custom && Array.isArray(params.custom.external_links)) body.external_links = params.custom.external_links;
  for (const key of ["epic_id", "iteration_id", "parent_story_id", "project_id", "source_task_id"] as const) {
    if (params.custom && typeof params.custom[key] === "number") body[key] = params.custom[key];
  }
  for (const key of ["group_id", "requested_by_id"] as const) {
    if (params.custom && typeof params.custom[key] === "string") body[key] = params.custom[key];
  }
  return body;
}

function updatePayload(config: Config, patch: SubjectPatch, current?: ShortcutStory): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const stateId = statusStateId(config, patch.status);
  if (patch.status && stateId === undefined) throw new Error(`SHORTCUT_${patch.status.toUpperCase().replace(/-/g, "_")}_STATE_ID is required to set status`);
  if (stateId !== undefined) body.workflow_state_id = stateId;
  if (patch.assignee !== undefined) body.owner_ids = patch.assignee === null ? [] : [patch.assignee];
  if (patch.labels_add || patch.labels_remove) {
    const labels = new Set(labelNames(current ?? { id: 0 }));
    for (const label of patch.labels_add ?? []) labels.add(label);
    for (const label of patch.labels_remove ?? []) labels.delete(label);
    body.labels = labelObjects([...labels]);
  }
  if (patch.custom && typeof patch.custom.name === "string") body.name = patch.custom.name;
  if (patch.custom && typeof patch.custom.description === "string") body.description = patch.custom.description;
  if (patch.custom && typeof patch.custom.deadline === "string") body.deadline = patch.custom.deadline;
  if (patch.custom && patch.custom.deadline === null) body.deadline = null;
  if (patch.custom && typeof patch.custom.story_type === "string") body.story_type = patch.custom.story_type;
  if (patch.custom && typeof patch.custom.estimate === "number") body.estimate = patch.custom.estimate;
  if (patch.custom && patch.custom.estimate === null) body.estimate = null;
  if (patch.custom && Array.isArray(patch.custom.external_links)) body.external_links = patch.custom.external_links;
  for (const key of ["epic_id", "iteration_id", "project_id"] as const) {
    if (patch.custom && (typeof patch.custom[key] === "number" || patch.custom[key] === null)) body[key] = patch.custom[key];
  }
  for (const key of ["group_id", "requested_by_id"] as const) {
    if (patch.custom && (typeof patch.custom[key] === "string" || patch.custom[key] === null)) body[key] = patch.custom[key];
  }
  return body;
}

class ShortcutClient {
  constructor(private readonly config: Config) {}

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Shortcut-Token", this.config.token);
    headers.set("Accept", "application/json");
    if (init.body !== undefined && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const response = await fetch(`${this.config.baseUrl}${path}`, { ...init, headers });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Shortcut API ${response.status} ${response.statusText}: ${body.slice(0, 500)}`);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  async list(params: SubjectListParams): Promise<ShortcutStory[]> {
    return this.request<ShortcutStory[]>("/stories/search", {
      method: "POST",
      body: JSON.stringify(searchPayload(params)),
    });
  }

  async get(id: number): Promise<ShortcutStory> {
    return this.request<ShortcutStory>(`/stories/${encodeURIComponent(String(id))}`);
  }

  async create(params: SubjectCreateRequest): Promise<ShortcutStory> {
    return this.request<ShortcutStory>("/stories", {
      method: "POST",
      body: JSON.stringify(createPayload(this.config, params)),
    });
  }

  async update(id: number, patch: SubjectPatch): Promise<ShortcutStory> {
    const needsCurrent = (patch.labels_add?.length ?? 0) > 0 || (patch.labels_remove?.length ?? 0) > 0;
    const current = needsCurrent ? await this.get(id) : undefined;
    const body = updatePayload(this.config, patch, current);
    if (Object.keys(body).length > 0) {
      await this.request(`/stories/${encodeURIComponent(String(id))}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
    }
    if (patch.comment) await this.comment(id, patch.comment);
    return this.get(id);
  }

  async comment(id: number, text: string): Promise<void> {
    await this.request(`/stories/${encodeURIComponent(String(id))}/comments`, {
      method: "POST",
      body: JSON.stringify({ text }),
    });
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: ShortcutClient } | null = null;
  const runtime = (): { client: ShortcutClient } => {
    cached ??= { client: new ShortcutClient(readConfig()) };
    return cached;
  };
  return {
    async list(params) {
      const { client } = runtime();
      const limit = Math.max(1, Math.min(params.limit ?? 100, 500));
      const stories = (await client.list(params)).filter((story) => matchesFilters(story, params)).slice(0, limit);
      return { subjects: stories.map(subjectFromStory), next_cursor: null, fetched_at: new Date().toISOString() };
    },
    async get(params) {
      const { client } = runtime();
      return subjectFromStory(await client.get(parseStoryId(params.id)));
    },
    async create(params) {
      const { client } = runtime();
      return subjectFromStory(await client.create(params));
    },
    async update(params) {
      const { client } = runtime();
      return subjectFromStory(await client.update(parseStoryId(params.id), params.patch));
    },
    async status(params) {
      const { client } = runtime();
      return subjectFromStory(await client.update(parseStoryId(params.id), { status: params.status }));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: true,
        supports_pagination: false,
        native_status_values: ["unstarted", "started", "blocked", "completed", "archived"],
        status_dispatch_hints: [
          { native_status: "unstarted", status: "ready" },
          { native_status: "started", status: "in-progress" },
          { native_status: "completed", status: "done" },
        ],
        custom_fields: ["shortcut_id", "workflow_id", "workflow_state_id", "story_type", "project_id", "epic_id", "iteration_id", "group_id", "parent_story_id", "requested_by_id", "external_id", "external_links", "deadline", "label_ids", "owner_ids"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.request("/member");
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export { ShortcutClient, createPayload, labelNames, matchesFilters, parseStoryId, searchPayload, statusFromStory, subjectFromStory, toIso, updatePayload };

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Shortcut stories subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "SHORTCUT_TOKEN", description: "Shortcut API token. SHORTCUT_API_TOKEN is accepted as an alias.", required: true, sensitive: true },
    { name: "SHORTCUT_BASE_URL", description: "Shortcut API base URL. Defaults to https://api.app.shortcut.com/api/v3.", required: false },
    { name: "SHORTCUT_WORKFLOW_STATE_ID", description: "Default workflow state id used for story creation.", required: false },
    { name: "SHORTCUT_PROJECT_ID", description: "Fallback project id used for story creation when no workflow state id is configured.", required: false },
    { name: "SHORTCUT_READY_STATE_ID", description: "Workflow state id for Animus ready.", required: false },
    { name: "SHORTCUT_IN_PROGRESS_STATE_ID", description: "Workflow state id for Animus in-progress.", required: false },
    { name: "SHORTCUT_BLOCKED_STATE_ID", description: "Workflow state id for Animus blocked.", required: false },
    { name: "SHORTCUT_DONE_STATE_ID", description: "Workflow state id for Animus done.", required: false },
    { name: "SHORTCUT_CANCELLED_STATE_ID", description: "Workflow state id for Animus cancelled.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
