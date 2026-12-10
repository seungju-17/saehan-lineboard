/** 근무자 화면 다국어. 한국어 문장을 열쇠로 쓰고, 없는 말은 한국어 그대로 보여 준다.
 *  담당자 화면은 한국어만 쓴다. 담당자가 직접 적은 글(답글·메모)과 제품·라인 이름은 번역하지 않는다.
 *  번역은 현장 근무자에게 한 번 확인받은 뒤 고쳐 쓰는 것을 전제로 한다. */

export type Lang = 'ko' | 'en' | 'vi' | 'ne' | 'uz';
export const LANGS: { code: Lang; name: string }[] = [
  { code: 'ko', name: '한국어' }, { code: 'en', name: 'English' }, { code: 'vi', name: 'Tiếng Việt' }, { code: 'ne', name: 'नेपाली' }, { code: 'uz', name: 'Oʻzbekcha' },
];
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && LANGS.some((l) => l.code === v);

type Entry = { ko?: string; en: string; vi: string; ne: string; uz: string };

/** 열쇠가 한국어 문장이 아닌 것(같은 말이 뜻이 달라 나눈 것)은 ko를 따로 적는다. {x}는 끼워 넣는 값. */
export const DICT: Record<string, Entry> = {
  // 머리·메뉴
  '근무자 화면': { en: 'Worker screen', vi: 'Màn hình công nhân', ne: 'कामदार स्क्रिन', uz: 'Ishchi ekrani' },
  '언어': { en: 'Language', vi: 'Ngôn ngữ', ne: 'भाषा', uz: 'Til' },
  'tab.work': { ko: '오늘', en: 'Today', vi: 'Hôm nay', ne: 'आज', uz: 'Bugun' },
  'tab.schedule': { ko: '근무표', en: 'Schedule', vi: 'Lịch làm', ne: 'तालिका', uz: 'Jadval' },
  'tab.leave': { ko: '쉬는 날', en: 'Days off', vi: 'Nghỉ', ne: 'बिदा', uz: 'Dam olish' },
  'tab.records': { ko: '근태 기록', en: 'Records', vi: 'Chấm công', ne: 'हाजिरी', uz: 'Davomat' },
  'tab.inbox': { ko: '알림', en: 'Messages', vi: 'Tin nhắn', ne: 'सूचना', uz: 'Xabarlar' },
  '근무자 메뉴': { en: 'Worker menu', vi: 'Menu', ne: 'मेनु', uz: 'Menyu' },
  ', {n}건': { en: ', {n}', vi: ', {n}', ne: ', {n}', uz: ', {n}' },
  '{name}님': { en: '{name}', vi: '{name}', ne: '{name} जी', uz: '{name}' },
  '불러오는 중…': { en: 'Loading…', vi: 'Đang tải…', ne: 'लोड हुँदै…', uz: 'Yuklanmoqda…' },
  '근무자 로그인': { en: 'Worker login', vi: 'Đăng nhập', ne: 'लगइन', uz: 'Kirish' },
  '처리했습니다': { en: 'Done', vi: 'Đã xong', ne: 'भयो', uz: 'Bajarildi' },
  '보내는 중…': { en: 'Sending…', vi: 'Đang gửi…', ne: 'पठाउँदै…', uz: 'Yuborilmoqda…' },

  // 근무 낱말
  '주간': { en: 'Day', vi: 'Ngày', ne: 'दिउँसो', uz: 'Kunduz' },
  '야간': { en: 'Night', vi: 'Đêm', ne: 'राति', uz: 'Tun' },
  '휴무': { en: 'Off', vi: 'Nghỉ', ne: 'बिदा', uz: 'Dam' },
  '주간 근무': { en: 'Day shift', vi: 'Ca ngày', ne: 'दिउँसोको काम', uz: 'Kunduzgi smena' },
  '야간 근무': { en: 'Night shift', vi: 'Ca đêm', ne: 'रातिको काम', uz: 'Tungi smena' },
  '아침 6시 ~ 저녁 6시': { en: '6 AM – 6 PM', vi: '6 giờ sáng – 6 giờ tối', ne: 'बिहान 6 बजे – साँझ 6 बजे', uz: 'Ertalab 6:00 – kechqurun 6:00' },
  '저녁 6시 ~ 다음 날 아침 6시': { en: '6 PM – 6 AM next day', vi: '6 giờ tối – 6 giờ sáng hôm sau', ne: 'साँझ 6 बजे – भोलिपल्ट बिहान 6 बजे', uz: 'Kechqurun 6:00 – ertasi kuni ertalab 6:00' },
  '아침 6시부터': { en: 'from 6 AM', vi: 'từ 6 giờ sáng', ne: 'बिहान 6 बजेदेखि', uz: 'ertalab 6:00 dan' },
  '저녁 6시부터': { en: 'from 6 PM', vi: 'từ 6 giờ tối', ne: 'साँझ 6 बजेदेखि', uz: 'kechqurun 6:00 dan' },
  'A조': { en: 'Team A', vi: 'Tổ A', ne: 'टोली A', uz: 'A guruh' },
  'B조': { en: 'Team B', vi: 'Tổ B', ne: 'टोली B', uz: 'B guruh' },
  'C조': { en: 'Team C', vi: 'Tổ C', ne: 'टोली C', uz: 'C guruh' },
  '주간고정': { en: 'Fixed day shift', vi: 'Cố định ca ngày', ne: 'स्थायी दिउँसो', uz: 'Doimiy kunduzgi' },
  '임시': { en: 'Temporary', vi: 'Tạm thời', ne: 'अस्थायी', uz: 'Vaqtinchalik' },

  // 근태 종류
  '결근': { en: 'Absent', vi: 'Vắng', ne: 'अनुपस्थित', uz: 'Kelmadi' },
  '지각': { en: 'Late', vi: 'Đi muộn', ne: 'ढिलो', uz: 'Kechikdi' },
  '조퇴': { en: 'Left early', vi: 'Về sớm', ne: 'चाँडै गएको', uz: 'Erta ketdi' },
  '연차': { en: 'Annual leave', vi: 'Nghỉ phép', ne: 'वार्षिक बिदा', uz: 'Yillik taʼtil' },
  '병가': { en: 'Sick leave', vi: 'Nghỉ ốm', ne: 'बिरामी बिदा', uz: 'Kasallik' },
  '반차': { en: 'Half day', vi: 'Nửa ngày', ne: 'आधा दिन', uz: 'Yarim kun' },
  '교육': { en: 'Training', vi: 'Đào tạo', ne: 'तालिम', uz: 'Oʻqish' },
  '경조사': { en: 'Wedding/funeral', vi: 'Hiếu hỷ', ne: 'बिहे/मृत्यु संस्कार', uz: 'Toʻy/aza' },
  '신청': { en: 'Asked', vi: 'Chờ', ne: 'माग', uz: 'Soʻrov' },
  '신청 중': { en: 'Pending', vi: 'Đang chờ', ne: 'पर्खँदै', uz: 'Kutilmoqda' },
  '승인됨': { en: 'Approved', vi: 'Đã duyệt', ne: 'स्वीकृत', uz: 'Tasdiqlandi' },
  '안 됨': { en: 'Not approved', vi: 'Không duyệt', ne: 'अस्वीकृत', uz: 'Rad etildi' },
  '기다리는 중': { en: 'Waiting', vi: 'Đang chờ', ne: 'पर्खँदै', uz: 'Kutilmoqda' },

  // 하루 칸
  '쉬는 날': { en: 'Day off', vi: 'Ngày nghỉ', ne: 'बिदाको दिन', uz: 'Dam olish kuni' },
  '근무 없음': { en: 'No work', vi: 'Không có ca', ne: 'काम छैन', uz: 'Ish yoʻq' },
  '배치되면 알림이 와요': { en: 'You will get a message when assigned', vi: 'Sẽ có tin nhắn khi được xếp ca', ne: 'काममा राखेपछि सूचना आउँछ', uz: 'Ishga qoʻyilganda xabar keladi' },
  '대체 근무': { en: 'Covering a shift', vi: 'Làm thay', ne: 'सट्टा काम', uz: 'Oʻrinbosarlik' },
  '다른 공장 지원': { en: 'Helping the other factory', vi: 'Hỗ trợ nhà máy khác', ne: 'अर्को कारखानामा सहयोग', uz: 'Boshqa zavodga yordam' },
  '소속 공장': { en: 'Your factory', vi: 'Nhà máy của bạn', ne: 'आफ्नो कारखाना', uz: 'Oʻz zavodingiz' },
  '휴무 신청 중': { en: 'Day off asked', vi: 'Đã xin nghỉ', ne: 'बिदा माग गरिएको', uz: 'Dam olish soʻralgan' },
  '승인을 기다리고 있어요': { en: 'Waiting for approval', vi: 'Đang chờ duyệt', ne: 'स्वीकृतिको पर्खाइमा', uz: 'Tasdiq kutilmoqda' },
  '{kind} · 쉬는 날': { en: '{kind} · day off', vi: '{kind} · ngày nghỉ', ne: '{kind} · बिदा', uz: '{kind} · dam olish' },
  '주간 근무 날': { en: 'Day shift date', vi: 'Ngày có ca ngày', ne: 'दिउँसोको कामको दिन', uz: 'Kunduzgi smena kuni' },
  '야간 근무 날': { en: 'Night shift date', vi: 'Ngày có ca đêm', ne: 'रातिको कामको दिन', uz: 'Tungi smena kuni' },
  '주간 근무 대신 쉼': { en: 'Off instead of day shift', vi: 'Nghỉ thay ca ngày', ne: 'दिउँसोको कामको सट्टा बिदा', uz: 'Kunduzgi smena oʻrniga dam' },
  '야간 근무 대신 쉼': { en: 'Off instead of night shift', vi: 'Nghỉ thay ca đêm', ne: 'रातिको कामको सट्टा बिदा', uz: 'Tungi smena oʻrniga dam' },
  '대체 근무 부탁이 오지 않아요': { en: 'No cover requests on this day', vi: 'Không nhận yêu cầu làm thay', ne: 'सट्टा कामको अनुरोध आउँदैन', uz: 'Oʻrinbosarlik soʻrovi kelmaydi' },
  '주간 대체 부탁은 오지 않아요': { en: 'No day-shift cover requests', vi: 'Không nhận làm thay ca ngày', ne: 'दिउँसोको सट्टा अनुरोध आउँदैन', uz: 'Kunduzgi oʻrinbosarlik soʻrovi kelmaydi' },
  '야간 대체 부탁은 오지 않아요': { en: 'No night-shift cover requests', vi: 'Không nhận làm thay ca đêm', ne: 'रातिको सट्टा अनुरोध आउँदैन', uz: 'Tungi oʻrinbosarlik soʻrovi kelmaydi' },

  // 내 근무
  '대체 근무 부탁': { en: 'Cover request', vi: 'Yêu cầu làm thay', ne: 'सट्टा कामको अनुरोध', uz: 'Oʻrinbosarlik soʻrovi' },
  '대체 근무를 부탁드려요': { en: 'Can you cover a shift?', vi: 'Bạn có thể làm thay không?', ne: 'के तपाईं सट्टा काम गर्न सक्नुहुन्छ?', uz: 'Oʻrinbosar boʻlib ishlay olasizmi?' },
  '거절 확인': { en: 'Confirm', vi: 'Xác nhận', ne: 'पुष्टि', uz: 'Tasdiqlash' },
  '이번 부탁을 거절할까요?': { en: 'Say no this time?', vi: 'Từ chối lần này?', ne: 'यसपटक अस्वीकार गर्ने?', uz: 'Bu safar rad etasizmi?' },
  '네, 이번엔 어려워요': { en: 'Yes, I can’t this time', vi: 'Vâng, lần này tôi không làm được', ne: 'हो, यसपटक सक्दिनँ', uz: 'Ha, bu safar qila olmayman' },
  '돌아가기': { en: 'Go back', vi: 'Quay lại', ne: 'फर्कनुहोस्', uz: 'Orqaga' },
  '네, 할게요': { en: 'Yes, I’ll do it', vi: 'Vâng, tôi làm', ne: 'हो, म गर्छु', uz: 'Ha, ishlayman' },
  '이번엔 어려워요': { en: 'I can’t this time', vi: 'Lần này tôi không làm được', ne: 'यसपटक सक्दिनँ', uz: 'Bu safar qila olmayman' },
  '{time}까지 답이 없으면 다른 분께 넘어가요.': { en: 'If you don’t answer by {time}, it goes to someone else.', vi: 'Nếu không trả lời trước {time}, yêu cầu sẽ chuyển cho người khác.', ne: '{time} सम्म जवाफ नदिए अरूलाई जान्छ।', uz: '{time} gacha javob bermasangiz, boshqa kishiga oʻtadi.' },
  '오늘': { en: 'Today', vi: 'Hôm nay', ne: 'आज', uz: 'Bugun' },
  '앞으로 2주 근무 보기': { en: 'See the next 2 weeks', vi: 'Xem lịch 2 tuần tới', ne: 'आउँदो २ हप्ताको काम हेर्नुहोस्', uz: 'Keyingi 2 haftani koʻrish' },
  '앞으로 일주일': { en: 'Next 7 days', vi: '7 ngày tới', ne: 'आउँदो ७ दिन', uz: 'Keyingi 7 kun' },
  '그다음 일주일': { en: 'The 7 days after', vi: '7 ngày sau đó', ne: 'त्यसपछिको ७ दिन', uz: 'Undan keyingi 7 kun' },
  '근무 하루 전까지, 반장님께 먼저 말씀드리고 신청해 주세요.': { en: 'Ask at least one day before, and tell your team leader first.', vi: 'Hãy xin trước ít nhất một ngày và báo tổ trưởng trước.', ne: 'कम्तीमा एक दिन अगाडि माग्नुहोस्, र पहिले टोली प्रमुखलाई भन्नुहोस्।', uz: 'Kamida bir kun oldin soʻrang va avval brigadirga ayting.' },
  '대체 근무가 어려운 날 알리기': { en: 'Tell us days you can’t cover', vi: 'Báo ngày không thể làm thay', ne: 'सट्टा काम गर्न नसक्ने दिन भन्नुहोस्', uz: 'Oʻrinbosar boʻla olmaydigan kunlarni bildirish' },
  '내일': { en: 'Tomorrow', vi: 'Ngày mai', ne: 'भोलि', uz: 'Ertaga' },
  '제품 {p}': { en: 'Product {p}', vi: 'Sản phẩm {p}', ne: 'उत्पादन {p}', uz: 'Mahsulot {p}' },
  '라인은 반장님이 정해 드려요.': { en: 'Your team leader will tell you the line.', vi: 'Tổ trưởng sẽ cho bạn biết dây chuyền.', ne: 'लाइन टोली प्रमुखले बताउनुहुन्छ।', uz: 'Liniyani brigadir aytadi.' },
  '새 알림 {n}개': { en: '{n} new messages', vi: '{n} tin nhắn mới', ne: '{n} नयाँ सूचना', uz: '{n} ta yangi xabar' },
  '보기 ›': { en: 'Open ›', vi: 'Xem ›', ne: 'हेर्नुहोस् ›', uz: 'Koʻrish ›' },
  '이번 주': { en: 'This week', vi: 'Tuần này', ne: 'यो हप्ता', uz: 'Shu hafta' },
  '다음 주': { en: 'Next week', vi: 'Tuần sau', ne: 'अर्को हप्ता', uz: 'Keyingi hafta' },
  '쉬는 날 신청하기': { en: 'Ask for a day off', vi: 'Xin nghỉ', ne: 'बिदा माग्नुहोस्', uz: 'Dam olish soʻrash' },

  // 쉬는 날
  '쉬는 날 신청': { en: 'Ask for a day off', vi: 'Xin nghỉ', ne: 'बिदा माग', uz: 'Dam olish soʻrovi' },
  '언제 쉬나요?': { en: 'Which day?', vi: 'Bạn nghỉ ngày nào?', ne: 'कुन दिन बिदा?', uz: 'Qaysi kuni?' },
  '앞으로 2주 안에는 근무 날이 없어요.': { en: 'You have no work days in the next 2 weeks.', vi: 'Bạn không có ca làm trong 2 tuần tới.', ne: 'आउने 2 हप्तामा कामको दिन छैन।', uz: 'Keyingi 2 haftada ish kuningiz yoʻq.' },
  '다른 날짜 고르기': { en: 'Pick another date', vi: 'Chọn ngày khác', ne: 'अर्को मिति छान्नुहोस्', uz: 'Boshqa sana tanlash' },
  '날짜': { en: 'Date', vi: 'Ngày', ne: 'मिति', uz: 'Sana' },
  '근무': { en: 'Shift', vi: 'Ca', ne: 'काम', uz: 'Smena' },
  '무슨 일인가요?': { en: 'What is the reason?', vi: 'Lý do là gì?', ne: 'कारण के हो?', uz: 'Sababi nima?' },
  '병원': { en: 'Hospital', vi: 'Bệnh viện', ne: 'अस्पताल', uz: 'Shifoxona' },
  '경조사 (결혼·장례)': { en: 'Wedding or funeral', vi: 'Cưới hỏi, tang lễ', ne: 'बिहे वा मृत्यु संस्कार', uz: 'Toʻy yoki aza' },
  '개인 사정': { en: 'Personal', vi: 'Việc riêng', ne: 'व्यक्तिगत काम', uz: 'Shaxsiy ish' },
  '가족 일': { en: 'Family', vi: 'Việc gia đình', ne: 'पारिवारिक काम', uz: 'Oilaviy ish' },
  '기타': { en: 'Other', vi: 'Khác', ne: 'अन्य', uz: 'Boshqa' },
  '얼마나 쉬나요?': { en: 'How long?', vi: 'Nghỉ bao lâu?', ne: 'कति समय?', uz: 'Qancha vaqt?' },
  '하루 종일': { en: 'Whole day', vi: 'Cả ngày', ne: 'पूरा दिन', uz: 'Butun kun' },
  '반나절': { en: 'Half day', vi: 'Nửa ngày', ne: 'आधा दिन', uz: 'Yarim kun' },
  '{date} {shift} 쉬겠다고 신청하기': { en: 'Ask for {date} off ({shift})', vi: 'Xin nghỉ {date} ({shift})', ne: '{date} ({shift}) बिदा माग्नुहोस्', uz: '{date} ({shift}) dam olish soʻrash' },
  '날짜와 이유를 골라 주세요': { en: 'Choose a date and a reason', vi: 'Hãy chọn ngày và lý do', ne: 'मिति र कारण छान्नुहोस्', uz: 'Sana va sababni tanlang' },
  '근무 하루 전까지 신청해 주세요. 반장님께도 먼저 말씀해 주세요. 경조사는 근태 점수에 들어가지 않아요.': {
    en: 'Please ask at least one day before. Tell your team leader too. Weddings and funerals do not lower your attendance score.',
    vi: 'Hãy xin trước ít nhất một ngày và báo cho tổ trưởng. Nghỉ cưới hỏi, tang lễ không bị trừ điểm chuyên cần.',
    ne: 'कम्तीमा एक दिन अगाडि माग्नुहोस्। टोली प्रमुखलाई पनि भन्नुहोस्। बिहे र मृत्यु संस्कारको बिदाले हाजिरी अंक घटाउँदैन।',
    uz: 'Kamida bir kun oldin soʻrang. Brigadirga ham ayting. Toʻy va aza uchun dam olish davomat balini kamaytirmaydi.',
  },
  '내가 낸 신청': { en: 'My requests', vi: 'Đơn của tôi', ne: 'मेरा अनुरोधहरू', uz: 'Mening soʻrovlarim' },
  '답: {r}': { en: 'Reply: {r}', vi: 'Trả lời: {r}', ne: 'जवाफ: {r}', uz: 'Javob: {r}' },
  '대체 근무가 어려운 날': { en: 'Days you can’t cover', vi: 'Ngày không thể làm thay', ne: 'सट्टा काम गर्न नसक्ने दिन', uz: 'Oʻrinbosar boʻla olmaydigan kunlar' },
  '병원이나 학원처럼 미리 정해진 날이 있으면 알려 주세요. 승인되면 그날은 대체 근무 부탁이 오지 않고, 다음 달 근무표를 짤 때도 빼 드려요.': {
    en: 'If you have fixed plans, like a hospital visit or a class, tell us here. Once approved, you get no cover requests on that day, and it is left out of next month’s schedule.',
    vi: 'Nếu bạn có lịch cố định như đi bệnh viện hay đi học, hãy báo ở đây. Khi được duyệt, ngày đó bạn không nhận yêu cầu làm thay và không bị xếp ca trong lịch tháng sau.',
    ne: 'अस्पताल वा कक्षा जस्ता पहिल्यै तय भएका दिन छन् भने यहाँ भन्नुहोस्। स्वीकृत भएपछि त्यो दिन सट्टा कामको अनुरोध आउँदैन र अर्को महिनाको तालिकामा पनि राखिँदैन।',
    uz: 'Shifoxona yoki dars kabi oldindan belgilangan kunlaringiz boʻlsa, shu yerda ayting. Tasdiqlansa, u kuni oʻrinbosarlik soʻrovi kelmaydi va keyingi oy jadvalida ham ishga qoʻyilmaysiz.',
  },
  '어려운 날 알리기': { en: 'Tell us a day', vi: 'Báo ngày bận', ne: 'नसक्ने दिन भन्नुहोस्', uz: 'Band kunni bildirish' },
  '한 번인가요, 매주인가요?': { en: 'Once, or every week?', vi: 'Một lần hay hằng tuần?', ne: 'एक पटक कि हरेक हप्ता?', uz: 'Bir martami yoki har hafta?' },
  '그날 한 번': { en: 'Just that day', vi: 'Chỉ ngày đó', ne: 'त्यो दिन मात्र', uz: 'Faqat oʻsha kun' },
  '매주 같은 요일': { en: 'Same day every week', vi: 'Cùng thứ mỗi tuần', ne: 'हरेक हप्ता उही बार', uz: 'Har hafta shu kuni' },
  '요일': { en: 'Day of the week', vi: 'Thứ', ne: 'बार', uz: 'Hafta kuni' },
  '주·야 모두': { en: 'Both', vi: 'Cả hai ca', ne: 'दुवै', uz: 'Ikkalasi' },
  '주간만': { en: 'Day only', vi: 'Chỉ ca ngày', ne: 'दिउँसो मात्र', uz: 'Faqat kunduz' },
  '야간만': { en: 'Night only', vi: 'Chỉ ca đêm', ne: 'राति मात्र', uz: 'Faqat tun' },
  '이유': { en: 'Reason', vi: 'Lý do', ne: 'कारण', uz: 'Sabab' },
  '학원·교육': { en: 'Class', vi: 'Đi học', ne: 'कक्षा', uz: 'Dars' },
  '날짜를 골라 주세요': { en: 'Choose a date', vi: 'Hãy chọn ngày', ne: 'मिति छान्नुहोस्', uz: 'Sanani tanlang' },
  '알리기': { en: 'Send', vi: 'Gửi', ne: 'पठाउनुहोस्', uz: 'Yuborish' },
  '닫기': { en: 'Close', vi: 'Đóng', ne: 'बन्द गर्नुहोस्', uz: 'Yopish' },
  '매주 {wd}': { en: 'Every {wd}', vi: '{wd} hằng tuần', ne: 'हरेक {wd}', uz: 'Har {wd}' },

  // 근태 기록
  '이번 주 일한 시간': { en: 'Hours worked this week', vi: 'Số giờ làm tuần này', ne: 'यो हप्ता काम गरेको समय', uz: 'Shu hafta ishlagan soat' },
  '{n}시간': { en: '{n} hours', vi: '{n} giờ', ne: '{n} घण्टा', uz: '{n} soat' },
  '이번 주 예정까지 합치면': { en: 'With planned shifts:', vi: 'Tính cả ca sắp tới:', ne: 'बाँकी तालिकासहित:', uz: 'Rejadagi smenalar bilan:' },
  '한 주 기준 {n}시간': { en: 'Weekly limit {n} hours', vi: 'Giới hạn tuần {n} giờ', ne: 'हप्ताको सीमा {n} घण्टा', uz: 'Haftalik chegara {n} soat' },
  '지난달': { en: 'Previous month', vi: 'Tháng trước', ne: 'अघिल्लो महिना', uz: 'Oʻtgan oy' },
  '다음달': { en: 'Next month', vi: 'Tháng sau', ne: 'अर्को महिना', uz: 'Keyingi oy' },
  '근무 {a}일 · 주간 {b} · 야간 {c}': { en: '{a} days worked · Day {b} · Night {c}', vi: 'Làm {a} ngày · Ngày {b} · Đêm {c}', ne: '{a} दिन काम · दिउँसो {b} · राति {c}', uz: '{a} kun ishlandi · Kunduz {b} · Tun {c}' },
  'legend.근무': { ko: '근무', en: 'Worked', vi: 'Đi làm', ne: 'काम', uz: 'Ish' },
  '최근 두 달 근태': { en: 'Last 2 months', vi: '2 tháng gần đây', ne: 'पछिल्लो 2 महिना', uz: 'Soʻnggi 2 oy' },
  '결근·지각 기록 없음': { en: 'No absences or late days', vi: 'Không vắng, không đi muộn', ne: 'अनुपस्थिति वा ढिलाइ छैन', uz: 'Kelmaslik yoki kechikish yoʻq' },
  '기록 {n}건': { en: '{n} records', vi: '{n} mục', ne: '{n} रेकर्ड', uz: '{n} ta yozuv' },
  '접기 ▲': { en: 'Close ▲', vi: 'Thu gọn ▲', ne: 'बन्द ▲', uz: 'Yopish ▲' },
  '보기 ▼': { en: 'Open ▼', vi: 'Xem ▼', ne: 'हेर्नुहोस् ▼', uz: 'Koʻrish ▼' },
  '더 보기': { en: 'More', vi: 'Xem thêm', ne: 'थप', uz: 'Yana' },
  '결근·지각 같은 기록이 없어요.': { en: 'You have no absences or late days.', vi: 'Bạn không có ngày vắng hay đi muộn.', ne: 'तपाईंको अनुपस्थिति वा ढिलाइ छैन।', uz: 'Sizda kelmaslik yoki kechikish yoʻq.' },
  '기록이 다르면 담당자에게 말씀해 주세요.': { en: 'If a record is wrong, tell the staff office.', vi: 'Nếu có sai sót, hãy báo người phụ trách.', ne: 'रेकर्ड गलत भए जिम्मेवार व्यक्तिलाई भन्नुहोस्।', uz: 'Yozuv notoʻgʻri boʻlsa, masʼul xodimga ayting.' },
  '달별 근무 시간': { en: 'Hours by month', vi: 'Giờ làm theo tháng', ne: 'महिनाअनुसार काम समय', uz: 'Oylik ish soatlari' },
  '{n}달 기록': { en: '{n} months', vi: '{n} tháng', ne: '{n} महिना', uz: '{n} oy' },
  '한 번 근무를 {n}시간으로 셌어요. 달을 누르면 위 달력이 그 달로 바뀝니다.': {
    en: 'Each shift counts as {n} hours. Tap a month to show it in the calendar above.',
    vi: 'Mỗi ca tính {n} giờ. Bấm vào tháng để xem trên lịch.',
    ne: 'एक पटकको कामलाई {n} घण्टा गनिएको छ। महिना थिच्दा माथिको पात्रोमा देखिन्छ।',
    uz: 'Har bir smena {n} soat deb hisoblanadi. Oyni bossangiz, yuqoridagi taqvimda koʻrinadi.',
  },
  '주간 {a}번 · 야간 {b}번': { en: 'Day {a} · Night {b}', vi: 'Ngày {a} · Đêm {b}', ne: 'दिउँसो {a} · राति {b}', uz: 'Kunduz {a} · Tun {b}' },

  // 알림
  '받은 알림이 없어요.': { en: 'No messages yet.', vi: 'Chưa có tin nhắn.', ne: 'कुनै सूचना छैन।', uz: 'Hali xabar yoʻq.' },
  ' · 확인함': { en: ' · Read', vi: ' · Đã xem', ne: ' · पढियो', uz: ' · Oʻqildi' },
  '확인했어요': { en: 'Got it', vi: 'Đã hiểu', ne: 'बुझेँ', uz: 'Tushundim' },
  '부탁에 답하기': { en: 'Answer the request', vi: 'Trả lời yêu cầu', ne: 'अनुरोधको जवाफ दिनुहोस्', uz: 'Soʻrovga javob berish' },

  // 수락 화면 (/r/토큰)
  '{name}님, 대체 근무 부탁드려도 될까요?': { en: '{name}, can you cover a shift?', vi: '{name}, bạn có thể làm thay không?', ne: '{name} जी, के तपाईं सट्टा काम गर्न सक्नुहुन्छ?', uz: '{name}, oʻrinbosar boʻlib ishlay olasizmi?' },
  '공장': { en: 'Factory', vi: 'Nhà máy', ne: 'कारखाना', uz: 'Zavod' },
  '라인': { en: 'Line', vi: 'Dây chuyền', ne: 'लाइन', uz: 'Liniya' },
  '제품': { en: 'Product', vi: 'Sản phẩm', ne: 'उत्पादन', uz: 'Mahsulot' },
  '이번엔 어렵습니다': { en: 'Not this time', vi: 'Lần này tôi không thể', ne: 'यस पटक सक्दिनँ', uz: 'Bu safar qila olmayman' },
  '수락': { en: 'Accept', vi: 'Nhận', ne: 'स्वीकार', uz: 'Qabul qilish' },
  '{n}분 안에 답이 없으면 다른 분께 넘어갑니다.': { en: 'If you don’t answer in {n} minutes, it goes to someone else.', vi: 'Nếu không trả lời trong {n} phút, yêu cầu sẽ chuyển cho người khác.', ne: '{n} मिनेटभित्र जवाफ नदिए अरूलाई जान्छ।', uz: '{n} daqiqa ichida javob bermasangiz, boshqa kishiga oʻtadi.' },
  '거절로 처리되었습니다.': { en: 'Marked as declined.', vi: 'Đã ghi nhận từ chối.', ne: 'अस्वीकार गरिएको छ।', uz: 'Rad etildi deb belgilandi.' },
  '수락했습니다.': { en: 'Accepted.', vi: 'Đã nhận.', ne: 'स्वीकार गरियो।', uz: 'Qabul qilindi.' },
  '처리되었습니다': { en: 'Done', vi: 'Đã xong', ne: 'भयो', uz: 'Bajarildi' },

  // 근무자 로그인
  '근무자': { en: 'Worker', vi: 'Công nhân', ne: 'कामदार', uz: 'Ishchi' },
  '전화번호': { en: 'Phone number', vi: 'Số điện thoại', ne: 'फोन नम्बर', uz: 'Telefon raqami' },
  '{name}님, 문자로 받은 인증번호': { en: '{name}, enter the code from the text message', vi: '{name}, nhập mã trong tin nhắn', ne: '{name} जी, SMS मा आएको कोड', uz: '{name}, SMS orqali kelgan kod' },
  '체험판이라 문자 대신 여기 보여 줍니다: {c}': { en: 'Demo: the code is shown here instead of a text: {c}', vi: 'Bản dùng thử: mã hiện ở đây thay cho tin nhắn: {c}', ne: 'डेमो: SMS को सट्टा कोड यहाँ देखाइएको छ: {c}', uz: 'Sinov versiyasi: kod SMS oʻrniga shu yerda: {c}' },
  '확인하는 중…': { en: 'Checking…', vi: 'Đang kiểm tra…', ne: 'जाँच्दै…', uz: 'Tekshirilmoqda…' },
  '들어가기': { en: 'Log in', vi: 'Đăng nhập', ne: 'लगइन', uz: 'Kirish' },
  '인증번호 받기': { en: 'Get code', vi: 'Nhận mã', ne: 'कोड पाउनुहोस्', uz: 'Kod olish' },
  '번호 다시 입력': { en: 'Change number', vi: 'Nhập lại số', ne: 'नम्बर फेरि लेख्नुहोस्', uz: 'Raqamni qayta kiritish' },
  '직원 명단에 등록된 전화번호로 들어갑니다. 한 번 들어오면 폰에 유지됩니다.': {
    en: 'Use the phone number the company has for you. You stay logged in on this phone.',
    vi: 'Dùng số điện thoại đã đăng ký với công ty. Đăng nhập một lần là được giữ trên điện thoại.',
    ne: 'कम्पनीमा दर्ता भएको फोन नम्बर प्रयोग गर्नुहोस्। एक पटक लगइन गरेपछि यही फोनमा रहन्छ।',
    uz: 'Kompaniyada roʻyxatdan oʻtgan telefon raqamingizdan foydalaning. Bir marta kirsangiz, telefonda saqlanib qoladi.',
  },
  '찾지 못했습니다': { en: 'Not found', vi: 'Không tìm thấy', ne: 'भेटिएन', uz: 'Topilmadi' },

  // 서버가 돌려주는 말 (그대로 맞춰 바꾼다)
  '신청했습니다. 담당자가 승인하면 알림으로 알려 드립니다.': { en: 'Sent. You will get a message when it is approved.', vi: 'Đã gửi. Bạn sẽ nhận tin nhắn khi được duyệt.', ne: 'पठाइयो। स्वीकृत भएपछि सूचना आउँछ।', uz: 'Yuborildi. Tasdiqlanganda xabar keladi.' },
  '신청했습니다. 담당자가 확인하면 알려 드립니다.': { en: 'Sent. We will let you know after it is checked.', vi: 'Đã gửi. Bạn sẽ được báo sau khi kiểm tra.', ne: 'पठाइयो। जाँचेपछि जानकारी दिइनेछ।', uz: 'Yuborildi. Koʻrib chiqilgach xabar beriladi.' },
  '같은 날 같은 근무에 이미 신청이 있습니다': { en: 'You already asked for this day and shift', vi: 'Bạn đã xin cho ngày và ca này rồi', ne: 'यो दिन र कामको लागि पहिल्यै माग गरिसक्नुभएको छ', uz: 'Bu kun va smena uchun allaqachon soʻragansiz' },
  '이미 신청한 내용입니다': { en: 'You already sent this', vi: 'Bạn đã gửi rồi', ne: 'पहिल्यै पठाइसकियो', uz: 'Bu allaqachon yuborilgan' },
  '날짜가 올바르지 않습니다': { en: 'The date is not valid', vi: 'Ngày không hợp lệ', ne: 'मिति मिलेन', uz: 'Sana notoʻgʻri' },
  '휴가 종류가 올바르지 않습니다': { en: 'The leave type is not valid', vi: 'Loại nghỉ không hợp lệ', ne: 'बिदाको प्रकार मिलेन', uz: 'Dam olish turi notoʻgʻri' },
  '요일을 골라 주세요': { en: 'Choose a day of the week', vi: 'Hãy chọn thứ', ne: 'बार छान्नुहोस्', uz: 'Hafta kunini tanlang' },
  '요청을 찾을 수 없습니다': { en: 'Request not found', vi: 'Không tìm thấy yêu cầu', ne: 'अनुरोध भेटिएन', uz: 'Soʻrov topilmadi' },
  '알겠습니다. 다음에 또 부탁드릴게요.': { en: 'OK. We may ask you another time.', vi: 'Đã rõ. Lần sau chúng tôi sẽ nhờ lại.', ne: 'ठीक छ। अर्को पटक फेरि अनुरोध गर्नेछौं।', uz: 'Tushunarli. Keyingi safar yana soʻraymiz.' },
  '다른 분이 먼저 수락했습니다': { en: 'Someone else accepted first', vi: 'Người khác đã nhận trước', ne: 'अरू कसैले पहिल्यै स्वीकार गर्नुभयो', uz: 'Boshqa kishi allaqachon qabul qildi' },
  '같은 시간에 이미 다른 자리에 배치되어 있어 이 요청은 받을 수 없습니다': { en: 'You are already placed elsewhere at this time, so this request cannot be accepted', vi: 'Bạn đã được xếp ở vị trí khác vào giờ này nên không thể nhận yêu cầu này', ne: 'यो समयमा तपाईं अर्को ठाउँमा राखिनुभएको छ, त्यसैले यो अनुरोध स्वीकार गर्न सकिँदैन', uz: 'Bu vaqtda siz boshqa joyga qo‘yilgansiz, shuning uchun bu so‘rovni qabul qilib bo‘lmaydi' },
  '수락했습니다. 배치표에 들어갔습니다.': { en: 'Accepted. You are on the schedule.', vi: 'Đã nhận. Bạn đã được xếp vào ca.', ne: 'स्वीकार गरियो। तपाईंलाई तालिकामा राखियो।', uz: 'Qabul qilindi. Siz jadvalga qoʻshildingiz.' },
  '이미 수락한 요청입니다': { en: 'You already accepted this', vi: 'Bạn đã nhận yêu cầu này', ne: 'तपाईंले पहिल्यै स्वीकार गर्नुभयो', uz: 'Siz buni allaqachon qabul qilgansiz' },
  '마감된 요청입니다': { en: 'This request is closed', vi: 'Yêu cầu đã đóng', ne: 'यो अनुरोध बन्द भयो', uz: 'Bu soʻrov yopilgan' },
  '로그인이 필요합니다': { en: 'Please log in', vi: 'Vui lòng đăng nhập', ne: 'कृपया लगइन गर्नुहोस्', uz: 'Iltimos, tizimga kiring' },
  '등록된 전화번호가 아닙니다. 체험판은 직원 화면의 번호를 쓰세요.': { en: 'This phone number is not registered. In the demo, use a number from the staff list.', vi: 'Số điện thoại chưa được đăng ký. Bản dùng thử: hãy dùng số trong danh sách nhân viên.', ne: 'यो फोन नम्बर दर्ता गरिएको छैन। डेमोमा कर्मचारी सूचीको नम्बर प्रयोग गर्नुहोस्।', uz: 'Bu telefon raqami roʻyxatdan oʻtmagan. Demoda xodimlar roʻyxatidagi raqamdan foydalaning.' },
  '등록된 전화번호가 아닙니다. 담당자에게 번호 등록을 요청하세요.': { en: 'This phone number is not registered. Ask the staff office to add it.', vi: 'Số này chưa được đăng ký. Hãy nhờ người phụ trách đăng ký.', ne: 'यो नम्बर दर्ता छैन। जिम्मेवार व्यक्तिलाई दर्ता गर्न भन्नुहोस्।', uz: 'Bu raqam roʻyxatda yoʻq. Masʼul xodimdan qoʻshishni soʻrang.' },
  '인증번호가 맞지 않습니다': { en: 'The code is not correct', vi: 'Mã không đúng', ne: 'कोड मिलेन', uz: 'Kod notoʻgʻri' },
};

