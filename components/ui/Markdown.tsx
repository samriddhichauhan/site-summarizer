import React from "react";

/** **bold** and `code` inside a line. Everything else stays text, so nothing from a page or a model can become HTML. */
function inline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).map((part, i) => {
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`"))
      return <code key={i} className="rounded bg-subtle px-1 py-0.5 font-mono text-[0.9em]">{part.slice(1, -1)}</code>;
    return part;
  });
}

const BULLET = /^\s*[-*•]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;
const HEADING = /^#{1,6}\s+/;
const QUOTE = /^\s*>\s?/;

/** Shows the Markdown that summaries and answers use: headings, lists, quotes, code blocks, bold and inline code. */
export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = blocks.length;
    if (!line.trim()) {
      i++;
    } else if (line.trimStart().startsWith("```")) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trimStart().startsWith("```"); i++) code.push(lines[i]);
      i++;
      blocks.push(
        <pre key={key} className="overflow-x-auto rounded-lg border border-line bg-subtle p-3 font-mono text-xs leading-relaxed">
          {code.join("\n")}
        </pre>
      );
    } else if (HEADING.test(line)) {
      blocks.push(
        <p key={key} role="heading" aria-level={3} className="pt-1 font-semibold">
          {inline(line.replace(HEADING, ""))}
        </p>
      );
      i++;
    } else if (QUOTE.test(line)) {
      const quoted: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) quoted.push(lines[i].replace(QUOTE, ""));
      blocks.push(
        <blockquote key={key} className="whitespace-pre-wrap border-l-2 border-line-strong pl-3 text-ink-muted">
          {inline(quoted.join("\n"))}
        </blockquote>
      );
    } else if (BULLET.test(line) || NUMBER.test(line)) {
      const ordered = !BULLET.test(line);
      const marker = ordered ? NUMBER : BULLET;
      const start = ordered ? parseInt(line.trim(), 10) : undefined;
      const items: string[] = [];
      for (; i < lines.length && marker.test(lines[i]); i++) items.push(lines[i].replace(marker, ""));
      const children = items.map((item, n) => <li key={n}>{inline(item)}</li>);
      blocks.push(
        ordered ? (
          <ol key={key} start={start} className="list-decimal space-y-1 pl-5">{children}</ol>
        ) : (
          <ul key={key} className="list-disc space-y-1 pl-5">{children}</ul>
        )
      );
    } else {
      const paragraph: string[] = [];
      do paragraph.push(lines[i++]);
      while (i < lines.length && lines[i].trim() && ![BULLET, NUMBER, HEADING, QUOTE].some((r) => r.test(lines[i])) && !lines[i].trimStart().startsWith("```"));
      blocks.push(
        <p key={key} className="whitespace-pre-wrap">
          {inline(paragraph.join("\n"))}
        </p>
      );
    }
  }
  return <div className={`space-y-3 break-words ${className}`}>{blocks}</div>;
}
