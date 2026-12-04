import Anthropic from "@anthropic-ai/sdk";

/**
 * One Anthropic client for every AI feature in the app (Ask OTO, SOP
 * extraction, event and BEO parsing, form translation). The app used to call
 * OpenAI; the park runs on an Anthropic key now, so the OpenAI names are gone.
 * ANTHROPIC_BASE_URL is honoured because a proxy in front of the model is a
 * real deployment choice.
 */
let client: Anthropic | null = null;

export function aiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function getAnthropic(): Anthropic {
  if (!client) {
    client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      baseURL: process.env.ANTHROPIC_BASE_URL || undefined,
    });
  }
  return client;
}

/** The strong model for structured extraction (events, BEOs, SOP steps). */
export const DEFAULT_AI_MODEL =
  process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5";

/** The fast model for high-frequency, short answers (Ask OTO, translation). */
export const FAST_AI_MODEL =
  process.env.ANTHROPIC_FAST_MODEL?.trim() || "claude-haiku-4-5-20251001";

/**
 * The admin-editable model setting used to hold an OpenAI model name. Any
 * stored value that is not a Claude model falls back to the default, so old
 * settings rows keep working without a data migration.
 */
export function resolveAiModel(stored?: string | null): string {
  const name = stored?.trim();
  return name && name.startsWith("claude-") ? name : DEFAULT_AI_MODEL;
}

export interface AiCompleteOptions {
  model?: string | null;
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
}

/** One system+user round trip returning the answer text. */
export async function aiComplete(opts: AiCompleteOptions): Promise<string> {
  const model = resolveAiModel(opts.model);
  const message = await getAnthropic().messages.create({
    model,
    max_tokens: opts.maxTokens,
    // SCRUM-785: the default extraction model refuses sampling settings.
    // Apply this after resolution so old stored model names are covered too.
    ...(model === DEFAULT_AI_MODEL || opts.temperature === undefined ? {} : { temperature: opts.temperature }),
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
  });
  let text = "";
  for (const block of message.content) {
    if (block.type === "text") text += block.text;
  }
  return text;
}

/**
 * The model AI Fill reads a text with (SCRUM-1170): the current Opus, whatever the older
 * default above is. `ANTHROPIC_FILL_MODEL` names another on a deployment that needs one.
 */
export const FILL_AI_MODEL = process.env.ANTHROPIC_FILL_MODEL?.trim() || "claude-opus-5-5";

/**
 * How hard the model works on a fill. This model takes no sampling setting (no temperature,
 * no top-p) and always thinks; effort is its one control. "low" reads a priced confirmation
 * of sixty lines whole and the same way each time, in the least time.
 */
export const FILL_AI_EFFORT = "low" as const;

/**
 * The model's fast mode for a fill: the same model at about three times the speed of its
 * answer, at twice its price (a priced confirmation of sixty lines reads in about 7 seconds
 * instead of 22; a fill costs a few cents either way). `ANTHROPIC_FILL_SPEED=standard` turns
 * it off on a deployment that would rather wait.
 */
export const FILL_AI_SPEED: "fast" | "standard" = process.env.ANTHROPIC_FILL_SPEED?.trim().toLowerCase() === "standard" ? "standard" : "fast";

export interface AiStructuredOptions {
  /** The instruction, then the part that is the same for every fill at one park: the cache ends after it. */
  system: [string, string];
  user: string;
  /** The JSON schema the API holds the answer to. */
  schema: Record<string, unknown>;
  maxTokens: number;
}

export interface AiStructuredAnswer {
  stopReason: string | null;
  text: string;
  model: string;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
}

/**
 * One round trip whose answer the API holds to a JSON schema (structured outputs): the model
 * cannot answer a key the schema lacks, leave one out, or write a value outside its type.
 * Streamed, so an answer of many lines never meets the connection's time limit; the stop
 * reason is handed back, since a cut or a declined answer may not fit the schema. The
 * instruction and the park's lists are marked for the API's cache: a second fill at the same
 * park within a few minutes reads them at a tenth of the price and sooner.
 *
 * Asked in fast mode first (`FILL_AI_SPEED`); when the API refuses that request (fast mode has
 * a rate limit of its own, and a proxy may not offer it) the same request is asked once at the
 * standard speed, so a fill is slower rather than failed.
 */
export async function aiStructured(opts: AiStructuredOptions): Promise<AiStructuredAnswer> {
  const ask = (speed: "fast" | "standard") =>
    getAnthropic()
      .beta.messages.stream({
        model: FILL_AI_MODEL,
        max_tokens: opts.maxTokens,
        ...(speed === "fast" ? { speed: "fast" as const } : {}),
        thinking: { type: "adaptive" },
        output_config: { effort: FILL_AI_EFFORT, format: { type: "json_schema", schema: opts.schema } },
        system: [
          { type: "text", text: opts.system[0] },
          { type: "text", text: opts.system[1], cache_control: { type: "ephemeral" } },
        ],
        messages: [{ role: "user", content: opts.user }],
      })
      .finalMessage();
  let message: Awaited<ReturnType<typeof ask>>;
  if (FILL_AI_SPEED === "fast") {
    try {
      message = await ask("fast");
    } catch (error) {
      if (!(error instanceof Anthropic.APIError)) throw error;
      message = await ask("standard");
    }
  } else {
    message = await ask("standard");
  }
  let text = "";
  for (const block of message.content) {
    if (block.type === "text") text += block.text;
  }
  return {
    stopReason: message.stop_reason,
    text,
    model: message.model,
    usage: {
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    },
  };
}

/**
 * What a failed model call may say in the server log (SCRUM-851): the
 * provider's status, its kind of refusal, its own sentence and the request id
 * it can be traced by on the provider's side. Never the key, the prompt or
 * the document, and never a line for a screen: a route answers the person in
 * words of its own.
 */
export function aiFailureForLog(error: unknown): {
  status?: number;
  type?: string;
  providerRequestId?: string;
  detail: string;
} {
  const failure = (error ?? {}) as {
    status?: unknown;
    type?: unknown;
    requestID?: unknown;
    error?: { error?: { type?: unknown; message?: unknown }; request_id?: unknown };
    message?: unknown;
  };
  const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
  const body = failure.error;
  return {
    ...(typeof failure.status === "number" ? { status: failure.status } : {}),
    ...(text(failure.type) ?? text(body?.error?.type) ? { type: text(failure.type) ?? text(body?.error?.type) } : {}),
    ...(text(failure.requestID) ?? text(body?.request_id)
      ? { providerRequestId: text(failure.requestID) ?? text(body?.request_id) }
      : {}),
    detail: (text(body?.error?.message) ?? text(failure.message) ?? "The model call failed").slice(0, 300),
  };
}

/** Strip the markdown fences a model may wrap around requested JSON. */
export function stripJsonFences(text: string): string {
  return text.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
}