/** 알림 글 안의 정해진 말머리·문구. 위에서부터 차례로 바꾼다. 담당자가 적은 답글은 그대로 남는다. */
const BODY: [string, Entry][] = [
  ['[배치 안내]', { en: '[Assigned]', vi: '[Xếp ca]', ne: '[काम तोकियो]', uz: '[Ishga qoʻyildi]' }],
  ['[배치 변경]', { en: '[Changed]', vi: '[Đổi ca]', ne: '[परिवर्तन]', uz: '[Oʻzgarish]' }],
  ['[대체 근무 요청]', { en: '[Cover request]', vi: '[Yêu cầu làm thay]', ne: '[सट्टा काम अनुरोध]', uz: '[Oʻrinbosarlik soʻrovi]' }],
  ['[대체 요청 취소]', { en: '[Request cancelled]', vi: '[Đã hủy yêu cầu]', ne: '[अनुरोध रद्द]', uz: '[Soʻrov bekor qilindi]' }],
  ['[대체 요청 마감]', { en: '[Request closed]', vi: '[Yêu cầu đã đóng]', ne: '[अनुरोध बन्द]', uz: '[Soʻrov yopildi]' }],
  ['[휴가 승인]', { en: '[Day off approved]', vi: '[Đã duyệt nghỉ]', ne: '[बिदा स्वीकृत]', uz: '[Dam olish tasdiqlandi]' }],
  ['[휴가 거절]', { en: '[Day off not approved]', vi: '[Không duyệt nghỉ]', ne: '[बिदा अस्वीकृत]', uz: '[Dam olish rad etildi]' }],
  ['[불가일 승인]', { en: '[Busy day approved]', vi: '[Đã duyệt ngày bận]', ne: '[नसक्ने दिन स्वीकृत]', uz: '[Band kun tasdiqlandi]' }],
  ['[불가일 거절]', { en: '[Busy day not approved]', vi: '[Không duyệt ngày bận]', ne: '[नसक्ने दिन अस्वीकृत]', uz: '[Band kun rad etildi]' }],
  [' — 가능하시면 수락을 눌러 주세요', { en: ' — please accept if you can', vi: ' — nếu được, hãy bấm nhận', ne: ' — सक्नुहुन्छ भने स्वीकार थिच्नुहोस्', uz: ' — iloji boʻlsa, qabul qilishni bosing' }],
  [' — 이 요청은 취소되었습니다. 응답하지 않으셔도 됩니다.', { en: ' — this request was cancelled. No need to answer.', vi: ' — yêu cầu này đã bị hủy. Bạn không cần trả lời.', ne: ' — यो अनुरोध रद्द भयो। जवाफ दिनु पर्दैन।', uz: ' — bu soʻrov bekor qilindi. Javob berish shart emas.' }],
  [' — 다른 분이 먼저 수락했습니다. 감사합니다.', { en: ' — someone else accepted first. Thank you.', vi: ' — người khác đã nhận trước. Cảm ơn bạn.', ne: ' — अरू कसैले पहिल्यै स्वीकार गर्नुभयो। धन्यवाद।', uz: ' — boshqa kishi oldinroq qabul qildi. Rahmat.' }],
  ['에서 빠졌습니다', { en: ' — you were taken off this line', vi: ' — bạn đã được rút khỏi vị trí này', ne: ' — तपाईंलाई यो लाइनबाट हटाइयो', uz: ' — siz bu liniyadan olindingiz' }],
  ['담당자에게 문의해 주세요', { en: 'please ask the staff office', vi: 'hãy hỏi người phụ trách', ne: 'जिम्मेवार व्यक्तिलाई सोध्नुहोस्', uz: 'masʼul xodimdan soʻrang' }],
];
const BODY_WORDS = ['주간', '야간', '연차', '병가', '반차', '경조사'];

