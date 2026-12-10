import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS factories (id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, factory_id INTEGER NOT NULL REFERENCES factories(id), code TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('machine','support','op','leader','etc')), sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
  zone TEXT NOT NULL DEFAULT '', unmanned INTEGER DEFAULT 0, fixed INTEGER DEFAULT 0, hard INTEGER DEFAULT 0,
  UNIQUE (factory_id, code));
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, affiliation TEXT DEFAULT '새한', grp TEXT NOT NULL DEFAULT '미정',
  work_type TEXT NOT NULL DEFAULT '교대' CHECK (work_type IN ('교대','주간고정','임시')), role TEXT DEFAULT '미정', gender TEXT, phone TEXT,
  home_factory_id INTEGER REFERENCES factories(id), active INTEGER DEFAULT 1, token TEXT UNIQUE, created_at TEXT DEFAULT (datetime('now','localtime')),
  unit TEXT NOT NULL DEFAULT '임시');
CREATE INDEX IF NOT EXISTS idx_people_name ON people(name);
CREATE TABLE IF NOT EXISTS boards (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, shift TEXT NOT NULL CHECK (shift IN ('주간','야간')), factory_id INTEGER NOT NULL REFERENCES factories(id),
  status TEXT NOT NULL DEFAULT '초안' CHECK (status IN ('초안','입안','확정')), confirmed_at TEXT, copied_from TEXT, note TEXT, return_note TEXT, UNIQUE (date, shift, factory_id));
CREATE TABLE IF NOT EXISTS board_posts (
  board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE, post_id INTEGER NOT NULL REFERENCES posts(id),
  product TEXT, vacant INTEGER DEFAULT 0, stopped INTEGER DEFAULT 0, need INTEGER, PRIMARY KEY (board_id, post_id));
CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE, post_id INTEGER NOT NULL REFERENCES posts(id),
  person_id INTEGER NOT NULL REFERENCES people(id), source TEXT NOT NULL DEFAULT '수동' CHECK (source IN ('이력','복사','수동','대체','자동')),
  UNIQUE (board_id, post_id, person_id));
CREATE INDEX IF NOT EXISTS idx_assign_person ON assignments(person_id);
CREATE INDEX IF NOT EXISTS idx_assign_board ON assignments(board_id);
CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY, board_id INTEGER REFERENCES boards(id) ON DELETE CASCADE, post_id INTEGER, person_id INTEGER,
  action TEXT NOT NULL, detail TEXT, at TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE, post_id INTEGER NOT NULL REFERENCES posts(id),
  person_id INTEGER NOT NULL REFERENCES people(id), vacated_person_id INTEGER REFERENCES people(id), rank INTEGER NOT NULL, reason TEXT,
  status TEXT NOT NULL DEFAULT '발송' CHECK (status IN ('발송','수락','거절','만료','취소')), token TEXT NOT NULL UNIQUE, channel TEXT NOT NULL DEFAULT '데모',
  sent_at TEXT DEFAULT (datetime('now','localtime')), expires_at TEXT, responded_at TEXT);
CREATE INDEX IF NOT EXISTS idx_req_board ON requests(board_id, post_id);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id), kind TEXT NOT NULL CHECK (kind IN ('배치','변경','요청','근태')),
  body TEXT NOT NULL, link TEXT, channel TEXT NOT NULL DEFAULT '데모', sent_at TEXT DEFAULT (datetime('now','localtime')), read_at TEXT);
CREATE INDEX IF NOT EXISTS idx_msg_person ON messages(person_id, sent_at);
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, shift TEXT NOT NULL CHECK (shift IN ('주간','야간')), person_id INTEGER NOT NULL REFERENCES people(id),
  kind TEXT NOT NULL CHECK (kind IN ('결근','연차','반차','지각','조퇴','병가','교육','경조사')), note TEXT, at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE (date, shift, person_id));
CREATE INDEX IF NOT EXISTS idx_att_person ON attendance(person_id, date);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id), date TEXT NOT NULL, shift TEXT NOT NULL CHECK (shift IN ('주간','야간')),
  kind TEXT NOT NULL CHECK (kind IN ('연차','반차','병가','경조사')), note TEXT, status TEXT NOT NULL DEFAULT '신청' CHECK (status IN ('신청','승인','거절')),
  reply TEXT, decided_by TEXT, created_at TEXT DEFAULT (datetime('now','localtime')), decided_at TEXT);
CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('팀장','담당자','반장')), factory_id INTEGER, password_hash TEXT NOT NULL, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS skills (person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, post_id INTEGER NOT NULL REFERENCES posts(id), level TEXT NOT NULL CHECK (level IN ('불가','가능','숙련')), PRIMARY KEY (person_id, post_id));
CREATE TABLE IF NOT EXISTS products (factory_id INTEGER NOT NULL REFERENCES factories(id), name TEXT NOT NULL, need INTEGER NOT NULL, PRIMARY KEY (factory_id, name));
CREATE TABLE IF NOT EXISTS unavailable (
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('날짜','요일')),
  date TEXT, weekday INTEGER, shift TEXT CHECK (shift IN ('주간','야간')), note TEXT, status TEXT NOT NULL DEFAULT '신청' CHECK (status IN ('신청','승인','거절')),
  reply TEXT, decided_by TEXT, created_at TEXT DEFAULT (datetime('now','localtime')), decided_at TEXT);
