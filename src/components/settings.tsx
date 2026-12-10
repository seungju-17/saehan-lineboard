'use client';
import { useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import type { Settings } from '@/lib/rules';
import { monthTemplate, parseMonthSheet, type ImportSummary, type MonthRow, type ParseResult } from '@/lib/month-import';
import type { HardLine, ProductRow } from '@/lib/repo';
import { fmtKo, todaySeoul } from '@/lib/shift';

/** choices가 있으면 숫자 대신 고르는 단추로 보여 준다(0·1처럼 뜻을 외워야 하는 값) */
const FIELDS: { key: keyof Settings; label: string; unit: string; help: string; min: number; max: number; choices?: [number, string][] }[] = [
  { key: 'expiry_minutes', label: '대체 요청 만료', unit: '분', help: '이 시간 안에 답이 없으면 요청이 만료되고 「다음 후보에게」를 누를 수 있습니다.', min: 5, max: 240 },
  { key: 'shift_hours', label: '한 교대 근무시간', unit: '시간', help: '이번 주 근무시간을 셀 때 교대 한 번을 몇 시간으로 보는지. 3조 2교대는 보통 12시간입니다.', min: 4, max: 24 },
  { key: 'week_max_hours', label: '주 최대 근무시간', unit: '시간', help: '이번 주 근무시간에 한 교대를 더하면 이 값을 넘는 사람은 대체 후보에서 뺍니다. 근로기준법 기본값은 52시간입니다. 회사 규정이 있으면 그 값으로 바꾸세요.', min: 12, max: 84 },
  { key: 'week_limit_warn', label: '주 최대 시간을 넘으면', unit: '', help: '「후보에서 빼기」는 넘는 사람을 대체 후보와 자동 배치에서 뺍니다. 「경고만」은 빼지 않고 맨 뒤에 「주 N시간 넘음」으로 표시합니다. 24시간 공장이라 사람이 모자랄 때 쓰되, 연장근로 한도(근로기준법)를 지키는 일은 회사 몫입니다.', min: 0, max: 1, choices: [[0, '후보에서 빼기'], [1, '경고만']] },
  { key: 'max_consecutive_days', label: '연속 근무 최대 일수', unit: '일', help: '월 근무표를 짤 때 이 일수를 넘겨 연달아 서게 하지 않습니다. 3조 2교대는 보통 4일 근무 뒤 휴무입니다.', min: 2, max: 14 },
  { key: 'fair_night', label: '야간 형평', unit: '', help: '켜면 이번 달 야간을 많이 선 사람을 야간 자리에서 뒤로 미룹니다. 끄면 숙련·경험만 봅니다.', min: 0, max: 1, choices: [[1, '켜기'], [0, '끄기']] },
  { key: 'fair_weekend', label: '주말 형평', unit: '', help: '켜면 이번 달 주말에 많이 선 사람을 주말 자리에서 뒤로 미룹니다.', min: 0, max: 1, choices: [[1, '켜기'], [0, '끄기']] },
];

export function SettingsForm({ initial }: { initial: Settings; lines?: { factory: number; code: string; name: string }[] }): React.ReactElement {
  const [v, setV] = useState<Settings>(initial);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(): Promise<void> {
    setBusy(true); setSaved(null);
    const r = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
    const d = await r.json() as Settings & { error?: string };
    setBusy(false);
    if (!r.ok) { setSaved(d.error ?? '저장하지 못했습니다'); return; }
    setV(d); setSaved('저장했습니다. 다음 요청부터 적용됩니다.');
  }
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight leading-none">설정</h1>
        <div className="mt-1.5 text-sm text-ink-2">대체 요청과 후보 규칙에 쓰는 값입니다. 주는 월요일부터 일요일까지로 셉니다.</div>
      </div>
      <section className="bg-white border border-line rounded-xl divide-y divide-line-2">
        {FIELDS.map((f) => (
          <div key={f.key} className="px-5 py-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            {f.choices ? <span id={`s-${f.key}`} className="w-44 text-[15px] font-semibold">{f.label}</span> : <label htmlFor={`s-${f.key}`} className="w-44 text-[15px] font-semibold">{f.label}</label>}
            {f.choices ? (
              <span role="group" aria-labelledby={`s-${f.key}`} className="inline-flex h-10 p-0.5 rounded-md bg-chip">
                {f.choices.map(([val, t]) => <button key={val} type="button" aria-pressed={v[f.key] === val} onClick={() => setV({ ...v, [f.key]: val })} className={`px-4 rounded text-[15px] ${v[f.key] === val ? 'bg-white font-semibold text-ink shadow-sm' : 'text-ink-2 hover:text-ink'}`}>{t}</button>)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-2">
                <input id={`s-${f.key}`} type="number" min={f.min} max={f.max} value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: Number(e.target.value) })} className="h-10 w-24 rounded-md border border-line px-3 text-[15px] text-right tabular-nums" />
                <span className="text-sm text-ink-2">{f.unit}</span>
              </span>
            )}
            <p className="basis-full sm:basis-auto sm:flex-1 text-sm text-ink-3">{f.help}</p>
          </div>
        ))}
      </section>
      <div className="flex items-center gap-4">
        <button onClick={save} disabled={busy} className="h-11 px-5 rounded-md bg-brand text-white text-[15px] font-semibold hover:bg-brand-2 disabled:opacity-40">저장</button>
        {saved && <span role="status" className="text-sm text-ink-2">{saved}</span>}
      </div>
      <HardLines />
      <ProductNeeds />
    </div>
  );
}

