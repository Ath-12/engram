import { Console } from 'node:console';
import { writeSync } from 'node:fs';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  type CallToolResult,
  type JSONRPCMessage,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  addMemory,
  AmbiguousGroupError,
  AgentImportError,
  agentImportLimits,
  BrainInputError,
  createImportProvider,
  createIngestPool,
  createLocalEmbedder,
  EmbeddingLengthError,
  getBrain,
  ImportFileVerificationError,
  ImportInputError,
  importMemorySource,
  IngestError,
  listBrains,
  loadMainBrainMap,
  LlmProviderError,
  ManualNoteInputError,
  ManualRequestConflictError,
  openMainBrain,
  PassageError,
  prepareAgentSource,
  readSourcePassage,
  searchMemory,
  searchNeeds,
  SourceInputError,
  submitAgentNotes,
  UnknownBrainError,
  UnknownGroupError,
  UnknownMainBrainError,
  validateModelCachePath,
  type Embedder,
  type ImportProvider,
} from '../../core/src/index.ts';
import { groupReply, mainBrainReply, mapReply, searchReply } from './reply.ts';
import { defaultNotes, id, schemas } from './schemas.ts';

type Actions = {
  [K in keyof typeof schemas]: (
    args: z.infer<(typeof schemas)[K]['input']>,
  ) => Promise<z.infer<(typeof schemas)[K]['output']>>;
};

function toolError(
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): CallToolResult {
  return {
    isError: true,
    content: [
      { type: 'text', text: JSON.stringify({ code, message, ...details }) },
    ],
  };
}

function classifyToolError(error: unknown, name: string): CallToolResult {
  if (error instanceof AgentImportError)
    return toolError(error.code, error.message, {
      ...(error.issues.length > 0 && { issues: error.issues }),
    });
  if (error instanceof PassageError)
    return toolError(error.code, error.message);
  if (error instanceof UnknownBrainError)
    return toolError(
      'unknown_id',
      error.need
        ? `Unknown brain ID in need ${error.need}.`
        : 'Unknown brain ID.',
    );
  if (error instanceof UnknownMainBrainError) {
    const place = error.need ? ` in need ${error.need}` : '';
    return error.names.length
      ? toolError(
          'unknown_main_brain',
          `Unknown main brain${place}. Use one of these names.`,
          { main_brains: error.names },
        )
      : toolError(
          'unknown_main_brain',
          'There are no main brains yet. Leave main_brain out.',
        );
  }
  if (error instanceof UnknownGroupError)
    return toolError(
      'unknown_group',
      'No file or project has that name here. These are the closest.',
      { closest: error.closest },
    );
  if (error instanceof AmbiguousGroupError)
    return toolError(
      'ambiguous_group',
      'Several have that name. Pass one of these as group.',
      { choices: error.choices },
    );
  if (error instanceof EmbeddingLengthError)
    return toolError(
      'invalid_input',
      'Shorten the text to fit the 256-word-piece limit.',
    );
  if (
    error instanceof ImportInputError ||
    error instanceof ImportFileVerificationError ||
    error instanceof SourceInputError
  )
    return toolError(
      'invalid_input',
      'Select an accessible UTF-8 .md or .txt file inside ENGRAM_IMPORT_ROOT.',
      { retryable: false },
    );
  if (error instanceof ManualRequestConflictError)
    return toolError(
      'invalid_input',
      'Request ID already used with a different payload.',
    );
  if (error instanceof ManualNoteInputError)
    return toolError(
      'invalid_input',
      'Write one idea in one to three sentences.',
    );
  if (error instanceof BrainInputError)
    return toolError(
      'invalid_input',
      'Check the brain ID, page limit, and cursor scope.',
    );
  if (error instanceof IngestError) {
    const source = id.safeParse(error.sourceId);
    const providerFailure = error.cause instanceof LlmProviderError;
    return toolError(
      providerFailure ? 'provider_unavailable' : 'ingest_failed',
      providerFailure
        ? 'The import provider could not complete the request.'
        : 'Import stopped before publication.',
      {
        retryable: error.retryable,
        ...(source.success ? { source_id: source.data } : {}),
      },
    );
  }
  if (name === 'ingest_source')
    return toolError('ingest_failed', 'Import could not complete.', {
      retryable: false,
    });
  return toolError('internal_error', 'Engram could not complete the request.');
}

function defineTool<
  I extends z.ZodObject,
  O extends z.ZodType<object | string>,
