import { Button } from 'antd';
import { Check, Lightbulb, Target, X } from 'lucide-react';
import type { ChallengeGame } from './useChallenges';
import type { ComponentView } from '@/features/c4/types';
import type { SourceLink } from './C4Inspector';
import { defineMessages, useMessages } from '@/i18n/define';

const MESSAGES = defineMessages(
  {
    title: 'Test yourself', of: '{n} of {total}', close: 'Stop the challenges',
    owner: 'Which component answers {route}? Click its box.',
    impact: 'You are about to change {name}. Which boxes use it and could break? Click each one ({found} of {total} found).',
    cycle: 'Two boxes here use each other. Click one of the lines that goes both ways.',
    hint: 'Hint', skip: 'Skip', show: 'Show me', next: 'Next', again: 'Another round', done: 'Done',
    hintOwner1: 'Its handler is {handler}.', hintOwnerFile: 'The route is declared in {file}.',
    hintImpact1: 'Click {name} first: its lines light up. Follow the arrows that end at it.', hintImpact2: 'Look for arrows that point at {name}; the box at the other end uses it.',
    hintCycle1: 'Hover a box: its lines light up with dots running the way of each call. Find two boxes with dots running both ways.', hintCycle2: 'One end of such a pair is {name}.',
    'not-owner': 'Not this one: {name} does not declare that route.', 'not-user': 'Not this one: no arrow goes from {name} to the component.',
    itself: 'That is the component itself. Which boxes point at it?', 'one-way': 'This line goes one way only.',
    'want-box': 'Click a box, not a line.', 'want-line': 'Click a line, not a box.', againFound: 'Already found.',
    rightOwner: 'Right: {name} declares it.', declaredAt: 'Declared at {file}:{line}', calls: '{n} calls from the other side were matched to it.',
    foundOne: 'Yes, {name} uses it.', rightImpact: 'All found: {names}.', rightCycle: 'Right: {a} and {b} use each other ({ab} one way, {ba} the other). A change on either side can break the other, so they are hard to change apart.', places: '{n} places',
    shown: 'Answer: {answer}.', summary: 'Round over: {right} of {total} on your own{hinted}.', hinted: ', {n} with a hint', none: 'This drawing has nothing to ask yet: open a view with more components (Focus: Show all).',
    basis: 'Every answer is read from this snapshot: the routes declared in the code and the lines of the drawing.',
  },
  {
    title: 'Tự kiểm tra', of: '{n} / {total}', close: 'Dừng thử thách',
    owner: 'Thành phần nào trả lời {route}? Bấm vào ô của nó.',
    impact: 'Bạn sắp sửa {name}. Những ô nào dùng nó và có thể hỏng theo? Bấm từng ô (đã tìm {found} / {total}).',
    cycle: 'Ở đây có hai ô dùng lẫn nhau. Bấm vào một đường nối đi cả hai chiều.',
    hint: 'Gợi ý', skip: 'Bỏ qua', show: 'Xem đáp án', next: 'Tiếp', again: 'Lượt mới', done: 'Xong',
    hintOwner1: 'Hàm xử lý của nó là {handler}.', hintOwnerFile: 'Route được khai báo trong {file}.',
    hintImpact1: 'Bấm vào {name} trước: các đường nối của nó sẽ sáng lên. Lần theo các mũi tên chỉ vào nó.', hintImpact2: 'Tìm các mũi tên chỉ vào {name}; ô ở đầu kia là ô dùng nó.',
    hintCycle1: 'Rê chuột lên một ô: đường nối sáng lên, chấm chạy theo chiều lời gọi. Tìm hai ô có chấm chạy cả hai chiều.', hintCycle2: 'Một đầu của cặp đó là {name}.',
    'not-owner': 'Chưa đúng: {name} không khai báo route đó.', 'not-user': 'Chưa đúng: không có mũi tên nào đi từ {name} tới thành phần đó.',
    itself: 'Đó là chính thành phần ấy. Những ô nào chỉ vào nó?', 'one-way': 'Đường này chỉ đi một chiều.',
    'want-box': 'Hãy bấm vào một ô, không phải đường nối.', 'want-line': 'Hãy bấm vào một đường nối, không phải ô.', againFound: 'Đã tìm rồi.',
    rightOwner: 'Đúng: {name} khai báo route này.', declaredAt: 'Khai báo ở {file}:{line}', calls: '{n} lời gọi từ phía bên kia khớp với nó.',
    foundOne: 'Đúng, {name} dùng nó.', rightImpact: 'Đã tìm đủ: {names}.', rightCycle: 'Đúng: {a} và {b} dùng lẫn nhau (chiều đi {ab}, chiều về {ba}). Sửa một bên có thể làm hỏng bên kia, nên khó tách riêng hai phần này.', places: '{n} chỗ',
    shown: 'Đáp án: {answer}.', summary: 'Hết lượt: tự làm đúng {right} / {total}{hinted}.', hinted: ', {n} câu có gợi ý', none: 'Sơ đồ này chưa có gì để hỏi: hãy mở góc nhìn có nhiều thành phần hơn (Focus: Hiện tất cả).',
    basis: 'Mọi đáp án đều đọc từ snapshot này: các route khai báo trong mã và các đường nối của sơ đồ.',
  },
);