/** 월 근무표 올리기: 엑셀을 브라우저에서 읽어 미리 보여 주고, 올리면 날짜·교대·공장마다 표가 초안으로 들어간다. */
/** 월 근무표 화면의 「생산 계획·근무표 올리기」에서 연다. 올린 뒤 onApplied로 달력을 다시 읽는다. */
export function MonthUpload({ lines, onApplied }: { lines: { factory: number; code: string; name: string }[]; onApplied?: () => void }): React.ReactElement {
  const [parsed, setParsed] = useState<ParseResult & { file: string } | null>(null);
  const [result, setResult] = useState<ImportSummary | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const nextMonth = (() => { const t = todaySeoul(); const y = +t.slice(0, 4), m = +t.slice(5, 7); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; })();
  async function pick(f: File | undefined): Promise<void> {
    setResult(null); if (!f) { setParsed(null); return; }
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      setParsed({ ...parseMonthSheet(buf), file: f.name });
    } catch (e) {
      setParsed({ rows: [], problems: [`파일을 읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`], sheet: null, file: f.name });
    }
  }
  async function upload(): Promise<void> {
    if (!parsed?.rows.length) return;
    setBusy(true);
    const r = await fetch('/api/import/month', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: parsed.rows satisfies MonthRow[] }) });
    const res = await r.json() as ImportSummary | { error: string }; setResult(res); setBusy(false);
    if (r.ok && !('error' in res)) onApplied?.();
  }
  const boards = parsed ? new Set(parsed.rows.map((r) => `${r.date}|${r.shift}|${r.factory}`)).size : 0;
  const dates = parsed?.rows.map((r) => r.date).sort() ?? [];
  return (
    <section className="bg-white border border-line rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-bold">월 근무표 · 생산 계획 올리기</h2>
        <button type="button" onClick={() => XLSX.writeFile(monthTemplate(lines, nextMonth), `월근무표_양식_${nextMonth}.xlsx`)} className="text-sm text-brand hover:underline">양식 내려받기 (.xlsx)</button>
      </div>
      <p className="text-sm text-ink-2">열은 날짜 · 교대 · 공장 · 라인 · 제품 · 인원 · 근무자입니다. 근무자까지 적으면 짜 둔 월 근무표가 그대로 들어가고, 근무자를 비우고 인원만 적으면 「생산 계획」이 되고, 관리자가 「이 달 공장별 인원 나누기」로 그날 출근자를 공장에 나누면, 각 공장 반장님이 그날 「오늘 배치」에서 라인에 세웁니다. 이미 확정된 날은 건너뛰고, 아직 확정하지 않은 날은 파일 내용으로 바뀝니다.</p>
      <div className="flex flex-wrap items-center gap-3">
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" aria-label="월 근무표 파일" onChange={(e) => pick(e.target.files?.[0])} className="text-sm file:mr-3 file:h-10 file:px-4 file:rounded-md file:border file:border-line file:bg-white file:text-sm file:font-semibold file:text-ink hover:file:border-ink-3" />
        <button type="button" onClick={upload} disabled={busy || !parsed?.rows.length} className="h-10 px-5 rounded-md bg-brand text-white text-[15px] font-semibold hover:bg-brand-2 disabled:opacity-40">{busy ? '올리는 중…' : '올리기'}</button>
      </div>
      {parsed && (
        <div className="rounded-lg bg-ground px-4 py-3 text-sm">
          <div><b>{parsed.file}</b> · {parsed.rows.length}줄{dates.length ? <> · {fmtKo(dates[0])} ~ {fmtKo(dates[dates.length - 1])}</> : null} · 표 {boards}개 ({[1, 2].map((f) => `${f}공장 ${new Set(parsed.rows.filter((r) => r.factory === f).map((r) => `${r.date}|${r.shift}`)).size}`).join(' · ')})</div>
          {parsed.problems.length > 0 && <ul className="mt-1 text-vac list-disc pl-5">{parsed.problems.map((x) => <li key={x}>{x}</li>)}</ul>}
          {parsed.rows.length === 0 && <div className="mt-1 text-vac">읽을 줄이 없습니다. 양식을 내려받아 열 이름을 맞춰 주세요.</div>}
        </div>
      )}
      {result && ('error' in result
        ? <div role="status" className="text-sm text-vac">{result.error}</div>
        : <div role="status" className="rounded-lg bg-ok-bg text-ok px-4 py-3 text-sm">
            <div className="font-semibold">표 {result.boards}개를 넣었습니다{result.from ? ` (${fmtKo(result.from)} ~ ${fmtKo(result.to!)})` : ''}.</div>
            <div className="mt-0.5 text-ink-2">새로 만든 표 {result.created}개 · 바뀐 표 {result.updated}개 · 확정이라 건너뛴 표 {result.skipped.length}개 · 배치 {result.assignments}명{result.newPeople.length ? ` · 명단에 없어 임시로 넣은 이름 ${result.newPeople.length}명 (${result.newPeople.slice(0, 8).join(', ')}${result.newPeople.length > 8 ? ' …' : ''})` : ''}{result.unknownLines.length ? ` · 모르는 라인은 「기타」로: ${result.unknownLines.join(', ')}` : ''}</div>
          </div>)}
    </section>
  );
}