const WD: Record<Lang, string[]> = {
  ko: ['일', '월', '화', '수', '목', '금', '토'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  vi: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
  ne: ['आइत', 'सोम', 'मंगल', 'बुध', 'बिही', 'शुक्र', 'शनि'],
  uz: ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'],
};
const WD_FULL: Record<Lang, string[]> = {
  ko: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  vi: ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'],
  ne: ['आइतबार', 'सोमबार', 'मंगलबार', 'बुधबार', 'बिहीबार', 'शुक्रबार', 'शनिबार'],
  uz: ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'],
};
const MONTHS: Record<Exclude<Lang, 'ko' | 'vi'>, string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ne: ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर'],
  uz: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'],
};

export function fill(s: string, v?: Record<string, string | number>): string {
  return v ? s.replace(/\{(\w+)\}/g, (all, k: string) => (k in v ? String(v[k]) : all)) : s;
}
/** 한 마디 번역. 사전에 없으면 한국어 그대로. */
export function tr(lang: Lang, key: string, v?: Record<string, string | number>): string {
  const e = DICT[key];
  const s = !e ? key : lang === 'ko' ? e.ko ?? key : e[lang];
  return fill(s, v);
}
/** 서버가 돌려준 문장. 끝의 마침표 차이는 무시하고 맞춘다. */
export function trServer(lang: Lang, s: string): string {
  if (lang === 'ko' || !s) return s;
  const e = DICT[s] ?? DICT[s.replace(/\.$/, '')] ?? DICT[`${s}.`];
  return e ? e[lang] : s;
}
/** 「1공장」 같은 공장 이름 */
export function trFactory(lang: Lang, s: string): string {
  if (lang === 'ko') return s;
  const F: Record<Exclude<Lang, 'ko'>, (n: string) => string> = { en: (n) => `Factory ${n}`, vi: (n) => `Nhà máy ${n}`, ne: (n) => `कारखाना ${n}`, uz: (n) => `${n}-zavod` };
  return s.replace(/(\d+)공장/g, (_, n: string) => F[lang](n));
}

