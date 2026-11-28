import { useMemo, useState, type CSSProperties } from 'react';
import { useL } from '../lib/i18n';
import { goalProgress } from '../store/links';
import { metrics } from '../store/rules';
import { actions, useStore } from '../store/store';
import { overview, type ProjectNode } from '../store/tree';
import type { Milestone, Quest } from '../store/types';
import { Icon } from '../ui/Icon';
import { Bar, Card, CheckBubble, Empty } from '../ui/kit';
import { DueChip } from './goals';
import { openPaper } from './PaperCitations';
import { openProject } from './ProjectBoard';

const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);

/** Roadmap → Overview: the whole tree, goals → projects → steps → today's to-dos. */
export function TaskTree({ onEditGoal }: { onEditGoal: (m: Milestone) => void }) {
  const L = useL();
  const s = useStore((x) => x);
  const [showDone, setShowDone] = useState(false);
  const o = useMemo(() => overview(s, { showDone }), [s, showDone]);
  const mx = useMemo(() => metrics(s), [s]);

  const Todo = ({ q }: { q: Quest }) => (
    <li className="tt-todo">
      <CheckBubble checked={false} onChange={() => actions.toggleQuest(q.id)} tone={q.attr} label={q.title} />
      <span className="tt-title">{q.title}</span>
      {q.kind === 'daily' ? (
        <span className="muted small">{L('每日', 'daily')}</span>
      ) : (
        <span className="tt-badge">{L('今日待办', 'to-do')}</span>
      )}
      <DueChip due={q.due} />
    </li>
  );

  const Project = ({ n }: { n: ProjectNode }) => {
    const p = n.project;
    const open = n.steps.filter((x) => !x.step.doneAt);
    const done = n.steps.filter((x) => x.step.doneAt);
    return (
      <details className="tt-project" style={{ '--tone': `var(--p-${p.color})` } as CSSProperties}>
        <summary>
          <Icon name="chevron-right" size={14} className="tt-caret" />
          <Icon name="briefcase" size={14} className="tt-ic" />
          <button type="button" className="tt-name link" onClick={(e) => (e.preventDefault(), openProject(p.id))} title={L('打开项目', 'Open the project')}>
            {p.name}
          </button>
          {p.status && p.status !== 'active' && <span className="tt-status">{{ planning: L('筹划中', 'planning'), paused: L('暂停', 'paused'), done: L('已完成', 'done'), active: '' }[p.status]}</span>}
          <span className="tt-meta muted small num">
            {n.total ? L(`步骤 ${n.done}/${n.total}`, `${n.done}/${n.total} steps`) : L('还没拆步骤', 'no steps yet')}
            {n.todos.length ? ` · ${L(`${n.todos.length} 件待办`, `${n.todos.length} to-dos`)}` : ''}
          </span>
          <span className="tt-bar">{n.pct != null && <Bar value={n.pct} height={6} />}</span>
          <span className="tt-pct num muted small">{pct(n.pct)}</span>
        </summary>
        <div className="tt-body">
          {n.papers.length > 0 && (
            <ul className="tt-papers">
              {n.papers.map((pp) => (
                <li key={pp.id}>
                  <Icon name="graduation" size={13} />
                  <button type="button" className="link" onClick={() => openPaper(pp.id)}>
                    {pp.title.length > 70 ? `${pp.title.slice(0, 68)}…` : pp.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {n.steps.length === 0 && n.todos.length === 0 && <p className="muted small">{L('这个项目还没有步骤或待办。', 'No steps or to-dos in this project yet.')}</p>}
          <ul className="tt-steps">
            {open.map(({ step, todos }) => (
              <li key={step.id}>
                <div className="tt-step">
                  <CheckBubble checked={false} onChange={() => actions.toggleQuest(step.id)} tone={p.color as 'blue'} label={step.title} />
                  <span className="tt-title">{step.title}</span>
                  <DueChip due={step.due} />
                </div>
                {todos.length > 0 && (
                  <ul className="tt-todos">
                    {todos.map((q) => (
                      <Todo key={q.id} q={q} />
                    ))}
                  </ul>
                )}
              </li>
            ))}
            {done.length > 0 && (
              <li className="tt-done muted small">
                <Icon name="check" size={12} /> {L(`已完成 ${done.length} 步：`, `${done.length} done: `)}
                {done.map((x) => x.step.title).join(L('、', ', '))}
              </li>
            )}
          </ul>
          {n.todos.length > 0 && (
            <ul className="tt-todos tt-loose-todos">
              {n.todos.map((q) => (
                <Todo key={q.id} q={q} />
              ))}
            </ul>
          )}
        </div>
      </details>
    );
  };

  return (
    <Card
      title={L('全景：目标 → 项目 → 步骤 → 待办', 'Overview: goals → projects → steps → to-dos')}
      icon="route"
      action={
        <label className="tt-toggle small">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> {L('显示已完成的项目', 'Show finished projects')}
        </label>
      }
    >
      {o.goals.length === 0 && o.loose.length === 0 ? (
        <Empty icon="route" title={L('还没有目标或项目', 'No goals or projects yet')} body={L('在这里新建目标，或者在「项目」里新建项目，它们会出现在这棵树上。', 'Add a goal here or a project in Projects, and they’ll show up in this tree.')} />
      ) : (
        <div className="tt">
          {o.goals.map(({ goal: g, projects, direct }) => {
            const gp = goalProgress(s, g, mx);
            return (
              <details key={g.id} className="tt-goal" open style={{ '--tone': `var(--c-${g.attr})` } as CSSProperties}>
                <summary>
                  <Icon name="chevron-right" size={15} className="tt-caret" />
                  <Icon name="flag" size={15} className="tt-ic" />
                  <button type="button" className="tt-name link" onClick={(e) => (e.preventDefault(), onEditGoal(g))} title={L('编辑目标', 'Edit the goal')}>
                    {g.title}
                  </button>
                  {g.targetDate && <span className="tt-date muted small num">{L(`截止 ${g.targetDate}`, `by ${g.targetDate}`)}</span>}
                  <span className="tt-meta muted small">{projects.length ? L(`${projects.length} 个项目`, `${projects.length} projects`) : L('还没关联项目', 'no project linked')}</span>
                  <span className="tt-bar">{gp.pct != null && <Bar value={gp.pct} height={7} tone={g.attr} />}</span>
                  <span className="tt-pct num muted small">{pct(gp.pct)}</span>
                </summary>
                <div className="tt-body">
                  {projects.map((n) => (
                    <Project key={n.project.id} n={n} />
                  ))}
                  {direct.length > 0 && (
                    <ul className="tt-todos tt-direct">
                      <li className="tt-sub muted small">{L('直接关联这个目标的任务', 'Linked straight to this goal')}</li>
                      {direct.map((q) => (
                        <Todo key={q.id} q={q} />
                      ))}
                    </ul>
                  )}
                  {!projects.length && !direct.length && <p className="muted small tt-hint">{L('在项目页的「目标」一栏里关联这个目标，项目就会挂到这里。', 'Link this goal from a project page (Goals section) and the project hangs here.')}</p>}
                </div>
              </details>
            );
          })}
          {o.loose.length > 0 && (
            <details className="tt-goal tt-loose" open>
              <summary>
                <Icon name="chevron-right" size={15} className="tt-caret" />
                <Icon name="briefcase" size={15} className="tt-ic" />
                <span className="tt-name">{L('还没归到目标下的项目', 'Projects not under a goal')}</span>
                <span className="tt-meta muted small">{L(`${o.loose.length} 个 · 在项目页关联一个目标就会挂上去`, `${o.loose.length} · link a goal from the project page`)}</span>
              </summary>
              <div className="tt-body">
                {o.loose.map((n) => (
                  <Project key={n.project.id} n={n} />
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}
