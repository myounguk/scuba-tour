/*******************************************************************************
 * 스쿠버홀릭 제주 · SCUBA 투어 책임동의서 3종 — Google Apps Script
 * 버전 1.0.0
 *
 * 사용 방법 (자세한 순서는 SETUP.md)
 *   1. divingtv.holic@gmail.com 계정의 시트에서 확장 프로그램 → Apps Script 로 엽니다.
 *   2. 이 파일(Code.gs) 전체를 붙여넣고 저장합니다.
 *   3. 배포 → 새 배포 → 웹 앱 → 실행 계정: 나 / 액세스 권한: 모든 사용자 → 배포.
 *
 *   · 첫 제출 시 탭(투어참가자 / 일반면책 / 장비대여 / 선박면책)이 없으면
 *     네이비 헤더와 서식을 만들어 줍니다. (이미 있는 탭의 내용은 건드리지 않습니다)
 *   · 같은 접수번호(예: T261224-AB3X9Q)로 4개 탭에 행이 세트로 누적됩니다.
 *   · 전자서명 PNG 는 Drive 폴더 "SCUBA_투어_전자서명"에 비공개(소유자 전용)로 저장합니다.
 *
 * ⚠ 이 파일(공개 저장소)에는 실제 시트 ID·폴더 ID를 적지 않습니다.
 *    실제 ID 가 채워진 붙여넣기용 파일은 downloads/scuba-tour-Code.txt 를 사용하세요.
 ******************************************************************************/

/* ── 설정 ─────────────────────────────────────────────────────────────────── */
var FOLDER_NAME = 'SCUBA_투어_전자서명';

/* 시트의 [확장 프로그램 → Apps Script] 로 만든 "바인딩" 스크립트면 비워 두세요.
   시트에 연결되지 않은 독립 스크립트라면 아래에 스프레드시트 ID를 적으세요. */
var SPREADSHEET_ID = '';

/* 전자서명 폴더를 미리 만들어 두었다면 폴더 ID를 적으세요.
   비워 두면 이름이 FOLDER_NAME 인 폴더를 찾거나 없으면 자동으로 만듭니다. */
var FOLDER_ID = '';

var CODE_VERSION = '1.0.0';
var TIMEZONE = 'Asia/Seoul';
var SIGNATURE_MAX_BYTES = 2 * 1024 * 1024;   /* 2MB */
var LOCK_WAIT_MS = 30000;

var INSTRUCTOR_NAME = '이명욱';
var CENTER_NAME = '스쿠버홀릭';

/* ── 시트 4개 (탭 이름 · 헤더 · 열 너비) ───────────────────────────────────── */
var SHEET_PARTICIPANT = '투어참가자';
var SHEET_GENERAL = '일반면책';
var SHEET_EQUIPMENT = '장비대여';
var SHEET_BOAT = '선박면책';

var PARTICIPANT_HEADERS = [
  '접수번호', '제출일시', '성명(한글)', '영문 성명', '생년월일', '만 나이', '미성년자여부',
  '연락처', '이메일', '비상연락처 성명', '비상연락처 관계', '비상연락처 전화',
  '교육기관', '자격등급', '자격번호', '다이빙 시작연도', '다이빙 경력(년)', '총 다이빙 횟수', '최대 수심(m)',
  '투어 일자', '선박명', '선장', '장비 대여 여부', '대여 품목', '제출 동의서', '앱 버전'
];
var PARTICIPANT_WIDTHS = {
  '접수번호': 140, '제출일시': 165, '성명(한글)': 100, '영문 성명': 150, '생년월일': 105,
  '만 나이': 70, '미성년자여부': 95, '연락처': 130, '이메일': 210, '비상연락처 성명': 120,
  '비상연락처 관계': 110, '비상연락처 전화': 130, '교육기관': 150, '자격등급': 150, '자격번호': 140,
  '다이빙 시작연도': 110, '다이빙 경력(년)': 100, '총 다이빙 횟수': 100, '최대 수심(m)': 100,
  '투어 일자': 105, '선박명': 110, '선장': 90, '장비 대여 여부': 120, '대여 품목': 220,
  '제출 동의서': 130, '앱 버전': 80
};

