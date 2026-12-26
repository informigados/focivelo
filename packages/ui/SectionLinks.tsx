import type { LucideIcon } from 'lucide-react';

export type SectionLink = [id: string, text: string, icon: LucideIcon];

export function SectionLinks({ label, sections }: { label: string; sections: SectionLink[] }) {
  return <nav className="section-links" aria-label={label}>
    {sections.map(([id, text, Icon]) => <a key={id} href={`#${id}`} onClick={event => {
      const heading = document.getElementById(id);
      if (!heading) return;
      event.preventDefault();
      heading.focus();
      heading.scrollIntoView({ block: 'nearest' });
    }}><Icon size={16} aria-hidden="true" />{text}</a>)}
  </nav>;
}
