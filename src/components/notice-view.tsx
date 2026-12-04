'use client';
import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { DEFAULT_NOTICE, NOTICE_DEPTS, noticeFileName, noticeSheet, noticeText, type NoticeBlock } from '@/lib/notice';
import { fmtKo } from '@/lib/shift';

const KEY = 'lb_notice_text';
const cell = 'border border-ink/70 px-2 py-1.5';

/** 하루 배치 안내문(근무배치표 VER.01 모양). 화면에서 확인하고 인쇄 · 엑셀 저장 · 글로 복사(카카오톡용). 공지사항은 고쳐 쓰면 이 브라우저에 기억한다. */
export function NoticeView({ blocks }: { blocks: NoticeBlock[] }): React.ReactElement {
  const [notice, setNotice] = useState(DEFAULT_NOTICE);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장해 둔 공지를 처음 한 번 읽는다
  useEffect(() => { try { const t = localStorage.getItem(KEY); if (t) setNotice(t); } catch { /* 저장소 없음 */ } }, []);
  function saveNotice(t: string): void { setNotice(t); try { localStorage.setItem(KEY, t); } catch { /* 저장소 없음 */ } }
  function excel(): void {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, noticeSheet(blocks, notice), '근무배치표');
    // 파일 이름을 지키려고 직접 내려받기 링크를 만든다
    const blob = new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = noticeFileName(blocks); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copy(): Promise<void> {
    const t = noticeText(blocks, notice);
    try { await navigator.clipboard.writeText(t); setMsg('복사했습니다. 카카오톡 등에 붙여 넣으세요.'); }
    catch { setMsg('복사하지 못했습니다. 아래 글을 길게 눌러 복사하세요.'); setEditing(false); window.prompt('복사할 글', t); }
  }
  const missing = [...new Set(blocks.flatMap((b) => b.noBoard.map((f) => `${fmtKo(b.date)} ${b.shift} ${f}`)))];
  return (
    <div className="mx-auto max-w-4xl flex flex-col gap-4 break-keep">
      <div className="print:hidden flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight leading-none">배치 안내문</h1>
          <p className="mt-1.5 text-sm text-ink-2">{blocks.map((b) => `${fmtKo(b.date)} ${b.shift}`).join(' → ')} · 표에 넣은 사람 그대로입니다. 반장·OP 직책은 넣지 않습니다.</p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={copy} className="h-10 px-4 rounded-md border border-line bg-white text-[15px] font-semibold text-ink hover:border-ink-3">글로 복사</button>
          <button type="button" onClick={excel} className="h-10 px-4 rounded-md border border-line bg-white text-[15px] font-semibold text-ink hover:border-ink-3">엑셀 저장</button>
          <button type="button" onClick={() => window.print()} className="h-10 px-4 rounded-md bg-brand text-white text-[15px] font-semibold hover:bg-brand-2">인쇄</button>
        </div>
        {msg && <div role="status" className="basis-full text-sm text-ok">{msg}</div>}
        {missing.length > 0 && <div className="basis-full text-sm text-vac">아직 표가 없는 교대: {missing.join(', ')}</div>}
      </div>

      <div className="bg-white border border-line rounded-xl p-3 sm:p-5 print:border-0 print:p-0 text-ink text-[14px]">
        <div className="text-center text-[19px] sm:text-[22px] font-extrabold tracking-[0.2em] sm:tracking-[0.3em] border-2 border-ink py-2">부서별 근무자 배치</div>
        {blocks.map((b) => (
          <div key={b.date + b.shift} className="mt-3 overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[640px] print:min-w-0 border-collapse">
            <colgroup><col className="w-[12%]" /><col className="w-[5%]" /><col className="w-[11%]" /><col className="w-[6%]" /><col /><col className="w-[6%]" /><col className="w-[6%]" /></colgroup>
            <thead>
              <tr className="bg-ground font-bold text-[15px]">
                <td colSpan={4} className={`${cell} text-center`}>{b.shift}근무</td>
                <td className={`${cell} text-center`}>{fmtKo(b.date)}</td>
                <td className={`${cell} text-center`}>총인원</td>
                <td className={`${cell} text-center tabular-nums`}>{b.total}</td>
              </tr>
              <tr className="text-center text-[13px] text-ink-2">
                <td colSpan={4} className={cell}>부서</td><td className={cell}>근무자</td><td className={cell}>인원</td><td className={cell}>계</td>
              </tr>
            </thead>
            <tbody>
              {(['생산1팀', '생산2팀'] as const).map((team) => {
                const rs = b.rows.filter((r) => r.team === team); const sum = rs.reduce((t, r) => t + r.names.length, 0);
                return rs.map((r, i) => {
                  const first = i === 0 || rs[i - 1].sex !== r.sex; const span = rs.filter((x) => x.sex === r.sex).length;
                  return (
                    <tr key={team + i}>
                      {i === 0 && <td rowSpan={rs.length} className={`${cell} text-center font-semibold`}>{team}</td>}
                      {first && <td rowSpan={span} className={`${cell} text-center`}>{r.sex}</td>}
                      {first && <td rowSpan={span} className={`${cell} text-center`}>{r.job}</td>}
                      {r.zone ? <td className={`${cell} text-center`}>{r.zone}</td> : first ? <td rowSpan={span} className={cell} /> : null}
                      <td className={`${cell} ${r.names.length ? '' : 'text-ink-3'}`}>{r.names.length ? r.names.join(', ') : '—'}</td>
                      <td className={`${cell} text-center tabular-nums`}>{r.names.length}</td>
                      {i === 0 && <td rowSpan={rs.length} className={`${cell} text-center font-semibold tabular-nums`}>{sum}</td>}
                    </tr>
                  );
                });
              })}
              <tr className="text-center text-[13px] text-ink-2"><td colSpan={4} className={cell}>부서</td><td colSpan={3} className={cell}>기타 내용</td></tr>
              {NOTICE_DEPTS.map((d) => (
                <tr key={d}><td colSpan={4} className={`${cell} text-center`}>{d}</td><td colSpan={3} className={`${cell} ${b.notes[d] ? '' : 'text-ink-3'}`}>{b.notes[d] || ''}</td></tr>
              ))}
            </tbody>
          </table>
          </div>
        ))}
        <table className="w-full mt-3 border-collapse">
          <tbody>
            <tr>
              <td className={`${cell} w-[12%] text-center font-semibold align-middle`}>공지사항</td>
              <td className={cell}>
                {editing
                  ? <textarea aria-label="공지사항" value={notice} onChange={(e) => saveNotice(e.target.value)} rows={4} className="w-full rounded border border-line p-2 text-[14px] focus:border-brand print:hidden" />
                  : <div className="whitespace-pre-line leading-relaxed">{notice}</div>}
              </td>
            </tr>
          </tbody>
        </table>
        <div className="mt-2 flex gap-3 text-sm print:hidden">
          <button type="button" onClick={() => setEditing((v) => !v)} className="text-brand hover:underline">{editing ? '공지 고치기 끝' : '공지사항 고치기'}</button>
          {notice !== DEFAULT_NOTICE && <button type="button" onClick={() => saveNotice(DEFAULT_NOTICE)} className="text-ink-3 hover:underline">처음 문구로</button>}
          <span className="text-ink-3">고친 공지는 이 컴퓨터에 기억합니다.</span>
        </div>
      </div>
    </div>
  );
}
