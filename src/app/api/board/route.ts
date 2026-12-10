import { NextRequest, NextResponse } from 'next/server';
import { generateDay } from '@/lib/planner';
import { type AttendanceKind, addPerson, requestVacancies, cancelRequests, proposeBoard, setAttendance, setNote, setStopped, clearVacancy, confirmBoard, findOrCreatePerson, getBoard, monthSummary, nextCandidates, removePerson, returnBoard, sendRequests, setProduct, unconfirmBoard, autoFill, setNeed, revertProposal, EDIT_ACTIONS } from '@/lib/repo';
import type { Shift } from '@/lib/shift';
import { COOKIE, parseSession } from '@/lib/auth';
import { CAN, PLACE_ACTIONS, placeDenied } from '@/lib/rules';

type Key = { date: string; shift: Shift; factory: number };
function key(p: URLSearchParams | Record<string, unknown>): Key | null {
  const g = (k: string): string | null => p instanceof URLSearchParams ? p.get(k) : ((p[k] as string | number | undefined)?.toString() ?? null);
  const date = g('date'), shift = g('shift') as Shift | null, factory = Number(g('factory'));
  if (!date || !shift || !factory) return null;
  return { date, shift, factory };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const sp = new URL(req.url).searchParams;
  if (sp.get('month')) return NextResponse.json({ dates: monthSummary(sp.get('month')!, sp.get('shift') as Shift, Number(sp.get('factory'))) });
  const k = key(sp);
  if (!k) return NextResponse.json({ error: 'date, shift, factory' }, { status: 400 });
  return NextResponse.json(getBoard(k.date, k.shift, k.factory));
}

type Action =
  | { action: 'product'; postId: number; product: string | null }
  | { action: 'add'; postId: number; personId?: number; name?: string }
  | { action: 'remove'; postId: number; personId: number }
  | { action: 'absent'; postId: number; personId: number }
  | { action: 'send'; postId: number; personId?: number }
  | { action: 'next'; postId: number }
  | { action: 'cancel'; postId: number }
  | { action: 'cancel_requests'; postId: number; requestId?: number }
  | { action: 'need'; postId: number; need: number | null }
  | { action: 'stop'; postId: number; stopped: boolean }
  | { action: 'note'; note: string | null }
  | { action: 'attend'; postId: number | null; personId: number; kind: AttendanceKind | null; note?: string | null; request?: boolean }
  | { action: 'propose' }
  | { action: 'return'; note?: string | null }
  | { action: 'autofill' }
  | { action: 'request_all' }
  | { action: 'generate_day'; mode?: 'fill' | 'redo' }
  | { action: 'confirm' }
  | { action: 'unconfirm' };

export async function POST(req: NextRequest): Promise<NextResponse> {
  const body = await req.json() as Action & Record<string, unknown>;
  const k = key(body);
  if (!k) return NextResponse.json({ error: 'date, shift, factory' }, { status: 400 });
  // 라인에 누구를 세우는지는 반장 몫. 관리자(팀장·담당자)는 부서 단위까지만 정하고 라인 표는 보기만 한다.
  const s = parseSession(req.cookies.get(COOKIE)?.value);
  if (!s) return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
  if (PLACE_ACTIONS.has(body.action) && !CAN.place(s.role, s.factory_id, k.factory)) return NextResponse.json({ error: placeDenied(k.factory) }, { status: 403 });
  const board = getBoard(k.date, k.shift, k.factory);
  let extra: Record<string, unknown> = {};
  try {
    // 입안된 표의 배치 내용을 고치면 초안으로 돌아간다 (다시 입안해야 결재가 이어진다)
    if (EDIT_ACTIONS.has(body.action) && revertProposal(board.id, body.action)) extra = { reverted: true };
    switch (body.action) {
      case 'product': setProduct(board.id, body.postId, body.product); break;
      case 'add': {
        const id = body.personId ?? findOrCreatePerson(body.name ?? '', k.factory).id;
        addPerson(board.id, body.postId, id); break;
      }
      case 'remove': extra = { ...extra, ...removePerson(board.id, body.postId, body.personId, false) }; break;
      case 'absent': removePerson(board.id, body.postId, body.personId, true); extra = sendRequests(board.id, body.postId, body.personId); break;
      case 'send': extra = sendRequests(board.id, body.postId, null, undefined, body.personId ? Number(body.personId) : undefined); break;
      case 'next': extra = nextCandidates(board.id, body.postId); break;
      case 'cancel': clearVacancy(board.id, body.postId); break;
      case 'cancel_requests': extra = cancelRequests(board.id, body.postId, body.requestId ?? null); break;
      case 'need': setNeed(board.id, body.postId, body.need ?? null); break;
      case 'stop': setStopped(board.id, body.postId, !!body.stopped); break;
      case 'note': setNote(board.id, body.note ?? null); break;
      case 'attend': extra = setAttendance(board.id, body.postId ?? null, body.personId, body.kind ?? null, body.note ?? null, undefined, typeof body.request === 'boolean' ? body.request : undefined); break;
      case 'propose': proposeBoard(board.id); break;
      case 'return': returnBoard(board.id, body.note ?? null); break;
      case 'autofill': extra = { ...extra, ...autoFill(board.id) }; break;
      case 'request_all': extra = { ...extra, ...requestVacancies(board.id) }; break;
      case 'generate_day': extra = { ...extra, ...generateDay(board.id, body.mode === 'redo' ? 'redo' : 'fill') }; break;
      case 'confirm': extra = confirmBoard(board.id); break;
      case 'unconfirm': unconfirmBoard(board.id); break;
      default: return NextResponse.json({ error: 'unknown action' }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
  return NextResponse.json({ ...getBoard(k.date, k.shift, k.factory), ...extra });
}
