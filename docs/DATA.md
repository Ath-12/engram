# Sample data inventory

The 16 sample files contain **297,521 tokens** with `o200k_base`. This is Engram’s starting whole-library baseline for the token proof meter, based on the sum of the original text in each file counted separately.

| ID | Type | Bytes | Characters | Approx. tokens | Topic guesses |
| --- | --- | ---: | ---: | ---: | --- |
| file-01 | Markdown | 28,623 | 28,621 | 7,053 | AI coding, AI tools and adoption, AI models and prompting |
| file-02 | Plain text | 318,240 | 132,110 | 55,567 | Business and product, Learning and research, AI models and prompting |
| file-03 | Markdown | 57,196 | 56,733 | 14,418 | Safety and evaluation, Infrastructure and deployment, Agent workflows |
| file-04 | Markdown | 27,695 | 27,693 | 6,956 | AI tools and adoption, AI coding, Marketing and outreach |
| file-05 | Markdown | 5,650 | 5,636 | 1,497 | AI tools and adoption, Safety and evaluation |
| file-06 | Plain text | 91,913 | 88,959 | 23,172 | Business and product, Learning and research, AI models and prompting |
| file-07 | Plain text | 282,020 | 117,138 | 49,050 | Business and product |
| file-08 | Plain text | 132,997 | 130,999 | 34,579 | Business and product, AI tools and adoption, Agent workflows |
| file-09 | Plain text | 146,886 | 142,076 | 39,111 | AI coding, AI tools and adoption, Learning and research |
| file-10 | Plain text | 102,414 | 102,412 | 26,416 | AI models and prompting, Knowledge and retrieval |
| file-11 | Markdown | 16,369 | 16,367 | 4,082 | AI models and prompting, AI tools and adoption, Learning and research |
| file-12 | Markdown | 24,572 | 24,570 | 6,175 | AI tools and adoption, AI coding, Business and product |
| file-13 | Markdown | 30,439 | 30,437 | 7,837 | AI tools and adoption, AI models and prompting, Knowledge and retrieval |
| file-14 | Markdown | 37,687 | 37,685 | 9,551 | AI tools and adoption, Learning and research |
| file-15 | Markdown | 26,698 | 26,696 | 6,609 | AI tools and adoption, AI coding, AI models and prompting |
| file-16 | Markdown | 21,123 | 21,121 | 5,448 | AI tools and adoption, AI coding, AI models and prompting |
| **Total** | **16 files** | **1,350,522** | **989,253** | **297,521** | |

## How the inventory was counted

The inventory reads UTF-8 Markdown and plain text recursively. Bytes are on-disk sizes. Characters count Unicode code points after UTF-8 decoding, which excludes a leading byte-order mark. Token counts use the complete decoded text, including Markdown formatting and line endings. They are exact for the selected encoding and approximate for models that use a different tokenizer. Topic labels come from a fixed keyword list matched against headings and the first 500 whitespace-delimited words, with extra weight given to headings. They are rough guesses and quote no source text. IDs are assigned in sorted relative-path order for this snapshot.

## What this means for Engram

- **Dumping everything costs about 297,521 source tokens per question.** The question, instructions, conversation history, and formatting add to that input. Different models may count it differently. The proof meter can use this measured whole-library baseline and separately compare against the original sources behind the searched brain.
- **Start with roughly 600 tokens per chunk and an 800-token cap.** Files range from 1,497 to 55,567 tokens, with a median of 8,694. All ten Markdown files have headings, so split on headings first and break long sections on paragraph boundaries. For plain text, prefer paragraph or transcript-turn boundaries when available. Carry up to about 80 tokens over a forced split when an idea continues across it. This is an initial setting to evaluate with P4’s golden set.

## Reproduce locally

From the repository root in PowerShell, install the pinned tokenizer locally with the npm cache in this checkout on E:.

```powershell
npm install --prefix scripts/inventory --no-save --no-package-lock --ignore-scripts --no-audit --no-fund --cache .cache/inventory-npm js-tiktoken@1.0.21
node --experimental-strip-types scripts/inventory/inventory.mts '<local sample directory>' --public
```

The default console output includes the file-name mapping. Use `--public` for names-free output.
