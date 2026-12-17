/** Task list, inbox, "Meu espaço", areas and projects. */
import { effectiveArea, isInbox } from '../../core/workspace.ts';
import { milestoneProgress, milestonesOf } from '../../core/milestones.ts';
import { dateKey } from '../../core/dates.ts';
import { dateLabel } from '../format.ts';
import { html, plural, type Raw } from '../dom.ts';
import { icon } from '../icons.ts';
import { find, store } from '../store.ts';
import { ui } from '../ui.ts';
import { button, colorDot, emptyState, pageHeading, sectionHeading, tabs, triageButton } from '../components/common.ts';
import { quickCapture, taskList, taskSection, filterTasks } from '../components/tasks.ts';
import { areaCard, newProjectTile, pageCard, projectCard } from '../components/cards.ts';
import { profile } from '../session.ts';

export function allTasksView(): Raw {
  const undated = store.data.tasks.filter((t) => !t.done && !t.date).length;
  return html`${pageHeading('', 'Suas tarefas', 'Tudo o que está em aberto, em um só lugar.', triageButton(undated))}
  ${taskSection(store.data.tasks)}`;
}

export function inboxView(): Raw {
  const tasks = filterTasks(store.data.tasks.filter(isInbox));
  return html`${pageHeading('Capturar agora, organizar depois', 'Caixa de entrada', 'Tarefas sem área, projeto ou prazo ficam aqui até você decidir o próximo passo.')}
  ${quickCapture('')}
  ${taskList(tasks, emptyState('Caixa de entrada vazia.', 'Tudo o que você capturar sem prazo aparece aqui.', undefined, 'inbox'))}`;
}

const SUGGESTED_AREAS: [string, string][] = [
  ['Rotina', 'blue'],
  ['Trabalho', 'orange'],
  ['Estudos', 'purple'],
  ['Saúde', 'green'],
  ['Metas', 'rose'],
  ['Finanças', 'green'],
  ['Viagens', 'blue'],
];

/**
 * "Você" on the phone opens this screen: who is signed in, settings (with the theme) and sign out at the
 * top, instead of hidden in the menu (☰). The buttons reuse the menu's own actions.
 */
export function youCard(): Raw {
  const name = profile.name || 'Espaço pessoal';
  const letters =
    (profile.name || profile.email)
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]!.toUpperCase())
      .join('') || 'EU';
  return html`<section class="you-card" aria-label="Sua conta">
    <div class="you-who">
      <button type="button" class="avatar you-avatar" data-action="edit-profile" aria-label="Editar meu perfil">
        ${letters}
      </button>
      <div class="you-text">
        <strong>${name}</strong>
        <span class="small muted"
          >${profile.signedIn && profile.email && profile.email !== name ? html`${profile.email} · ` : ''}${profile.status}</span
        >
      </div>
      ${
        profile.signedIn
          ? html`<button type="button" class="button ghost danger-text" data-account-action="logout">Sair</button>`
          : html`<button type="button" class="button ghost" data-action="open-account">Entrar</button>`
      }
    </div>
    <div class="you-actions">
      <button type="button" class="button secondary" data-action="open-settings">
        ${icon('settings')}Ajustes e tema
      </button>
      <button type="button" class="button secondary theme-toggle" data-theme-toggle>
        <span class="when-light">${icon('moon')}Tema escuro</span
        ><span class="when-dark">${icon('sun')}Tema claro</span>
      </button>
      ${
        profile.signedIn
          ? html`<button type="button" class="button secondary" data-account-action="password">
              ${icon('lock')}Definir senha
            </button>`
          : ''
      }
    </div>
    ${
      profile.signedIn
        ? html`<p class="small muted you-password-hint">
            Entrou com Google? Defina uma senha para entrar também pelo app do iPhone.
          </p>`
        : ''
    }
    <nav class="you-links" aria-label="Mais telas">
      ${(
        [
          ['all', 'list', 'Tarefas'],
          ['dashboard', 'chart', 'Painel'],
          ['review', 'sparkle', 'Revisão'],
        ] as const
      ).map(
        ([view, symbol, label]) =>
          html`<button type="button" class="chip" data-action="nav" data-view="${view}">
            ${icon(symbol)}${label}
          </button>`,
      )}
    </nav>
  </section>`;
}