/** 제품별 표준 인원. 정해 두면 제품을 고르거나 자동 배치할 때 이 인원을 쓴다. 비우면 기록에서 본 보통 인원. */
function ProductNeeds(): React.ReactElement {
  const [fac, setFac] = useState(1);
  const [rows, setRows] = useState<ProductRow[] | null>(null);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 공장을 바꾸면 비우고 다시 불러온다
  useEffect(() => { let on = true; setRows(null); fetch(`/api/products?factory=${fac}`).then((r) => r.json()).then((d: ProductRow[]) => { if (on) setRows(d); }); return () => { on = false; }; }, [fac]);
  async function set(name: string, need: number | null): Promise<void> {
    await fetch('/api/products', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ factory: fac, name, need }) });
    setRows((rs) => (rs ?? []).map((r) => r.name === name ? { ...r, need } : r));
  }
  // 대부분 1명이라 다 펼치면 칸만 많다. 보통 1명이 아니거나 직접 정한 제품만 먼저 보이고, 나머지는 찾거나 「모두 보기」로 연다.
  const special = (r: ProductRow): boolean => r.need !== null || r.typical !== 1;
  const shown = (rows ?? []).filter((r) => (q ? r.name.includes(q) : all || special(r)));
  const hidden = q || all ? 0 : (rows ?? []).length - shown.length;
  return (
    <section className="bg-white border border-line rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[17px] font-bold">제품별 표준 인원</h2>
        <span className="inline-flex h-9 p-0.5 rounded-md bg-ground border border-line">{[1, 2].map((f) => <button key={f} type="button" onClick={() => setFac(f)} className={`px-3 rounded text-sm ${fac === f ? 'bg-white shadow-sm font-semibold text-ink' : 'text-ink-2'}`}>{f}공장</button>)}</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="제품 찾기…" aria-label="제품 찾기" className="h-9 px-3 border border-line bg-white rounded-md w-40 text-sm focus:border-brand" />
        <span className="text-sm text-ink-3">최근 1년 표에 나온 제품 {rows?.length ?? '…'}개 · 비우면 기록에서 본 보통 인원을 씁니다{!q && !all ? ' · 보통 1명인 제품은 접어 둠' : ''}</span>
      </div>
      {!rows ? <div className="text-sm text-ink-3">불러오는 중…</div> : (
        <ul className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3 max-h-80 overflow-auto pr-1">
          {shown.map((r) => (
            <li key={r.name} className="flex items-center gap-2 rounded-md border border-line px-2.5 py-1.5 bg-white">
              <span className="truncate font-medium" title={r.name}>{r.name}</span>
              <span className="text-xs text-ink-3 shrink-0">{r.times}회 · 보통 {r.typical}명</span>
              <input type="number" min={0} max={20} aria-label={`${r.name} 표준 인원`} value={r.need ?? ''} placeholder={String(r.typical)} onChange={(e) => set(r.name, e.target.value === '' ? null : Number(e.target.value))} className="ml-auto h-8 w-16 rounded-md border border-line px-2 text-sm text-right focus:border-brand" />
            </li>
          ))}
          {shown.length === 0 && <li className="text-sm text-ink-3">{q ? '해당 제품이 없습니다.' : '모든 제품이 보통 1명입니다. 바꿀 제품은 위에서 찾아 주세요.'}</li>}
        </ul>
      )}
      {rows && !q && (hidden > 0 || all) && <button type="button" onClick={() => setAll((v) => !v)} className="self-start h-9 px-3 rounded-md border border-line bg-white text-sm text-ink-2 hover:text-ink hover:border-ink-3">{all ? '보통 1명인 제품 접기' : `보통 1명인 제품 ${hidden}개도 보기`}</button>}
    </section>
  );
}

