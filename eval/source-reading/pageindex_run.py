"""Runs the real PageIndex on the three structured holdout documents.

  python eval/source-reading/pageindex_run.py <work folder> index
  python eval/source-reading/pageindex_run.py <work folder> ask [limit]

Only public documents are read. TEMP must point outside the repository, because
PageIndex starts Claude Code in a folder below it. Saves every tool result and
the usage that Claude Code reports.
"""
import html, json, re, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORK = Path(sys.argv[1]).resolve()
STEP = sys.argv[2]
SET = "holdout"
assert ROOT not in Path(tempfile.gettempdir()).resolve().parents, "TEMP is inside the repository"
WORK.mkdir(parents=True, exist_ok=True)

import claude_agent_sdk

reported = []
original = claude_agent_sdk.ClaudeSDKClient.receive_response


async def receive_and_log(self):
    async for message in original(self):
        if isinstance(message, claude_agent_sdk.ResultMessage):
            reported.append({"usage": message.usage, "models": message.model_usage})
        yield message


claude_agent_sdk.ClaudeSDKClient.receive_response = receive_and_log

from pageindex import PageIndexClient

documents = [
    d for d in json.loads((ROOT / "eval/source-reading/sources.json").read_text("utf8"))
    if d["set"] == SET and d["kind"] == "structured"
]


def make_pdf(source: Path, target: Path) -> None:
    """Markdown to a plain text PDF: real heading sizes, every word kept."""
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate

    pdfmetrics.registerFont(TTFont("Body", "C:/Windows/Fonts/arial.ttf"))
    pdfmetrics.registerFont(TTFont("Head", "C:/Windows/Fonts/arialbd.ttf"))
    body = ParagraphStyle("body", fontName="Body", fontSize=10, leading=13, spaceAfter=3)
    story, fenced = [], False
    for line in source.read_text("utf8").splitlines():
        if line.startswith("```"):
            fenced = not fenced
        heading = None if fenced else re.match(r"(#{1,6})\s+(.*)", line)
        if heading:
            size = {1: 20, 2: 16, 3: 13}.get(len(heading[1]), 11.5)
            style = ParagraphStyle("h", fontName="Head", fontSize=size, leading=size * 1.25, spaceBefore=8, spaceAfter=4)
            story.append(Paragraph(html.escape(heading[2]), style))
        elif line.strip():
            indent = "&nbsp;" * (len(line) - len(line.lstrip()))
            story.append(Paragraph(indent + html.escape(line.strip()), body))
    SimpleDocTemplate(str(target), title=target.stem).build(story)


client = PageIndexClient(
    index={"model": "claude-code/haiku", "storage_path": str(WORK / "store")},
    chat="claude-code/sonnet",
)
ids_file = WORK / "ids.json"

if STEP == "index":
    ids = {}
    for d in documents:
        pdf = WORK / (Path(d["label"]).stem + ".pdf")
        make_pdf(next((ROOT / ".cache/source-reading/files").glob(d["id"] + ".*")), pdf)
        before, started = len(reported), time.time()
        ids[d["id"]] = client.submit_document(str(pdf), wait=True)["doc_id"]
        seconds = round(time.time() - started, 1)
        (WORK / f"index-{d['id']}.json").write_text(
            json.dumps({"seconds": seconds, "calls": reported[before:], "tree": client.get_tree(ids[d["id"]])}, default=str, indent=1), "utf8")
        print(d["id"], "pages", client.get_document(ids[d["id"]]).get("pageNum"), "calls", len(reported) - before, seconds, "s")
    ids_file.write_text(json.dumps(ids), "utf8")
else:
    ids = json.loads(ids_file.read_text("utf8"))
    questions = [q for q in json.loads((ROOT / f"eval/source-reading/{SET}/questions.json").read_text("utf8")) if q["group"] == "structured"]
    for q in questions[: int(sys.argv[3]) if len(sys.argv) > 3 else None]:
        out = WORK / f"ask-{q['id']}.json"
        if out.exists():
            continue
        before, started, answer, steps = len(reported), time.time(), "", []
        for event in client.chat(q["question"], doc_id=list(ids.values()), stream=True).events:
            if event["type"] in ("tool_call", "tool_result"):
                steps.append(event)
            elif event["type"].startswith("answer"):
                answer += event.get("delta") or event.get("text") or ""
        out.write_text(json.dumps({"id": q["id"], "answer": answer, "steps": steps, "calls": reported[before:], "seconds": round(time.time() - started, 1)}, default=str, indent=1, ensure_ascii=False), "utf8")
        print(q["id"], "tool calls", sum(s["type"] == "tool_call" for s in steps), "answer chars", len(answer))

if STEP == "ask":
    # PageIndex puts this overview in its prompt, so it counts as text read.
    (WORK / "context.txt").write_text(client.document_context(list(ids.values())), "utf8")
