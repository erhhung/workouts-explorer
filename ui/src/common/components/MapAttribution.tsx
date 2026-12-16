import type { ReactNode } from "react";
import type { BaseMapAttribution } from "../api";

export function MapAttribution({ attribution }: { attribution: BaseMapAttribution }) {
  const links = attribution.links
    .map((link, index) => ({ ...link, index }))
    .filter((link) => link.label.length > 0);
  const used = new Set<number>();
  const content: ReactNode[] = [];
  const anchor = (link: (typeof links)[number], key: string) => (
    <a key={key} href={link.url} target="_blank" rel="noreferrer">
      {link.label}
    </a>
  );
  let cursor = 0;
  while (cursor < attribution.text.length) {
    const match = links
      .map((link) => ({ link, position: attribution.text.indexOf(link.label, cursor) }))
      .filter(({ position }) => position >= 0)
      .sort((a, b) => a.position - b.position || b.link.label.length - a.link.label.length)[0];
    if (!match) {
      content.push(attribution.text.slice(cursor));
      break;
    }
    content.push(attribution.text.slice(cursor, match.position));
    content.push(anchor(match.link, `${match.link.index}-${match.position}`));
    used.add(match.link.index);
    cursor = match.position + match.link.label.length;
  }
  for (const link of links) {
    if (used.has(link.index)) continue;
    if (content.length) content.push(" | ");
    content.push(anchor(link, `appended-${link.index}`));
  }
  return <span>{content}</span>;
}
