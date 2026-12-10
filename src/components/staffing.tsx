'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { StaffCell, StaffWeek } from '@/lib/staffing';
import type { CrewPerson, CrewView } from '@/lib/crew';
import type { VendorGender, VendorRequest } from '@/lib/outsource';
import { addDays, todaySeoul, type Shift } from '@/lib/shift';
import { useSession } from '@/lib/use-session';
import { CAN } from '@/lib/rules';

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const md = (d: string): string => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const wd = (d: string): number => new Date(d + 'T00:00:00Z').getUTCDay();
const dayKo = (d: string): string => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 (${WD[wd(d)]})`;
const shortOf = (c: StaffCell): number => c.short.women + c.short.any;
const keyOf = (c: { date: string; shift: Shift; factoryId: number }): string => `${c.date}|${c.shift}|${c.factoryId}`;
const DUE: Record<string, { label: string; cls: string }> = {
  지남: { label: '확정 마감 지남', cls: 'bg-vac-bg text-vac' },
  임박: { label: '확정 마감 임박', cls: 'bg-wait-bg text-wait' },
  여유: { label: '확정 대기', cls: 'bg-chip text-ink-2' },
};

/** 인원 과부족: 공장 × 교대 × 요일 격자. 모자라면 아웃소싱 업체에 남녀·주야를 정해 요청하고, 남으면 다른 공장 지원이나 휴무를 정한다. */
export function Staffing(): React.ReactElement {
  const today = useMemo(() => todaySeoul(), []);
  const [date, setDate] = useState(today);
  const [w, setW] = useState<StaffWeek | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const session = useSession();
  const canEdit = CAN.manage(session?.kind === 'admin' ? session.role : undefined);
  const load = useCallback(async (): Promise<void> => { const r = await fetch(`/api/staffing?date=${date}`); if (r.ok) setW(await r.json() as StaffWeek); }, [date]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 조회 결과 반영
  useEffect(() => { load(); }, [load]);
  async function post(body: Record<string, unknown>): Promise<boolean> {
    const r = await fetch('/api/staffing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json() as { ok?: boolean; message?: string; error?: string };
    setFlash({ ok: r.ok, text: j.message ?? j.error ?? '' }); await load(); return r.ok;
  }
  const [splitting, setSplitting] = useState(false);
  async function splitWeek(): Promise<void> { if (!w) return; setSplitting(true); await post({ action: 'split', from: w.from, to: w.to, mode: 'fill' }); setSplitting(false); }
  const cells = w?.cells ?? [];
  const byKey = new Map(cells.map((c) => [keyOf(c), c]));
  const cur = sel ? byKey.get(sel) ?? null : null;
  const fname = (id: number): string => w?.factories.find((f) => f.id === id)?.name ?? '';
  const reqsOf = (c: StaffCell): VendorRequest[] => (w?.requests ?? []).filter((r) => r.date === c.date && r.shift === c.shift && r.factory_id === c.factoryId);
  const sum = {
    shortW: cells.reduce((t, c) => t + c.short.women, 0), shortAny: cells.reduce((t, c) => t + c.short.any, 0),
    toReq: cells.reduce((t, c) => t + c.toRequest.women + c.toRequest.any, 0),
    weekendShort: cells.filter((c) => c.weekend).reduce((t, c) => t + shortOf(c), 0),
    pending: (w?.requests ?? []).filter((r) => r.status === '요청').length,
    overdue: (w?.requests ?? []).filter((r) => r.due === '지남').length,
    spare: cells.reduce((t, c) => t + c.spare.total, 0),
  };
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold tracking-tight leading-none">인원 과부족</h1>
          <p className="mt-1.5 text-sm text-ink-2 break-keep">그날 출근하는 사람을 1공장·2공장에 나눕니다. 모자라면 남는 공장에서 데려오거나 아웃소싱 업체에 요청합니다. 받은 사람을 어느 라인에 세울지는 그날 각 공장 반장님이 「오늘 배치」에서 정합니다.</p>
        </div>
        <div className="flex items-center gap-2 ml-auto">
          <span className="inline-flex items-center h-10 rounded-md border border-line bg-white">
            <button aria-label="지난 주" onClick={() => { setDate(addDays(w?.from ?? date, -7)); setSel(null); }} className="h-10 w-10 text-ink-3 hover:text-ink">‹</button>
            <span className="px-2 text-[15px] font-semibold tabular-nums whitespace-nowrap">{w ? `${md(w.from)} ~ ${md(w.to)}` : ' '}</span>
            <button aria-label="다음 주" onClick={() => { setDate(addDays(w?.from ?? date, 7)); setSel(null); }} className="h-10 w-10 text-ink-3 hover:text-ink">›</button>
          </span>
          <button onClick={() => { setDate(today); setSel(null); }} className="h-10 px-3 rounded-md border border-line bg-white text-[14px] text-ink-2 hover:border-ink-3">이번 주</button>
          {canEdit && w && <button type="button" disabled={splitting} onClick={splitWeek} title="출근하는 사람을 소속 공장으로 보내고, 모자라는 공장에는 남는 공장 사람을 옮깁니다. 직접 옮긴 사람은 그대로 둡니다." className="h-10 px-4 rounded-md bg-brand text-white text-[14px] font-semibold hover:bg-brand-2 disabled:opacity-50">{splitting ? '나누는 중…' : '이 주 공장별 인원 나누기'}</button>}
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-line border border-line rounded-xl overflow-hidden">
        <Stat label="요청해야 할 인원" value={sum.toReq} unit="명" tone={sum.toReq ? 'vac' : undefined} note={sum.shortW + sum.shortAny === 0 ? '이번 주는 모자라지 않습니다' : sum.toReq === 0 ? `모자라는 ${sum.shortW + sum.shortAny}명은 모두 업체에 요청했습니다` : `모자라는 ${sum.shortW + sum.shortAny}명 중 아직 요청 안 한 인원 · 여(품질검사) ${sum.shortW}${sum.weekendShort ? ` · 주말 ${sum.weekendShort}명 먼저` : ''}`} />
        <Stat label="업체 확정 기다림" value={sum.pending} unit="건" tone={sum.overdue ? 'vac' : sum.pending ? 'wait' : undefined} note={sum.overdue ? `${sum.overdue}건은 마감(근무 7일 전)이 지났습니다` : '근무 7일 전까지 확정받습니다'} />
      </dl>

      {flash && <div role="status" className={`rounded-lg px-4 py-2.5 text-[14px] font-semibold ${flash.ok ? 'bg-ok-bg text-ok' : 'bg-vac-bg text-vac'}`}>{flash.text}</div>}

      <section aria-label="요일별 과부족" className="bg-white border border-line rounded-xl overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-[14px]">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="w-[112px] px-3 py-2 text-left text-[13px] font-medium text-ink-3 whitespace-nowrap">공장 · 교대</th>
              {(w?.days ?? []).map((d) => <th key={d} scope="col" className={`px-2 py-2 text-left font-semibold ${wd(d) === 0 || wd(d) === 6 ? 'bg-ground' : ''}`}><span className={wd(d) === 0 ? 'text-vac' : wd(d) === 6 ? 'text-brand' : ''}>{WD[wd(d)]}</span> <span className="text-ink-2 font-normal tabular-nums">{md(d)}</span>{d === today && <span className="ml-1 text-[12px] text-brand">오늘</span>}</th>)}
            </tr>
          </thead>
          <tbody>
            {(w?.factories ?? []).flatMap((f) => (['주간', '야간'] as Shift[]).map((s) => (
              <tr key={`${f.id}${s}`} className="border-b border-line-2 last:border-0">
                <th scope="row" className="px-3 py-2 text-left align-top whitespace-nowrap"><span className="block font-semibold">{f.name}</span><span className="block text-[13px] text-ink-2 font-normal">{s}</span></th>
                {(w?.days ?? []).map((d) => { const c = byKey.get(`${d}|${s}|${f.id}`); return <td key={d} className={`p-1 align-top ${wd(d) === 0 || wd(d) === 6 ? 'bg-ground' : ''}`}>{c && <Cell c={c} reqs={reqsOf(c)} on={sel === keyOf(c)} onPick={() => setSel(sel === keyOf(c) ? null : keyOf(c))} />}</td>; })}
              </tr>
            )))}
          </tbody>
        </table>
      </section>

      {cur && w && <Detail key={keyOf(cur)} c={cur} today={w.today} fname={fname} reqs={reqsOf(cur)} vendors={w.vendors.filter((v) => v.active)} canEdit={canEdit} post={post} onClose={() => setSel(null)} />}

      {w && <Requests reqs={w.requests} fname={fname} canEdit={canEdit} post={post} />}
      {w && canEdit && <Vendors vendors={w.vendors} post={post} />}
    </div>
  );
}

function Stat({ label, value, unit, note, tone }: { label: string; value: number; unit: string; note: string; tone?: 'vac' | 'wait' }): React.ReactElement {
  return (
    <div className="bg-white px-4 py-3">
      <dt className="text-[13px] text-ink-2">{label}</dt>
      <dd className={`mt-0.5 text-[26px] font-bold tabular-nums leading-tight ${tone === 'vac' ? 'text-vac' : tone === 'wait' ? 'text-wait' : ''}`}>{value}<span className="ml-0.5 text-[15px] font-semibold">{unit}</span></dd>
      <dd className="text-[12px] text-ink-3 break-keep">{note}</dd>
    </div>
  );
}

function Cell({ c, reqs, on, onPick }: { c: StaffCell; reqs: VendorRequest[]; on: boolean; onPick: () => void }): React.ReactElement {
  const short = shortOf(c);
  const pending = reqs.filter((r) => r.status === '요청');
  const late = pending.some((r) => r.due === '지남');
  const ring = on ? 'border-brand ring-2 ring-brand/30' : 'border-transparent hover:border-line';
  if (!c.planned) {
    return <button type="button" onClick={onPick} aria-pressed={on} className={`w-full min-h-[76px] rounded-lg border px-2 py-1.5 text-left ${ring}`}><span className="block text-[13px] text-ink-3">계획 없음</span><span className="block text-[13px] text-ink-2 tabular-nums">출근 {c.have.total}명</span></button>;
  }
  return (
    <button type="button" onClick={onPick} aria-pressed={on} className={`w-full min-h-[76px] rounded-lg border px-2 py-1.5 text-left ${short ? 'bg-vac-bg/60' : ''} ${ring}`}>
      {short
        ? <span className="block text-[15px] font-bold text-vac tabular-nums">부족 {short}</span>
        : <span className="block text-[15px] font-semibold text-ink tabular-nums">{c.spare.total ? `남음 ${c.spare.total}` : '맞음'}</span>}
      <span className="block text-[12px] text-ink-2 tabular-nums whitespace-nowrap">필요 {c.need.total} · 출근 {c.have.total}</span>
      {short > 0 && <span className="block text-[12px] text-vac whitespace-nowrap">{[c.short.women ? `여 ${c.short.women}` : '', c.short.any ? `무관 ${c.short.any}` : ''].filter(Boolean).join(' · ')}</span>}
      {pending.length > 0 && <span className={`mt-0.5 inline-block rounded px-1.5 text-[12px] font-semibold ${late ? 'bg-vac text-white' : 'bg-wait-bg text-wait'}`}>요청 {pending.reduce((t, r) => t + r.count, 0)}</span>}
      {c.vendor.confirmed > 0 && <span className="mt-0.5 ml-1 inline-block rounded px-1.5 text-[12px] font-semibold bg-ok-bg text-ok">확정 {c.vendor.confirmed}</span>}
    </button>
  );
}

function Detail({ c, today, fname, reqs, vendors, canEdit, post, onClose }: { c: StaffCell; today: string; fname: (id: number) => string; reqs: VendorRequest[]; vendors: StaffWeek['vendors']; canEdit: boolean; post: (b: Record<string, unknown>) => Promise<boolean>; onClose: () => void }): React.ReactElement {
  const firstGender: VendorGender = c.toRequest.women ? '여' : c.toRequest.any ? '무관' : '여';
  const [vendorId, setVendorId] = useState<number>(vendors[0]?.id ?? 0);
  const [gender, setGender] = useState<VendorGender>(firstGender);
  const [count, setCount] = useState<number>(Math.max(1, firstGender === '여' ? c.toRequest.women : c.toRequest.any));
  const [busy, setBusy] = useState(false);
  const other = c.supportFrom ? fname(c.supportFrom.factoryId) : '';
  const deadline = addDays(c.date, -7);
  const row = (k: string, v: React.ReactNode): React.ReactElement => <><dt className="text-ink-2">{k}</dt><dd className="tabular-nums">{v}</dd></>;
  async function send(): Promise<void> { setBusy(true); await post({ action: 'request', vendorId, date: c.date, shift: c.shift, factoryId: c.factoryId, gender, count }); setBusy(false); }
  return (
    <section aria-labelledby="cell-h" className="bg-white border border-line rounded-xl p-4 sm:p-5 grid gap-5 lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h2 id="cell-h" className="text-[18px] font-bold leading-snug">{dayKo(c.date)} {c.shift} · {fname(c.factoryId)}</h2>
          <button onClick={onClose} className="h-9 px-3 rounded-md text-ink-2 hover:bg-ground shrink-0">닫기</button>
        </div>
        {!c.planned && <p className="text-[14px] text-ink-2 break-keep">이날은 생산 계획이 없어 필요 인원을 모릅니다. 월 근무표에서 생산 계획을 올리면 계산됩니다.</p>}
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 text-[14px]">
          {c.planned && row('필요', <>{c.need.total}명 <span className="text-ink-3">(품질검사 여 {c.need.women} · 그 밖 {c.need.any})</span></>)}
          {row(c.split ? '이 공장 인원' : '출근', <>{c.have.total}명 <span className="text-ink-3">(여 {c.have.women} · 남 {c.have.men}{c.have.unknown ? ` · 성별 모름 ${c.have.unknown}` : ''}{c.have.temps ? ` · 그중 임시 ${c.have.temps}` : ''})</span></>)}
          {c.have.extra > 0 && row('업체 확정분', <>{c.have.extra}명 더함 <span className="text-ink-3">(표에 아직 안 넣은 인원)</span></>)}
          {row('휴가·결근', `${c.out}명 빠짐`)}
          {c.planned && row(shortOf(c) ? '부족' : '남음', shortOf(c) ? <b className="text-vac">{shortOf(c)}명 (여 {c.short.women} · 남녀 무관 {c.short.any})</b> : `${c.spare.total}명`)}
          {row('쉬는 조', <>{c.offCrew}명 <span className="text-ink-3">· 대체 근무 요청 대상</span></>)}
        </dl>
        {c.supportFrom && <div className="rounded-lg bg-brand-soft text-brand px-3 py-2 text-[14px] break-keep flex flex-wrap items-center gap-x-3 gap-y-2">
          <span>같은 교대에 {other} 인원이 남습니다. {c.supportFrom.count}명은 {other}에서 데려올 수 있습니다.</span>
          {canEdit && c.date >= today && <button type="button" disabled={busy} onClick={async () => { setBusy(true); await post({ action: 'take', date: c.date, shift: c.shift, fromFactory: c.supportFrom!.factoryId, factoryId: c.factoryId, count: c.supportFrom!.count }); setBusy(false); }} className="h-10 px-3 rounded-md bg-brand text-white text-[14px] font-semibold disabled:opacity-50">{other}에서 {c.supportFrom.count}명 데려오기</button>}
        </div>}
        {c.planned && shortOf(c) === 0 && c.spare.total > 0 && <p className="text-[14px] text-ink-2 break-keep">남는 {c.spare.total}명은 다른 공장 지원이나 휴무로 돌릴 수 있습니다. 누구를 쉬게 할지는 표의 「자리 없는 출근자」(근태 점수 순)를 보고 정합니다.</p>}
        <Link href={`/today?date=${c.date}&shift=${c.shift}&factory=${c.factoryId}`} className="self-start h-10 px-3 inline-flex items-center rounded-md border border-line text-[14px] hover:border-ink-3">이날 표 열기 ›</Link>
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="text-[15px] font-bold">아웃소싱 업체 요청</h3>
        {reqs.length > 0 && (
          <ul className="flex flex-col divide-y divide-line-2 border border-line rounded-lg">
            {reqs.map((r) => <ReqRow key={r.id} r={r} canEdit={canEdit} post={post} />)}
          </ul>
        )}
        {c.date < today ? <p className="text-[14px] text-ink-3">지난 날이라 새로 요청할 수 없습니다.</p> : canEdit ? (
          <div className="flex flex-col gap-3 rounded-lg bg-ground p-3">
            <label className="flex flex-col gap-1 text-[13px] text-ink-2">업체
              <select value={vendorId} onChange={(e) => setVendorId(Number(e.target.value))} className="h-11 rounded-md border border-line bg-white px-3 text-[15px] text-ink">{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
            </label>
            <div className="flex flex-wrap items-end gap-3">
              <div role="group" aria-label="성별" className="inline-flex h-11 p-0.5 rounded-lg bg-white border border-line">
                {(['여', '남', '무관'] as VendorGender[]).map((g) => <button key={g} type="button" aria-pressed={gender === g} onClick={() => setGender(g)} className={`px-4 rounded-md text-[15px] ${gender === g ? 'bg-brand text-white font-semibold' : 'text-ink-2'}`}>{g === '무관' ? '남녀 무관' : g}</button>)}
              </div>
              <div className="inline-flex items-center h-11 rounded-lg border border-line bg-white" aria-label="인원">
                <button type="button" aria-label="한 명 빼기" onClick={() => setCount(Math.max(1, count - 1))} className="h-11 w-11 text-[18px] text-ink-2">−</button>
                <span className="w-12 text-center text-[17px] font-bold tabular-nums">{count}명</span>
                <button type="button" aria-label="한 명 더하기" onClick={() => setCount(Math.min(50, count + 1))} className="h-11 w-11 text-[18px] text-ink-2">+</button>
              </div>
            </div>
            <p className="text-[13px] text-ink-2 break-keep">품질검사 자리는 여자만 섭니다. 업체 확정 마감은 근무 7일 전인 <b className="text-ink">{dayKo(deadline)}</b>입니다.</p>
            <button type="button" disabled={busy || !vendorId} onClick={send} className="h-11 rounded-md bg-brand text-white text-[15px] font-semibold disabled:opacity-50">{c.shift} {gender === '무관' ? '남녀 무관' : gender + '자'} {count}명 요청</button>
          </div>
        ) : <p className="text-[14px] text-ink-3">업체 요청은 팀장·담당자가 합니다.</p>}
      </div>
      <CrewList c={c} fname={fname} canEdit={canEdit && c.date >= today} post={post} />
    </section>
  );
}

/** 이 교대에 이 공장으로 가는 사람. 팀장은 한 명씩 다른 공장으로 옮기거나 이 교대에서 뺄 수 있다. */
function CrewList({ c, fname, canEdit, post }: { c: StaffCell; fname: (id: number) => string; canEdit: boolean; post: (b: Record<string, unknown>) => Promise<boolean> }): React.ReactElement {
  const [v, setV] = useState<CrewView | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  // 위 숫자가 바뀌면(옮기기·데려오기·나누기 뒤) 다시 읽는다
  useEffect(() => { let live = true; void fetch(`/api/staffing?crew=${c.date}&shift=${c.shift}`).then((r) => r.json()).then((d: CrewView) => { if (live) setV(d); }); return () => { live = false; }; }, [c]);
  const f = v?.factories.find((x) => x.id === c.factoryId);
  const others = (v?.factories ?? []).filter((x) => x.id !== c.factoryId);
  const move = async (p: CrewPerson, to: number | null): Promise<void> => { setBusy(p.id); await post({ action: 'move', date: c.date, shift: c.shift, personId: p.id, factoryId: to }); setBusy(null); };
  const tag = (p: CrewPerson): string => [p.kind === '조' ? `${p.grp}조` : p.kind, p.gender === 'F' ? '여' : p.gender === 'M' ? '남' : '', p.role && !['미정', '사원'].includes(p.role) ? p.role : '', p.home && p.home !== c.factoryId ? `${fname(p.home).replace(/\s*PET$/, '')} 소속` : ''].filter(Boolean).join(' · ');
  const away = (v?.factories ?? []).filter((x) => x.id !== c.factoryId).flatMap((x) => x.people.filter((p) => p.home === c.factoryId).map((p) => ({ p, to: x.name })));
  return (
    <div className="lg:col-span-2 border-t border-line-2 pt-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-[15px] font-bold">이 교대 {fname(c.factoryId)} 인원 {f ? `${f.people.length}명` : ''}</h3>
        <span className="text-[13px] text-ink-2">{v && !v.decided ? '아직 나누지 않아 소속 공장 출근자로 보여 줍니다. 한 명을 옮기면 이 교대가 나눠집니다.' : '반장님은 이 사람들로 그날 라인을 짭니다.'}</span>
      </div>
      {!v ? <p className="text-[14px] text-ink-3">불러오는 중…</p> : (
        <ul className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
          {(f?.people ?? []).map((p) => (
            <li key={p.id} className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-[14px]">
              <span className="min-w-0 flex-1"><b className="font-semibold">{p.name}</b> <span className="text-[12px] text-ink-3">{tag(p)}</span>{p.source === '수동' && <span className="ml-1 text-[12px] text-brand">직접 옮김</span>}</span>
              {canEdit && others.map((o) => <button key={o.id} type="button" disabled={busy === p.id} onClick={() => move(p, o.id)} className="h-9 px-2.5 shrink-0 rounded-md border border-line text-[13px] text-ink-2 hover:border-ink-3 hover:text-ink disabled:opacity-50">{o.name.replace(/\s*PET$/, '')}으로</button>)}
              {canEdit && <button type="button" disabled={busy === p.id} onClick={() => move(p, null)} title="이 교대에서 뺍니다(휴무·다른 일)" className="h-9 px-2 shrink-0 rounded-md text-[13px] text-ink-3 hover:text-vac disabled:opacity-50">빼기</button>}
            </li>
          ))}
        </ul>
      )}
      {away.length > 0 && <p className="text-[13px] text-ink-2 break-keep">다른 공장 지원: {away.map((x) => `${x.p.name}(${x.to.replace(/\s*PET$/, '')})`).join(', ')}</p>}
      {(v?.out.length ?? 0) > 0 && <p className="text-[13px] text-ink-3 break-keep">빠짐: {v!.out.filter((p) => p.home === c.factoryId).map((p) => `${p.name} ${p.out}`).join(', ') || '없음'}</p>}
      {canEdit && (v?.rest.length ?? 0) > 0 && <p className="text-[13px] text-ink-3 break-keep">이 교대에서 뺀 사람: {v!.rest.map((p) => p.name).join(', ')} <button type="button" onClick={() => move(v!.rest[0], c.factoryId)} className="ml-1 underline">{v!.rest[0].name} 다시 넣기</button></p>}
    </div>
  );
}

function ReqRow({ r, canEdit, post, showWhen }: { r: VendorRequest; canEdit: boolean; post: (b: Record<string, unknown>) => Promise<boolean>; showWhen?: string }): React.ReactElement {
  const st = r.status === '확정' ? { label: `확정 ${r.confirmed}명`, cls: 'bg-ok-bg text-ok' } : r.status === '취소' ? { label: r.confirmed === 0 ? '업체: 못 보냄' : '취소', cls: 'bg-chip text-ink-3' } : DUE[r.due ?? '여유'];
  return (
    <li className="px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px]">
      {showWhen && <span className="shrink-0 whitespace-nowrap font-semibold">{showWhen}</span>}
      <span className="min-w-0"><b>{r.vendor}</b> · {r.gender === '무관' ? '남녀 무관' : r.gender} {r.count}명</span>
      <span className={`rounded px-2 py-0.5 text-[12px] font-semibold ${st.cls}`}>{st.label}</span>
      {r.status === '요청' && <span className="text-[12px] text-ink-3 whitespace-nowrap">마감 {md(r.deadline)}</span>}
      {r.reply && <span className="basis-full text-[13px] text-ink-2">업체: {r.reply}</span>}
      {canEdit && r.status !== '취소' && <button type="button" onClick={() => { if (window.confirm('이 요청을 취소할까요? 업체 화면에도 취소로 보입니다.')) void post({ action: 'cancel', id: r.id }); }} className="ml-auto h-9 px-3 rounded-md text-[13px] text-ink-2 hover:bg-ground">요청 취소</button>}
    </li>
  );
}

function Requests({ reqs, fname, canEdit, post }: { reqs: VendorRequest[]; fname: (id: number) => string; canEdit: boolean; post: (b: Record<string, unknown>) => Promise<boolean> }): React.ReactElement {
  return (
    <section aria-labelledby="reqs-h" className="flex flex-col gap-2">
      <h2 id="reqs-h" className="text-[18px] font-bold">이번 주 업체 요청</h2>
      {reqs.length === 0
        ? <p className="text-[14px] text-ink-3">아직 요청이 없습니다. 위 표에서 모자라는 칸을 눌러 요청하세요.</p>
        : <ul className="bg-white border border-line rounded-xl divide-y divide-line-2">{reqs.map((r) => <ReqRow key={r.id} r={r} canEdit={canEdit} post={post} showWhen={`${md(r.date)} (${WD[wd(r.date)]}) ${r.shift} ${fname(r.factory_id)}`} />)}</ul>}
    </section>
  );
}

function Vendors({ vendors, post }: { vendors: StaffWeek['vendors']; post: (b: Record<string, unknown>) => Promise<boolean> }): React.ReactElement {
  const [edit, setEdit] = useState<Record<number, { name: string; contact: string }>>({});
  const [copied, setCopied] = useState<number | null>(null);
  const link = (t: string): string => (typeof window === 'undefined' ? `/v/${t}` : `${window.location.origin}/v/${t}`);
  async function copy(id: number, t: string): Promise<void> { try { await navigator.clipboard.writeText(link(t)); setCopied(id); } catch { window.prompt('링크를 복사해 업체 담당자에게 보내 주세요', link(t)); } }
  return (
    <section aria-labelledby="vendors-h" className="flex flex-col gap-2">
      <h2 id="vendors-h" className="text-[18px] font-bold">아웃소싱 업체</h2>
      <p className="text-[14px] text-ink-2 break-keep">업체 담당자에게 링크를 보내면 로그인 없이 요청을 보고 보낼 인원을 확정합니다. 확정하면 위 표에 바로 반영됩니다.</p>
      <ul className="bg-white border border-line rounded-xl divide-y divide-line-2">
        {vendors.map((v) => {
          const e = edit[v.id];
          return (
            <li key={v.id} className="px-3 py-3 flex flex-wrap items-center gap-2">
              {e ? (
                <>
                  <input aria-label="업체 이름" value={e.name} onChange={(x) => setEdit({ ...edit, [v.id]: { ...e, name: x.target.value } })} className="h-10 w-44 rounded-md border border-line px-3 text-[15px]" />
                  <input aria-label="담당자·연락처" placeholder="담당자·연락처" value={e.contact} onChange={(x) => setEdit({ ...edit, [v.id]: { ...e, contact: x.target.value } })} className="h-10 w-56 rounded-md border border-line px-3 text-[15px]" />
                  <button type="button" onClick={async () => { if (await post({ action: 'vendor', id: v.id, name: e.name, contact: e.contact })) { const n = { ...edit }; delete n[v.id]; setEdit(n); } }} className="h-10 px-4 rounded-md bg-brand text-white text-[14px] font-semibold">저장</button>
                  <button type="button" onClick={() => { const n = { ...edit }; delete n[v.id]; setEdit(n); }} className="h-10 px-3 rounded-md text-[14px] text-ink-2">취소</button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1"><b className="text-[15px]">{v.name}</b>{v.contact && <span className="ml-2 text-[14px] text-ink-2">{v.contact}</span>}</span>
                  <button type="button" onClick={() => setEdit({ ...edit, [v.id]: { name: v.name, contact: v.contact ?? '' } })} className="h-10 px-3 rounded-md border border-line text-[14px] hover:border-ink-3">이름·연락처</button>
                  <button type="button" onClick={() => copy(v.id, v.token)} className="h-10 px-3 rounded-md border border-line text-[14px] hover:border-ink-3">{copied === v.id ? '복사했습니다' : '업체 링크 복사'}</button>
                  <a href={`/v/${v.token}`} target="_blank" rel="noreferrer" className="h-10 px-3 inline-flex items-center rounded-md text-[14px] text-brand hover:bg-brand-soft">업체 화면 보기</a>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
