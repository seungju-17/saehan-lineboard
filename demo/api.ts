/* 브라우저 판: /api/* 호출을 서버 없이 repo 함수로 바로 연결한다. src/app/api/* 와 같은 동작. */
import { getDb } from './db-shim';
import { type AttendanceKind, type Settings, getSettings, setSettings, setNeed, listAccounts, personByPhone, personByToken, addPerson, cancelRequests, proposeBoard, requestVacancies, personSkills, setSkill, listProducts, setProductNeed, monthView, confirmMonth, pendingUnavailable, decideUnavailable, requestUnavailable, setAttendance, setNote, setStopped, allRequests, autoFill, clearVacancy, confirmBoard, findOrCreatePerson, getBoard, markRead, monthSummary, myWork, adminInbox, decideLeave, requestLeave, returnBoard, weekHoursFor, nextCandidates, people, removePerson, respond, sendRequests, setProduct, unconfirmBoard, revertProposal, EDIT_ACTIONS, hardLines, setHard } from '../src/lib/repo';
import { todaySeoul, type Shift } from '../src/lib/shift';
import { CAN, PLACE_ACTIONS, placeDenied, type LeaveKind, type Role } from '../src/lib/rules';
import { getStats } from '../src/lib/stats';
import { importMonth, type MonthRow } from '../src/lib/month-import';
import { importRoster, type RosterRow } from '../src/lib/roster-import';
import { generateDay, generateMonth } from '../src/lib/planner';
import { staffingWeek } from '../src/lib/staffing';
import { cancelVendorRequest, createVendorRequest, updateVendor, vendorAnswer, vendorView, type VendorGender } from '../src/lib/outsource';

/** 체험판의 지금 역할. 로그인 안 했으면 담당자로 본다(/api/session과 같게). */
function demoRole(): { role: Role; factory_id: number | null } {
  try { const r = localStorage.getItem('lb_role'); if (r) { const o = JSON.parse(r) as { role: Role; factory_id: number | null }; return { role: o.role, factory_id: o.factory_id ?? null }; } } catch { /* 저장소 없음 */ }
  return { role: '담당자', factory_id: null };
}
const json = (data: unknown, status = 200): Response => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