var GENERAL_HEADERS = [
  '접수번호', '제출일시', '한글성명', '영문성명', '생년월일', '미성년자여부', '투어일자',
  '선박명', '선장', '강사', '센터', '교육기관', '자격등급', '자격번호',
  '동의 조항', '미동의 조항', '서명URL', '보호자성명', '보호자서명URL', '서명일', '앱 버전'
];
var GENERAL_WIDTHS = {
  '접수번호': 140, '제출일시': 165, '한글성명': 100, '영문성명': 150, '생년월일': 105,
  '미성년자여부': 95, '투어일자': 105, '선박명': 110, '선장': 90, '강사': 90, '센터': 110,
  '교육기관': 150, '자격등급': 150, '자격번호': 130, '동의 조항': 110, '미동의 조항': 110,
  '서명URL': 230, '보호자성명': 110, '보호자서명URL': 230, '서명일': 105, '앱 버전': 80
};

var EQUIPMENT_HEADERS = [
  '접수번호', '제출일시', '한글성명', '생년월일', '미성년자여부', '투어일자',
  '장비 대여 여부', '대여 품목', '동의 항목', '미동의 항목', '비고',
  '서명URL', '보호자성명', '보호자서명URL', '서명일', '앱 버전'
];
var EQUIPMENT_WIDTHS = {
  '접수번호': 140, '제출일시': 165, '한글성명': 100, '생년월일': 105, '미성년자여부': 95,
  '투어일자': 105, '장비 대여 여부': 120, '대여 품목': 240, '동의 항목': 110, '미동의 항목': 110,
  '비고': 240, '서명URL': 230, '보호자성명': 110, '보호자서명URL': 230, '서명일': 105, '앱 버전': 80
};

var BOAT_HEADERS = [
  '접수번호', '제출일시', '한글성명', '영문성명', '생년월일', '미성년자여부', '투어일자',
  '선박명', '선장', '강사', '동의 조항', '미동의 조항', '서명URL', '보호자성명', '보호자서명URL', '서명일', '앱 버전'
];
var BOAT_WIDTHS = {
  '접수번호': 140, '제출일시': 165, '한글성명': 100, '영문성명': 150, '생년월일': 105,
  '미성년자여부': 95, '투어일자': 105, '선박명': 110, '선장': 90, '강사': 90,
  '동의 조항': 110, '미동의 조항': 110, '서명URL': 230, '보호자성명': 110, '보호자서명URL': 230,
  '서명일': 105, '앱 버전': 80
};

/* ── GET: 상태 확인 ───────────────────────────────────────────────────────── */
function doGet() {
  return jsonOutput_({
    ok: true,
    service: 'SCUBAHOLIC Tour Waiver',
    version: CODE_VERSION,
    features: ['tour-waiver-3', 'signatures'],
    time: nowSeoul_()
  });
}

/* ── POST: 투어 참가자 1건 + 동의서 3종 저장 ──────────────────────────────── */
function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOutput_({ ok: false, error: '요청 본문이 비어 있습니다.' });
    }

    var data;
    try {
      data = JSON.parse(e.postData.contents);
    } catch (err) {
      return jsonOutput_({ ok: false, error: 'JSON 형식을 해석할 수 없습니다.' });
    }
    if (!data || typeof data !== 'object') {
      return jsonOutput_({ ok: false, error: '요청 형식이 올바르지 않습니다.' });
    }

    var invalid = validate_(data);
    if (invalid) return jsonOutput_({ ok: false, error: invalid });

    var consentInvalid = validateConsents_(data);
    if (consentInvalid) return jsonOutput_({ ok: false, error: consentInvalid });

    lock.waitLock(LOCK_WAIT_MS);
    locked = true;

    var ss = getSpreadsheet_();
    var now = new Date();
    var timestamp = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
    var ymd = Utilities.formatDate(now, TIMEZONE, 'yyyyMMdd');
    var id = makeId_(now);

    var nameKo = text_(data.nameKo);
    var minor = data.consents.general.minor === true;
    var minorTxt = minor ? '미성년자' : '성인';
    var rental = data.equipment === 'rental';
    var folder = getFolder_();

    /* ── 1) 투어참가자 ── */
    var participantSheet = ensureSheet_(ss, SHEET_PARTICIPANT, PARTICIPANT_HEADERS, PARTICIPANT_WIDTHS);
    var rentalNames = [];
    if (rental) {
      var rawNames = data.consents.equipment.rentalItemNames || [];
      for (var rn = 0; rn < rawNames.length; rn++) rentalNames.push(text_(rawNames[rn]));
    }
    var participantRow = [
      id, timestamp, nameKo, text_(data.nameEn), text_(data.birthDate), num_(data.age), minorTxt,
      text_(data.phone), text_(data.email), text_(data.emergencyName), text_(data.emergencyRelation), text_(data.emergencyPhone),
      text_(data.certOrg), text_(data.certLevel), text_(data.certNumber), num_(data.diveStartYear), num_(data.diveYears), num_(data.diveCount), num_(data.diveMaxDepth),
      text_(data.tourDate), text_(data.boatName), text_(data.captainName),
      rental ? '장비 대여 함' : '개인 장비 지참',
      rental ? rentalNames.join(', ') : '',
      rental ? '3종 (일반면책·장비대여·선박면책)' : '2종 + 장비 대여 없음 확인',
      data.meta && data.meta.appVersion ? text_(data.meta.appVersion) : ''
    ];
    participantSheet.appendRow(participantRow);

    /* ── 2) 동의서 3종 (같은 접수번호 사용) ── */
    var report = saveConsents_(ss, folder, data, id, timestamp, ymd, nameKo, minorTxt, minor, rental, rentalNames);

    return jsonOutput_({
      ok: true,
      id: id,
      timestamp: timestamp,
      version: CODE_VERSION,
      consents: report
    });
  } catch (err) {
    return jsonOutput_({
      ok: false,
      error: '저장 중 오류가 발생했습니다: ' + (err && err.message ? err.message : String(err))
    });
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }
}

