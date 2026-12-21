import React from "react";
import { PreviewTable } from "@/components/dataset/PreviewTable";
import type { ExtractedSmartData } from "@/types/scraper";

const isWeb = (url: string) => /^https?:\/\//i.test(url);

function WebLink({ url, text }: { url: string; text?: string }) {
  if (!isWeb(url)) return <span className="break-all">{text || url}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-accent-ink hover:underline">
      {text || url}
    </a>
  );
}

function Section({ title, count, open, children }: { title: string; count?: number; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="rounded-lg border border-line">
      <summary className="px-4 py-2.5 text-sm font-medium text-ink">
        {title}
        {count !== undefined && <span className="ml-2 font-normal tabular-nums text-ink-faint">{count.toLocaleString("en")}</span>}
      </summary>
      <div className="max-h-96 overflow-auto border-t border-line px-4 py-3 text-[13px] leading-relaxed text-ink-muted">{children}</div>
    </details>
  );
}

const SHOWN = 100;
const More = ({ total }: { total: number }) =>
  total > SHOWN ? <p className="mt-2 text-xs text-ink-faint">First {SHOWN} of {total.toLocaleString("en")}. The JSON below has all of them.</p> : null;

/** What was found on the page besides its text. Only parts that exist are listed. */
export function SmartData({ data }: { data: Partial<ExtractedSmartData> }) {
  const {
    headings = [],
    tables = [],
    images = [],
    links = [],
    metadata = {},
    emails = [],
    phoneNumbers = [],
    socialLinks = [],
    codeBlocks = [],
    faqs = [],
  } = data;
  const contacts = emails.length + phoneNumbers.length + socialLinks.length;
  const meta = Object.entries(metadata);

  return (
    <div className="space-y-3">
      {contacts > 0 && (
        <Section title="Contacts and profiles" count={contacts} open>
          <ul className="space-y-1">
            {[...emails, ...phoneNumbers].map((c, i) => (
              <li key={i} className="break-all text-ink">
                {c}
              </li>
            ))}
            {socialLinks.map((s, i) => (
              <li key={`social-${i}`}>
                {s.platform}: <WebLink url={s.url} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {tables.length > 0 && (
        <Section title="Tables" count={tables.length} open={contacts === 0}>
          <div className="space-y-4">
            {tables.map((t, i) => (
              <PreviewTable key={i} rows={t.rows.map((r) => Object.fromEntries(r.map((cell, c) => [t.headers[c] || `Column ${c + 1}`, cell])))} />
            ))}
          </div>
        </Section>
      )}
      {faqs.length > 0 && (
        <Section title="Questions and answers" count={faqs.length}>
          <dl className="space-y-3">
            {faqs.map((f, i) => (
              <div key={i}>
                <dt className="font-medium text-ink">{f.question}</dt>
                <dd>{f.answer}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {headings.length > 0 && (
        <Section title="Headings" count={headings.length}>
          <ul className="space-y-1">
            {headings.slice(0, SHOWN).map((h, i) => (
              <li key={i} style={{ paddingLeft: `${Math.max(0, h.level - 1) * 12}px` }}>
                {h.text}
              </li>
            ))}
          </ul>
          <More total={headings.length} />
        </Section>
      )}
      {links.length > 0 && (
        <Section title="Links" count={links.length}>
          <ul className="space-y-1">
            {links.slice(0, SHOWN).map((l, i) => (
              <li key={i}>
                <WebLink url={l.href} text={l.text} />
              </li>
            ))}
          </ul>
          <More total={links.length} />
        </Section>
      )}
      {images.length > 0 && (
        <Section title="Images" count={images.length}>
          <ul className="space-y-1">
            {images.slice(0, SHOWN).map((img, i) => (
              <li key={i}>
                <WebLink url={img.src} text={img.alt} />
              </li>
            ))}
          </ul>
          <More total={images.length} />
        </Section>
      )}
      {codeBlocks.length > 0 && (
        <Section title="Code" count={codeBlocks.length}>
          <div className="space-y-3">
            {codeBlocks.map((c, i) => (
              <pre key={i} className="overflow-x-auto rounded-lg bg-subtle p-3 font-mono text-xs text-ink">
                {c.code}
              </pre>
            ))}
          </div>
        </Section>
      )}
      {meta.length > 0 && (
        <Section title="Page metadata" count={meta.length}>
          <dl className="space-y-2">
            {meta.map(([name, value]) => (
              <div key={name}>
                <dt className="font-mono text-xs text-ink-faint">{name}</dt>
                <dd className="break-words">{String(value)}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      <Section title="All data as JSON">
        <pre className="whitespace-pre-wrap break-words font-mono text-xs">{JSON.stringify(data, null, 2)}</pre>
      </Section>
    </div>
  );
}