async function handle(url: string, init?: RequestInit): Promise<Response> {
  const u = new URL(url, 'http://local');
  const method = (init?.method ?? 'GET').toUpperCase();
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
  const path = u.pathname;
  try {
    if (path === '/api/board') {
      if (method === 'GET' && u.searchParams.get('month')) return json({ dates: monthSummary(u.searchParams.get('month')!, u.searchParams.get('shift') as Shift, Number(u.searchParams.get('factory'))) });
      const src = method === 'GET' ? Object.fromEntries(u.searchParams) : body;
      const date = String(src.date ?? ''), shift = String(src.shift ?? '') as Shift, factory = Number(src.factory);
      if (!date || !shift || !factory) return json({ error: 'date, shift, factory' }, 400);
      const board = getBoard(date, shift, factory);
      if (method === 'GET') return json(board);
      const me = demoRole();
      if (PLACE_ACTIONS.has(String(body.action)) && !CAN.place(me.role, me.factory_id, factory)) return json({ error: placeDenied(factory) }, 403);
      let extra: Record<string, unknown> = {};
      const postId = Number(body.postId), personId = Number(body.personId);
      if (EDIT_ACTIONS.has(String(body.action)) && revertProposal(board.id, String(body.action))) extra = { reverted: true };
      switch (body.action) {
        case 'product': setProduct(board.id, postId, (body.product as string | null) ?? null); break;
        case 'add': addPerson(board.id, postId, body.personId ? personId : findOrCreatePerson(String(body.name ?? ''), factory).id); break;
        case 'remove': extra = { ...extra, ...removePerson(board.id, postId, personId, false) }; break;
        case 'absent': removePerson(board.id, postId, personId, true); extra = sendRequests(board.id, postId, personId); break;
        case 'send': extra = sendRequests(board.id, postId, null, undefined, body.personId ? personId : undefined); break;
        case 'next': extra = nextCandidates(board.id, postId); break;
        case 'cancel': clearVacancy(board.id, postId); break;
        case 'cancel_requests': extra = cancelRequests(board.id, postId, body.requestId ? Number(body.requestId) : null); break;
        case 'need': setNeed(board.id, postId, body.need === null || body.need === undefined || body.need === '' ? null : Number(body.need)); break;
        case 'stop': setStopped(board.id, postId, !!body.stopped); break;
        case 'note': setNote(board.id, (body.note as string | null) ?? null); break;
        case 'attend': extra = setAttendance(board.id, body.postId ? postId : null, personId, (body.kind as AttendanceKind | null) ?? null, (body.note as string | null) ?? null, undefined, typeof body.request === 'boolean' ? body.request : undefined); break;
        case 'propose': proposeBoard(board.id); break;
        case 'return': returnBoard(board.id, (body.note as string | null) ?? null); break;
        case 'autofill': extra = { ...extra, ...autoFill(board.id) }; break;
        case 'request_all': extra = { ...extra, ...requestVacancies(board.id) }; break;
        case 'generate_day': extra = { ...extra, ...generateDay(board.id, body.mode === 'redo' ? 'redo' : 'fill') }; break;
        case 'confirm': extra = confirmBoard(board.id); break;
        case 'unconfirm': unconfirmBoard(board.id); break;
        default: return json({ error: 'unknown action' }, 400);
      }
      return json({ ...getBoard(date, shift, factory), ...extra });
    }
    if (path === '/api/import/month') {
      const rows = Array.isArray(body.rows) ? body.rows as MonthRow[] : [];
      if (!rows.length) return json({ error: '올릴 줄이 없습니다' }, 400);
      return json(importMonth(rows, { today: todaySeoul() }));
    }
    if (path === '/api/import/roster') {
      const rows = Array.isArray(body.rows) ? body.rows as RosterRow[] : [];
      if (!rows.length) return json({ error: '가져올 사람이 없습니다' }, 400);
      return json(importRoster(rows, body.apply === true));
    }
    if (path === '/api/stats') {
      const factory = Number(u.searchParams.get('factory') ?? 2), date = u.searchParams.get('date') ?? todaySeoul();
      const days = Math.min(365, Math.max(30, Number(u.searchParams.get('days') ?? 90)));
      return json(getStats(date, factory, days));
    }
    if (path === '/api/requests') return json(allRequests());
    if (path === '/api/leaves') {
      if (method === 'GET') return json(adminInbox());
      let who = '관리자'; try { const r = localStorage.getItem('lb_role'); if (r) who = (JSON.parse(r) as { name: string }).name; } catch { /* 저장소 없음 */ }
      const r = decideLeave(Number(body.id), !!body.approve, (body.reply as string | null) ?? null, who);
      return json(r, r.ok ? 200 : 409);
    }
    if (path === '/api/settings') { if (method === 'GET') return json(getSettings()); try { return json(setSettings(body as Partial<Settings>)); } catch (e) { return json({ error: (e as Error).message }, 400); } }
    if (path === '/api/products') {
      if (method === 'GET') return json(listProducts(Number(u.searchParams.get('factory'))));
      setProductNeed(Number(body.factory), String(body.name), body.need === null || body.need === undefined ? null : Number(body.need)); return json({ ok: true });
    }
    if (path === '/api/month') {
      if (method === 'GET') return json({ cells: monthView(String(u.searchParams.get('month')), Number(u.searchParams.get('factory'))) });
      { const me = demoRole(); if (!CAN.place(me.role, me.factory_id, Number(body.factory))) return json({ error: placeDenied(Number(body.factory)) }, 403); }
      if (body.action === 'generate') return json(generateMonth(String(body.month), Number(body.factory), body.mode === 'redo' ? 'redo' : 'fill'));
      if (body.action === 'confirm') return json(confirmMonth(String(body.month), Number(body.factory)));
      return json({ error: 'action' }, 400);
    }
    if (path === '/api/unavailable') {
      if (method === 'GET') return json(pendingUnavailable());
      let who = '관리자'; try { const r = localStorage.getItem('lb_role'); if (r) who = (JSON.parse(r) as { name: string }).name; } catch { /* 저장소 없음 */ }
      const r = decideUnavailable(Number(body.id), !!body.approve, (body.reply as string | null) ?? null, who); return json(r, r.ok ? 200 : 409);
    }
    if (path === '/api/skills') {
      if (method === 'GET') return json(personSkills(Number(u.searchParams.get('person'))));
      setSkill(Number(body.person), Number(body.post), (body.level as '불가' | '가능' | '숙련' | null) ?? null); return json({ ok: true });
    }
    if (path === '/api/people') {
      if (method === 'GET') { const h = weekHoursFor(todaySeoul()); return json(people(getDb(), false).map((p) => ({ ...p, week_hours: h.get(p.id) ?? 0 }))); }
      const { id, ...u2 } = body as { id: number } & Record<string, unknown>;
      const allowed = ['phone', 'grp', 'work_type', 'affiliation', 'active', 'home_factory_id', 'unit', 'gender'];
      const sets = allowed.filter((k) => k in u2);
      if (!id || !sets.length) return json({ error: 'nothing to update' }, 400);
      getDb().prepare(`UPDATE people SET ${sets.map((k) => `${k}=?`).join(', ')} WHERE id=?`).run(...sets.map((k) => u2[k] ?? null), id);
      return json({ ok: true });
    }
    if (path === '/api/login') {
      if (method === 'DELETE') { try { localStorage.removeItem('lb_role'); localStorage.removeItem('lb_me'); } catch { /* 저장소 없음 */ } return json({ ok: true }); }
      if (body.phone !== undefined) {
        const p = personByPhone(String(body.phone));
        if (!p) return json({ error: '등록된 전화번호가 아닙니다. 체험판은 직원 화면의 번호를 쓰세요.' }, 404);
        if (body.code === undefined) return json({ ok: true, name: p.name, sent: true, demoCode: '1234' });
        if (String(body.code).trim() !== '1234') return json({ error: '인증번호가 맞지 않습니다' }, 401);
        try { localStorage.setItem('lb_me', p.token); localStorage.removeItem('lb_role'); } catch { /* 저장소 없음 */ }
        return json({ ok: true, kind: 'worker', name: p.name });
      }
      // 체험판 관리자: 아이디만 맞으면 들어간다 (teamlead · staff · lead1 · lead2)
      const a = listAccounts().find((x) => x.username === String(body.username ?? '').trim());
      if (!a) return json({ error: '아이디는 teamlead · staff · lead1 · lead2 중 하나입니다' }, 401);
      try { localStorage.setItem('lb_role', JSON.stringify({ kind: 'admin', id: a.id, name: a.name, role: a.role, factory_id: a.factory_id })); localStorage.removeItem('lb_me'); } catch { /* 저장소 없음 */ }
      return json({ ok: true, kind: 'admin', name: a.name, role: a.role });
    }
    if (path === '/api/session') {
      let role: string | null = null, me: string | null = null;
      try { role = localStorage.getItem('lb_role'); me = localStorage.getItem('lb_me'); } catch { /* 저장소 없음 */ }
      if (role) return json(JSON.parse(role));
      const p = me ? personByToken(me) : null;
      if (p) return json({ kind: 'worker', name: p.name });
      // 체험판은 로그인 없이 담당자로 들어온 것으로 본다
      return json({ kind: 'admin', id: 0, name: '지원팀 담당자', role: '담당자', factory_id: null });
    }
    if (path === '/api/posts') { if (method === 'GET') return json(hardLines()); return setHard(Number(body.id), !!body.hard) ? json({ ok: true }) : json({ error: '라인을 찾을 수 없습니다' }, 404); }
    if (path === '/api/staffing') {
      if (method === 'GET') return json(staffingWeek(u.searchParams.get('date') ?? todaySeoul()));
      let who = '관리자'; try { const r = localStorage.getItem('lb_role'); if (r) who = (JSON.parse(r) as { name: string }).name; } catch { /* 저장소 없음 */ }
      let r: { ok: boolean; message: string };
      if (body.action === 'request') r = createVendorRequest({ vendorId: Number(body.vendorId), date: String(body.date), shift: body.shift as Shift, factoryId: Number(body.factoryId), gender: body.gender as VendorGender, count: Number(body.count), note: (body.note as string | null) ?? null, by: who });
      else if (body.action === 'cancel') r = cancelVendorRequest(Number(body.id));
      else if (body.action === 'vendor') r = updateVendor(Number(body.id), { name: body.name as string | undefined, contact: (body.contact as string | null | undefined) });
      else return json({ error: 'action' }, 400);
      return json(r, r.ok ? 200 : 409);
    }
    if (path === '/api/public/vendor') {
      if (method === 'GET') { const v = vendorView(u.searchParams.get('token') ?? ''); return v ? json(v) : json({ error: '링크가 올바르지 않습니다' }, 404); }
      const r = vendorAnswer(String(body.token ?? ''), Number(body.id), Number(body.confirmed), (body.reply as string | null) ?? null); return json(r, r.ok ? 200 : 409);
    }
    if (path === '/api/public/respond') {
      const r = respond(String(body.token ?? ''), body.action as 'accept' | 'decline');
      return json(r, r.ok ? 200 : 409);
    }
    if (path === '/api/public/me') {
      let me = ''; try { me = localStorage.getItem('lb_me') ?? ''; } catch { /* 저장소 없음 */ }
      const tok = (method === 'GET' ? u.searchParams.get('token') : (body.token as string | undefined)) || me;
      if (method === 'GET') { const d = myWork(tok); return d ? json(d) : json({ error: '로그인이 필요합니다' }, 401); }
      if (body.action === 'unavailable') { const p = personByToken(tok); if (!p) return json({ error: '로그인이 필요합니다' }, 401); const r = requestUnavailable(p.id, { kind: (body.ukind as '날짜' | '요일') ?? '날짜', date: (body.date as string | null) ?? null, weekday: (body.weekday as number | null) ?? null, shift: (body.ushift as Shift | null) ?? null, note: (body.note as string | null) ?? null }); return json(r, r.ok ? 200 : 409); }
      if (body.action === 'leave') { const p = personByToken(tok); if (!p) return json({ error: '로그인이 필요합니다' }, 401); const r = requestLeave(p.id, String(body.date ?? ''), body.shift as Shift, body.kind as LeaveKind, (body.note as string | null) ?? null); return json(r, r.ok ? 200 : 409); }
      return json({ ok: markRead(tok, Number(body.messageId)) });
    }
    return json({ error: 'not found' }, 404);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}

export function installFetch(): void {
  const real = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return url.startsWith('/api/') ? handle(url, init) : real(input, init);
  };
}
