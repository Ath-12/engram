# ADR 0001 · Stack and runtime boundaries

- Status: Accepted
- Date: 2026-12-05

## Decision

Use a pnpm workspace with strict TypeScript on Node 22. Keep ingestion, embeddings, retrieval, token accounting, and the LLM provider switch in the core package. Use Next.js for the dashboard and MCP over stdio for agents, with HTTP transport deferred. Run the dream worker on Python 3.13 inside `workers/dream/.venv`. It reads stored vectors and invokes TypeScript for LLM requests. Use Postgres with pgvector and SQL migrations. Neon hosts the default database, and the same schema and core queries support self-hosted Postgres with pgvector. [Architecture](../ARCHITECTURE.md) · [Project rules](../../AGENTS.md)

### Model runtimes

Use a pinned quantized ONNX `all-MiniLM-L6-v2` revision with Transformers.js in Node. Normalize mean-pooled, 384-dimensional note and query vectors using the same model configuration. Load the model from `MODEL_CACHE_DIR` on `E:`. Validate its 256-word-piece input budget with its own tokenizer. Source chunks use the separate `o200k_base` tokenizer. [Model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) · [ONNX model for Transformers.js](https://huggingface.co/Xenova/all-MiniLM-L6-v2)

Core exposes one schema-validated `generate` operation for distillation, claim checks, and brain labeling. Use a shared OpenAI-compatible chat completions adapter. Resolve `LLM_PROVIDERS` as an ordered list of environment-defined providers, each with a base URL, model, and optional API key. Use Groq's free tier first and local Ollama next in the default profile. Honor `Retry-After`, bound retries, and record the provider and model used on each completed chunk. Exhausted transient failures leave the chunk resumable. Validate output against the same schema for each provider. [Groq compatibility](https://console.groq.com/docs/openai) · [Ollama compatibility](https://ollama.com/blog/openai-compatibility)

### Deployment profiles

| Profile | Compute and data |
| --- | --- |
| Private default | Run MCP, the loopback Next.js server, TypeScript inference, and the nightly worker locally. Send distillation chunks and selected dream-check excerpts to Groq. Neon stores notes, source metadata, vectors, dream records, and retrieval logs. Use pooled, least-privilege runtime access and give the migration owner a separate direct connection. |
| Private local-only | Use local Postgres with pgvector, cached embeddings, and loopback Ollama with cloud features disabled. Configure `LLM_PROVIDERS` with Ollama alone, so an Ollama outage returns a local error. Verify sustained offline operation in Stretch. |
| Public judge demo | Run Next.js on Vercel with demo-only credentials for a separate Neon project. Seed the project solely from synthetic fixtures and publish preset task vectors and map coordinates produced ahead of time. Expose live search and proof for preset tasks and read-only inspection. |

## Consequences

The private machine needs to stay available for local compute and scheduled maintenance. Vercel serves an isolated demo without packaging the ONNX runtime or using credentials from the private instance. Upgrading the embedding model requires a coordinated re-embedding and centroid rebuild. The private dashboard discloses the destinations for user data before ingest. Model artifacts and tool caches belong on `E:`. [Data model](0002-data-model.md) · [Deployment risks](../ARCHITECTURE.md#deployment-and-risks)
