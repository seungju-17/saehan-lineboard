'use client';
import { useCallback, useEffect, useState } from 'react';
import type { VendorRequest } from '@/lib/outsource';
import { SHIFT_HOURS } from '@/lib/shift';

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const dayKo = (d: string): string => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 (${WD[new Date(d + 'T00:00:00Z').getUTCDay()]})`;
type Data = { vendor: { id: number; name: string }; today: string; requests: VendorRequest[] };

/** 아웃소싱 업체 담당자 화면(휴대폰). 새한프라텍이 보낸 인원 요청을 보고, 보낼 인원을 눌러서 확정한다. */
export function VendorView({ token }: { token: string }): React.ReactElement {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(async (): Promise<void> => {
    const r = await fetch(`/api/public/vendor?token=${encodeURIComponent(token)}`);
    const j = await r.json() as Data & { error?: string };
    if (!r.ok) setErr(j.error ?? '링크가 올바르지 않습니다'); else setD(j);
  }, [token]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 조회 결과 반영
  useEffect(() => { load(); }, [load]);
  async function answer(id: number, confirmed: number, reply: string | null): Promise<void> {
    const r = await fetch('/api/public/vendor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, id, confirmed, reply }) });
    const j = await r.json() as { message?: string; error?: string };
    setNote(j.message ?? j.error ?? null); setOpen(null); await load();
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  }
  if (err) return <p className="text-[17px] text-ink-2">{err}. 새한프라텍 담당자에게 링크를 다시 받아 주세요.</p>;
  if (!d) return <p className="text-ink-3">불러오는 중</p>;
  const upcoming = d.requests.filter((r) => r.date >= d.today);
  const todo = upcoming.filter((r) => r.status === '요청');
  const done = upcoming.filter((r) => r.status !== '요청');
  return (
    <div className="flex flex-col gap-6">
      <header>
        <p className="text-[14px] text-ink-2">새한프라텍 인원 요청</p>
        <h1 className="text-[24px] font-bold leading-tight">{d.vendor.name} 담당자님</h1>
      </header>
      {note && <div role="status" className="rounded-lg bg-ok-bg text-ok px-4 py-3 font-semibold">{note}</div>}

      <section aria-labelledby="todo-h" className="flex flex-col gap-3">
        <h2 id="todo-h" className="text-[18px] font-bold">확정해 주실 요청 {todo.length}건</h2>
        {todo.length === 0 && <p className="text-[15px] text-ink-3">지금 기다리는 요청이 없습니다.</p>}
        {todo.map((r) => <Card key={r.id} r={r} open={open === r.id} onOpen={() => setOpen(r.id)} onAnswer={answer} />)}
      </section>

      {done.length > 0 && (
        <section aria-labelledby="done-h" className="flex flex-col gap-2">
          <h2 id="done-h" className="text-[18px] font-bold">답한 요청</h2>
          <ul className="rounded-2xl border border-line divide-y divide-line-2">
            {done.map((r) => (
              <li key={r.id} className="px-4 py-3 flex flex-col gap-0.5">
                <span className="flex items-center gap-2"><b className="text-[16px]">{dayKo(r.date)} {r.shift}</b><span className={`ml-auto rounded px-2 py-0.5 text-[13px] font-semibold ${r.status === '확정' ? 'bg-ok-bg text-ok' : 'bg-chip text-ink-3'}`}>{r.status === '확정' ? `${r.confirmed}명 확정` : r.confirmed === 0 ? '못 보냄' : '새한에서 취소'}</span></span>
                <span className="text-[14px] text-ink-2">{r.factory} · {r.gender === '무관' ? '남녀 무관' : r.gender + '자'} {r.count}명 요청</span>
                {(r.status === '확정' || r.confirmed === 0) && (open === r.id
                  ? <Answer r={r} onAnswer={answer} />
                  : <button type="button" onClick={() => setOpen(r.id)} className="self-start mt-1 h-10 px-3 rounded-md border border-line text-[14px]">인원 고치기</button>)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-[13px] text-ink-3 break-keep">근무 7일 전까지 확정해 주시면 공장에서 배치를 미리 정할 수 있습니다. 문의는 새한프라텍 지원팀으로 연락해 주세요.</p>
    </div>
  );
}

function Card({ r, open, onOpen, onAnswer }: { r: VendorRequest; open: boolean; onOpen: () => void; onAnswer: (id: number, n: number, reply: string | null) => Promise<void> }): React.ReactElement {
  return (
    <article className="rounded-2xl border border-line p-4 flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0">
          <p className="text-[20px] font-bold leading-tight">{dayKo(r.date)}</p>
          <p className="text-[17px] font-semibold">{r.shift} <span className="text-ink-2 font-normal text-[15px]">{SHIFT_HOURS[r.shift]}</span></p>
        </div>
        <span className="ml-auto shrink-0 rounded-lg bg-brand-soft text-brand px-3 py-1.5 text-[17px] font-bold whitespace-nowrap">{r.gender === '무관' ? '남녀 무관' : r.gender + '자'} {r.count}명</span>
      </div>
      <p className="text-[15px] text-ink-2">{r.factory}{r.gender === '여' ? ' · 품질검사' : ''}{r.note ? ` · ${r.note}` : ''}</p>
      <p className={`text-[14px] font-semibold ${r.due === '지남' ? 'text-vac' : r.due === '임박' ? 'text-wait' : 'text-ink-2'}`}>{r.due === '지남' ? '확정 기한이 지났습니다. 되는 대로 알려 주세요.' : `${dayKo(r.deadline)}까지 확정해 주세요`}</p>
      {open ? <Answer r={r} onAnswer={onAnswer} /> : <button type="button" onClick={onOpen} className="h-12 rounded-xl bg-brand text-white text-[16px] font-bold">보낼 인원 정하기</button>}
    </article>
  );
}

const NO_REASONS = ['인원이 없어요', '날짜가 안 돼요', '기타'];
function Answer({ r, onAnswer }: { r: VendorRequest; onAnswer: (id: number, n: number, reply: string | null) => Promise<void> }): React.ReactElement {
  const [n, setN] = useState<number>(r.confirmed ?? r.count);
  const [no, setNo] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async (count: number, reply: string | null): Promise<void> => { setBusy(true); await onAnswer(r.id, count, reply); setBusy(false); };
  if (no) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-[15px] font-semibold">못 보내시는 이유를 골라 주세요</p>
        <div className="grid grid-cols-1 gap-2">{NO_REASONS.map((x) => <button key={x} type="button" disabled={busy} onClick={() => go(0, x)} className="h-12 rounded-xl border border-line text-[16px]">{x}</button>)}</div>
        <button type="button" onClick={() => setNo(false)} className="h-11 text-[15px] text-ink-2">돌아가기</button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-center gap-3" aria-label="보낼 인원">
        <button type="button" aria-label="한 명 빼기" onClick={() => setN(Math.max(1, n - 1))} className="h-12 w-12 rounded-xl border border-line text-[22px]">−</button>
        <span className="w-20 text-center text-[26px] font-bold tabular-nums">{n}명</span>
        <button type="button" aria-label="한 명 더하기" onClick={() => setN(Math.min(r.count, n + 1))} className="h-12 w-12 rounded-xl border border-line text-[22px]">+</button>
      </div>
      {n < r.count && <p className="text-center text-[14px] text-wait">요청보다 {r.count - n}명 적게 보냅니다</p>}
      <button type="button" disabled={busy} onClick={() => go(n, null)} className="h-12 rounded-xl bg-brand text-white text-[16px] font-bold disabled:opacity-50">{n}명 보낼게요</button>
      <button type="button" onClick={() => setNo(true)} className="h-11 rounded-xl border border-line text-[15px] text-ink-2">이번엔 못 보내요</button>
    </div>
  );
}