>(
  name: keyof Actions,
  description: string,
  { input, output }: { input: I; output: O },
  action: (args: z.output<I>) => Promise<z.output<O>>,
) {
  const tool: Tool = {
    name,
    description,
    inputSchema: z.toJSONSchema(input) as Tool['inputSchema'],
    // With an output schema, every reply must carry structured content. A tool
    // that can also answer with text has none.
    ...(output instanceof z.ZodObject && {
      outputSchema: z.toJSONSchema(output) as Tool['outputSchema'],
    }),
  };
  return {
    tool,
    async call(raw: unknown): Promise<CallToolResult> {
      const args = input.safeParse(raw);
      if (!args.success) {
        if (name === 'submit_notes') {
          const limitIssue = args.error.issues.find(
            (issue) => issue.code === 'too_big' && issue.path[0] === 'notes',
          );
          if (limitIssue) {
            const [, index, field] = limitIssue.path;
            if (field === 'text' || field === 'supportingQuote')
              return toolError(
                'invalid_input',
                `${field} must fit within ${agentImportLimits[field]} UTF-16 code units.`,
                { index, field, limit: agentImportLimits[field] },
              );
            return toolError(
              'invalid_input',
              `Submit at most ${agentImportLimits.notes} notes per chunk.`,
              { field: 'notes', limit: agentImportLimits.notes },
            );
          }
        }
        // Only our own messages are fixed texts that cannot repeat input.
        const own = args.error.issues.find(({ code }) => code === 'custom');
        return toolError(
          'invalid_input',
          own?.message ?? 'Arguments do not match the tool schema.',
          name === 'ingest_source' ? { retryable: false } : {},
        );
      }
      try {
        const data = await action(args.data);
        if (!output.safeParse(data).success)
          return toolError(
            'internal_error',
            'Engram returned an invalid result.',
            name === 'ingest_source' ? { retryable: false } : {},
          );
        if (typeof data === 'string')
          return { content: [{ type: 'text', text: data }] };
        return {
          structuredContent: data as CallToolResult['structuredContent'],
          content: [{ type: 'text', text: JSON.stringify(data) }],
        };
      } catch (error) {
        return classifyToolError(error, name);
      }
    },
  };
}

export function createEngramServer(actions: Actions) {
  const server = new Server(
    { name: 'engram', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );
  const tools = new Map([
    [
      'search_memory',
      defineTool(
        'search_memory',
        'Search the person’s saved notes. For one question, pass 2 to 4 different wordings in needs, phrased the way the source might say it. For a task that needs several things, pass one question per thing. Results are only the closest notes. If they don’t clearly answer, search once more with new wording, then tell the person what was not found.',
        schemas.search_memory,
        actions.search_memory,
      ),
    ],
    [
      'read_source_passage',
      defineTool(
        'read_source_passage',
        'Open the original file text around a note’s quote. Use it when the answer depends on a number, price, date or condition.',
        schemas.read_source_passage,
        actions.read_source_passage,
      ),
    ],
    [
      'list_brains',
      defineTool(
        'list_brains',
        'See the whole library at a glance: every brain with what it holds and its number of notes.',
        schemas.list_brains,
        actions.list_brains,
      ),
    ],
    [
      'get_brain',
      defineTool(
        'get_brain',
        'List the files and projects in a main brain. With group, read all notes of one.',
        schemas.get_brain,
        actions.get_brain,
      ),
    ],
    [
      'add_memory',
      defineTool(
        'add_memory',
        'Save one source-linked note with one idea in one to three sentences.',
        schemas.add_memory,
        actions.add_memory,
      ),
    ],
    [
      'ingest_source',
      defineTool(
        'ingest_source',
        'Import a local document or transcript.',
        schemas.ingest_source,
        actions.ingest_source,
      ),
    ],
    [
      'prepare_source',
      defineTool(
        'prepare_source',
        'Preview source chunks for distillation by the connected agent.',
        schemas.prepare_source,
        actions.prepare_source,
      ),
    ],
    [
      'submit_notes',
      defineTool(
        'submit_notes',
        'Validate and save the connected agent’s notes for one source chunk.',
        schemas.submit_notes,
        actions.submit_notes,
      ),
    ],
  ]);
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: Array.from(tools.values(), ({ tool }) => tool),
  }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
    const entry = tools.get(params.name);
    return entry
      ? entry.call(params.arguments ?? {})
      : toolError('unknown_id', 'Unknown tool.');
  });
  return server;
}

class SafeStdioTransport extends StdioServerTransport {
  override send(message: JSONRPCMessage) {
    if (!('error' in message)) return super.send(message);
    const { code } = message.error;
    const safeMessage =
      code === ErrorCode.InvalidParams
        ? 'Invalid MCP parameters.'
        : code === ErrorCode.MethodNotFound
          ? 'Unknown MCP method.'
          : 'MCP request failed.';
    return super.send({
      jsonrpc: '2.0',
      id: message.id,
      error: { code, message: safeMessage },
    });
  }
}

export class StartupError extends Error {}