/** 어려운 라인: 반장님과 정한 라인을 눌러 둔다. 자동 배치가 이번 달 그 라인에 많이 선 사람을 뒤로 미뤄 돌아가며 맡게 한다. */
function HardLines(): React.ReactElement {
  const [rows, setRows] = useState<HardLine[] | null>(null);
  const [fac, setFac] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let alive = true; (async () => { const r = await fetch('/api/posts'); if (r.ok && alive) setRows(await r.json() as HardLine[]); })(); return () => { alive = false; }; }, []);
  async function toggle(l: HardLine): Promise<void> {
    const next = l.hard ? 0 : 1;
    setRows((rs) => (rs ?? []).map((x) => (x.id === l.id ? { ...x, hard: next } : x)));
    const r = await fetch('/api/posts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: l.id, hard: next === 1 }) });
    if (!r.ok) { setErr(((await r.json()) as { error?: string }).error ?? '저장하지 못했습니다'); setRows((rs) => (rs ?? []).map((x) => (x.id === l.id ? { ...x, hard: l.hard } : x))); } else setErr(null);
  }
  const shown = (rows ?? []).filter((l) => l.factory === fac);
  const picked = shown.filter((l) => l.hard).length;
  return (
    <section className="bg-white border border-line rounded-xl p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[17px] font-bold">어려운 라인</h2>
        <span className="inline-flex h-9 p-0.5 rounded-md bg-ground border border-line">{[1, 2].map((f) => <button key={f} type="button" onClick={() => setFac(f)} className={`px-3 rounded text-sm ${fac === f ? 'bg-white shadow-sm font-semibold text-ink' : 'text-ink-2'}`}>{f}공장</button>)}</span>
        <span className="text-sm text-ink-3">{rows ? `${picked}곳 지정` : '불러오는 중…'}</span>
      </div>
      <p className="text-sm text-ink-2 break-keep">반장님과 정한 어려운 라인을 눌러 두세요. 자동 배치가 이 라인은 경험을 3회까지만 쳐 주고, 이번 달 이 라인에 많이 선 사람을 뒤로 미뤄 여러 사람이 돌아가며 맡게 합니다. 누른 라인은 바로 저장됩니다.</p>
      {err && <p role="status" className="text-sm text-vac">{err}</p>}
      <ul className="flex flex-wrap gap-2">
        {shown.map((l) => (
          <li key={l.id}><button type="button" aria-pressed={l.hard === 1} onClick={() => toggle(l)} className={`h-10 px-3 rounded-md border text-[14px] ${l.hard ? 'bg-brand text-white border-brand font-semibold' : 'bg-white border-line text-ink hover:border-ink-3'}`}>{l.code}{l.zone ? <span className={`ml-1 text-[12px] ${l.hard ? 'text-white/80' : 'text-ink-3'}`}>{l.zone}</span> : null}</button></li>
        ))}
      </ul>
    </section>
  );
}