/* ── 검증: 참가자 기본정보 ────────────────────────────────────────────────── */
function validate_(data) {
  var required = [
    ['nameKo', '성명(한글)'], ['nameEn', '영문 성명'], ['birthDate', '생년월일'],
    ['phone', '연락처'], ['email', '이메일'],
    ['emergencyName', '비상연락처 성명'], ['emergencyRelation', '비상연락처 관계'], ['emergencyPhone', '비상연락처 전화'],
    ['certOrg', '교육기관'], ['certLevel', '자격등급'], ['certNumber', '자격번호'],
    ['tourDate', '투어 일자'], ['boatName', '선박명'], ['captainName', '선장']
  ];
  for (var i = 0; i < required.length; i++) {
    var key = required[i][0];
    if (data[key] === undefined || data[key] === null || String(data[key]).trim() === '') {
      return required[i][1] + ' 항목이 비어 있습니다.';
    }
  }
  if (!/^[^ @]+@[^ @]+[.][A-Za-z]{2,}$/.test(String(data.email).trim())) {
    return '이메일 형식이 올바르지 않습니다.';
  }
  if (!isDateStr_(data.birthDate)) return '생년월일 형식이 올바르지 않습니다.';
  if (!isDateStr_(data.tourDate)) return '투어 일자 형식이 올바르지 않습니다.';

  var nums = [
    ['diveStartYear', '다이빙 시작 연도', 1950, 2100],
    ['diveYears', '다이빙 경력(년)', 1, 80],
    ['diveCount', '총 다이빙 횟수', 0, 20000],
    ['diveMaxDepth', '최대 수심', 0, 150]
  ];
  for (var j = 0; j < nums.length; j++) {
    var v = data[nums[j][0]];
    var n = Number(v);
    if (v === '' || v === null || v === undefined || !isFinite(n) || n < nums[j][2] || n > nums[j][3]) {
      return nums[j][1] + ' 값이 올바르지 않습니다.';
    }
  }
  if (data.equipment !== 'rental' && data.equipment !== 'personal') {
    return '장비 대여 여부가 올바르지 않습니다.';
  }
  if (data.privacyConsent !== true) return '개인정보 수집·이용 동의가 필요합니다.';
  if (data.consents === undefined || data.consents === null || typeof data.consents !== 'object') {
    return '동의서 데이터가 없습니다.';
  }
  return '';
}