function readStartupConfig(env: NodeJS.ProcessEnv) {
  const importRoot = env.ENGRAM_IMPORT_ROOT?.trim();
  if (!importRoot)
    throw new StartupError('Set ENGRAM_IMPORT_ROOT to the import directory.');
  try {
    validateModelCachePath(env.MODEL_CACHE_DIR);
  } catch {
    throw new StartupError(
      process.platform === 'win32'
        ? 'Set MODEL_CACHE_DIR to a directory with an absolute local drive path.'
        : 'Set MODEL_CACHE_DIR to an absolute directory.',
    );
  }
  try {
    const url = new URL(env.DATABASE_URL ?? '');
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.username !== 'engram_app'
    )
      throw new Error();
  } catch {
    throw new StartupError(
      'Set DATABASE_URL to the pooled engram_app Postgres URL.',
    );
  }
  return { importRoot };
}

export async function runStdioServer({
  embed = createLocalEmbedder(),
  createProvider = () =>
    createImportProvider(process.env, {
      onAttempt: ({ status }) => {
        process.stderr.write(`Engram provider attempt: ${status}.\n`);
      },
    }),
}: { embed?: Embedder; createProvider?: () => ImportProvider } = {}) {
  const { importRoot } = readStartupConfig(process.env);
  // Dependencies' console calls never share the protocol stream or print raw diagnostics.
  const diagnostics = new Writable({
    write(_chunk, _encoding, done) {
      process.stderr.write('Engram dependency emitted a diagnostic.\n');
      done();
    },
  });
  globalThis.console = new Console({
    stdout: diagnostics,
    stderr: diagnostics,
  });
  const pool = createIngestPool();
  pool.on('error', () => {
    process.stderr.write('Engram database connection failed.\n');
  });
  const server = createEngramServer({
    search_memory: async ({
      query = '',
      needs,
      main_brain,
      brain_id,
      k = defaultNotes,
      full,
    }) => {
      if (needs)
        return searchReply(await searchNeeds({ needs, k }, { pool, embed }));
      const result = await searchMemory(
        { query, main_brain, brain_id, k },
        { pool, embed },
      );
      return full ? result : searchReply(result);
    },
    read_source_passage: ({ note_id, source_id, chunk_id, max_tokens }) =>
      readSourcePassage(
        {
          noteId: note_id,
          sourceId: source_id,
          chunkId: chunk_id,
          maxTokens: max_tokens,
          importRoot,
        },
        { pool },
      ),
    list_brains: async ({ automatic, ...page }) => {
      // Only the list of automatic brains has pages.
      const map =
        automatic || page.cursor ? null : await loadMainBrainMap({ pool });
      return map ? mapReply(map) : listBrains(page, { pool });
    },
    get_brain: async ({ main_brain, group, brain_id, ...page }) => {
      if (!main_brain)
        return getBrain({ brain_id: brain_id!, ...page }, { pool });
      const opened = await openMainBrain(
        { main_brain, group, ...page },
        { pool },
      );
      return 'notes' in opened ? groupReply(opened) : mainBrainReply(opened);
    },
    add_memory: ({ text, source_label, main_brain, request_id, locator }) =>
      addMemory(
        {
          text,
          sourceLabel: source_label,
          mainBrain: main_brain,
          requestId: request_id,
          locator,
        },
        { pool, embed },
      ),
    ingest_source: ({ source_key, relative_path }) =>
      importMemorySource(
        { sourceKey: source_key, relativePath: relative_path, importRoot },
        { pool, embed, createProvider },
      ),
    prepare_source: ({ source_key, relative_path }) =>
      prepareAgentSource(
        { sourceKey: source_key, relativePath: relative_path, importRoot },
        { pool },
      ),
    submit_notes: ({ source_id, chunk_id, relative_path, notes }) =>
      submitAgentNotes(
        {
          sourceId: source_id,
          chunkId: chunk_id,
          relativePath: relative_path,
          importRoot,
          notes: notes.map(({ main_brain, ...note }) => ({
            ...note,
            mainBrain: main_brain,
          })),
        },
        { pool, embed },
      ),
  });
  server.onerror = () => {
    process.stderr.write('Engram MCP protocol error.\n');
  };
  let closing: Promise<void> | undefined;
  const shutdown = () => {
    closing ??= Promise.resolve()
      .then(() => server.close())
      .finally(() => pool.end());
    return closing;
  };
  const stop = () => {
    void shutdown().catch(() => {
      process.stderr.write('Engram MCP shutdown failed.\n');
      process.exitCode = 1;
    });
  };
  server.onclose = stop;
  process.stdin.once('end', stop);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await server.connect(new SafeStdioTransport());
  } catch (error) {
    await shutdown();
    throw error;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.once('uncaughtException', () => {
    try {
      writeSync(2, 'Engram MCP runtime failed.\n');
    } finally {
      process.exit(1);
    }
  });
  runStdioServer().catch((error: unknown) => {
    process.stderr.write(
      `${error instanceof StartupError ? error.message : 'Engram MCP startup failed.'}\n`,
    );
    process.exitCode = 1;
  });
}
