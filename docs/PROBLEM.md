# The problem Engram solves

Engram’s first user builds an AI agent orchestrator and keeps a second brain in Claude Projects. The library grows with YouTube podcast transcripts, seminar transcripts, meeting transcripts, and documents about AI and technology. Each time new files go in, the user asks the AI to read the collection again and turn it into bullet points. That repeats work, burns tokens, and uses up session limits. Agents also lack a common place to look up what was learned, so the user copies context between them by hand.

The immediate need is narrow. When drafting a cold email to a potential client, the user wants the outreach guidance from **Marketing / Cold Email** without feeding the writing agent unrelated material about AI and technology. People who keep growing research libraries and builders who coordinate several agents can run into the same problem. Engram starts with this one user's workflow.

## Why more room still leaves work to do

A larger context window lets an AI model read more in a session. Rereading still uses tokens, and extra material still competes with the details that matter to the task. As context grows, the model can have more difficulty finding and using the right information. That loss of reliability is called context rot. More room also leaves the user responsible for selecting material for each task and carrying it between agents. [Anthropic on context windows and context rot](https://platform.claude.com/docs/en/build-with-claude/context-windows)

## The Engram workflow

- **Ingest once.** When a source arrives, Engram distills its useful points into short, self-contained memory notes. Each note has provenance so the user can check where it came from. Later requests reuse the notes, and adding another source leaves earlier sources alone.
- **Route by task.** Engram organizes related notes into named brains. A cold-email request routes to **Marketing / Cold Email** and retrieves relevant notes from that brain. Each result shows its similarity score and explains why that brain was searched.
- **Share one memory over MCP.** Each connected agent can retrieve from the same Engram library through the Model Context Protocol (MCP). A research agent and a writing agent can use notes from the same ingest without someone copying a summary across. [MCP overview](https://modelcontextprotocol.io/docs/getting-started/intro)
- **Measure the context saved.** Each retrieval compares tokens returned with two baselines using the original source text. One covers the whole searchable library. The other covers the distinct sources behind the searchable notes in the brain that was searched. The token proof meter shows both comparisons. Answer quality and the total cost of running Engram need separate measurements.
- **Maintain the library overnight.** The dream cycle merges duplicate notes while preserving provenance, flags conflicting claims for human review, and regroups related notes as the library grows. The user can retire a source to keep its notes out of retrieval while preserving the history. Deleting a memory note requires a human decision.
- **Inspect the library.** The 3D brain map lets the user explore named groups of related notes, open a note, and inspect its source references.

## Where the data goes

**Hosted by default.** Engram sends the source text in chunks, with instructions for making notes, to Groq for distillation. Provider distillation and connected-agent previews also receive the display filename without its extension as a title and the current heading when available. Set `ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS=1` before starting the importer or MCP server to replace that metadata with a neutral title and omit the extra heading. The original chunks can still contain names, headings and identifying information. Taken together, the chunks can contain the full transcript. A local embedding model turns notes and task requests into embeddings on the machine running Engram. Neon hosts the Postgres database and stores the notes, note embeddings, source references and token counts, brain assignments, and dream-cycle records. Retrieval sends the task embedding to Neon to search the stored notes. The user keeps the original source file in their own storage. Groq's data policy applies to the text sent to Groq. [Groq data policy](https://console.groq.com/docs/your-data) · [Neon documentation](https://neon.com/docs)

Engram stores no query text. The configured Postgres database keeps retrieval history with the selected brain, a query-free routing explanation, token counts, and each returned note's ID, rank and scores. Engram uses the task embedding for search without saving it in retrieval history.

During a dream cycle, claim checks send the two notes' text and their source labels to the configured LLM provider, which is Groq in the default hosted setup. Source labels include imported file names and labels supplied for manual notes. Set `ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS=1` before running `pnpm dream` to send labels such as `Source 1` instead. Claim text still goes to the provider and can itself contain identifying details.

For agent-authored file imports, `prepare_source` returns raw chunk text to the connected MCP agent. The agent or its model provider may process and retain it off-machine. Across batches the text can include the whole file. Engram validates the submitted citations and embeds accepted notes locally. [Agent-authored file imports](../packages/mcp/README.md#agent-authored-file-imports)

Brain naming sends up to five note excerpts of up to 400 characters each per prompt to the same configured provider. Both modes redact known source labels, filenames, source UUIDs, and import-relative paths before sending excerpts. The worker checks provider responses and cached names for the same identifiers. Excerpts can still contain other identifying text. Brain names are visible to connected clients. Note citations in search and brain inspection retain the original source labels.

**Local-only configuration, tested later.** The same Engram application can be configured to use local Postgres with pgvector, Ollama with cloud features disabled for distillation, and the same local embedding model. This is a configuration to verify after the minimum viable product (MVP). In either configuration, notes returned through MCP reach the requesting agent. A hosted agent or its model provider may send or store that text outside the machine, so keeping a whole workflow local also requires a local agent and model. [Ollama local configuration](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)

## Where existing tools overlap

- **Mem0** adds and searches memories for agents, including facts and preferences taken from conversations as well as text supplied directly. [Mem0 repository and usage examples](https://github.com/mem0ai/mem0#basic-usage)
- **Zep and Graphiti** handle conversations and other data through a knowledge graph that tracks how facts change over time and links them to their sources. Zep also offers graph visualization. [Graphiti and Zep overview](https://github.com/getzep/graphiti#graphiti-and-zep)
- **Letta** gives multiple agents access to shared files and working knowledge. [Letta shared memory documentation](https://github.com/letta-ai/letta-docs-md/blob/main/concepts/shared-memory/index.md)
- **Cognee** ingests documents, builds a searchable knowledge graph, and can serve memory to agents over MCP. This is a close overlap with Engram's document-to-agent workflow. [Cognee quickstart](https://docs.cognee.ai/getting-started/quickstart) · [Cognee MCP workflow](https://www.cognee.ai/migrating-from-letta)
- **Small MCP memory servers** already let compatible agents store and look up shared information. The MCP reference memory server uses a local knowledge graph. [MCP reference memory server](https://github.com/modelcontextprotocol/servers/tree/main/src/memory)

Karpathy's **LLM wiki** pattern is a direct precedent for compiling knowledge when sources arrive and improving it over time. Engram applies that idea to source-linked notes that agents can retrieve by task. Anthropic documents a precedent for background memory maintenance in **Claude Managed Agents**, where dreaming reviews past sessions and saved memory together. [Karpathy's LLM wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) · [Anthropic's Managed Agents dreaming documentation](https://platform.claude.com/docs/en/managed-agents/dreams)

Engram's proposed distinction is the combination for this user's workflow. The user adds a transcript once, asks a second agent to use only the cold-email brain, checks where the notes came from, and sees how many tokens that retrieval used compared with sending the full library or the brain's sources. The dream cycle and map make the same library easier to maintain and inspect over time.

See [user stories](USER_STORIES.md) for how to verify the workflow and the [glossary](GLOSSARY.md) for terms used here.
