# Glossary

Terms used in the [problem statement](PROBLEM.md) and [user stories](USER_STORIES.md).

| Term | Meaning |
| --- | --- |
| 3D brain map | An interactive view that shows brains and their notes in three dimensions so you can explore the library. |
| Acceptance criterion | An observable condition that must be met for a user story to count as working. |
| AI model | Software trained on examples to do tasks such as reading, summarizing, or generating text. |
| Agent (AI agent) | Software that uses an AI model and can call tools to work on a task. |
| Agent operator | A person who sets up or runs agents for their work. |
| Agent orchestrator | Software that coordinates multiple agents and passes tasks or results between them. |
| Brain | A named group of related Engram memory notes, such as Marketing / Cold Email. |
| Brain assignment | The link that records which brain a note belongs to. |
| Build | A version of Engram produced from the project's code for testing or use. |
| Chunk | A smaller piece of text split from a longer source. |
| Claude Managed Agents | Anthropic's hosted service for running agents. |
| Claude Projects | A space in Claude where a user can keep related chats, files, and instructions together. |
| Cloud features | Capabilities that can use remote services, such as Ollama's hosted models or web search. |
| Cognee | A tool that processes sources into searchable memory for agents. |
| Compile knowledge | Turn source material into organized information that can be reused for later tasks. |
| Configuration | The settings that determine how an application runs and which services it uses. |
| Context | The information available to an AI model while it works on a task. |
| Context rot | The loss of reliability that can occur as a model receives more context and has trouble using the relevant parts. |
| Context window | The maximum amount of text, measured in tokens, that a model can work with at one time. |
| Contradiction flag | A visible record linking claims that appear to disagree in the same situation. |
| Database | Software that stores information and lets an application look it up or update it. |
| Data policy | A service provider's explanation of how it handles data it receives. |
| Distillation | Turning source material into short notes that keep the useful points and their qualifications. |
| Dream cycle | Engram's nightly maintenance run that merges duplicate notes, flags contradictions, and regroups related notes. |
| Dream-cycle record | A saved account of changes or flags produced by a dream cycle. |
| Dreaming (Claude Managed Agents) | An Anthropic feature that reviews an agent's past sessions and saved memory to reorganize that memory. |
| Duplicate note | A note that expresses the same useful claim or advice as another note. |
| Embedding | A list of numbers representing text that lets software compare pieces of text by meaning. |
| Embedding model | Software that turns text into an embedding, either on your machine or on a remote service. |
| Full-dump baseline | The token count for sending all the original source text in a defined scope, such as the whole searchable library or the sources behind one brain. |
| Golden evaluation set | A fixed collection of sample tasks with the relevant notes identified in advance so new builds can be checked consistently. |
| Graphiti | A framework from Zep for building searchable graphs that track how information changes over time. |
| Groq | A hosted service that runs the model Engram uses by default to turn source chunks into notes. |
| Hosted | Running on a service provider's machines and reached over a network. |
| Ingest | Bring a source into Engram and turn it into reusable notes. |
| Knowledge graph | A way to store information as connected people, things, or ideas and the relationships between them. |
| Letta | An agent platform that can give several agents access to the same working knowledge. |
| Library | The collection of sources represented by a user's Engram notes, along with the notes and their organization. |
| LLM wiki | Andrej Karpathy's pattern in which a large language model maintains a collection of linked pages from source material as it arrives. |
| Local-only | A configuration in which Engram uses storage and models on the same machine to process the user's data. |
| Mem0 | A memory service and library that lets agents save and search information across sessions. |
| Memory note | A short piece of reusable knowledge that makes sense on its own and can be traced to a source. |
| Merge | Combine duplicate notes into one result while keeping the originals and their source references inspectable. |
| Merge history | The record of which notes were combined and which note resulted. |
| Model Context Protocol (MCP) | A shared standard that lets compatible AI applications connect to tools and data. |
| MCP client | An application or part of an application that connects to an MCP server and calls its tools. |
| MCP server | A program that makes tools or data available to MCP clients. |
| Model provider | A service or program that runs an AI model and returns its results to an application. |
| MVP (minimum viable product) | The first usable version that covers the main workflow. |
| Neon | A hosted service that runs a Postgres database for Engram's default configuration. |
| Network activity | The connections and data transfers between programs or machines that can be observed during a run. |
| Ollama | Software that can run language models on the user's machine. |
| pgvector | An add-on for Postgres that stores embeddings and helps search them by similarity. |
| Postgres (PostgreSQL) | A database system that Engram uses to store and search its library. |
| Provenance | The trace from a note back to the sources and passages that support it. |
| Cited phrase recall@5 | The share of expected claims with a matching phrase and an accepted citation in the first five results, averaged across answerable queries. |
| Retirement | A recorded action that removes a source's notes from retrieval while preserving the source record and notes in history. |
| Retrieval | Finding and returning saved notes relevant to a request. |
| Retrieval tool | An action a connected agent can call to request Engram notes. |
| Route (routing) | Choose which brain to search for a task. |
| Searched-brain baseline | The sum of original-text token counts for distinct sources behind the searchable notes in the brain used for a request. |
| Second brain | A personal collection of saved knowledge that someone can consult instead of remembering everything. |
| Session | One period of working with an AI application, during which the application may apply limits to usage or context. |
| Similarity score | A number that estimates how closely a note's meaning matches the task request. |
| Source | An original transcript, document, or other item used to make memory notes. |
| Source reference | The details that identify a note's original source and, where available, the passage or timestamp that supports it. |
| Standard input and output (stdio) | A way for programs on the same machine to exchange requests and responses through their normal input and output channels. |
| Task embedding | The numbers produced from a task request so Engram can compare its meaning with stored notes. |
| Timestamp | A time marker that identifies where a passage appears in a recording or transcript. |
| Token | A small unit of text, such as a word or part of a word, used to measure how much text a model reads or writes. |
| Tokenizer | A tool that splits text into tokens using a fixed set of rules. |
| Token proof meter | A display showing tokens returned and the savings or increase compared with both the whole-library and searched-brain baselines. |
| Transcript | A written record of what was said in a recording or meeting. |
| User story | A short statement of who needs a feature, what they want to do, and why. |
| Whole-library baseline | The sum of original-text token counts for every source available for retrieval in the user's library. |
| Zep | A service that organizes information in graphs and supplies relevant context to agents. |
