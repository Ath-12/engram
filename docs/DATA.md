# Sample data inventory

The frozen P4 eval snapshot contains **303,623 tokens** across 16 files with `o200k_base`. This is the whole-library baseline for the snapshot, based on the sum of each original file counted separately. The P2 inventory measured 297,521 tokens. Growth in `file-03` and `file-05` added 6,102 tokens.

| ID | Type | Bytes | Characters | Approx. tokens | Topic guesses | SHA-256 |
| --- | --- | ---: | ---: | ---: | --- | --- |
| file-01 | Markdown | 28,623 | 28,621 | 7,053 | AI coding, AI tools and adoption, AI models and prompting | `872f27049b36728c7dc4fa1cd651453541242b0b3a871728a43fb571c0987118` |
| file-02 | Plain text | 318,240 | 132,110 | 55,567 | Business and product, Learning and research, AI models and prompting | `fe307ebac28a0610c38250b0ced5e98cb0f412085749d00e0f0cc2ce08d70933` |
| file-03 | Markdown | 75,672 | 75,178 | 19,060 | Safety and evaluation, Infrastructure and deployment, Agent workflows | `869cf31f3dd3a5ab6b024141f85644e10e512aadf6160d68c3b8e2bd0c4e45cf` |
| file-04 | Markdown | 27,695 | 27,693 | 6,956 | AI tools and adoption, AI coding, Marketing and outreach | `d5e0bc5d3a2d5501dd80bac71cd81bb20cb6a3d783b9bbce3cdc7b95cb99bcff` |
| file-05 | Markdown | 11,408 | 11,387 | 2,957 | AI tools and adoption, Safety and evaluation | `b139cc544d14b7d7eecd5c5b0af93f1f43f170b41df4fbc1c00df32fc346bfef` |
| file-06 | Plain text | 91,913 | 88,959 | 23,172 | Business and product, Learning and research, AI models and prompting | `ffc3f2453d8f33c59c5e6e9fba09e46d59e6ca19bbd7a7f5888b8007d8c9f3ed` |
| file-07 | Plain text | 282,020 | 117,138 | 49,050 | Business and product | `f2fc1f7eeb79a47d256cd8ba38ef1ccfa736a5e6e0946ba4d89e1f7ccd5ad090` |
| file-08 | Plain text | 132,997 | 130,999 | 34,579 | Business and product, AI tools and adoption, Agent workflows | `4b72b7dcaec2bef7995c17a0b4577c7f8c0ab4a363d4467b49d365fcd2c68575` |
| file-09 | Plain text | 146,886 | 142,076 | 39,111 | AI coding, AI tools and adoption, Learning and research | `145c9898e9abf3857c45b9b3cd17561baa68fe860b7d1daea5c7fd9f35844235` |
| file-10 | Plain text | 102,414 | 102,412 | 26,416 | AI models and prompting, Knowledge and retrieval | `1f081ed1d519c728426053444b85a75b10cb36b4fb5f25ad41f8db0d3513858e` |
| file-11 | Markdown | 16,369 | 16,367 | 4,082 | AI models and prompting, AI tools and adoption, Learning and research | `2c5593c777691fe75b66e8fe7521eab5b7522d9d13b0ee594376bc6be5421095` |
| file-12 | Markdown | 24,572 | 24,570 | 6,175 | AI tools and adoption, AI coding, Business and product | `23e0a6697db8277dee8186dc5fb7b4b4c830734fc9f6fe7c2142f1128940ca52` |
| file-13 | Markdown | 30,439 | 30,437 | 7,837 | AI tools and adoption, AI models and prompting, Knowledge and retrieval | `b4aae306e6206c444c55200dbf737abf44947f285f84e7f6b8acd7bf04feb95e` |
| file-14 | Markdown | 37,687 | 37,685 | 9,551 | AI tools and adoption, Learning and research | `cadea1a17b28d0fca978c8237a5f0bfbc4b58f1b40dba7b320d319a0f325b842` |
| file-15 | Markdown | 26,698 | 26,696 | 6,609 | AI tools and adoption, AI coding, AI models and prompting | `fc15805e40258fa1cb6df77808b96ab1a6afde994f96567f338677b07b205caa` |
| file-16 | Markdown | 21,123 | 21,121 | 5,448 | AI tools and adoption, AI coding, AI models and prompting | `39f31d70a693c28f82a434c2df124c113219f8138ba7de15e3af02b7d5fa56d4` |
| **Total** | **16 files** | **1,374,756** | **1,013,449** | **303,623** | | |

## How the inventory was counted

The inventory reads UTF-8 Markdown and plain text recursively. Bytes are on-disk sizes. Characters count Unicode code points after UTF-8 decoding, which excludes a leading byte-order mark. Token counts use the complete decoded text, including Markdown formatting and line endings. They are exact for the selected encoding and approximate for models that use a different tokenizer. Topic labels come from a fixed keyword list matched against headings and the first 500 whitespace-delimited words, with extra weight given to headings. They are rough guesses and quote no source text. IDs are assigned in sorted relative-path order for this snapshot.

## What this means for Engram

- **Dumping the P4 snapshot costs 303,623 source tokens per question.** The question, instructions, conversation history, and formatting add to that input. The proof meter also shows a separate baseline for the original sources behind the searched brain.
- **Start with roughly 600 tokens per chunk and an 800-token cap.** The P4 files range from 2,957 to 55,567 tokens, with a median of 8,694. All ten Markdown files have headings, so split on headings first and break long sections on paragraph boundaries. For plain text, prefer paragraph or transcript-turn boundaries when available. Carry up to about 80 tokens over a forced split when an idea continues. Check these initial settings against the P4 golden set.

## Reproduce locally

From the repository root in PowerShell, install the pinned tokenizer locally with the npm cache in this checkout on E:.

```powershell
npm install --prefix scripts/inventory --no-save --no-package-lock --ignore-scripts --no-audit --no-fund --cache .cache/inventory-npm js-tiktoken@1.0.21
node --experimental-strip-types scripts/inventory/inventory.mts '<local sample directory>' --public
```

Use the local ID mapping to compare each file with its published SHA-256. Hash the original bytes, including any byte-order mark and line endings. In PowerShell, run `(Get-FileHash -Algorithm SHA256 -LiteralPath '<mapped local file>').Hash` and compare the digest case-insensitively. Keep the private corpus and mapping local. A changed digest means the file no longer matches this eval snapshot, even if its length or token count still matches.
