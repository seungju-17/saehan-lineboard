'use client';
import { Fragment, useEffect, useState } from 'react';
import type { PersonRow, SkillRow } from '@/lib/repo';
import type { SkillLevel } from '@/lib/engine';
import { zoneColor } from '@/lib/colors';
import { RosterUpload } from '@/components/roster-upload';

const FAC: Record<number, string> = { 1: '1공장', 2: '2공장' };
const UNITS = ['주전반', '교대반', '협력사 A조', '협력사 B조', '협력사 C조', 'PE 협력사', '지원', '임시'];
const sel = 'h-10 w-full px-2 rounded-md border border-line bg-white text-[15px]';
/** 목록에서는 전화번호 뒤 4자리만. 전체 번호는 「고치기」를 연 사람만 본다. */
const maskPhone = (ph: string | null): string => { const d = (ph ?? '').replace(/\D/g, ''); return d.length >= 4 ? `···-${d.slice(-4)}` : '—'; };
const GENDER: Record<string, string> = { M: '남', F: '여' };

type Row = PersonRow & { week_hours?: number };
export function People({ initial, maxHours = 52, shiftHours = 12 }: { initial: Row[]; maxHours?: number; shiftHours?: number }): React.ReactElement {
  const [rows, setRows] = useState<Row[]>(initial);
  const near = rows.filter((p) => p.active && (p.week_hours ?? 0) + shiftHours > maxHours);
  const [q, setQ] = useState('');
  const [withTemp, setWithTemp] = useState(false);
  const [grpF, setGrpF] = useState<string>('전체'); // 조별로 보기: A조끼리, B조끼리
  const [facF, setFacF] = useState<number>(0); // 공장별로 보기: 0은 전체
  const [openId, setOpenId] = useState<number | null>(null); // 「고치기」를 연 사람: 기본 정보와 라인 숙련도
  const [importing, setImporting] = useState(false);
  async function reload(): Promise<void> { const r = await fetch('/api/people'); if (r.ok) setRows(await r.json() as Row[]); }
  const inGroup = (p: Row): boolean => grpF === '전체' ? true : grpF === '주간고정' ? p.work_type === '주간고정' : grpF === '임시' ? p.work_type === '임시' : p.work_type === '교대' && p.grp === grpF;
  const inFactory = (p: Row): boolean => facF === 0 || p.home_factory_id === facF;
  const list = rows.filter((p) => p.active && (!q || p.name.includes(q)) && inFactory(p) && inGroup(p) && (withTemp || grpF === '임시' || p.work_type !== '임시'));
  const regular = rows.filter((p) => p.active && p.work_type !== '임시').length;
  const temps = rows.filter((p) => p.active && p.work_type === '임시').length;

  async function patch(id: number, u: Partial<PersonRow>): Promise<boolean> {
    const r = await fetch('/api/people', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...u }) });
    if (r.ok) setRows((rs) => rs.map((p) => p.id === id ? { ...p, ...u } : p));
    return r.ok;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight leading-none">직원</h1>
          <div className="mt-1.5 text-sm text-ink-2">정직원 <b className="text-ink">{regular}</b>명 · 임시 <b className="text-ink">{temps}</b>명{near.length > 0 && <span className="ml-2 inline-flex items-center h-6 px-2 rounded bg-wait-bg text-wait font-semibold">이번 주 {maxHours}시간 임박 {near.length}명</span>}</div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <div role="group" aria-label="공장별 보기" className="inline-flex h-9 p-0.5 rounded-md bg-ground border border-line">
            {([[0, '전체'], [1, '1공장'], [2, '2공장']] as const).map(([id, n]) => <button key={id} type="button" aria-pressed={facF === id} onClick={() => setFacF(id)} className={`px-3 rounded text-sm whitespace-nowrap ${facF === id ? 'bg-white shadow-sm font-semibold text-ink' : 'text-ink-2 hover:text-ink'}`}>{n}</button>)}
          </div>
          <div role="group" aria-label="조별 보기" className="inline-flex h-9 p-0.5 rounded-md bg-ground border border-line">
            {['전체', 'A', 'B', 'C', '주간고정', '임시'].map((g) => <button key={g} type="button" aria-pressed={grpF === g} onClick={() => setGrpF(g)} className={`px-3 rounded text-sm whitespace-nowrap ${grpF === g ? 'bg-white shadow-sm font-semibold text-ink' : 'text-ink-2 hover:text-ink'}`}>{g === '전체' || g === '주간고정' || g === '임시' ? g : `${g}조`}</button>)}
          </div>
          <label className="text-sm text-ink-2 flex items-center gap-1.5"><input type="checkbox" checked={withTemp} onChange={(e) => setWithTemp(e.target.checked)} className="accent-brand" />임시 인원 포함</label>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 검색…" aria-label="이름 검색" autoComplete="off" spellCheck={false} className="h-9 px-3 border border-line bg-white rounded-md w-44 text-sm focus:border-brand" />
          <button type="button" onClick={() => setImporting((v) => !v)} aria-expanded={importing} className={`h-9 px-3 rounded-md border text-sm font-semibold ${importing ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-white text-ink hover:border-ink-3'}`}>엑셀로 명단 가져오기</button>
        </div>
      </div>
      {importing && <RosterUpload onApplied={reload} />}
      <div className="bg-white border border-line rounded-xl overflow-hidden">
        <table className="w-full">
          <thead><tr className="text-left text-xs text-ink-3 border-b border-line"><th className="pl-5 py-2.5 font-medium">이름</th><th className="py-2.5 font-medium">집단 · 소속</th><th className="py-2.5 font-medium">조 · 근무</th><th className="py-2.5 font-medium">직무 · 입사</th><th className="py-2.5 font-medium">성별</th><th className="py-2.5 font-medium">공장</th><th className="py-2.5 font-medium">전화</th><th className="py-2.5 font-medium pr-5 text-right">이번 주</th><th className="py-2.5 pr-5 font-medium text-right"><span className="sr-only">고치기</span></th></tr></thead>
          <tbody>
            {list.map((p) => { const isOpen = openId === p.id; return (
              <Fragment key={p.id}>
              <tr className={`border-b border-line-2 last:border-0 ${isOpen ? 'bg-brand-soft/40' : 'hover:bg-ground/60'}`}>
                <td className="pl-5 py-2.5"><button type="button" onClick={() => setOpenId(isOpen ? null : p.id)} className="font-semibold text-[15px] hover:text-brand">{p.name}</button></td>
                <td className="py-2.5 text-[15px] whitespace-nowrap">{p.unit}<span className="text-ink-3"> · {p.affiliation ?? '—'}</span></td>
                <td className="py-2.5 text-[15px] whitespace-nowrap">{['A', 'B', 'C'].includes(p.grp) ? `${p.grp}조` : p.grp}<span className="text-ink-3"> · {p.work_type}</span></td>
                <td className="py-2.5 text-sm whitespace-nowrap" title={p.job_code ?? undefined}><span className="text-ink">{p.role && p.role !== '미정' ? p.role : '—'}</span>{p.hired_on && <span className="ml-1.5 text-ink-3 tabular-nums">{p.hired_on.slice(0, 7).replace('-', '.')}</span>}</td>
                <td className="py-2.5 text-[15px]">{GENDER[p.gender ?? ''] ?? <span className="text-ink-3">—</span>}</td>
                <td className="py-2.5 text-[15px] whitespace-nowrap">{p.home_factory_id ? FAC[p.home_factory_id] : <span className="text-ink-3">—</span>}</td>
                <td className="py-2.5 text-sm text-ink-2 tabular-nums whitespace-nowrap">{maskPhone(p.phone)}</td>
                <td className="py-2.5 pr-5 text-right tabular-nums text-sm">{(() => { const h = p.week_hours ?? 0; const over = h + shiftHours > maxHours; return <span className={`inline-flex items-center h-6 px-2 rounded ${over ? 'bg-wait-bg text-wait font-semibold' : h ? 'text-ink-2' : 'text-ink-3'}`} title={over ? `한 교대 더하면 ${maxHours}시간을 넘어 대체 후보에서 빠집니다` : undefined}>{h}시간{over ? ' · 한도' : ''}</span>; })()}</td>
                <td className="py-2.5 pr-5 text-right"><button type="button" onClick={() => setOpenId(isOpen ? null : p.id)} aria-expanded={isOpen} aria-label={`${p.name} ${isOpen ? '닫기' : '고치기'}`} className={`h-8 px-3 rounded-md border text-sm ${isOpen ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-white text-ink-2 hover:text-ink hover:border-ink-3'}`}>{isOpen ? '닫기' : '고치기'}</button></td>
              </tr>
              {isOpen && <tr className="border-b border-line-2"><td colSpan={9} className="px-5 py-4 bg-ground/60"><EditPanel person={p} onSave={(u) => patch(p.id, u)} onClose={() => setOpenId(null)} /><div className="mt-4 pt-4 border-t border-line"><SkillPanel person={p} /></div></td></tr>}
              </Fragment>
            ); })}
            {list.length === 0 && <tr><td colSpan={9} className="py-12 text-center text-ink-3">{grpF === '전체' && facF === 0 ? '검색 결과가 없습니다' : '고른 조건에 해당하는 사람이 없습니다'}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 한 사람의 기본 정보 고치기. 고른 값은 「저장」을 눌러야 바뀐다(목록에서 잘못 눌러 바뀌는 일을 막는다). */
function EditPanel({ person, onSave, onClose }: { person: Row; onSave: (u: Partial<PersonRow>) => Promise<boolean>; onClose: () => void }): React.ReactElement {
  const init = { unit: person.unit, affiliation: person.affiliation ?? '', grp: person.grp, work_type: person.work_type, gender: person.gender ?? '', home_factory_id: person.home_factory_id ?? 0, phone: person.phone ?? '' };
  const [f, setF] = useState(init);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const changed = (Object.keys(init) as (keyof typeof init)[]).filter((k) => f[k] !== init[k]);
  async function save(): Promise<void> {
    setBusy(true); setMsg(null);
    const u: Partial<PersonRow> = {};
    for (const k of changed) {
      if (k === 'gender') u.gender = f.gender || null;
      else if (k === 'home_factory_id') u.home_factory_id = f.home_factory_id || null;
      else (u as Record<string, unknown>)[k] = f[k];
    }
    const ok = await onSave(u); setBusy(false);
    setMsg(ok ? '저장했습니다' : '저장하지 못했습니다. 다시 눌러 주세요.');
  }
  const field = (label: string, el: React.ReactElement): React.ReactElement => <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink-2">{label}{el}</label>;
  return (
    <div className="flex flex-col gap-3">
      <div className="text-sm font-semibold">{person.name} · 기본 정보</div>
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
        {field('집단', <select value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} className={sel}>{UNITS.map((a) => <option key={a}>{a}</option>)}</select>)}
        {field('소속', <select value={f.affiliation} onChange={(e) => setF({ ...f, affiliation: e.target.value })} className={sel}>{['새한', '세영', '다연', '피너'].map((a) => <option key={a}>{a}</option>)}</select>)}
        {field('조', <select value={f.grp} onChange={(e) => setF({ ...f, grp: e.target.value })} className={sel}>{['A', 'B', 'C', '주전', '미정'].map((a) => <option key={a}>{a}</option>)}</select>)}
        {field('근무 형태', <select value={f.work_type} onChange={(e) => setF({ ...f, work_type: e.target.value as PersonRow['work_type'] })} className={sel}>{['교대', '주간고정', '임시'].map((a) => <option key={a}>{a}</option>)}</select>)}
        {field('성별', <select value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })} className={sel}><option value="">모름</option><option value="M">남</option><option value="F">여</option></select>)}
        {field('공장', <select value={f.home_factory_id} onChange={(e) => setF({ ...f, home_factory_id: Number(e.target.value) })} className={sel}><option value={0}>—</option>{Object.entries(FAC).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>)}
        {field('전화', <input type="tel" inputMode="tel" autoComplete="off" name="phone" value={f.phone} placeholder="010-0000-0000" onChange={(e) => setF({ ...f, phone: e.target.value })} className="h-10 px-2 rounded-md border border-line bg-white text-[15px] tabular-nums" />)}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={busy || changed.length === 0} className="h-10 px-5 rounded-md bg-brand text-white text-[15px] font-semibold hover:bg-brand-2 disabled:opacity-40">{busy ? '저장 중…' : changed.length ? `저장 (${changed.length}곳 바뀜)` : '저장'}</button>
        {changed.length > 0 && <button type="button" onClick={() => { setF(init); setMsg(null); }} className="h-10 px-3 rounded-md text-[15px] text-ink-2 hover:bg-white">되돌리기</button>}
        <button type="button" onClick={onClose} className="h-10 px-3 rounded-md text-[15px] text-ink-2 hover:bg-white">닫기</button>
        {msg && <span role="status" className="text-sm text-ink-2">{msg}</span>}
      </div>
    </div>
  );
}

