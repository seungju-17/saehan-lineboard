'use client';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { Stats, ScoreRow } from '@/lib/stats';
import { SCORE_RULE } from '@/lib/rules';
import { fmtShort, todaySeoul } from '@/lib/shift';
import { groupColor } from '@/lib/colors';
import * as XLSX from 'xlsx';
import { scoreSheet, scoreSheetName } from '@/lib/score-sheet';

/* 현황 = 근태 점수. 한 화면이 답하는 질문: "누가 성실하고, 누구를 챙겨야 하나?" */
const FACTORIES = [[1, '1공장'], [2, '2공장']] as const;
const R = SCORE_RULE;

const who = (r: ScoreRow): string => (r.work_type === '주간고정' ? '주간고정' : ['A', 'B', 'C'].includes(r.grp) ? `${r.grp}조` : r.grp);

export function Dashboard(): React.ReactElement {
  const [factory, setFactory] = useState<number>(2);
  const [grp, setGrp] = useState<string>('전체');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [s, setS] = useState<Stats | null>(null);
  const date = useMemo(() => todaySeoul(), []);
  const load = useCallback(async (): Promise<void> => {
    const r = await fetch(`/api/stats?factory=${factory}&date=${date}&days=${R.days}`); if (r.ok) setS(await r.json());
  }, [factory, date]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 조회 결과 반영
  useEffect(() => { load(); }, [load]);

  const groups = useMemo(() => ['전체', ...Array.from(new Set((s?.rows ?? []).map(who))).sort()], [s]);
  const rows = useMemo(() => (s?.rows ?? []).filter((r) => (grp === '전체' || who(r) === grp) && (!q.trim() || r.name.includes(q.trim()))), [s, grp, q]);
  const sum = s?.summary;
  const worst = useMemo(() => [...(s?.rows ?? [])].filter((r) => r.parts.total < R.watch).sort((a, b) => a.parts.total - b.parts.total), [s]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold tracking-tight leading-none">현황</h1>
          <p className="mt-2 text-[15px] text-ink-2">
            {!s ? '불러오는 중…' : `근태 점수 · 최근 ${R.days}일 (${fmtShort(s.since).split(' ')[0]} ~ ${fmtShort(s.date).split(' ')[0]}) · `}
            {s && (worst.length === 0 ? <span>관리가 필요한 사람은 없습니다.</span>
              : <span><b className="text-vac font-semibold">{worst.length}명</b>이 {R.watch}점 아래입니다. 가장 낮은 사람: {worst.slice(0, 3).map((r) => `${r.name} ${r.parts.total}점`).join(', ')}</span>)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <Seg value={String(factory)} options={FACTORIES.map(([id, n]) => [String(id), n])} onChange={(v) => { setFactory(Number(v)); setGrp('전체'); setOpen(null); }} />
        </div>
      </div>

      {!s || !sum ? <div className="py-16 text-center text-ink-3">불러오는 중…</div> : (
        <>
          {/* 숫자 넷: 한 상자를 칸으로 나눈다 */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border border-line rounded-xl overflow-hidden">
            <Figure label="평균 점수" value={sum.avg === null ? '–' : String(sum.avg)} unit="점" lead note={`${sum.people}명 기준 · 100점 만점`} />
            <Figure label={`관리 필요 (${R.watch}점 미만)`} value={String(sum.watch)} unit="명" alert={sum.watch > 0} note={sum.watch > 0 ? '아래 표에서 빨간 표시' : '없음'} />
            <Figure label="결근" value={String(sum.absent)} unit="회" note={`최근 ${R.days}일 합계 · 경조사 제외`} />
            <Figure label="대체 요청 수락" value={sum.answered ? `${Math.round((sum.accepted / sum.answered) * 100)}` : '–'} unit={sum.answered ? '%' : ''} note={sum.answered ? `응답 ${sum.answered}건 중 ${sum.accepted}건` : '응답한 요청 없음'} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] items-start">
            <section className="bg-white border border-line rounded-xl min-w-0">
              <div className="flex flex-wrap items-center gap-2 px-4 pt-4 pb-3">
                <h2 className="text-[17px] font-semibold mr-auto">사람별 근태 점수 <span className="text-[14px] font-normal text-ink-3">{rows.length}명 · 높은 순</span></h2>
                <Seg value={grp} options={groups.map((g) => [g, g])} onChange={(v) => { setGrp(v); setOpen(null); }} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 찾기" aria-label="이름 찾기" className="h-9 w-32 px-3 rounded-md border border-line text-[14px] focus:outline-none focus:border-ink-3" />
                <button type="button" disabled={rows.length === 0} onClick={() => { const fn = FACTORIES.find(([id]) => id === factory)?.[1] ?? ''; XLSX.writeFile(scoreSheet(s, fn, rows, grp), scoreSheetName(s, fn)); }} title="보이는 사람을 항목별 점수와 반장 의견 칸이 있는 엑셀로 저장합니다" className="h-9 px-3 rounded-md border border-line text-[14px] hover:border-ink-3 disabled:opacity-40">평가표 엑셀</button>
                <a href={`/api/attendance/export?month=${s.date.slice(0, 7)}&factory=${factory}`} title="이번 달 사람별 근무·근태를 날짜 칸으로 적은 월 근태표(.xlsx)" className="h-9 px-3 inline-flex items-center rounded-md border border-line bg-white text-[14px] text-ink-2 hover:text-ink hover:border-ink-3 whitespace-nowrap">월 근태표 엑셀</a>
              </div>
              {rows.length === 0 ? <p className="py-10 text-center text-[14px] text-ink-3">{s.rows.length === 0 ? '이 공장에 등록된 직원이 없습니다. 직원 화면에서 소속 공장을 정하면 여기에 나옵니다.' : '찾는 이름이 없습니다.'}</p> : (
                <table className="w-full text-[15px]">
                  <thead>
                    <tr className="text-[13px] text-ink-3 border-b border-line">
                      <th className="text-right font-medium py-2 pl-3 sm:pl-4 pr-1 sm:pr-2 w-10 sm:w-14 whitespace-nowrap">순위</th>
                      <th className="text-left font-medium py-2 px-2">이름</th>
                      <th className="text-left font-medium py-2 px-2 sm:w-[34%]">점수</th>
                      <th className="text-right font-medium py-2 px-2">결근</th>
                      <th className="text-right font-medium py-2 px-2 hidden sm:table-cell">지각·조퇴</th>
                      <th className="text-right font-medium py-2 px-2 hidden md:table-cell">대체 수락 / 거절</th>
                      <th className="py-2 pr-3 sm:pr-4 pl-1 sm:pl-2 w-6"><span className="sr-only">펼치기</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const rank = s.rows.indexOf(r) + 1, isOpen = open === r.id, gc = groupColor(r.grp, r.work_type);
                      return (
                        <Fragment key={r.id}>
                          <tr onClick={() => setOpen(isOpen ? null : r.id)} className={`border-b border-line-2 cursor-pointer hover:bg-ground/70 ${isOpen ? 'bg-ground/70' : ''}`} aria-expanded={isOpen}>
                            <td className="py-2.5 pl-3 sm:pl-4 pr-1 sm:pr-2 text-right tabular-nums text-ink-3">{rank}</td>
                            <td className="py-2.5 px-2">
                              <div className="font-semibold whitespace-nowrap">{r.name}</div>
                              <div className="text-[12px] text-ink-3 whitespace-nowrap"><i className="inline-block w-2 h-2 rounded-sm mr-1 align-middle" style={{ background: gc.ink }} />{who(r)}{r.affiliation ? ` · ${r.affiliation}` : ''}</div>
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="flex items-center gap-2 sm:gap-2.5">
                                <span className={`w-9 text-right text-[18px] font-bold tabular-nums ${r.parts.total < R.watch ? 'text-vac' : ''}`}>{r.parts.total}</span>
                                <span className="hidden sm:block flex-1 h-2 rounded bg-line-2 overflow-hidden min-w-12"><span className="block h-full rounded" style={{ width: `${r.parts.total}%`, background: r.parts.total < R.watch ? '#c8362b' : r.parts.total >= R.good ? '#1d7a4a' : '#8b919c' }} /></span>
                                {r.grade !== '보통' && <Grade g={r.grade} />}
                              </div>
                            </td>
                            <td className={`py-2.5 px-2 text-right tabular-nums whitespace-nowrap ${r.absent ? 'font-semibold' : 'text-ink-3'}`}>{r.absent ? `${r.absent}회` : '–'}</td>
                            <td className={`py-2.5 px-2 text-right tabular-nums hidden sm:table-cell ${r.late ? '' : 'text-ink-3'}`}>{r.late ? `${r.late}회` : '–'}</td>
                            <td className="py-2.5 px-2 text-right tabular-nums hidden md:table-cell">{r.accepted + r.declined ? <>{r.accepted} <span className="text-ink-3">/ {r.declined}</span></> : <span className="text-ink-3">–</span>}</td>
                            <td className="py-2.5 pr-3 sm:pr-4 pl-1 sm:pl-2 text-ink-3"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></td>
                          </tr>
                          {isOpen && <tr className="border-b border-line-2 bg-ground/40"><td colSpan={7} className="px-3 sm:px-4 py-4"><Detail r={r} /></td></tr>}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>

            <aside className="bg-white border border-line rounded-xl p-4 text-[14px] break-keep">
              <h2 className="text-[17px] font-semibold">점수 기준</h2>
              <p className="mt-1 text-ink-2">최근 {R.days}일, 100점 만점. 모든 근무자에게 같은 기준을 씁니다.</p>
              <dl className="mt-4 flex flex-col gap-3">
                <Rule name="결근" max={R.absent.max} text={`결근 1회마다 −${R.absent.per}점`} />
                <Rule name="지각·조퇴" max={R.late.max} text={`1회마다 −${R.late.per}점`} />
                <Rule name="대체 협조" max={R.coop.max} text={`${R.coop.start}점에서 시작, 수락 +${R.coop.per} · 거절·무응답 −${R.coop.per}`} />
              </dl>
              <div className="mt-4 pt-3 border-t border-line-2 text-ink-2">
                <div className="font-medium text-ink">점수에서 빼는 것</div>
                <div className="mt-1">경조사(결혼·장례 등), 연차, 병가, 반차, 교육</div>
              </div>
              <div className="mt-4 pt-3 border-t border-line-2 text-ink-2">
                <div className="font-medium text-ink">어디에 쓰나</div>
                <p className="mt-1">자동 배치에서 그날 출근 조 인원이 라인 자리보다 많으면 점수 높은 사람부터 넣습니다. 남는 사람은 「자리 없는 출근자」로 점수와 함께 보여 줍니다.</p>
                <p className="mt-1">빈 자리 대체 요청 후보 순서에는 쓰지 않습니다.</p>
              </div>
              <div className="mt-4 pt-3 border-t border-line-2 flex flex-wrap gap-x-3 gap-y-1.5 items-center">
                <Grade g="우수" /><span className="text-ink-3">{R.good}점 이상</span>
                <span className="text-ink-2">표시 없음</span><span className="text-ink-3">{R.watch}~{R.good - 1}점 (보통)</span>
                <Grade g="관리 필요" /><span className="text-ink-3">{R.watch}점 미만</span>
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

function Detail({ r }: { r: ScoreRow }): React.ReactElement {
  const parts: [string, number, number, string][] = [
    ['결근', r.parts.absent, R.absent.max, r.absent ? `${r.absent}회` : '없음'],
    ['지각·조퇴', r.parts.late, R.late.max, r.late ? `${r.late}회` : '없음'],
    ['대체 협조', r.parts.coop, R.coop.max, r.accepted + r.declined ? `수락 ${r.accepted} · 거절 ${r.declined}` : '받은 요청 없음'],
  ];
  return (
    <div className="grid gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
      <div className="flex flex-col gap-2">
        <div className="text-[13px] text-ink-3">{r.name} 점수 내역</div>
        {parts.map(([name, got, max, why]) => (
          <div key={name} className="flex items-baseline justify-between gap-3 bg-white rounded-md px-3 py-2 border border-line-2">
            <span><span className="font-medium">{name}</span> <span className="text-[13px] text-ink-3">{why}</span></span>
            <span className="tabular-nums whitespace-nowrap"><b className={got < max ? 'text-ink' : 'text-ok'}>{got}</b><span className="text-ink-3"> / {max}</span></span>
          </div>
        ))}
        <div className="flex items-baseline justify-between px-3 pt-1"><span className="font-semibold">합계</span><span className="tabular-nums text-[18px] font-bold">{r.parts.total}<span className="text-[13px] font-normal text-ink-3"> / 100</span></span></div>
      </div>
      <div className="min-w-0">
        <div className="text-[13px] text-ink-3">기록 {r.records.length ? `${r.records.length}건` : ''}{r.excused ? ` · 그중 점수에서 뺀 기록 ${r.excused}건` : ''}</div>
        {r.records.length === 0 ? <p className="mt-2 text-ink-2">최근 {R.days}일 동안 결근·지각·대체 요청 기록이 없습니다.</p> : (
          <ul className="mt-2 flex flex-col max-h-60 overflow-auto pr-1">
            {r.records.map((x, i) => (
              <li key={i} className="grid grid-cols-[5.5rem_minmax(0,1fr)_3rem] gap-2 py-1.5 border-b border-line-2 last:border-0">
                <span className="tabular-nums text-ink-2">{fmtShort(x.date)}</span>
                <span className="truncate">{x.what}</span>
                <span className={`text-right tabular-nums ${x.effect === '제외' ? 'text-ink-3' : x.effect.startsWith('+') ? 'text-ok font-semibold' : 'text-vac font-semibold'}`}>{x.effect}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Figure({ label, value, unit, note, lead, alert }: { label: string; value: string; unit: string; note: string; lead?: boolean; alert?: boolean }): React.ReactElement {
  return (
    <div className="bg-white px-4 py-3.5 min-w-0">
      <div className="text-[14px] text-ink-2 truncate">{label}</div>
      <div className={`mt-1 ${lead ? 'text-[34px]' : 'text-[26px]'} font-bold leading-none tabular-nums ${alert ? 'text-vac' : ''}`}>{value}<span className="ml-0.5 text-[14px] font-normal text-ink-3">{unit}</span></div>
      <div className="mt-1.5 text-[12px] text-ink-3 truncate">{note}</div>
    </div>
  );
}

function Rule({ name, max, text }: { name: string; max: number; text: string }): React.ReactElement {
  return (
    <div>
      <dt className="flex items-baseline justify-between"><span className="font-semibold">{name}</span><span className="tabular-nums text-ink-2">{max}점</span></dt>
      <dd className="text-ink-2">{text}</dd>
    </div>
  );
}

function Grade({ g }: { g: ScoreRow['grade'] }): React.ReactElement {
  const c = g === '우수' ? 'bg-ok-bg text-ok' : g === '관리 필요' ? 'bg-vac-bg text-vac' : 'bg-chip text-ink-2';
  return <span className={`inline-flex items-center h-6 px-2 rounded text-[12px] font-semibold whitespace-nowrap flex-none ${c}`}>{g}</span>;
}

function Seg({ value, options, onChange }: { value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void }): React.ReactElement {
  return (
    <div className="inline-flex h-9 p-0.5 rounded-md bg-line-2" role="group">
      {options.map(([v, label]) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v} className={`px-3 rounded text-sm whitespace-nowrap transition-colors ${value === v ? 'bg-white text-ink font-semibold' : 'text-ink-2 hover:text-ink'}`}>{label}</button>
      ))}
    </div>
  );
}
