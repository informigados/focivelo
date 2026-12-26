import license from '../../LICENSE?raw';
import { version } from '../../package.json';
import { BookOpen, ExternalLink, FlaskConical, GitBranch, Info, Keyboard, Plug, RefreshCw } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import type { AppPort, Dispatch, ProjectLink, Snapshot } from '../contracts';
import type { Strings } from '../i18n';
import { SectionLinks } from './SectionLinks';
import { UpdateSettings } from './UpdateSettings';
import { McpSettings } from './McpSettings';

const repository = 'https://github.com/informigados/focivelo';
const authors = [
  { destination: 'informigados', name: 'INformigados', handle: 'informigados', photo: '/authors/informigados.webp' },
  { destination: 'alex-brito', name: 'Alex Brito', handle: 'alexbritodev', photo: '/authors/alex-brito-dev.webp' },
] as const;

export function More({ t, web, shortcuts, openProjectLink, updates, ready, view, send }: {
  t: Strings; web: boolean; shortcuts: boolean; openProjectLink: AppPort['openProjectLink'];
  updates: AppPort['updates']; ready: boolean; view: Snapshot; send: Dispatch;
}) {
  const [linkError, setLinkError] = useState(false);
  function open(event: MouseEvent<HTMLAnchorElement>, destination: ProjectLink) {
    if (!openProjectLink) return;
    event.preventDefault();
    setLinkError(false);
    void openProjectLink(destination).catch(() => setLinkError(true));
  }

  return <>
    <SectionLinks label={t.more} sections={[
      ['more-help', t.help, BookOpen], ['more-shortcuts', t.shortcuts, Keyboard],
      ['more-updates', t.updates, RefreshCw], ['more-mcp', t.integration, Plug], ['more-science', t.science, FlaskConical], ['more-about', t.about, Info],
    ]} />
    <section className="panel wide-panel help-panel">
      <h2 id="more-help" tabIndex={-1}>{t.help}</h2>
      <details><summary>{t.helpStart}</summary><p>{t.helpStartBody}</p></details>
      <details><summary>{t.helpRestore}</summary><p>{t.helpRestoreBody}</p></details>
      {web && <details><summary>{t.helpBackground}</summary><p>{t.webTimer}</p></details>}
    </section>
    <section className="panel wide-panel help-panel">
      <h2 id="more-shortcuts" tabIndex={-1}>{t.shortcuts}</h2>
      <dl className="shortcut-list">
        <div><dt><kbd>{t.spaceKey}</kbd></dt><dd>{shortcuts ? t.spaceHelp : t.shortcutOff}</dd></div>
        <div><dt><kbd>Esc</kbd></dt><dd>{web ? t.escapeWebHelp : t.escapeHelp}</dd></div>
      </dl>
    </section>
    <UpdateSettings t={t} updates={updates} ready={ready} openReleases={event => open(event, 'releases')} />
    <McpSettings view={view} send={send} t={t} />
    <section className="panel wide-panel wide-span">
      <h2 id="more-science" tabIndex={-1}>{t.science}</h2><p>{t.scienceBody}</p>
    </section>
    <section className="panel wide-panel help-panel about-panel">
      <header className="about-header">
        <img src="/brand/icone-app.svg" width="56" height="56" alt="" />
        <div><h2 id="more-about" tabIndex={-1}>{t.about}</h2><p className="muted">{t.versionLabel} {version}</p></div>
      </header>
      <p className="about-summary">{t.aboutSummary}</p>
      <a className="project-link" href={repository} target="_blank" rel="noopener noreferrer"
        onClick={event => open(event, 'repository')}><GitBranch size={17} aria-hidden="true" />{t.projectRepository}<ExternalLink size={15} aria-hidden="true" /></a>
      <h3>{t.projectAuthors}</h3>
      <ul className="author-list">
        {authors.map(author => <li key={author.destination}>
          <a href={`https://github.com/${author.handle}`} target="_blank" rel="noopener noreferrer"
            onClick={event => open(event, author.destination)}>
            <img src={author.photo} width="76" height="76" alt="" loading="lazy" decoding="async" />
            <div><strong>{author.name}</strong><span>@{author.handle}</span></div>
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        </li>)}
      </ul>
      <details><summary>{t.whatsNew}</summary><ul>
        <li>{t.releasePresentation}</li>
      </ul></details>
      <details><summary>{t.mitLicense}</summary><pre lang="en">{license}</pre></details>
    </section>
    {linkError && <p role="alert" className="notice error wide-span">{t.projectLinkError}</p>}
  </>;
}