/* ── 검증: 동의서 3종 ─────────────────────────────────────────────────────── */
function validateConsents_(data) {
  var c = data.consents;
  if (!c || typeof c !== 'object') return '동의서 데이터 형식이 올바르지 않습니다.';
  var rental = data.equipment === 'rental';

  /* 1) 일반 면책 */
  var g = c.general;
  if (!g || typeof g !== 'object') return '일반 면책 데이터가 없습니다.';
  if (!isAllTrueArray_(g.clauses, 15)) return '일반 면책 15개 조항 동의가 모두 확인되지 않았습니다.';
  if (!isSignature_(g.signaturePng)) return '일반 면책 참가자 서명이 없습니다.';
  if (!isDateStr_(g.signDate)) return '일반 면책 서명 날짜가 올바르지 않습니다.';
  if (g.minor === true) {
    if (!text_(g.guardianName)) return '일반 면책 보호자 성명이 비어 있습니다.';
    if (!isSignature_(g.guardianSignaturePng)) return '일반 면책 보호자 서명이 없습니다.';
  }

  /* 2) 장비 대여 (또는 대여 없음 확인) */
  var eq = c.equipment;
  if (!eq || typeof eq !== 'object') return '장비 대여 동의서 데이터가 없습니다.';
  if (rental) {
    if (!isAllTrueArray_(eq.clauses, 9)) return '장비 대여 동의서 9개 조항 동의가 모두 확인되지 않았습니다.';
    if (!isAnyTrueArray_(eq.rentalItems, 6)) return '대여 장비 품목이 하나도 선택되지 않았습니다.';
    if (!isSignature_(eq.signaturePng)) return '장비 대여 동의서 참여자 서명이 없습니다.';
    if (!isDateStr_(eq.signDate)) return '장비 대여 동의서 서명 날짜가 올바르지 않습니다.';
    if (eq.minor === true) {
      if (!text_(eq.guardianName)) return '장비 대여 동의서 보호자 성명이 비어 있습니다.';
      if (!isSignature_(eq.guardianSignaturePng)) return '장비 대여 동의서 보호자 서명이 없습니다.';
    }
  } else {
    if (eq.noRentalConfirm !== true) return '「대여 장비 없음 확인」이 확인되지 않았습니다.';
  }

  /* 3) 선박 면책 */
  var b = c.boat;
  if (!b || typeof b !== 'object') return '선박 면책 데이터가 없습니다.';
  if (!isAllTrueArray_(b.clauses, 4)) return '선박 면책 4개 조항 동의가 모두 확인되지 않았습니다.';
  if (!isSignature_(b.signaturePng)) return '선박 면책 참가자 서명이 없습니다.';
  if (!isDateStr_(b.signDate)) return '선박 면책 서명 날짜가 올바르지 않습니다.';
  if (b.minor === true) {
    if (!text_(b.guardianName)) return '선박 면책 보호자 성명이 비어 있습니다.';
    if (!isSignature_(b.guardianSignaturePng)) return '선박 면책 보호자 서명이 없습니다.';
  }
  return '';
}

function isTrue_(v) { return v === true; }

function isAllTrueArray_(arr, len) {
  if (!arr || typeof arr.length !== 'number' || arr.length !== len) return false;
  for (var i = 0; i < len; i++) if (arr[i] !== true) return false;
  return true;
}

function isAnyTrueArray_(arr, len) {
  if (!arr || typeof arr.length !== 'number' || arr.length !== len) return false;
  for (var i = 0; i < len; i++) if (arr[i] === true) return true;
  return false;
}

function isDateStr_(v) {
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(v || '').trim());
}

function isSignature_(v) {
  if (typeof v !== 'string') return false;
  var isPng = v.indexOf('data:image/png;base64,') === 0;
  var isJpg = v.indexOf('data:image/jpeg;base64,') === 0;
  if (!isPng && !isJpg) return false;
  var clean = v.replace(/ /g, '');
  var approxBytes = Math.floor(clean.length * 3 / 4);
  return approxBytes > 100 && approxBytes <= SIGNATURE_MAX_BYTES;
}

/* ── 스프레드시트·시트 준비 ───────────────────────────────────────────────── */
function getSpreadsheet_() {
  if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('스프레드시트에 연결되지 않은 스크립트입니다. 시트의 [확장 프로그램 → Apps Script]에서 만들거나 SPREADSHEET_ID를 설정하세요.');
  }
  return ss;
}

function applyHeaderStyle_(sheet, headers, widths) {
  var headerRange = sheet.getRange(1, 1, 1, headers.length);
  headerRange.setValues([headers]);
  headerRange
    .setBackground('#0a3149')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setFontSize(11)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true);
  sheet.setRowHeight(1, 40);
  sheet.setFrozenRows(1);

  for (var c = 0; c < headers.length; c++) {
    var w = (widths && widths[headers[c]]) || 130;
    sheet.setColumnWidth(c + 1, w);
  }

  try {
    sheet.getRange(2, 1, sheet.getMaxRows() - 1, headers.length)
      .setVerticalAlignment('middle')
      .setWrap(true);
  } catch (ignore) {}
}

