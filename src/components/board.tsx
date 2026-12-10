'use client';
import Link from 'next/link';
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Board as BoardT, RequestRow, SendResult } from '@/lib/repo';
import { ATTENDANCE_KINDS, OPTIONAL_KINDS, VACATING_KINDS, isVacantPost, needFor, CAN, type AttendanceKind } from '@/lib/rules';
import { addDays, currentShiftSeoul, factoryTeam, fmtKo, fmtShort, groupsOn, todaySeoul, type Shift } from '@/lib/shift';
import { ask } from '@/lib/ask';
import { groupColor, zoneColor } from '@/lib/colors';
import { useSession } from '@/lib/use-session';
import { MonthPicker } from '@/components/month-picker';

const FACTORIES = [[1, '1공장'], [2, '2공장']] as const;
type Popover = { kind: 'person'; postId: number; personId: number } | { kind: 'add'; postId: number } | { kind: 'vacancy'; postId: number } | { kind: 'line'; postId: number } | null;
type PostT = BoardT['posts'][number];

export function Board(): React.ReactElement {
  const [date, setDate] = useState(todaySeoul());
  const [shift, setShift] = useState<Shift>(currentShiftSeoul());
  const [factory, setFactory] = useState<number>(2);
  const [board, setBoard] = useState<BoardT | null>(null);
  const [pop, setPop] = useState<Popover>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [noCand, setNoCand] = useState<Record<number, boolean>>({}); // 마지막 요청에서 보낼 후보가 없었던 자리
  const [editing, setEditing] = useState<number | null>(null);
  const [needEdit, setNeedEdit] = useState<number | null>(null);
  const [cal, setCal] = useState(false);
  const [noteEdit, setNoteEdit] = useState(false);
  const [query, setQuery] = useState('');
  // 오늘 안 돌리는 라인(제품·사람 없음)은 처음부터 접어 둔다. 구역 머리의 「펼치기」로 열고, 고른 것은 브라우저에 기억한다.
  const [hideIdle, setHideIdle] = useState<boolean>(() => { try { return localStorage.getItem('lb_hide_idle') !== '0'; } catch { return true; } });
  const toggleIdle = (): void => { setHideIdle((v) => { try { localStorage.setItem('lb_hide_idle', v ? '0' : '1'); } catch { /* 저장 못 해도 동작 */ } return !v; }); };
  const popRef = useRef<HTMLDivElement>(null);
  const factoryFromUrl = useRef(false); // 처음 연 주소에 공장이 있었는지(링크로 들어온 경우 그 공장을 존중)

  const q = useMemo(() => `date=${date}&shift=${shift}&factory=${factory}`, [date, shift, factory]);
  // 주소에 날짜·근무·공장을 남겨 링크로 공유할 수 있게 한다. 브라우저 판(해시 주소)도 ?date=…&shift=…&factory=… 를 읽고, 해시는 그대로 둔다.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const d = sp.get('date'), sh = sp.get('shift'), f = Number(sp.get('factory'));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 첫 진입 때 주소의 값을 반영
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setDate(d); if (sh === '주간' || sh === '야간') setShift(sh); if (f === 1 || f === 2) { setFactory(f); factoryFromUrl.current = true; }
  }, []);
  useEffect(() => { window.history.replaceState(null, '', `?${q}${window.location.hash}`); }, [q]);

  const load = useCallback(async (): Promise<void> => {
    const r = await fetch(`/api/board?${q}`); if (r.ok) setBoard(await r.json());
  }, [q]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 조회 결과 반영
  useEffect(() => { load(); setPop(null); setNoteEdit(false); setNoCand({}); }, [load]);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), flash.length > 40 ? 5000 : 2500); return () => clearTimeout(t); }, [flash]);
  // 요청을 보낸 뒤 자동으로 열리는 말풍선이 화면 밖이면 보이게 끌어온다
  useEffect(() => { if (pop?.kind === 'vacancy') popRef.current?.scrollIntoView({ block: 'nearest' }); }, [pop]);
  useEffect(() => {
    function onDoc(e: MouseEvent): void { if (popRef.current && !popRef.current.contains(e.target as Node)) setPop(null); }
    function onKey(e: KeyboardEvent): void { if (e.key === 'Escape') { setPop(null); setCal(false); } }
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, []);

  async function act(body: Record<string, unknown>): Promise<BoardT | null> {
    setBusy(true);
    try {
      const r = await fetch('/api/board', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date, shift, factory, ...body }) });
      const data = await r.json();
      if (!r.ok) { setFlash(data.error ?? '실패'); return null; }
      setBoard(data); return data;
    } finally { setBusy(false); }
  }

  const byPost = useMemo(() => {
    const m = new Map<number, BoardT['assignments']>();
    for (const a of board?.assignments ?? []) { if (!m.has(a.post_id)) m.set(a.post_id, []); m.get(a.post_id)!.push(a); }
    return m;
  }, [board]);
  const reqByPost = useMemo(() => {
    const m = new Map<number, RequestRow[]>();
    for (const r of board?.requests ?? []) { if (!m.has(r.post_id)) m.set(r.post_id, []); m.get(r.post_id)!.push(r); }
    return m;
  }, [board]);
  const attByPerson = useMemo(() => new Map((board?.attendance ?? []).map((a) => [a.person_id, a])), [board]);
  const isVacant = (p: PostT): boolean => isVacantPost(p, byPost.get(p.id)?.length ?? 0);
  // 한 사람이 여러 라인을 같이 볼 수 있으니 인원은 사람 수로 센다
  const persons = useMemo(() => { const m = new Map<number, BoardT['assignments'][number]>(); for (const a of board?.assignments ?? []) if (!m.has(a.person_id)) m.set(a.person_id, a); return [...m.values()]; }, [board]);
  const total = persons.length;
  const men = persons.filter((a) => a.gender === 'M').length;
  const women = persons.filter((a) => a.gender === 'F').length;
  const vacantCount = board?.posts.filter(isVacant).length ?? 0;
  const waiting = board?.requests.filter((r) => r.status === '발송').length ?? 0;
  const runningLines = board?.posts.filter((p) => p.kind === 'machine' && !p.unmanned && !p.stopped && (p.product || (byPost.get(p.id)?.length ?? 0) > 0)).length ?? 0;
  const stoppedCount = board?.posts.filter((p) => p.stopped).length ?? 0;
  const groups = useMemo(() => {
    const out: { name: string; posts: PostT[] }[] = [];
    for (const p of board?.posts ?? []) { const g = p.zone || '라인'; const last = out[out.length - 1]; if (last && last.name === g) last.posts.push(p); else out.push({ name: g, posts: [p] }); }
    return out;
  }, [board]);
  // 확정은 반장이 그날 이 화면에서 한다(「확정 · 알림」).
  const session = useSession();
  const role = session?.kind === 'admin' ? session.role : undefined;
  const myFactory = session?.kind === 'admin' ? session.factory_id : null;
  // 라인에 누구를 세우는지는 그 공장 반장이 정한다. 관리자(팀장·담당자)는 부서 단위까지만 정하고 이 표는 보기만 한다.
  // 결근 기록과 대체 요청은 관리자도 할 수 있다. 확정은 「알림을 보낸 상태」일 뿐 잠그지 않는다(확정 뒤 고치면 그 사람에게 변경 알림).
  const locked = !CAN.place(role, myFactory, factory);
  // 반장은 주소에 공장이 없으면 자기 공장 표로 연다
  useEffect(() => {
    if (!myFactory || factoryFromUrl.current) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 로그인 정보가 온 뒤 한 번
    setFactory(myFactory);
  }, [myFactory]);

  /** 빈 자리 전부에 대체 요청. 표에 바로 넣지 않는다. 수락한 사람이 들어간다. */
  async function requestAll(): Promise<void> {
    const d = await act({ action: 'request_all' });
    if (!d) return;
    const r = d as BoardT & { lines: number; sent: number; noCand: string[]; skipped: number };
    const nc = r.noCand.length ? ` 후보가 없는 라인: ${r.noCand.join(', ')} → 「+」에서 직접 넣으세요.` : '';
    setFlash(r.lines === 0
      ? (r.skipped ? '빈 자리마다 이미 요청이 나가 있습니다. 답을 기다리는 중입니다.' : '요청 보낼 빈 자리가 없습니다.')
      : `${r.lines}개 라인에 요청 ${r.sent}건을 보냈습니다. 수락한 사람이 표에 들어갑니다.${nc}`);
  }
  /** 그날 출근자 중에서 빈 라인을 채운다 (월 근무표 짜기와 같은 규칙). 사람이 직접 넣은 자리는 그대로. */
  async function generateDay(): Promise<void> {
    const d = await act({ action: 'generate_day', mode: 'fill' });
    if (!d) return;
    const r = d as BoardT & { filled: number; vacant: { code: string; missing: number }[]; unplaced: string[]; skippedWaiting: number; noPlan: boolean };
    if (r.noPlan) { setFlash('이 날은 생산 계획이 없습니다. 월 근무표에서 계획을 올리거나, 라인에 제품·필요 인원을 먼저 적어 주세요.'); return; }
    const v = r.vacant.length ? ` 못 채운 자리: ${r.vacant.map((x) => `${x.code} ${x.missing}명`).join(', ')} → 「빈 자리 요청 보내기」로 쉬는 조에 요청하세요.` : '';
    const w = r.skippedWaiting ? ` 대체 요청을 기다리는 자리 ${r.skippedWaiting}곳은 건드리지 않았습니다.` : '';
    const u = r.unplaced.length ? ` 자리 없는 출근자 ${r.unplaced.length}명: ${r.unplaced.join(', ')} → 라인을 더 돌리거나 「+」로 직접 넣으세요.` : '';
    setFlash(r.filled === 0 ? (r.vacant.length ? `채울 출근자가 없습니다.${v}${w}${u}` : `채울 빈 자리가 없습니다.${w || ' 제품이나 필요 인원을 먼저 적어 주세요.'}${u}`) : `${r.filled}명을 자동 배치했습니다.${v}${w}${u}`);
  }

  /** 반장: 이 날 배치 확정 · 근무자 알림 */
  async function confirmDay(): Promise<void> {
    if (!(await ask(`${fmtKo(date)} ${shift} ${factory}공장 배치를 확정하고, 선 사람 ${total}명에게 라인을 알립니다.`, { ok: '확정 · 알림' }))) return;
    const d = await act({ action: 'confirm' });
    if (d) setFlash(`확정했습니다. 알림 ${(d as BoardT & { notified: number }).notified}건을 보냈습니다.`);
  }
  /** 요청을 보낸 뒤: 누구에게 갔는지 띄우고, 그 자리 말풍선을 열어 한 명씩 취소할 수 있게 한다. */
  function afterSend(p: PostT, d: BoardT, prefix = ''): void {
    const r = d as BoardT & SendResult;
    const names = (r.candidates ?? []).map((c) => c.name);
    if (names.length === 0) { setNoCand((m) => ({ ...m, [p.id]: true })); setFlash(`${prefix}${p.code} 보낼 후보가 없습니다. 직접 넣어 주세요.`); setPop({ kind: 'vacancy', postId: p.id }); return; }
    setNoCand((m) => ({ ...m, [p.id]: false }));
    setFlash(`${prefix}${names.join(' · ')}에게 요청`);
    setPop({ kind: 'vacancy', postId: p.id });
  }
  async function attend(p: PostT, personId: number, name: string, kind: AttendanceKind, count: number): Promise<void> {
    setPop(null);
    let request = VACATING_KINDS.includes(kind);
    if (request) {
      const need = needFor(p, count), left = count - 1;
      // 팀장이 보낸 사람 중 아직 라인에 안 선 사람이 있으면 쉬는 조에 요청하기 전에 그 안에서 먼저 채운다
      const idle = board?.crew.decided ? board.crew.members.filter((m) => !m.placed && m.id !== personId) : [];
      if (left >= need && need > 0) request = await ask(`${name} ${kind}. 남은 ${left}명으로 필요 인원 ${need}명이 찹니다. 그래도 요청을 보낼까요?`, { ok: '요청 보내기', cancel: '기록만' });
      else if (idle.length > 0) {
        if (await ask(`${name} ${kind}. 받은 인원 중 아직 라인에 안 선 사람이 ${idle.length}명 있습니다. 그중에서 ${p.code}에 넣을까요?`, { ok: '받은 인원에서 넣기', cancel: '쉬는 조에 요청' })) {
          const d = await act({ action: 'attend', postId: p.id, personId, kind, request: false });
          if (!d) return;
          setFlash(`${name} ${kind} 표시했습니다. ${p.code}에 넣을 사람을 고르세요`);
          setQuery(''); setPop({ kind: 'add', postId: p.id });
          return;
        }
      } else if (!(await ask(`${name} ${kind} 처리하고 후보 3명에게 요청을 보냅니다.`))) return;
    }
    if (OPTIONAL_KINDS.includes(kind)) request = await ask(`${name} ${kind}로 표시합니다. 대체 요청도 보낼까요?`, { ok: '요청 보내기', cancel: '기록만' });
    const d = await act({ action: 'attend', postId: p.id, personId, kind, request });
    if (!d) return;
    if (request) afterSend(p, d); else setFlash(`${name} ${kind} 표시했습니다`);
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 머리: 날짜 · 근무 · 공장 / 동작 */}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div>
          <div className="flex items-center gap-1 -ml-2">
            <button aria-label="전날" onClick={() => setDate(addDays(date, -1))} className="h-9 w-9 rounded-md text-ink-3 hover:bg-white hover:text-ink text-lg">‹</button>
            <span className="relative">
              <button onClick={() => setCal((v) => !v)} aria-haspopup="dialog" aria-expanded={cal} aria-label={`날짜 고르기, 지금 ${fmtKo(date)}`} className="h-9 px-1 inline-flex items-center gap-2 rounded-md hover:bg-white">
                <h1 className="text-[28px] font-bold tracking-tight leading-none m-0">{fmtKo(date)}</h1>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-ink-3"><path d="M6 9l6 6 6-6" /></svg>
              </button>
              {cal && <MonthPicker date={date} shift={shift} factory={factory} onPick={setDate} onClose={() => setCal(false)} />}
            </span>
            <button aria-label="다음날" onClick={() => setDate(addDays(date, 1))} className="h-9 w-9 rounded-md text-ink-3 hover:bg-white hover:text-ink text-lg">›</button>
          </div>
          <div className="mt-1.5 text-sm text-ink-2 flex flex-wrap items-center gap-x-2">
            {board?.status === '확정'
              ? <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded font-semibold text-ok bg-ok-bg"><i className="w-1.5 h-1.5 rounded-full bg-ok" />확정됨 · 알림 보냄{board?.confirmed_at && <span className="font-normal"> {board.confirmed_at.slice(5, 16)}</span>}</span>
              : <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded font-semibold text-ink-2 bg-chip"><i className="w-1.5 h-1.5 rounded-full bg-ink-3" />작성 중</span>}
            {board && <>
              <span>근무 <b className="text-ink">{total}</b>명{(men || women) ? <span className="text-ink-3"> (남 {men} · 여 {women})</span> : null}</span>
              <span>가동 <b className="text-ink">{runningLines}</b>라인</span>
              {stoppedCount > 0 && <span className="inline-flex items-center h-6 px-2 rounded bg-chip text-ink-2">부동 <b className="ml-1 text-ink">{stoppedCount}</b></span>}
              {vacantCount > 0 && <span className="inline-flex items-center h-6 px-2 rounded bg-vac text-white font-semibold">비어 있음 {vacantCount}</span>}
              {waiting > 0 && <span className="inline-flex items-center h-6 px-2 rounded bg-wait-bg text-wait font-semibold">요청 대기 {waiting}</span>}
            </>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Seg value={shift} options={[['주간', '주간'], ['야간', '야간']]} onChange={(v) => setShift(v as Shift)} />
          <Seg value={String(factory)} options={FACTORIES.map(([id, n]) => [String(id), n])} onChange={(v) => setFactory(Number(v))} />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2 whitespace-nowrap">
          <ExportMenu items={[
            { href: `/print?${q}`, label: '인쇄', sub: '이 표를 A4 한 장으로', blank: true },
            { href: `/notice?date=${date}&shift=${shift}`, label: '배치 안내문', sub: shift === '야간' ? '오늘 야간 → 다음날 주간, 부서별' : '이 주간 근무, 부서별', blank: true },
            { href: `/api/board/export?${q}`, label: '엑셀 파일', sub: '이 표를 .xlsx로 내려받기' },
          ]} />
          <button onClick={requestAll} disabled={busy || vacantCount === 0} title="필요 인원보다 적은 라인마다 후보에게 대체 요청을 보냅니다" className="h-11 px-4 rounded-md border border-brand/30 bg-white text-[15px] font-semibold text-brand hover:border-brand hover:bg-brand-soft disabled:opacity-40">빈 자리 요청 보내기{vacantCount > 0 ? ` ${vacantCount}` : ''}</button>
          {!locked && board && board.status !== '확정' && total > 0 && <button onClick={confirmDay} disabled={busy} title="이 날 배치를 확정하고 근무자에게 어느 라인인지 알림을 보냅니다. 확정 뒤 바꾸면 그 사람에게 변경 알림이 갑니다." className="h-11 px-4 rounded-md bg-ok text-white text-[15px] font-semibold hover:brightness-95 disabled:opacity-40">확정 · 알림</button>}
          {!locked && <button onClick={generateDay} disabled={busy || vacantCount === 0 || board?.status === '확정'} title={board?.status === '확정' ? '확정된 표는 자동 배치하지 않습니다. 사람을 바꾸려면 직접 고치세요.' : vacantCount === 0 ? '빈 자리가 없어 채울 것이 없습니다. 라인 인원을 늘리거나 제품을 적으면 켜집니다.' : '팀장님이 이 공장으로 보낸 그날 인원(안 나눴으면 소속 공장 출근자) 중에서 비어 있는 라인을 숙련도·경험·형평 기준으로 채웁니다. 쉬는 조는 쓰지 않습니다.'} className="h-11 px-4 rounded-md border border-line bg-white text-[15px] font-semibold text-ink hover:border-ink-3 disabled:opacity-40">이 날 자동 배치{vacantCount > 0 ? ` ${vacantCount}` : ''}</button>}
        </div>
      </div>

      {locked && session && <div role="note" className="-mt-1 rounded-lg border border-line bg-white px-4 py-2.5 text-[14px] text-ink-2"><b className="text-ink">보기 전용</b><span className="ml-2">라인 배치와 확정은 {factory}공장 반장님이 합니다. 결근 기록과 대체 요청은 여기서도 할 수 있습니다.{CAN.manage(role) ? <> 공장별 인원은 <Link href="/staffing" className="text-brand underline">인원 과부족</Link>에서 나눕니다.</> : null}</span></div>}
      {/* 표 + 오른쪽 요약 */}
      <div className="grid gap-5 items-start lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="bg-white border border-line rounded-xl overflow-visible min-w-0">
        <table className="w-full">
          <thead>
            <tr className="text-[13px] text-ink-3 border-b border-line">
              <th className="text-left font-medium pl-4 sm:pl-5 pr-2 sm:pr-3 py-2.5 w-20 sm:w-40">라인</th>
              <th className="text-left font-medium pr-2 sm:pr-3 py-2.5 w-24 sm:w-52">제품</th>
              <th className="text-left font-medium py-2.5">근무자</th>
              <th className="text-right font-medium pr-5 py-2.5 w-14 hidden sm:table-cell">인원</th>
            </tr>
          </thead>
          {groups.map((g) => {
            const isIdle = (p: PostT): boolean => p.kind === 'machine' && !p.unmanned && !p.stopped && !p.product && (byPost.get(p.id)?.length ?? 0) === 0 && !isVacantPost(p, 0);
            const idleCount = g.posts.filter(isIdle).length;
            const collapse = idleCount > 0 && hideIdle;
            const shown = collapse ? g.posts.filter((p) => !isIdle(p)) : g.posts;
            return (
            <tbody key={g.name}>
              <tr><td colSpan={4} className="pl-4 sm:pl-5 pr-4 pt-3 pb-1.5" style={{ background: zoneColor(g.name).band }}><div className="flex items-center gap-3 text-[13px] font-bold" style={{ color: zoneColor(g.name).ink }}>{g.name}<span className="font-normal text-ink-2">{g.posts.filter((p) => (byPost.get(p.id)?.length ?? 0) > 0).length ? `${g.posts.reduce((n, p) => n + (byPost.get(p.id)?.length ?? 0), 0)}명` : ''}</span>
                {idleCount > 0 && <button type="button" onClick={toggleIdle} aria-expanded={!hideIdle} className="font-normal text-ink-2 underline-offset-2 hover:underline hover:text-ink">{collapse ? `쉬는 라인 ${idleCount}개 접힘 · 펼치기` : `쉬는 라인 ${idleCount}개 · 접기`}</button>}
              </div></td></tr>
              {shown.map((p) => {
                const ppl = byPost.get(p.id) ?? [];
                const reqs = reqByPost.get(p.id) ?? [];
                const open = reqs.filter((r) => r.status === '발송').length;
                const vacant = isVacant(p);
                const need = needFor(p, ppl.length);
                const machine = p.kind === 'machine';
                const unmanned = Number(p.unmanned) === 1, stopped = Number(p.stopped) === 1;
                const idle = machine && !unmanned && !stopped && !p.product && ppl.length === 0 && !vacant;
                return (
                  <tr key={p.id} className={`border-t border-line-2 ${vacant ? 'bg-vac-bg' : ''} ${idle || stopped ? 'text-ink-3' : ''} ${stopped ? 'bg-ground/60' : ''}`}>
                    <td className="pl-4 sm:pl-5 pr-2 sm:pr-3 py-2.5 align-middle">
                      <div className="relative flex items-center gap-2 sm:gap-2.5">
                        <i className="w-1.5 h-6 rounded-full shrink-0" style={{ background: vacant ? '#c8362b' : stopped || idle ? '#e3e7ee' : zoneColor(p.zone).ink }} aria-hidden />
                        <button disabled={locked} onClick={() => setPop({ kind: 'line', postId: p.id })} className="text-left disabled:cursor-default">
                          <div className={`text-[16px] sm:text-[17px] font-bold leading-5 ${idle || stopped ? 'text-ink-3' : ''}`} style={idle || stopped ? undefined : { color: vacant ? '#c8362b' : zoneColor(p.zone).ink }}>{p.code}{stopped && <span className="ml-1.5 text-[12px] font-semibold text-ink-2 bg-chip px-1.5 rounded">부동</span>}{unmanned && <span className="ml-1.5 text-[12px] font-normal text-ink-3">무인</span>}{Number(p.fixed) === 1 && <span className="ml-1.5 text-[12px] font-normal text-ink-3">직책</span>}</div>
                          {!machine && <div className="text-[13px] text-ink-3 leading-4">{p.name}</div>}
                        </button>
                        {pop?.kind === 'line' && pop.postId === p.id && (
                          <Pop ref={popRef}>
                            <div className="px-3 pt-2 pb-1.5 text-xs text-ink-3 border-b border-line-2">{p.name}{unmanned ? ' · 무인 라인' : ''}</div>
                            {machine && !unmanned && <PopBtn onClick={() => { setPop(null); act({ action: 'stop', postId: p.id, stopped: !stopped }).then((d) => d && setFlash(stopped ? `${p.code} 부동을 풀었습니다` : `${p.code} 부동. 이 라인 인원을 다른 자리로 옮기세요.`)); }}>{stopped ? '부동 해제' : '라인 부동 (세움)'}</PopBtn>}
                            {machine && <PopBtn onClick={() => { setPop(null); setEditing(p.id); }}>제품 바꾸기</PopBtn>}
                            <PopBtn onClick={() => { setPop({ kind: 'add', postId: p.id }); setQuery(''); }}>사람 넣기</PopBtn>
                          </Pop>
                        )}
                      </div>
                    </td>
                    <td className="pr-2 sm:pr-3 py-2.5 align-middle">
                      {machine && (editing === p.id
                        ? <input autoFocus defaultValue={p.product ?? ''} onBlur={async (e) => { setEditing(null); if (e.target.value !== (p.product ?? '')) await act({ action: 'product', postId: p.id, product: e.target.value }); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className="w-full h-8 px-2 border border-brand rounded-md text-[15px]" aria-label={`${p.code} 제품`} />
                        : <button disabled={locked} onClick={() => setEditing(p.id)} className={`h-8 -mx-2 px-2 rounded-md text-left text-[14px] sm:text-[15px] hover:bg-ground disabled:cursor-default truncate max-w-full ${p.product ? (stopped ? 'line-through text-ink-3' : 'font-medium') : 'text-ink-3'}`}>{p.product ?? '—'}</button>)}
                    </td>
                    <td className="py-2 align-middle">
                      <div className="relative flex flex-wrap items-center gap-1.5 whitespace-nowrap">
                        {ppl.map((a) => {
                          const att = attByPerson.get(a.person_id);
                          const away = a.home_factory_id && a.home_factory_id !== factory;
                          return (
                          <span key={a.id} className="relative">
                            <button data-chip="person" onClick={() => setPop({ kind: 'person', postId: p.id, personId: a.person_id })}
                              className={`h-8 px-3 rounded-[5px] text-sm font-semibold text-white disabled:cursor-default hover:brightness-110 ${a.source === '자동' ? 'ring-2 ring-inset ring-white/60' : a.source === '대체' ? 'ring-2 ring-inset ring-white/70' : ''}`}
                              style={{ background: a.source === '대체' ? '#2a9d6f' : groupColor(a.grp, a.work_type).ink, outline: a.source === '자동' ? '2px dashed rgba(255,255,255,.7)' : undefined, outlineOffset: '-3px' }}
                              title={`${groupColor(a.grp, a.work_type).label || a.grp}${a.source === '대체' ? ' · 대체 투입' : a.source === '자동' ? ' · 자동 배치' : ''}`}>
                              {a.name}{a.source === '대체' ? <span className="ml-1 text-[11px] font-normal text-white/85">대체</span> : null}{away ? <span className="ml-1 text-[11px] font-normal text-white/80">{a.home_factory_id}공장</span> : null}{att && <span className="ml-1 text-[11px] font-bold bg-white/90 text-vac px-1 rounded">{att.kind}</span>}
                            </button>
                            {pop?.kind === 'person' && pop.postId === p.id && pop.personId === a.person_id && (
                              <Pop ref={popRef} wide>
                                {a.reason && <div className="px-3 pt-2 text-xs text-brand">자동 배치 · {a.reason}</div>}
                                <div className="px-3 pt-2 pb-1.5 text-xs text-ink-3 border-b border-line-2">{[a.affiliation, a.unit, a.gender === 'M' ? '남' : a.gender === 'F' ? '여' : null].filter(Boolean).join(' · ') || '정보 없음'}{away ? ` · ${a.home_factory_id}공장 소속(지원)` : ''}</div>
                                <div className="grid grid-cols-2">
                                  {ATTENDANCE_KINDS.map((k) => <PopBtn key={k} onClick={() => attend(p, a.person_id, a.name, k, ppl.length)} muted={att?.kind === k}>{k === '결근' ? '결근 처리' : k}{att?.kind === k ? ' ✓' : ''}</PopBtn>)}
                                </div>
                                <div className="border-t border-line-2">
                                  {att && <PopBtn muted onClick={() => { setPop(null); act({ action: 'attend', postId: null, personId: a.person_id, kind: null }); }}>근태 표시 지우기</PopBtn>}
                                  {!locked && <PopBtn onClick={async () => { setPop(null); const d = await act({ action: 'remove', postId: p.id, personId: a.person_id }); if (d && (d as BoardT & { stopped?: boolean }).stopped) setFlash(`${p.code} 인원이 없어 오늘은 안 돌리는 라인(부동)으로 표시했습니다. 되돌리려면 라인 번호 → 부동 해제`); }}>빼기 (다른 자리로)</PopBtn>}
                                </div>
                              </Pop>
                            )}
                          </span>
                          );
                        })}
                        {unmanned && ppl.length === 0 && <span className="text-[13px] text-ink-3">자동 운전 · 설비관리가 봄</span>}
                        {vacant && (
                          <span className="relative">
                            <button data-chip="vacant" onClick={() => setPop({ kind: 'vacancy', postId: p.id })} className="h-8 px-3 rounded-md bg-white border border-vac/40 text-vac text-sm font-semibold hover:border-vac">
                              비어 있음{need > 1 && <span className="font-normal"> {ppl.length}/{need}</span>}{open > 0 && <span className="font-normal text-ink-2"> · 요청 {open}</span>}{reqs.some((r) => r.status === '거절') && open === 0 && <span className="font-normal text-ink-2"> · 응답 없음</span>}
                            </button>
                            {pop?.kind === 'vacancy' && pop.postId === p.id && (
                              <Pop ref={popRef}>
                                {reqs.length === 0 && !noCand[p.id] && <div className="px-3 h-8 flex items-center text-sm text-ink-2">아직 요청 전</div>}
                                {noCand[p.id] && <div className="px-3 py-2 text-sm text-vac leading-snug"><b>후보 없음</b><br /><span className="text-ink-2">{open > 0 ? `더 보낼 사람이 없습니다. 대기 중인 ${open}명의 답을 기다리거나 직접 넣으세요.` : '오늘 쉬는 조에 이 공장 경험자가 더 없습니다.'}</span></div>}
                                {reqs.map((r) => (
                                  <div key={r.id} className="px-3 h-8 text-sm flex items-center gap-2"><span className="font-medium w-14 shrink-0 truncate">{r.name}</span><StatusTag status={r.status} />
                                    {r.status === '발송' && <button onClick={() => act({ action: 'cancel_requests', postId: p.id, requestId: r.id }).then((d) => d && setFlash(`${r.name} 요청 취소`))} className="h-6 px-2 rounded text-[12px] font-semibold text-vac border border-vac/40 hover:bg-vac-bg shrink-0">취소</button>}</div>
                                ))}
                                {reqs.length === 0 && !noCand[p.id] && <div className="border-t border-line-2 mt-0.5 pt-0.5"><PopBtn compact onClick={async () => { setPop(null); const d = await act({ action: 'send', postId: p.id }); if (d) afterSend(p, d); }}>후보에게 요청</PopBtn></div>}
                                {noCand[p.id] && !locked && !unmanned && <div className="border-t border-line-2 mt-0.5 pt-0.5"><PopBtn compact onClick={() => { setPop({ kind: 'add', postId: p.id }); setQuery(''); }}>직접 넣기 (이름 검색)</PopBtn></div>}
                              </Pop>
                            )}
                          </span>
                        )}
                        {!locked && !unmanned && (
                          <span className="relative">
                            <button data-chip="add" aria-label={`${p.code}에 이름 추가`} onClick={() => { setPop({ kind: 'add', postId: p.id }); setQuery(''); }} className={`h-8 w-8 rounded-md text-ink-3 hover:bg-chip hover:text-ink ${ppl.length === 0 && !vacant ? 'border border-dashed border-line' : ''}`}>+</button>
                            {pop?.kind === 'add' && pop.postId === p.id && (
                              <Pop ref={popRef} wide>
                                <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="후보를 누르면 요청 · 이름을 쳐서 Enter면 바로 넣기" aria-label="이름 검색" autoComplete="off" spellCheck={false}
                                  onKeyDown={async (e) => { if (e.key === 'Enter' && query.trim()) { setPop(null); const d = await act({ action: 'add', postId: p.id, name: query.trim() }); if (d && !(d.assignments.some((a) => a.post_id === p.id && a.name === query.trim().replace(/\s+/g, '')))) setFlash('추가하지 못했습니다'); } }}
                                  className="mx-2 mt-2 mb-1 h-9 px-2.5 border border-line rounded-md w-[calc(100%-16px)] text-sm focus:border-brand" />
                                {board!.crew.decided && board!.crew.members.filter((m) => !m.placed && (!query || m.name.includes(query.replace(/\s+/g, '')))).slice(0, 8).map((m) => (
                                  <PopBtn key={`c${m.id}`} onClick={async () => { setPop(null); const d = await act({ action: 'add', postId: p.id, personId: m.id }); if (d) setFlash(`${m.name}님을 ${p.code}에 넣었습니다`); }}>
                                    <span className="flex items-center w-full"><span className="font-medium">{m.name}</span><span className="ml-2 text-xs text-ink-3">받은 인원 · 아직 라인 없음</span><span className="ml-auto pl-4 text-xs text-ok font-semibold">바로 넣기</span></span>
                                  </PopBtn>
                                ))}
                                {(board!.suggestions[p.id] ?? []).filter((s) => !(board!.crew.decided && board!.crew.members.some((m) => m.id === s.id && !m.placed))).filter((s) => !query || s.name.includes(query.replace(/\s+/g, ''))).slice(0, 8).map((s) => (
                                  <PopBtn key={s.id} onClick={async () => { setPop(null); const d = await act({ action: 'send', postId: p.id, personId: s.id }); if (d) afterSend(p, d); }}>
                                    <span className="flex items-center w-full"><span className="font-medium">{s.name}</span><span className="ml-2 text-xs text-ink-3">{s.affiliation} · {s.hint}</span><span className="ml-auto pl-4 text-xs text-brand">요청 보내기</span></span>
                                  </PopBtn>
                                ))}
                                {query.trim() && (
                                  <PopBtn onClick={() => { setPop(null); act({ action: 'add', postId: p.id, name: query.trim() }); }}>‘{query.trim()}’ 바로 넣기 <span className="ml-1 text-xs text-ink-3">(요청 없이 · 명단에 없으면 임시로 추가)</span></PopBtn>
                                )}
                              </Pop>
                            )}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="pr-3 py-2.5 text-right text-sm align-middle hidden sm:table-cell">
                      {needEdit === p.id
                        ? <input autoFocus type="number" min={0} max={20} defaultValue={need} aria-label={`${p.code} 필요 인원`} onBlur={async (e) => { setNeedEdit(null); const v = e.target.value === '' ? null : Number(e.target.value); if (v !== need) await act({ action: 'need', postId: p.id, need: v }); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur(); }} className="h-8 w-14 rounded-md border border-line px-2 text-right text-sm" />
                        : <button disabled={locked || unmanned} title="필요 인원 바꾸기" aria-label={`${p.code} 인원 ${ppl.length}명, 필요 ${need}명`} onClick={() => setNeedEdit(p.id)} className={`h-8 px-2 rounded-md tabular-nums hover:bg-ground disabled:cursor-default disabled:hover:bg-transparent ${vacant ? 'text-vac font-semibold' : ppl.length ? 'text-ink-2' : 'text-ink-3'}`}>{need > 0 || ppl.length ? `${ppl.length}${ppl.length < need ? ` / ${need}` : ''}` : ''}</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            );
          })}
        </table>
        {!board && <div className="py-16 text-center text-ink-3">불러오는 중…</div>}
        {board && (
          <div className="px-4 sm:px-5 py-3 border-t border-line-2 text-[13px] flex items-start gap-3">
            <span className="text-ink-3 shrink-0 pt-0.5">비고</span>
            {noteEdit
              ? <input autoFocus defaultValue={board.note ?? ''} aria-label="비고" onBlur={async (e) => { setNoteEdit(false); if (e.target.value !== (board.note ?? '')) await act({ action: 'note', note: e.target.value }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className="flex-1 h-8 px-2 border border-brand rounded-md text-[13px]" />
              : <button disabled={locked} onClick={() => setNoteEdit(true)} className={`flex-1 text-left h-8 -mx-2 px-2 rounded-md hover:bg-ground disabled:cursor-default ${board.note ? 'text-ink' : 'text-ink-3'}`}>{board.note ?? '검수 강화, 결원 대응 같은 그날의 특이 사항'}</button>}
          </div>
        )}
        {board && board.assignments.length === 0 && board.posts.every((p) => !p.product) && (
          <div className="px-5 py-4 border-t border-line-2 bg-wait-bg/40 text-[14px]">
            <span className="font-semibold text-ink">받은 근무표가 없는 날입니다.</span>
            <span className="ml-2 text-ink-2">{CAN.manage(role) ? <><Link href="/month" className="text-brand underline">월 근무표</Link>에 생산 계획을 올리고 공장별 인원을 나누면 {factory}공장 반장님이 라인 배치를 짭니다.</> : <>위의 「이 날 자동 배치」를 누르면 팀장님이 보낸 인원으로 채워집니다. 라인의 「+」로 직접 넣을 수도 있습니다.</>}</span>
          </div>
        )}
        {board?.copied_from && board.status === '초안' && board.assignments.every((a) => a.source === '복사') && (
          <div className="px-5 py-3 border-t border-line-2 text-[13px] text-ink-3">{board.copied_from} 표를 복사했습니다. 바뀐 곳만 고치고 확정하세요.</div>
        )}
      </div>
      <Rail board={board} date={date} shift={shift} factory={factory} onCancel={(r) => act({ action: 'cancel_requests', postId: r.post_id, requestId: r.id }).then((d) => d && setFlash(`${r.name} 요청 취소`))} />
      </div>
      <div role="status" aria-live="polite" className={`fixed top-20 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] bg-brand text-white text-sm px-4 py-2.5 rounded-lg shadow-lg ${flash ? '' : 'hidden'}`}>{flash}</div>
    </div>
  );
}

/** 오른쪽 요약: 오늘 대체 요청 현황·근태·근무조. */
/** 팀장이 이 공장으로 보낸 그날 인원. 반장은 이 사람들로 라인을 짠다. 아직 라인에 안 선 사람을 보여 준다. */
function CrewBox({ crew, factory }: { crew: BoardT['crew']; factory: number }): React.ReactElement {
  const idle = crew.members.filter((m) => !m.placed);
  return (
    <section className="bg-white border border-line rounded-xl">
      <h2 className="px-4 pt-3.5 pb-1 text-[15px] font-semibold">받은 인원{crew.decided && <span className="ml-1.5 font-normal text-ink-2">{crew.members.length}명 · 라인에 {crew.members.length - idle.length}명</span>}</h2>
      {!crew.decided
        ? <p className="px-4 pb-3.5 text-[14px] text-ink-2 break-keep">팀장님이 아직 이 교대 인원을 공장별로 나누지 않았습니다. 자동 배치는 {factory}공장 소속 출근자로 짭니다.</p>
        : <>
            <p className="px-4 pb-2 text-[13px] text-ink-3 break-keep">팀장님이 {factory}공장으로 보낸 사람입니다. 「이 날 자동 배치」는 이 사람들만 씁니다.</p>
            {idle.length > 0
              ? <div className="px-4 pb-3.5"><div className="text-[13px] text-ink-2 mb-1">아직 라인에 안 선 사람 {idle.length}명</div><div className="flex flex-wrap gap-1.5">{idle.map((m) => <span key={m.id} className="inline-flex items-center h-7 px-2 rounded text-[13px] font-semibold" style={{ background: groupColor(m.grp, m.work_type).bg, color: groupColor(m.grp, m.work_type).ink }}>{m.name}</span>)}</div></div>
              : <p className="px-4 pb-3.5 text-[14px] text-ok font-semibold">받은 사람이 모두 라인에 섰습니다.</p>}
          </>}
    </section>
  );
}

function Rail({ board, date, shift, factory, onCancel }: { board: BoardT | null; date: string; shift: Shift; factory: number; onCancel?: (r: RequestRow) => void }): React.ReactElement {
  // 팀마다 교대 달력이 하루씩 다르다: 1공장 표는 PET 달력, 2공장은 2공장 달력. 1공장 PE는 따로 한 줄 보인다.
  const team = factoryTeam(factory);
  const g = groupsOn(date, team), gt = groupsOn(addDays(date, 1), team), pe = factory === 1 ? groupsOn(date, 'PE') : null;
  const reqs = board?.requests ?? [];
  const byPost = new Map<string, RequestRow[]>();
  for (const r of reqs) { if (!byPost.has(r.post_code)) byPost.set(r.post_code, []); byPost.get(r.post_code)!.push(r); }
  const att = board?.attendance ?? [];
  return (
    <aside className="flex flex-col gap-5 lg:sticky lg:top-6">
      {board && <CrewBox crew={board.crew} factory={factory} />}
      <section className="bg-white border border-line rounded-xl">
        <h2 className="px-4 pt-3.5 pb-2 text-[15px] font-semibold">대체 요청</h2>
        {reqs.length === 0 ? <p className="px-4 pb-4 text-[14px] text-ink-2">이름을 누르고 「결근 처리」를 하면 후보 3명에게 요청이 나가고 여기에 답이 쌓입니다.</p> : (
          <ul className="px-4 pb-3 flex flex-col gap-3">
            {[...byPost.entries()].map(([code, list]) => (
              <li key={code}>
                <div className="text-[14px] font-semibold">{code}<span className="ml-2 font-normal text-ink-2">{list[0].vacated_name ? `${list[0].vacated_name} ${list[0].vacated_kind ?? '결근'}` : '빈 자리'}</span></div>
                <ul className="mt-1 flex flex-col">
                  {list.sort((a, b) => a.rank - b.rank).map((r) => (
                    <li key={r.id} className="flex items-center gap-2 h-7 text-[14px]"><span className="w-14 truncate">{r.name}</span><StatusTag status={r.status} />{r.status === '발송' && onCancel && <button onClick={() => onCancel(r)} className="h-6 px-2 rounded text-[12px] font-semibold text-vac border border-vac/40 hover:bg-vac-bg">취소</button>}<span className="ml-auto text-[13px] text-ink-3 tabular-nums">{r.sent_at.slice(11, 16)}</span></li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
      {att.length > 0 && (
        <section className="bg-white border border-line rounded-xl">
          <h2 className="px-4 pt-3.5 pb-2 text-[15px] font-semibold">오늘 근태</h2>
          <ul className="px-4 pb-3 flex flex-col gap-1 text-[14px]">{att.map((a) => <li key={a.person_id} className="flex gap-2"><span className="w-16 truncate">{a.name}</span><span className="text-vac font-semibold">{a.kind}</span>{a.note && <span className="text-ink-3 truncate">{a.note}</span>}</li>)}</ul>
        </section>
      )}
      <section className="bg-white border border-line rounded-xl">
        <h2 className="px-4 pt-3.5 pb-2 text-[15px] font-semibold">근무조</h2>
        <dl className="px-4 pb-3 grid grid-cols-[4.5rem_1fr] gap-y-1 text-[14px]">
          <dt className="text-ink-2">{fmtShort(date)}</dt><dd>주간 <b>{g.day}조</b> · 야간 <b>{g.night}조</b> · <span className="text-ink-2">휴무 {g.off}조</span></dd>
          <dt className="text-ink-2">{fmtShort(addDays(date, 1))}</dt><dd>주간 <b>{gt.day}조</b> · 야간 <b>{gt.night}조</b> · <span className="text-ink-2">휴무 {gt.off}조</span></dd>
          {pe && <><dt className="text-ink-2">PE 오늘</dt><dd>주간 <b>{pe.day}조</b> · 야간 <b>{pe.night}조</b> · <span className="text-ink-2">휴무 {pe.off}조</span></dd></>}
        </dl>
        <p className="px-4 pb-2 text-[13px] text-ink-3">{shift === '주간' ? `오늘 주간은 ${g.day}조 근무, ${g.off}조가 대체 1순위` : `오늘 야간은 ${g.night}조 근무, ${g.off}조가 대체 1순위`}</p>
        <div className="px-4 pb-3.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink-2">
          {(['A', 'B', 'C'] as const).map((x) => <span key={x} className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: groupColor(x).ink }} />{x}조</span>)}
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: groupColor(null, '주간고정').ink }} />주간고정</span>
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: groupColor(null, '임시').ink }} />임시</span>
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-ok" />대체 투입</span>
        </div>
      </section>
    </aside>
  );
}

/** 「내보내기 ▾」: 인쇄·배치 안내문·엑셀을 한 단추에 모은다. 바깥을 누르거나 Esc로 닫힌다. */
function ExportMenu({ items }: { items: { href: string; label: string; sub: string; blank?: boolean }[] }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent): void => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="h-11 px-4 inline-flex items-center gap-1.5 rounded-md border border-line bg-white text-[15px] text-ink-2 hover:text-ink hover:border-ink-3">내보내기 <span aria-hidden className="text-[11px]">▾</span></button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-1 z-30 w-60 rounded-lg border border-line bg-white py-1 shadow-lg">
          {items.map((it) => (
            <a key={it.label} role="menuitem" href={it.href} target={it.blank ? '_blank' : undefined} onClick={() => setOpen(false)} className="block px-4 py-2.5 hover:bg-ground">
              <span className="block text-[15px] font-semibold text-ink">{it.label}</span>
              <span className="block text-[13px] text-ink-2">{it.sub}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function Seg({ value, options, onChange }: { value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void }): React.ReactElement {
  return (
    <div className="inline-flex h-9 p-0.5 rounded-md bg-line-2" role="group">
      {options.map(([v, label]) => (
        <button key={v} onClick={() => onChange(v)} className={`px-3.5 rounded text-sm whitespace-nowrap transition-colors ${value === v ? 'bg-white text-ink font-semibold' : 'text-ink-2 hover:text-ink'}`}>{label}</button>
      ))}
    </div>
  );
}
const Pop = forwardRef<HTMLDivElement, { children: React.ReactNode; wide?: boolean }>(function Pop({ children, wide }, ref) {
  return <div ref={ref} className={`absolute z-20 top-9 left-0 ${wide ? 'w-80' : 'w-52'} py-1 whitespace-normal bg-white border border-line rounded-lg shadow-[0_8px_24px_rgba(28,34,48,0.12)]`}>{children}</div>;
});
function PopBtn({ children, onClick, muted, compact }: { children: React.ReactNode; onClick: () => void; muted?: boolean; compact?: boolean }): React.ReactElement {
  return <button onClick={onClick} className={`block w-full text-left px-3 whitespace-nowrap ${compact ? 'h-8 text-[14px]' : 'h-10 text-[15px]'} hover:bg-ground ${muted ? 'text-ink-3' : ''}`}>{children}</button>;
}

/** 요청 상태 표시: 대기(주황) · 수락(초록) · 취소/만료/거절(빨강·회색) */
export function StatusTag({ status }: { status: string }): React.ReactElement {
  const cls = status === '발송' ? 'text-wait bg-wait-bg' : status === '수락' ? 'text-ok bg-ok-bg' : status === '취소' ? 'text-vac bg-vac-bg' : 'text-ink-3 bg-chip';
  return <span className={`inline-flex items-center h-5 px-1.5 rounded text-[12px] font-semibold ${cls}`}>{status === '발송' ? '대기' : status}</span>;
}
