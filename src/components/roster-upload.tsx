'use client';
import { useState } from 'react';
import { parseRosterSheet, type RosterParse, type RosterRow, type RosterSummary } from '@/lib/roster-import';

/** 직원 명단 가져오기: 「직원 신상 관리」 시트를 읽어 무엇이 바뀌는지 먼저 보여 주고, 「명단에 반영」을 눌러야 바뀐다. */
export function RosterUpload({ onApplied }: { onApplied?: () => void }): React.ReactElement {
  const [parsed, setParsed] = useState<RosterParse & { file: string } | null>(null);
  const [preview, setPreview] = useState<RosterSummary | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(rows: RosterRow[], apply: boolean): Promise<void> {
    setBusy(true);
    const r = await fetch('/api/import/roster', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows, apply }) });
    const d = await r.json() as RosterSummary | { error: string };
    setPreview(d); setBusy(false);
    if (apply && r.ok && !('error' in d)) onApplied?.();
  }
  async function pick(f: File | undefined): Promise<void> {
    setPreview(null); if (!f) { setParsed(null); return; }
    try {
      const p = { ...parseRosterSheet(new Uint8Array(await f.arrayBuffer())), file: f.name };
      setParsed(p);
      if (p.rows.length) await send(p.rows, false);
    } catch (e) {
      setParsed({ rows: [], skipped: [], problems: [`파일을 읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`], sheet: null, file: f.name });
    }
  }
  const skippedBy = Object.entries((parsed?.skipped ?? []).reduce<Record<string, number>>((m, x) => { const k = x.why.replace(/\(.*\)$/, ''); m[k] = (m[k] ?? 0) + 1; return m; }, {}));
  const ok = preview && !('error' in preview) ? preview : null;
  const pending = ok && !ok.applied && (ok.added.length + ok.changed.length) > 0;
  return (
    <section className="bg-white border border-line rounded-xl p-5 flex flex-col gap-3 break-keep">
      <h2 className="text-[17px] font-bold">엑셀로 명단 가져오기</h2>
      <p className="text-sm text-ink-2">직원 신상 엑셀의 「직원 신상 관리」 시트를 올리면 성명·소속·근무부서·근무조·직무코드·입사일·연락처를 명단에 맞춥니다. 생산1팀(PET·PE)과 생산2팀만 가져오고, 출하·원료·식당·경비는 건너뜁니다. 먼저 바뀌는 내용을 보여 드리고, 「명단에 반영」을 눌러야 바뀝니다. 엑셀에 없는 사람은 지우지 않습니다.</p>
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" accept=".xlsx,.xls" aria-label="직원 신상 엑셀 파일" onChange={(e) => pick(e.target.files?.[0])} className="text-sm file:mr-3 file:h-10 file:px-4 file:rounded-md file:border file:border-line file:bg-white file:text-sm file:font-semibold file:text-ink hover:file:border-ink-3" />
        <button type="button" onClick={() => parsed && send(parsed.rows, true)} disabled={busy || !pending} className="h-10 px-5 rounded-md bg-brand text-white text-[15px] font-semibold hover:bg-brand-2 disabled:opacity-40">{busy ? '확인하는 중…' : '명단에 반영'}</button>
      </div>
      {parsed && (
        <div className="rounded-lg bg-ground px-4 py-3 text-sm">
          <div><b>{parsed.file}</b>{parsed.sheet ? <> · 「{parsed.sheet}」 시트</> : null} · 가져올 사람 {parsed.rows.length}명{skippedBy.length ? <> · 건너뜀 {skippedBy.map(([k, n]) => `${k} ${n}명`).join(', ')}</> : null}</div>
          {parsed.problems.length > 0 && <ul className="mt-1 text-vac list-disc pl-5">{parsed.problems.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
      )}
      {preview && 'error' in preview && <div role="status" className="text-sm text-vac">{preview.error}</div>}
      {ok && (
        <div role="status" className={`rounded-lg px-4 py-3 text-sm ${ok.applied ? 'bg-ok-bg' : 'border border-line'}`}>
          <div className={`font-semibold ${ok.applied ? 'text-ok' : 'text-ink'}`}>
            {ok.applied ? `명단에 반영했습니다. 새로 넣은 사람 ${ok.added.length}명 · 고친 사람 ${ok.changed.length}명.` : pending ? `반영하면 새로 넣을 사람 ${ok.added.length}명 · 고칠 사람 ${ok.changed.length}명 · 그대로 ${ok.same}명` : `명단이 엑셀과 같습니다 (${ok.same}명).`}
          </div>
          <div className="mt-2 flex flex-col gap-1.5 text-ink-2">
            {ok.added.length > 0 && <details><summary className="cursor-pointer">새로 넣을 사람 {ok.added.length}명</summary><div className="mt-1 pl-4">{ok.added.join(', ')}</div></details>}
            {ok.changed.length > 0 && <details><summary className="cursor-pointer">고칠 사람 {ok.changed.length}명</summary><ul className="mt-1 pl-4 flex flex-col gap-0.5">{ok.changed.map((c) => <li key={c.name}><b className="text-ink font-medium">{c.name}</b> · {c.fields.join(', ')}</li>)}</ul></details>}
            {ok.ambiguous.length > 0 && <div className="text-vac">같은 이름이 여럿이라 건너뜀: {ok.ambiguous.join(', ')} → 아래 표에서 직접 고쳐 주세요.</div>}
            {ok.missing.length > 0 && <details><summary className="cursor-pointer">엑셀에 없는 사람 {ok.missing.length}명 (지우지 않고 그대로 둡니다)</summary><div className="mt-1 pl-4">{ok.missing.join(', ')}</div></details>}
          </div>
        </div>
      )}
    </section>
  );
}