CREATE TABLE IF NOT EXISTS vendors (id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT, token TEXT UNIQUE NOT NULL, active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS vendor_requests (
  id INTEGER PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id), date TEXT NOT NULL, shift TEXT NOT NULL CHECK (shift IN ('주간','야간')),
  factory_id INTEGER NOT NULL REFERENCES factories(id), gender TEXT NOT NULL CHECK (gender IN ('여','남','무관')), count INTEGER NOT NULL CHECK (count > 0),
  confirmed INTEGER, status TEXT NOT NULL DEFAULT '요청' CHECK (status IN ('요청','확정','취소')), note TEXT, reply TEXT, created_by TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')), answered_at TEXT);
CREATE INDEX IF NOT EXISTS idx_vreq_date ON vendor_requests(date, shift, factory_id);
CREATE TABLE IF NOT EXISTS crew (
  date TEXT NOT NULL, shift TEXT NOT NULL CHECK (shift IN ('주간','야간')), person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  factory_id INTEGER NOT NULL, source TEXT NOT NULL DEFAULT '자동' CHECK (source IN ('자동','수동')), PRIMARY KEY (date, shift, person_id));
CREATE INDEX IF NOT EXISTS idx_crew_factory ON crew(date, shift, factory_id);
`;

export type DB = Database.Database;
let cached: DB | null = null;

export function openDb(file: string): DB {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new Database(file);
  d.pragma('journal_mode = WAL');
  d.pragma('foreign_keys = ON');
  d.exec(SCHEMA);
  // 예전 파일에 없는 열 보태기
  const cols = (d.prepare('PRAGMA table_info(board_posts)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('need')) d.exec('ALTER TABLE board_posts ADD COLUMN need INTEGER');
  const bcols = (d.prepare('PRAGMA table_info(boards)').all() as { name: string }[]).map((c) => c.name);
  if (!bcols.includes('return_note')) d.exec('ALTER TABLE boards ADD COLUMN return_note TEXT');
  // 직원 명단(직원 신상 관리)에서 가져오는 칸: 근무부서·직무코드·입사일
  const pcols = (d.prepare('PRAGMA table_info(people)').all() as { name: string }[]).map((c) => c.name);
  for (const col of ['dept', 'job_code', 'hired_on']) if (!pcols.includes(col)) d.exec(`ALTER TABLE people ADD COLUMN ${col} TEXT`);
  // 휴가 신청에 경조사 추가
  const lvSql = (d.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='leave_requests'").get() as { sql: string } | undefined)?.sql;
  if (lvSql && !lvSql.includes("'경조사'")) d.exec(`ALTER TABLE leave_requests RENAME TO leave_requests_old; ${lvSql.replace("CHECK (kind IN ('연차','반차','병가'))", "CHECK (kind IN ('연차','반차','병가','경조사'))").replace(/CREATE TABLE (IF NOT EXISTS )?"?leave_requests"?/, 'CREATE TABLE leave_requests')}; INSERT INTO leave_requests SELECT * FROM leave_requests_old; DROP TABLE leave_requests_old;`);
  const postCols = (d.prepare('PRAGMA table_info(posts)').all() as { name: string }[]).map((c) => c.name);
  if (!postCols.includes('hard')) d.exec('ALTER TABLE posts ADD COLUMN hard INTEGER DEFAULT 0'); // 어려운 라인(돌아가며 맡김)
  const acols = (d.prepare('PRAGMA table_info(assignments)').all() as { name: string }[]).map((c) => c.name);
  if (!acols.includes('reason')) d.exec('ALTER TABLE assignments ADD COLUMN reason TEXT'); // 자동 배치 이유
  // messages.kind 제약에 '근태'가 없는 옛 파일은 표를 다시 만든다
  const msgSql = (d.prepare("SELECT sql FROM sqlite_master WHERE name='messages'").get() as { sql: string } | undefined)?.sql ?? '';
  if (msgSql && !msgSql.includes("'근태'")) d.exec("ALTER TABLE messages RENAME TO messages_old; CREATE TABLE messages (id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id), kind TEXT NOT NULL CHECK (kind IN ('배치','변경','요청','근태')), body TEXT NOT NULL, link TEXT, channel TEXT NOT NULL DEFAULT '데모', sent_at TEXT DEFAULT (datetime('now','localtime')), read_at TEXT); INSERT INTO messages SELECT * FROM messages_old; DROP TABLE messages_old; CREATE INDEX IF NOT EXISTS idx_msg_person ON messages(person_id, sent_at);");
  // attendance.kind 제약에 '경조사'가 없는 옛 파일은 표를 다시 만든다
  const attSql = (d.prepare("SELECT sql FROM sqlite_master WHERE name='attendance'").get() as { sql: string } | undefined)?.sql ?? '';
  if (attSql && !attSql.includes("'경조사'")) d.exec("ALTER TABLE attendance RENAME TO attendance_old; CREATE TABLE attendance (id INTEGER PRIMARY KEY, date TEXT NOT NULL, shift TEXT NOT NULL CHECK (shift IN ('주간','야간')), person_id INTEGER NOT NULL REFERENCES people(id), kind TEXT NOT NULL CHECK (kind IN ('결근','연차','반차','지각','조퇴','병가','교육','경조사')), note TEXT, at TEXT DEFAULT (datetime('now','localtime')), UNIQUE (date, shift, person_id)); INSERT INTO attendance SELECT * FROM attendance_old; DROP TABLE attendance_old; CREATE INDEX IF NOT EXISTS idx_att_person ON attendance(person_id, date);");
  return d;
}
export function getDb(): DB {
  if (!cached) cached = openDb(process.env.LINEBOARD_DB ?? path.join(process.cwd(), 'data', 'lineboard.db'));
  return cached;
}
