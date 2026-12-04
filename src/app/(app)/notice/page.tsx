import { noticeBlocks } from '@/lib/notice';
import type { Shift } from '@/lib/shift';
import { NoticeView } from '@/components/notice-view';

export const dynamic = 'force-dynamic';

export default async function NoticePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }): Promise<React.ReactElement> {
  const sp = await searchParams;
  const date = sp.date ?? '', shift: Shift = sp.shift === '야간' ? '야간' : '주간';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return <p className="text-ink-2">날짜가 없습니다. 표 화면에서 「배치 안내문」을 눌러 주세요.</p>;
  return <NoticeView blocks={noticeBlocks(date, shift)} />;
}