export function spaceView(): Raw {
  const data = store.data;
  const action = {
    areas: ['Nova área', 'new-area'],
    projects: ['Novo projeto', 'new-project'],
    pages: ['Nova página', 'new-page'],
  }[ui.spaceTab as 'areas' | 'projects' | 'pages'] ?? ['Nova área', 'new-area'];
  const inboxCount = data.tasks.filter(isInbox).length;

  let content: Raw;
  if (ui.spaceTab === 'projects') {
    const archived = data.projects.filter((p) => p.archived);
    content = html`<div class="grid">
        ${data.projects.filter((p) => !p.archived).map(projectCard)}${newProjectTile()}
      </div>
      ${
        archived.length
          ? html`<details class="archived-projects">
              <summary>${plural(archived.length, 'projeto arquivado', 'projetos arquivados')}</summary>
              <div class="grid">${archived.map(projectCard)}</div>
            </details>`
          : ''
      }`;
  } else if (ui.spaceTab === 'pages') {
    const pages = [...data.pages].sort(
      (a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt.localeCompare(a.updatedAt),
    );
    content = html`<div class="callout subtle">
        <span class="callout-icon">${icon('book')}</span>
        <div>
          <strong>Um roteiro para a semana</strong>
          <p>Comece com um modelo de planejamento ou uma página em branco.</p>
        </div>
        ${button('Usar modelo', 'template-page')}
      </div>
      <div class="grid">
        ${pages.length ? pages.map(pageCard) : emptyState('Um espaço para suas ideias.', 'Textos, títulos e checklists, do seu jeito.', { action: 'new-page', label: 'Nova página' }, 'book')}
      </div>`;
  } else {
    content = data.areas.length
      ? html`<div class="grid">${data.areas.map(areaCard)}</div>`
      : html`<div class="onboarding">
          <span class="empty-icon">${icon('folder')}</span>
          <h2>As partes da sua vida, cada uma no seu lugar.</h2>
          <p>Comece por uma área. Você pode adicionar outras quando precisar.</p>
          <div class="chips">
            ${SUGGESTED_AREAS.map(
              ([title, color]) =>
                html`<button
                  type="button"
                  class="chip"
                  data-action="suggest-area"
                  data-title="${title}"
                  data-color="${color}"
                >
                  ${colorDot(color)}${title}
                </button>`,
            )}
          </div>
          ${button('Criar outra área', 'new-area', 'ghost', 'plus')}
        </div>`;
  }

  return html`${youCard()}${pageHeading('Uma visão do todo', 'Meu espaço', 'Organize por áreas da vida, projetos e páginas.', button(action[0]!, action[1]!, 'primary', 'plus'))}
    <div class="tabs-row">
      ${tabs(
        [
          ['areas', 'Áreas', data.areas.length],
          ['projects', 'Projetos', data.projects.filter((p) => !p.archived).length],
          ['pages', 'Páginas', data.pages.length],
        ],
        ui.spaceTab,
        'space-tab',
      )}<button type="button" class="text-button" data-action="nav" data-view="inbox">
        ${icon('inbox')}Caixa de entrada<span class="count">${inboxCount}</span>
      </button>
    </div>
    ${content}`;
}

export function areaView(): Raw {
  const data = store.data;
  const area = find.area(ui.route.id);
  if (!area)
    return emptyState('Área não encontrada.', 'Abra Meu espaço para escolher outra área.', {
      action: 'nav-space',
      label: 'Meu espaço',
    });
  const tasks = data.tasks.filter((t) => effectiveArea(data, t) === area.id);
  const projects = data.projects.filter((p) => p.areaId === area.id && !p.archived);
  const pages = data.pages.filter((p) => effectiveArea(data, p) === area.id);
  const [label, action] =
    ui.areaTab === 'projects'
      ? ['Novo projeto', 'new-project']
      : ui.areaTab === 'pages'
        ? ['Nova página', 'new-page']
        : ['Nova tarefa', 'new-task'];

  const content =
    ui.areaTab === 'projects'
      ? html`<div class="grid">${projects.map(projectCard)}${newProjectTile()}</div>`
      : ui.areaTab === 'pages'
        ? html`<div class="grid">
            ${pages.length ? pages.map(pageCard) : emptyState('Espaço para guardar ideias.', 'Crie uma página para esta área.', { action: 'new-page', label: 'Nova página' }, 'book')}
          </div>`
        : taskSection(tasks);

  return html`${pageHeading(
    'Área da vida',
    area.title,
    area.description,
    html`<button type="button" class="button secondary" data-action="edit-area" data-id="${area.id}">Editar área</button
      >${button(label, action, 'primary', 'plus')}`,
  )}
  ${tabs(
    [
      ['tasks', 'Tarefas', tasks.filter((t) => !t.done).length],
      ['projects', 'Projetos', projects.length],
      ['pages', 'Páginas', pages.length],
    ],
    ui.areaTab,
    'area-tab',
  )}
  ${content}`;
}

/** Milestones of a project, or an offer to split a big project into weekly ones. */
function milestonesPanel(projectId: string, open: number): Raw {
  const data = store.data;
  const today = dateKey();
  const list = milestonesOf(data, projectId).map((m) => milestoneProgress(data, m, today));
  const loose = data.tasks.filter((t) => t.projectId === projectId && !t.done && !t.milestoneId).length;
  const splitForm = (label: string) =>
    html`<div class="milestone-split">
      <label
        >Tarefas por semana
        <input id="milestone-per-week" class="input compact" type="number" min="1" max="50" value="5"
      /></label>
      <button type="button" class="button secondary" data-action="milestone-split" data-id="${projectId}">
        ${label}
      </button>
    </div>`;
  if (!list.length)
    return open >= 8
      ? html`<section class="callout subtle milestone-offer">
          <span class="callout-icon">${icon('flag')}</span>
          <div>
            <strong>${open} tarefas em aberto é muita coisa de uma vez.</strong>
            <p>Divida em marcos semanais com prazo: cada semana fica com um pedaço possível.</p>
            ${splitForm('Criar marcos semanais')}
          </div>
        </section>`
      : html``;
  return html`<section class="panel milestones" aria-labelledby="milestones-heading">
    <div class="section-heading">
      <h2 id="milestones-heading">Marcos</h2>
      <button type="button" class="text-button danger" data-action="milestone-clear" data-id="${projectId}">
        Remover marcos
      </button>
    </div>
    <div class="milestone-list">
      ${list.map(
        (p) =>
          html`<button
            type="button"
            class="milestone ${p.late ? 'late' : ''} ${p.tasks.length && p.done === p.tasks.length ? 'complete' : ''}"
            data-action="milestone-filter"
            data-id="${p.milestone.id}"
            aria-pressed="${ui.milestoneFilter === p.milestone.id}"
          >
            <span class="milestone-top"
              ><strong>${p.milestone.title}</strong
              ><small
                >${p.milestone.dueDate ? (p.late ? 'Atrasado · ' : 'Até ') + dateLabel(p.milestone.dueDate).toLocaleLowerCase('pt-BR') : 'Sem prazo'}</small
              ></span
            >
            <span class="progress" aria-hidden="true"><i style="width:${p.percent}%"></i></span>
            <small>${p.done} de ${p.tasks.length} · ${p.percent}%</small>
          </button>`,
      )}
    </div>
    ${
      loose
        ? html`<p class="small muted">${plural(loose, 'tarefa ainda sem marco', 'tarefas ainda sem marco')}.</p>
            ${splitForm('Distribuir em novas semanas')}`
        : ''
    }
  </section>`;
}

export function projectView(): Raw {
  const data = store.data;
  const project = find.project(ui.route.id);
  if (!project)
    return emptyState('Projeto não encontrado.', 'Escolha outro projeto.', {
      action: 'nav-projects',
      label: 'Ver projetos',
    });
  const tasks = data.tasks.filter((t) => t.projectId === project.id);
  const open = tasks.filter((t) => !t.done).length;
  const pages = data.pages.filter((p) => p.projectId === project.id);
  const shown = ui.milestoneFilter ? tasks.filter((t) => t.milestoneId === ui.milestoneFilter) : tasks;
  const area = find.area(project.areaId);

  return html`${pageHeading(
      'Projeto' + (project.archived ? ' · arquivado' : '') + (area ? ' · ' + area.title : ''),
      project.title,
      project.description,
      html`<button type="button" class="button ghost" data-action="archive-project" data-id="${project.id}">
          ${project.archived ? 'Reativar' : 'Arquivar'}</button
        ><button type="button" class="button secondary" data-action="edit-project" data-id="${project.id}">
          Editar projeto</button
        >${button('Nova tarefa', 'new-task', 'primary', 'plus')}`,
    )}
    <p class="project-summary">
      ${colorDot(project)}<strong>${plural(open, 'tarefa em aberto', 'tarefas em aberto')}</strong
      ><span>${plural(tasks.length - open, 'concluída', 'concluídas')}</span>
    </p>
    ${milestonesPanel(project.id, open)} ${taskSection(shown, false)}
    ${sectionHeading('Páginas do projeto', button('Nova página', 'new-page', 'ghost', 'plus'))}
    <div class="grid">
      ${pages.length ? pages.map(pageCard) : html`<p class="muted">Guarde decisões, ideias e referências em uma página deste projeto.</p>`}
    </div>`;
}