const LEVELS: { v: SkillLevel; label: string; cls: string }[] = [
  { v: '불가', label: '불가', cls: 'bg-vac-bg text-vac border-vac/30' }, { v: '가능', label: '가능', cls: 'bg-chip text-ink border-line' }, { v: '숙련', label: '숙련', cls: 'bg-ok-bg text-ok border-ok/30' },
];
/** 한 사람의 라인별 숙련도. 불가로 두면 그 라인 후보에서 빠지고, 숙련이면 먼저 올라온다. 안 정한 라인은 선 횟수로만 본다. */
function SkillPanel({ person }: { person: Row }): React.ReactElement {
  const [rows, setRows] = useState<SkillRow[] | null>(null);
  const [fac, setFac] = useState<number>(person.home_factory_id ?? 1);
  useEffect(() => { let on = true; fetch(`/api/skills?person=${person.id}`).then((r) => r.json()).then((d: SkillRow[]) => { if (on) setRows(d); }); return () => { on = false; }; }, [person.id]);
  async function set(postId: number, level: SkillLevel | null): Promise<void> {
    await fetch('/api/skills', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: person.id, post: postId, level }) });
    setRows((rs) => (rs ?? []).map((r) => r.post_id === postId ? { ...r, level } : r));
  }
  if (!rows) return <div className="text-sm text-ink-3">불러오는 중…</div>;
  const shown = rows.filter((r) => r.factory_id === fac);
  const n = (lv: SkillLevel) => rows.filter((r) => r.level === lv).length;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold">{person.name} · 라인 숙련도</span>
        <span className="inline-flex h-8 p-0.5 rounded-md bg-white border border-line">{[1, 2].map((f) => <button key={f} type="button" onClick={() => setFac(f)} className={`px-2.5 rounded text-sm ${fac === f ? 'bg-brand-soft text-brand font-semibold' : 'text-ink-2'}`}>{FAC[f]}</button>)}</span>
        <span className="text-ink-3">불가 {n('불가')} · 가능 {n('가능')} · 숙련 {n('숙련')} · 정하지 않은 라인은 선 횟수로만 봅니다</span>
      </div>
      <ul className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((r) => { const zc = zoneColor(r.zone); return (
          <li key={r.post_id} className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 bg-white ${r.level === '불가' ? 'border-vac/40' : r.level === '숙련' ? 'border-ok/40' : 'border-line'}`}>
            <b className="w-20 shrink-0" style={{ color: zc.ink }}>{r.code}</b>
            <span className="text-xs text-ink-3 w-14 shrink-0">{r.count ? `${r.count}회` : '기록 없음'}</span>
            <span className="ml-auto inline-flex gap-1">
              {LEVELS.map((l) => <button key={l.v} type="button" aria-pressed={r.level === l.v} aria-label={`${person.name} ${r.code} ${l.label}`} onClick={() => set(r.post_id, r.level === l.v ? null : l.v)} className={`h-7 px-2 rounded border text-xs font-semibold ${r.level === l.v ? l.cls : 'bg-white text-ink-3 border-line hover:text-ink'}`}>{l.label}</button>)}
            </span>
          </li>
        ); })}
      </ul>
    </div>
  );
}