const utcDay = (date: string): Date => new Date(date + 'T00:00:00Z');
export function weekday(lang: Lang, i: number, full = false): string { return (full ? WD_FULL : WD)[lang][i]; }
/** 짧은 날짜. 한국어·영어는 월/일, 베트남어·네팔어는 일/월, 우즈베크어는 일.월 */
export function md(lang: Lang, date: string): string {
  const m = +date.slice(5, 7), d = +date.slice(8, 10);
  if (lang === 'en') return `${MONTHS.en[m - 1].slice(0, 3)} ${d}`;
  if (lang === 'vi' || lang === 'ne') return `${d}/${m}`;
  if (lang === 'uz') return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
  return `${m}/${d}`;
}
/** 요일이 붙은 날짜: 「11월 10일 (화)」 */
export function dayLong(lang: Lang, date: string): string {
  const w = utcDay(date).getUTCDay();
  if (lang === 'ko') return `${+date.slice(5, 7)}월 ${+date.slice(8, 10)}일 (${WD.ko[w]})`;
  if (lang === 'en') return `${WD.en[w]}, ${md('en', date)}`;
  return `${WD_FULL[lang][w]}, ${md(lang, date)}`;
}
/** 요일이 붙은 짧은 날짜: 「11/10 (화)」 */
export function dayShort(lang: Lang, date: string): string { return `${md(lang, date)} (${WD[lang][utcDay(date).getUTCDay()]})`; }
/** 달 제목: 「2026년 11월」 */
export function monthTitle(lang: Lang, ym: string): string {
  const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  if (lang === 'ko') return `${y}년 ${m}월`;
  if (lang === 'vi') return `Tháng ${m}/${y}`;
  if (lang === 'uz') return `${y}-yil ${MONTHS.uz[m - 1]}`;
  return `${MONTHS[lang].at(m - 1)} ${y}`;
}