function ensureSheet_(ss, name, headers, widths) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }

  var needsHeader = false;
  if (sheet.getLastRow() === 0) {
    needsHeader = true;
  } else if (String(sheet.getRange(1, 1).getValue()).trim() === '') {
    needsHeader = true;
  }

  if (needsHeader) {
    applyHeaderStyle_(sheet, headers, widths);
  }

  return sheet;
}

function getFolder_() {
  if (FOLDER_ID) return DriveApp.getFolderById(FOLDER_ID);
  var it = DriveApp.getFoldersByName(FOLDER_NAME);
  var folder;
  if (it.hasNext()) folder = it.next();
  else folder = DriveApp.createFolder(FOLDER_NAME);
  try { folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (ignore) {}
  return folder;
}

/* ── 전자서명 PNG 저장 ────────────────────────────────────────────────────── */
function saveSignature_(folder, ymd, nameKo, kindLabel, signKind, dataUrl) {
  var b64 = String(dataUrl).replace(/^data:[^;]+;base64,/, '').replace(/ /g, '');
  if (!b64) throw new Error('서명 데이터가 비어 있습니다.');
  var bytes = Utilities.base64Decode(b64);
  if (bytes.length > SIGNATURE_MAX_BYTES) throw new Error('서명 이미지가 너무 큽니다.');

  var safeName = sanitizePart_(nameKo) || '참가자';
  /* 파일명: YYYYMMDD_이름_서명_종류.png / YYYYMMDD_이름_보호자서명_종류.png */
  var base = [ymd, safeName, kindLabel, signKind].join('_');
  var fileName = base + '.png';
  var n = 1;
  while (folder.getFilesByName(fileName).hasNext()) {
    n++;
    fileName = base + '_' + n + '.png';
  }

  var blob = Utilities.newBlob(bytes, 'image/png', fileName);
  var file = folder.createFile(blob);

  try { file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (ignore) {}
  try { folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (ignore) {}
  try { file.setDescription('스쿠버홀릭 제주 SCUBA 투어 동의서 전자서명 · ' + signKind + ' · ' + text_(nameKo)); } catch (ignore) {}

  return file.getUrl();
}

/* 파일 이름에 넣어도 되는 글자(한글·영문·숫자·하이픈)만 남깁니다.
   ※ 백슬래시 이스케이프를 쓰지 않는 정규식으로 유지합니다. (붙여넣기 안전) */
function sanitizePart_(v) {
  return String(v === undefined || v === null ? '' : v)
    .trim()
    .replace(/[^가-힣A-Za-z0-9-]/g, '')
    .slice(0, 40);
}

/* ── 동의서 3종 저장 ──────────────────────────────────────────────────────── */
function saveConsents_(ss, folder, data, id, timestamp, ymd, nameKo, minorTxt, minor, rental, rentalNames) {
  var report = { saved: [], failed: [] };
  var c = data.consents;

  try {
    saveGeneral_(ss, folder, data, c.general, id, timestamp, ymd, nameKo, minorTxt, minor);
    report.saved.push('general');
  } catch (err) {
    report.failed.push({ key: 'general', error: errMessage_(err) });
  }

  try {
    saveEquipment_(ss, folder, data, c.equipment, id, timestamp, ymd, nameKo, minorTxt, minor, rental, rentalNames);
    report.saved.push('equipment');
  } catch (err) {
    report.failed.push({ key: 'equipment', error: errMessage_(err) });
  }

  try {
    saveBoat_(ss, folder, data, c.boat, id, timestamp, ymd, nameKo, minorTxt, minor);
    report.saved.push('boat');
  } catch (err) {
    report.failed.push({ key: 'boat', error: errMessage_(err) });
  }

  return report;
}

function saveGeneral_(ss, folder, data, g, id, timestamp, ymd, nameKo, minorTxt, minor) {
  var sheet = ensureSheet_(ss, SHEET_GENERAL, GENERAL_HEADERS, GENERAL_WIDTHS);
  var sigUrl = saveSignature_(folder, ymd, nameKo, '서명', '일반면책', g.signaturePng);
  var gSigUrl = '';
  if (minor && g.guardianSignaturePng) {
    gSigUrl = saveSignature_(folder, ymd, nameKo, '보호자서명', '일반면책', g.guardianSignaturePng);
  }
  var clauses = g.clauses || [];
  var agreed = countTrue_(clauses);
  var missing = missingNumbers_(clauses);
  var row = [
    id, timestamp, nameKo, text_(data.nameEn), text_(data.birthDate), minorTxt, text_(data.tourDate),
    text_(data.boatName), text_(data.captainName), INSTRUCTOR_NAME, CENTER_NAME,
    text_(data.certOrg), text_(data.certLevel), text_(data.certNumber),
    '동의 (' + agreed + '/' + clauses.length + ')',
    missing.length ? '미동의: ' + missing.join(', ') : '',
    sigUrl, minor ? text_(g.guardianName) : '', gSigUrl, text_(g.signDate),
    data.meta && data.meta.appVersion ? text_(data.meta.appVersion) : ''
  ];
  sheet.appendRow(row);
}

function saveEquipment_(ss, folder, data, eq, id, timestamp, ymd, nameKo, minorTxt, minor, rental, rentalNames) {
  var sheet = ensureSheet_(ss, SHEET_EQUIPMENT, EQUIPMENT_HEADERS, EQUIPMENT_WIDTHS);
  var row;
  if (rental) {
    var sigUrl = saveSignature_(folder, ymd, nameKo, '서명', '장비대여', eq.signaturePng);
    var gSigUrl = '';
    if (minor && eq.guardianSignaturePng) {
      gSigUrl = saveSignature_(folder, ymd, nameKo, '보호자서명', '장비대여', eq.guardianSignaturePng);
    }
    var clauses = eq.clauses || [];
    var agreed = countTrue_(clauses);
    var missing = missingNumbers_(clauses);
    row = [
      id, timestamp, nameKo, text_(data.birthDate), minorTxt, text_(data.tourDate),
      '장비 대여 함', rentalNames.join(', '),
      '동의 (' + agreed + '/' + clauses.length + ')',
      missing.length ? '미동의: ' + missing.join(', ') : '',
      '',
      sigUrl, minor ? text_(eq.guardianName) : '', gSigUrl, text_(eq.signDate),
      data.meta && data.meta.appVersion ? text_(data.meta.appVersion) : ''
    ];
  } else {
    row = [
      id, timestamp, nameKo, text_(data.birthDate), minorTxt, text_(data.tourDate),
      '개인 장비 지참', '',
      '대여 없음 확인', '', '개인 장비 지참 — 대여 없음 확인 완료 (서명 생략)',
      '', '', '', '',
      data.meta && data.meta.appVersion ? text_(data.meta.appVersion) : ''
    ];
  }
  sheet.appendRow(row);
}

function saveBoat_(ss, folder, data, b, id, timestamp, ymd, nameKo, minorTxt, minor) {
  var sheet = ensureSheet_(ss, SHEET_BOAT, BOAT_HEADERS, BOAT_WIDTHS);
  var sigUrl = saveSignature_(folder, ymd, nameKo, '서명', '선박면책', b.signaturePng);
  var gSigUrl = '';
  if (minor && b.guardianSignaturePng) {
    gSigUrl = saveSignature_(folder, ymd, nameKo, '보호자서명', '선박면책', b.guardianSignaturePng);
  }
  var clauses = b.clauses || [];
  var agreed = countTrue_(clauses);
  var missing = missingNumbers_(clauses);
  var row = [
    id, timestamp, nameKo, text_(data.nameEn), text_(data.birthDate), minorTxt, text_(data.tourDate),
    text_(data.boatName), text_(data.captainName), INSTRUCTOR_NAME,
    '동의 (' + agreed + '/' + clauses.length + ')',
    missing.length ? '미동의: ' + missing.join(', ') : '',
    sigUrl, minor ? text_(b.guardianName) : '', gSigUrl, text_(b.signDate),
    data.meta && data.meta.appVersion ? text_(data.meta.appVersion) : ''
  ];
  sheet.appendRow(row);
}

function countTrue_(arr) {
  var n = 0;
  if (!arr) return 0;
  for (var i = 0; i < arr.length; i++) if (arr[i] === true) n++;
  return n;
}

function missingNumbers_(arr) {
  var out = [];
  if (!arr) return out;
  for (var i = 0; i < arr.length; i++) if (arr[i] !== true) out.push(i + 1);
  return out;
}

/* ── 도우미 ───────────────────────────────────────────────────────────────── */
function makeId_(now) {
  var ymd = Utilities.formatDate(now, TIMEZONE, 'yyMMdd');
  var rand = Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
  return 'T' + ymd + '-' + rand;
}

function nowSeoul_() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
}

function text_(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

function num_(v) {
  var n = Number(v);
  return isFinite(n) ? n : '';
}

function errMessage_(err) {
  return err && err.message ? String(err.message) : String(err);
}

function jsonOutput_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