/** The card over the drawing: the question, what the last click meant, hints, and the evidence once answered. */
export function ChallengeCard({ game, view, names, sourceLink, onClose }: { game: ChallengeGame; view: ComponentView; names: (id: string) => string; sourceLink?: SourceLink; onClose: () => void }) {
  const m = useMessages(MESSAGES);
  const { list, current, state } = game;
  const total = list.length;
  const rel = (id: string) => view.relationships.find(r => r.id === id);
  // The line's own words when they count ("15 file pairs"), else how many places the analysis found.
  const amount = (r: { label: string; evidenceCount: number }) => /\d/.test(r.label) ? r.label : m('places', { n: r.evidenceCount });
  const shell = (body: React.ReactNode) => <section aria-label={m('title')} aria-live="polite" className="absolute left-3 top-3 z-20 w-[22rem] max-w-[calc(100%-1.5rem)] rounded-lg border border-[var(--at-accent)] bg-[var(--at-solid)] p-3 text-sm shadow-lg">
    <header className="mb-2 flex items-center gap-2">
      <Target size={15} className="text-[var(--at-accent)]" aria-hidden />
      <strong className="text-[var(--at-text-strong)]">{m('title')}</strong>
      {current && <span className="at-caption text-[var(--at-muted)]">{m('of', { n: state.index + 1, total })}</span>}
      <Button size="small" type="text" className="ml-auto" icon={<X size={14} />} aria-label={m('close')} title={m('close')} onClick={onClose} />
    </header>
    {body}
  </section>;

  if (!total) return shell(<p className="text-[var(--at-muted)]">{m('none')}</p>);
  if (!current) {
    const right = state.results.filter(r => r.solved).length;
    const hinted = state.results.filter(r => r.solved && r.hints > 0).length;
    return shell(<>
      <p>{m('summary', { right, total, hinted: hinted ? m('hinted', { n: hinted }) : '' })}</p>
      <div className="mt-3 flex gap-2"><Button size="small" type="primary" onClick={game.again}>{m('again')}</Button><Button size="small" onClick={onClose}>{m('done')}</Button></div>
    </>);
  }

  const question = current.kind === 'owner' ? m('owner', { route: `${current.route.method} ${current.route.path}` })
    : current.kind === 'impact' ? m('impact', { name: names(current.target), found: state.found.length, total: current.answers.length })
    : m('cycle');
  const hints: string[] = current.kind === 'owner'
    ? [current.route.handler ? m('hintOwner1', { handler: current.route.handler }) : m('hintOwnerFile', { file: current.route.file.split('/').pop() ?? current.route.file }), m('hintOwnerFile', { file: current.route.file })]
    : current.kind === 'impact' ? [m('hintImpact1', { name: names(current.target) }), m('hintImpact2', { name: names(current.target) })]
    : [m('hintCycle1'), m('hintCycle2', { name: names(rel(current.answers[0])?.source ?? '') })];
  const last = state.last;
  const done = !!last?.done || state.revealed;
  const feedback = (() => {
    if (!last || state.revealed) return null;
    const clicked = last.found[last.found.length - 1];
    if (last.status === 'wrong') {
      const name = names(state.lastPick ?? '');
      return <p className="text-[var(--at-warning,#d97706)]">{m(last.reason, { name })}</p>;
    }
    if (last.status === 'again') return <p className="text-[var(--at-muted)]">{m('againFound')}</p>;
    if (current.kind === 'impact' && !last.done) return <p className="text-[var(--at-success,#16a34a)]">{m('foundOne', { name: names(clicked) })}</p>;
    return null;
  })();
  const evidence = (() => {
    if (!done) return null;
    if (current.kind === 'owner') {
      const href = sourceLink?.(current.route.file, current.route.line);
      const at = m('declaredAt', { file: current.route.file, line: current.route.line });
      return <div className="space-y-1">
        <p className="flex items-start gap-1.5"><Check size={14} className="mt-0.5 shrink-0 text-[var(--at-success,#16a34a)]" aria-hidden />{state.revealed ? m('shown', { answer: names(current.answer) }) : m('rightOwner', { name: names(current.answer) })}</p>
        <p className="at-caption text-[var(--at-muted)]">{href ? <a href={href} target="_blank" rel="noreferrer" className="text-[var(--at-link)] underline">{at}</a> : at}{current.route.calls ? ` · ${m('calls', { n: current.route.calls })}` : ''}</p>
      </div>;
    }
    if (current.kind === 'impact') {
      const list = current.answers.map(a => {
        const r = view.relationships.find(x => x.source === a && x.target === current.target);
        // A label that already counts ("3 file pairs") is not followed by the count again.
        return `${names(a)}${r ? ` (${r.label}${r.evidenceCount && !/\d/.test(r.label) ? ` · ${r.evidenceCount}` : ''})` : ''}`;
      }).join(', ');
      return <p className="flex items-start gap-1.5"><Check size={14} className="mt-0.5 shrink-0 text-[var(--at-success,#16a34a)]" aria-hidden />{state.revealed ? m('shown', { answer: list }) : m('rightImpact', { names: list })}</p>;
    }
    const chosen = rel(state.revealed ? current.answers[0] : last!.found[0]);
    const back = chosen && view.relationships.find(r => r.source === chosen.target && r.target === chosen.source);
    return <p className="flex items-start gap-1.5"><Check size={14} className="mt-0.5 shrink-0 text-[var(--at-success,#16a34a)]" aria-hidden />
      {chosen && m('rightCycle', { a: names(chosen.source), b: names(chosen.target), ab: amount(chosen), ba: back ? amount(back) : '0' })}</p>;
  })();

  return shell(<>
    <p className="text-[var(--at-text-strong)]">{question}</p>
    {state.hints > 0 && !done && <ul className="mt-2 space-y-1">{hints.slice(0, state.hints).map(h => <li key={h} className="flex items-start gap-1.5 text-[var(--at-muted)]"><Lightbulb size={13} className="mt-0.5 shrink-0" aria-hidden />{h}</li>)}</ul>}
    <div className="mt-2 space-y-1">{feedback}{evidence}</div>
    <div className="mt-3 flex flex-wrap gap-2">
      {done ? <Button size="small" type="primary" onClick={game.next}>{m('next')}</Button> : <>
        <Button size="small" icon={<Lightbulb size={13} />} disabled={state.hints >= 2} onClick={game.hint}>{m('hint')}</Button>
        {state.hints >= 2 && <Button size="small" onClick={game.reveal}>{m('show')}</Button>}
        <Button size="small" type="text" onClick={game.next}>{m('skip')}</Button>
      </>}
    </div>
    <p className="mt-2 at-caption text-[var(--at-muted)]">{m('basis')}</p>
  </>);
}
