# Instructions for the blind steps

Every prompt also says: ignore project instructions about sessions and memory, use only Read and Write, use no MCP tools, web or shell, and read only the named packet.

- **Pick files (D):** For each question, pick up to 3 files that most likely hold the answer, best first. You see names only. Use an empty list if no file could hold it.
- **Pick sections (D, E):** For each question, look only at the trees of its own files. Pick up to 2 sections whose full text most likely holds the answer, best first. Opening a section also gives its subsections, but the text stops after 1,500 tokens, so prefer the smallest section that should hold the answer. Use an empty list if none could.
- **Grade:** Give each text one of the four grades in the README. Judge only what the text says, not what is likely. Different words are fine. Every number, name and condition in the key fact must be there.
- **Answer:** Answer each question in one or two sentences using only its own text. If the text does not hold the answer, write exactly "Not in the files". Do not guess.
- **Grade answers:** Mark each answer right, wrong or missed, as the README says.
