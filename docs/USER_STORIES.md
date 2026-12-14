# User stories

These stories describe the proposed behavior. The [problem statement](PROBLEM.md) gives the first user's workflow, and the [glossary](GLOSSARY.md) defines terms used here.

## 1. Ingest a transcript once

As a second-brain user, I want to ingest a transcript once, so that my agents can reuse what it contains.

- Given a podcast transcript containing two distinct useful ideas, ingest produces separate, self-contained notes that capture both ideas.
- Each note identifies the transcript and the passage it came from, using a timestamp when the transcript supplies one.
- When I ingest a different transcript, the earlier transcript's notes remain available and its text is never sent through distillation again as part of that ingest.

## 2. Retrieve notes for a task

As an agent operator, I want to retrieve notes with a task request, so that my agent gets useful material within its context window.

- Given a brain with cold-email subject-line and follow-up notes, a request for subject-line guidance returns the subject-line note before the follow-up note if both are returned.
- Given a saved note based on advice limited to first-time outreach, the result preserves that qualification and includes the source reference even when the file is unavailable to the agent.
- Given an empty brain, retrieval returns an empty result with a clear explanation.
- Once P4 supplies the golden evaluation set, every build reports cited phrase recall@5 against it.

## 3. Route a task to a brain

As a person drafting outreach, I want my cold-email task routed to the Marketing / Cold Email brain, so that my agent uses my outreach knowledge for that task.

- Given a library with **Marketing / Cold Email** and **AI Engineering** brains, a request to draft a cold email to a potential client routes to **Marketing / Cold Email**.
- The result names the brain it searched and contains only notes from that brain, even if the other brain has notes that mention the client.
- When I explicitly select a brain, retrieval searches only that brain. If the selected brain has no matches, the result stays empty.

## 4. Check the token proof meter

As an agent operator, I want each retrieval to show tokens returned and two baselines, so that I can compare how much context the agent received with reading the whole library or just the sources behind the searched brain.

- Each retrieval reports tokens in the returned memory content, including source references, and two original-text token counts. The whole-library baseline counts every source available for retrieval. The searched-brain baseline counts every source behind the searchable notes in the brain, including sources whose notes did not match this task.
- Each baseline counts a source once even if several notes cite it. Both baselines and the returned count use the same tokenizer.
- With a whole-library baseline of 20,000 tokens, a searched-brain baseline of 4,000, and 400 tokens returned, the meter shows all three counts and savings of 19,600 tokens (98%) and 3,600 tokens (90%), respectively.
- For either baseline, a zero count shows the percentage as unavailable and a returned count above a nonzero baseline shows the increase.

## 5. Merge duplicate notes during the dream cycle

As a second-brain user, I want the nightly dream cycle to merge duplicate notes, so that repeated advice uses less space while I can still trace each source.

- Given two notes that express the same advice from different transcripts, after the dream cycle an ordinary retrieval returns one merged note with references to both sources.
- The dream-cycle record identifies which notes were merged and links to the resulting note.
- The original notes remain inspectable in the merge history. A second run on the same inputs leaves the merged note and its source references intact and creates no second merged copy.

## 6. Review contradictions and control deletion

As a second-brain user, I want the dream cycle to flag disagreements and leave deletion to me, so that I can decide what to trust and what to keep.

- Given two notes that recommend incompatible actions in the same situation, the dream cycle creates a contradiction flag with both claims and their source references.
- After the run, both notes remain inspectable, and retrieval identifies the disagreement whenever it returns either flagged claim.
- Comparing the stored notes before and after a dream run shows no deleted note records. Any deletion offered by Engram requires an explicit human action and has a visible record.

## 7. Explore the 3D brain map

As a second-brain user, I want to explore my notes on a 3D brain map, so that I can see which topics I have collected and look up the evidence behind them.

- Given a library with at least two brains, the map shows their names and lets me rotate and zoom the view.
- Selecting a brain shows its notes, and selecting a note opens its text and source references.
- After a dream cycle that changes a note's brain assignment, reloading the map shows the note under its updated brain.

## 8. Connect agents over MCP

As an orchestrator builder, I want to connect multiple agents to the same Engram library over MCP, so that I can stop carrying summaries between them by hand.

- An MCP client using standard input and output (stdio) connects and discovers the retrieval tool.
- Two separately configured MCP clients pointing at the same library retrieve the same source-linked note after one ingest, without copying the note into either client's conversation first.
- The MCP retrieval response includes the searched brain and the token counts shown by the proof meter.

## 9. Understand hosted data sharing

As a user importing meeting transcripts, I want to see where my data goes before ingesting a file, so that I can decide which transcripts to share.

- Before ingest, the hosted configuration tells me that Groq receives source text chunks for distillation and that Neon stores notes, note embeddings, source references and token counts, brain assignments, and dream-cycle records.
- For a test transcript, inspecting outgoing requests and stored data confirms that source chunks go to Groq, note and task embeddings are made locally, and a retrieval sends the task embedding to Neon to search the stored notes.
- The disclosure identifies that MCP returns retrieved notes to the requesting agent and that the agent or its model provider may process them outside Engram.

## 10. Use the same Engram locally

**Scope:** configuration, tested later.

As a user handling sensitive transcripts, I want to configure Engram for local-only use, so that Engram can process the material on my machine.

- Using the same Engram application with local Postgres and pgvector, local Ollama with cloud features disabled, and the local embedding model, ingest and MCP retrieval succeed with internet access blocked after setup.
- With those settings, checking network activity during ingest, retrieval, and a dream run shows no outgoing connections from Engram or its local services beyond the machine.
- When local Ollama is unavailable, ingest reports the failure without sending text to a hosted provider.

## 11. Correct or retire a source

As a second-brain user, I want to correct or retire a source, so that my agents stop relying on outdated material and I can still see what changed.

- After I retire a source, repeating a task that previously retrieved its notes returns none of those notes, including after the next dream cycle.
- The retirement record shows which source was retired and when. The stored source record and its notes remain available in history.
- If I ingest corrected material and retire the earlier source, a task that matches the corrected material returns its new notes with references to the corrected source.
- Comparing the stored sources and notes before and after retirement shows that no records were deleted.

## 12. See why a note was returned

As a user reviewing retrieved notes, I want to see each note's similarity score and why its brain was chosen, so that I can judge whether the result fits my task.

- Each returned note shows the similarity score computed for that note and task, the name of the searched brain, and the reason it was chosen. The same information is available in the MCP retrieval response.
- For a cold-email task routed automatically, the explanation identifies the outreach intent that led to **Marketing / Cold Email**. If I selected the brain explicitly, the explanation identifies my selection.
- Given two returned notes with different similarity scores, each shows its own score rather than a shared score for the brain.