/** 알림 글 번역: 말머리·정해진 문구·근무 낱말·공장 이름·날짜를 바꾸고, 나머지(라인·제품 이름, 담당자 답글)는 그대로 둔다. */
export function trBody(lang: Lang, body: string): string {
  if (lang === 'ko') return body;
  let s = body;
  for (const [ko, e] of BODY) s = s.split(ko).join(e[lang]);
  // 「11월 10일 (화)」, 「매주 화요일」, 「11/10」
  s = s.replace(/(\d{1,2})월 (\d{1,2})일 \((.)\)/g, (_, m: string, d: string, w: string) => `${md(lang, `2000-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)} (${WD[lang][WD.ko.indexOf(w)]})`);
  s = s.replace(/매주 (.)요일/g, (_, w: string) => tr(lang, '매주 {wd}', { wd: WD_FULL[lang][WD.ko.indexOf(w)] }));
  s = s.replace(/(^|[\s\]])(\d{1,2})\/(\d{1,2})(?=\s)/g, (_, pre: string, m: string, d: string) => `${pre}${md(lang, `2000-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)}`);
  s = trFactory(lang, s);
  for (const w of BODY_WORDS) s = s.replace(new RegExp(`(^|[\\s(])${w}(?=$|[\\s,.)])`, 'g'), (_, pre: string) => `${pre}${tr(lang, w)}`);
  return s;
}
