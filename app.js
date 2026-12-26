/* ═══════════════════════════════════════════════════════════════
   스쿠버홀릭 제주 · SCUBA 투어 책임동의서 3종 (v1.2)
   - 4단계 위저드: ① 기본정보 & 투어 설정 → ② 일반 면책 → ③ 장비 대여 → ④ 선박 면책
   - 한국어 | EN 전환 (?lang=en 자동 시작, i18n.js) — localStorage 미사용
   - v1.2: 다이버 자격증 사진 촬영·첨부 → AI 자동 입력(Apps Script ocrCert) · 사진 보관
           투어 여러 날 일정(시작일 ~ 종료일)
   - 시트 전송: config.js 의 window.APP_CONFIG.APPS_SCRIPT_URL (비어 있으면 데모 모드)
   - 제출된 개인정보·자격증 사진은 localStorage/sessionStorage 등에 저장하지 않습니다.
   - 전송 JSON 키·형식은 한국어/영문 모드 완전 동일 (Google 시트 구조 동일)
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ───────────── Config ───────────── */
  var CONFIG = (window.APP_CONFIG && typeof window.APP_CONFIG === 'object') ? window.APP_CONFIG : {};
  var APPS_SCRIPT_URL = typeof CONFIG.APPS_SCRIPT_URL === 'string' ? CONFIG.APPS_SCRIPT_URL.trim() : '';
  var IS_LIVE = /^https:\/\/script\.google\.com\//.test(APPS_SCRIPT_URL);
  var CONSENTS_KO = (window.TOUR_CONSENTS && typeof window.TOUR_CONSENTS === 'object') ? window.TOUR_CONSENTS : null;
  var CONSENTS_EN = (window.TOUR_CONSENTS_EN && typeof window.TOUR_CONSENTS_EN === 'object') ? window.TOUR_CONSENTS_EN : null;

  /* ───────────── Constants ───────────── */
  var APP_VERSION = '1.2.0';
  var TOTAL_STEPS = 4;
  var REQUEST_TIMEOUT_MS = 30000;
  var OCR_TIMEOUT_MS = 20000;          /* 자격증 사진 OCR 요청 제한 시간 */
  var CERT_MAX_EDGE = 1600;            /* 자격증 사진 긴 변 최대 px */
  var CERT_JPEG_QUALITY = 0.82;        /* 기본 JPEG 품질 */
  var CERT_TARGET_BYTES = 800 * 1024;  /* 목표 용량 (800KB 미만) */
  var FORM_NAME = 'SCUBA 투어 책임동의서 + 동의서 3종 (기밀사항)';

  var GENERAL_CLAUSE_COUNT = 15;
  var EQUIPMENT_CLAUSE_COUNT = 9;
  var BOAT_CLAUSE_COUNT = 4;

  /* ───────────── i18n (한국어 / English) ─────────────
     · 언어는 URL 쿼리(?lang=en)로만 정해집니다. (localStorage/sessionStorage 미사용)
     · 기본은 한국어, ?lang=en 이면 첫 화면부터 영문으로 시작합니다. */
  var I18N = (window.TOUR_I18N && typeof window.TOUR_I18N === 'object') ? window.TOUR_I18N : {};

  function detectLang() {
    var q = '';
    try { q = new URLSearchParams(window.location.search || '').get('lang') || ''; } catch (e) { q = ''; }
    if (!q) {
      var m = /[?&]lang=([^&#]*)/i.exec(window.location.search || '');
      q = m ? decodeURIComponent(m[1]) : '';
    }
    return /^en/i.test(q) ? 'en' : 'ko';
  }

  var LANG = detectLang();

  function dict() { return (I18N[LANG] && typeof I18N[LANG] === 'object') ? I18N[LANG] : {}; }
  function t(key, vars) {
    var s = dict()[key];
    if (s === undefined || s === null) s = (I18N.ko && I18N.ko[key] !== undefined) ? I18N.ko[key] : key;
    s = String(s);
    if (vars) {
      s = s.replace(/\{(\w+)\}/g, function (m, k) {
        return (vars[k] !== undefined && vars[k] !== null) ? String(vars[k]) : m;
      });
    }
    return s;
  }
  function langVal(key) {
    var box = I18N[key];
    if (box && box[LANG] !== undefined) return box[LANG];
    if (box && box.ko !== undefined) return box.ko;
    return undefined;
  }
  function langDef(key) {
    var d = (I18N.defaults && I18N.defaults[LANG]) || {};
    return d[key];
  }

  /* 언어에 따라 바뀌는 값 (setLang 때마다 갱신) */
  var INSTRUCTOR = '';
  var CENTER = '';
  var STEP_LONG = [];
  var RENTAL_ITEMS = [];
  var FILL_EMPTY = {};
  var IDENTITY_LABELS = {};
  var CONSENTS = null;

  function refreshLangConstants() {
    INSTRUCTOR = langDef('instructor') || '이명욱';
    CENTER = langDef('center') || '스쿠버홀릭';
    STEP_LONG = langVal('stepLong') || [];
    RENTAL_ITEMS = langVal('rentalItems') || [];
    IDENTITY_LABELS = langVal('identityLabels') || {};
    FILL_EMPTY = {};
    var fe = langVal('fillEmpty') || {};
    Object.keys(fe).forEach(function (k) { FILL_EMPTY[k] = fe[k]; });
    FILL_EMPTY.instructor = INSTRUCTOR;
    FILL_EMPTY.center = CENTER;
    CONSENTS = (LANG === 'en' && CONSENTS_EN) ? CONSENTS_EN : CONSENTS_KO;
  }

  var FIELD_ORDER = [
    'nameKo', 'nameEn', 'birthDate', 'phone', 'email',
    'emergencyName', 'emergencyRelation', 'emergencyPhone',
    'certOrg', 'certLevel', 'certNumber',
    'diveStartYear', 'diveYears', 'diveCount', 'diveMaxDepth',
    'tourDate', 'tourEndDate', 'boatName', 'captainName', 'privacyConsent'
  ];

  var SIMPLE_INPUTS = [
    'nameKo', 'nameEn', 'birthDate', 'phone', 'email',
    'emergencyName', 'emergencyRelation', 'emergencyPhone',
    'certOrg', 'certLevel', 'certNumber',
    'diveStartYear', 'diveCount', 'diveMaxDepth',
    'tourDate', 'tourEndDate', 'boatName', 'captainName'
  ];

  /* 전자서명 캔버스 내부 해상도 (CSS 비율 10:3) */
  var PAD_W = 1000;
  var PAD_H = 300;

  /* ───────────── Fill tokens ───────────── */
  var FILL_KEYS = ['name', 'agency', 'level', 'certNumber', 'startYear', 'years', 'dives', 'maxDepth', 'instructor', 'center', 'tourDate', 'boat', 'captain'];
  var FILL_SOURCES = {
    name: 'nameKo', agency: 'certOrg', level: 'certLevel', certNumber: 'certNumber',
    startYear: 'diveStartYear', years: 'diveYears', dives: 'diveCount', maxDepth: 'diveMaxDepth',
    instructor: null, center: null,
    tourDate: 'tourDate', boat: 'boatName', captain: 'captainName'
  };
  var TOKEN_RE = /\{(name|agency|level|certNumber|startYear|years|dives|maxDepth|instructor|center|tourDate|boat|captain)\}/g;

  /* ───────────── Helpers ───────────── */
  function $(id) { return document.getElementById(id); }

  function h(tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === undefined || v === null || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') { Object.keys(v).forEach(function (d) { node.dataset[d] = v[d]; }); }
        else if (k.indexOf('on') === 0 && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else if (v === true) node.setAttribute(k, '');
        else node.setAttribute(k, v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === undefined || c === null || c === false) continue;
      if (Array.isArray(c)) {
        c.forEach(function (x) { if (x !== undefined && x !== null && x !== false) node.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
      } else {
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    }
    return node;
  }

  function digits(v) { return String(v || '').replace(/\D/g, ''); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function seoulParts(date) {
    try {
      var parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      }).formatToParts(date);
      var out = {};
      parts.forEach(function (p) { if (p.type !== 'literal') out[p.type] = p.value; });
      if (out.hour === '24') out.hour = '00';
      return out;
    } catch (e) {
      return {
        year: String(date.getFullYear()), month: pad2(date.getMonth() + 1), day: pad2(date.getDate()),
        hour: pad2(date.getHours()), minute: pad2(date.getMinutes()), second: pad2(date.getSeconds())
      };
    }
  }

  function todaySeoul() {
    var p = seoulParts(new Date());
    return p.year + '-' + p.month + '-' + p.day;
  }

  function formatDateTimeSeoul(date) {
    var p = seoulParts(date);
    return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute + ':' + p.second;
  }

  function randomCode(len) {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = '';
    try {
      var arr = new Uint32Array(len);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(arr);
        for (var i = 0; i < len; i++) out += chars[arr[i] % chars.length];
        return out;
      }
    } catch (e) { /* fall through */ }
    for (var j = 0; j < len; j++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  /* 만 나이 (오늘, 서울 기준) */
  function calcAge(birthDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(birthDate || ''))) return -1;
    var b = birthDate.split('-').map(Number);
    var t = todaySeoul().split('-').map(Number);
    var age = t[0] - b[0];
    if (t[1] < b[1] || (t[1] === b[1] && t[2] < b[2])) age--;
    return age;
  }

  function isMinorBirth(birthDate) {
    var age = calcAge(birthDate);
    return age >= 0 && age < 18;
  }

  function validDateStr(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false;
    var d = new Date(v + 'T00:00:00');
    return !isNaN(d.getTime()) && v >= '1900-01-01';
  }

  function validSignDate(v) {
    if (!validDateStr(v)) return false;
    if (v > todaySeoul()) return false;
    return true;
  }

  function validTourDate(v) {
    if (!validDateStr(v)) return false;
    if (v < '2000-01-01') return false;
    var d = new Date(v + 'T00:00:00');
    var limit = new Date();
    limit.setFullYear(limit.getFullYear() + 3);
    return d.getTime() <= limit.getTime();
  }

  /* ───────────── Masking ───────────── */
  function maskName(v) {
    v = String(v || '').trim();
    if (!v) return '-';
    if (v.length === 1) return '*';
    if (v.length === 2) return v[0] + '*';
    return v[0] + '*'.repeat(Math.min(v.length - 2, 3)) + v[v.length - 1];
  }

  function maskEnglishName(v) {
    v = String(v || '').trim();
    if (!v) return '-';
    return v.split(' ').map(function (word) {
      if (word.length <= 1) return word;
      if (word.length === 2) return word[0] + '.';
      return word[0] + '*'.repeat(Math.min(word.length - 2, 3)) + word[word.length - 1];
    }).join(' ');
  }

  function maskEmail(v) {
    v = String(v || '').trim();
    var at = v.indexOf('@');
    if (at < 0) return maskName(v);
    var local = v.slice(0, at);
    var domain = v.slice(at + 1);
    var keep = local.slice(0, Math.min(2, Math.max(1, local.length - 1)));
    return keep + '***@' + domain;
  }

  function maskBirth(v) {
    v = String(v || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return v || '-';
    return v.slice(0, 4) + '-**-**';
  }

  function maskPhone(v) {
    var d = digits(v);
    if (!d) return '-';
    if (d.length < 8) return d.slice(0, 2) + '****';
    return d.slice(0, 3) + '-****-' + d.slice(-4);
  }

  function maskCertNumber(v) {
    v = String(v || '').trim();
    if (!v) return '-';
    if (v.length <= 4) return v.slice(0, 1) + '***';
    return v.slice(0, 2) + '*'.repeat(Math.min(v.length - 4, 4)) + v.slice(-2);
  }

  /* ───────────── Phone formatting ───────────── */
  function formatPhone(raw) {
    var d = digits(raw).slice(0, 11);
    if (!d) return '';
    if (d.indexOf('02') === 0) {
      if (d.length <= 2) return d;
      if (d.length <= 5) return d.slice(0, 2) + '-' + d.slice(2);
      if (d.length <= 9) return d.slice(0, 2) + '-' + d.slice(2, d.length - 4) + '-' + d.slice(-4);
      return d.slice(0, 2) + '-' + d.slice(2, 6) + '-' + d.slice(6, 10);
    }
    if (/^1[5-8]/.test(d)) {
      if (d.length <= 4) return d;
      return d.slice(0, 4) + '-' + d.slice(4, 8);
    }
    if (d.length <= 3) return d;
    if (d.length <= 7) return d.slice(0, 3) + '-' + d.slice(3);
    if (d.length <= 10 && d.indexOf('010') !== 0) {
      return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    }
    if (d.length <= 10) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7, 11);
  }

  function validPhoneDigits(d) {
    if (d.length < 9 || d.length > 11) return false;
    if (/^1[5-8]/.test(d)) return d.length === 8;
    return true;
  }

  /* 영문 모드: 해외 번호도 받을 수 있게 '+'·공백·하이픈·괄호를 허용하고 자동 하이픈은 넣지 않습니다. */
  function formatPhoneEn(raw) {
    var s = String(raw || '').trim();
    var plus = s.charAt(0) === '+';
    var rest = (plus ? s.slice(1) : s).replace(/[^\d\s\-().]/g, '').replace(/\s+/g, ' ');
    return ((plus ? '+' : '') + rest).slice(0, 20).trim();
  }

  function validPhoneDigitsEn(d) {
    return d.length >= 7 && d.length <= 15;
  }

  function payloadPhone(raw) {
    return LANG === 'en' ? formatPhoneEn(raw) : formatPhone(raw);
  }

  /* ───────────── Elements ───────────── */
  var els = {
    app: $('app'),
    form: $('tourForm'),
    demoBanner: $('demoBanner'),
    errorSummary: $('errorSummary'),
    errorSummaryTitle: $('errorSummaryTitle'),
    errorSummaryList: $('errorSummaryList'),
    submitBtn: $('submitBtn'),
    submitLabel: $('submitLabel'),
    submitError: $('submitError'),
    submitErrorText: $('submitErrorText'),
    prevBtn: $('prevBtn'),
    nextBtn: $('nextBtn'),
    stepStatus: $('stepStatus'),
    privacyConsent: $('privacyConsent'),
    birthDate: $('birthDate'),
    minorHint: $('minorHint'),
    nameKo: $('nameKo'),
    email: $('email'),
    resultView: $('resultView'),
    resultIcon: $('resultIcon'),
    resultMode: $('resultMode'),
    resultTitle: $('resultTitle'),
    resultSub: $('resultSub'),
    resultId: $('resultId'),
    resultTime: $('resultTime'),
    resultNotice: $('resultNotice'),
    resultPartial: $('resultPartial'),
    resultPartialText: $('resultPartialText'),
    checklistBadge: $('checklistBadge'),
    docChecklist: $('docChecklist'),
    summaryList: $('summaryList'),
    newRecordBtn: $('newRecordBtn'),
    printBtn: $('printBtn'),
    downloadJsonBtn: $('downloadJsonBtn'),
    printSheet: $('printSheet'),
    psId: $('psId'),
    psTime: $('psTime'),
    psMode: $('psMode'),
    psTable: $('psTable'),
    psConsent: $('psConsent'),
    psDocs: $('psDocs'),
    certBox: $('certPhotoBox'),
    certCameraInput: $('certCameraInput'),
    certAlbumInput: $('certAlbumInput'),
    certPickBtns: $('certPickBtns'),
    certCameraBtn: $('certCameraBtn'),
    certAlbumBtn: $('certAlbumBtn'),
    certPreview: $('certPreview'),
    certThumb: $('certThumb'),
    certFileName: $('certFileName'),
    certReselectBtn: $('certReselectBtn'),
    certRemoveBtn: $('certRemoveBtn'),
    certStatus: $('certStatus')
  };

  /* 자격증 사진 상태 (메모리 전용 · 저장소 사용 안 함) */
  var certState = {
    dataUrl: '',      /* 압축된 JPEG data URL — 제출 시 certPhotoJpg 로 전송 */
    bytes: 0,
    fileName: '',
    status: 'none',   /* none | loading | done | fail | demo | error */
    reqId: 0          /* 사진을 바꾸거나 제거하면 늦게 온 응답을 무시 */
  };

  /* ───────────── State (메모리 전용 · 저장소 사용 안 함) ───────────── */
  var state = {
    result: null,
    submitting: false,
    step: 1,
    maxStepReached: 1,
    completed: { 1: false, 2: false, 3: false, 4: false },
    minor: false,
    guardianName: '',
    pads: {},
    built: { 2: false, 3: false, 4: false }
  };

  /* ═══════════════════════════════════════════════════════════════
     STEP 1 · 기본정보 & 투어 설정 검증
     ═══════════════════════════════════════════════════════════════ */
  function tourYear() {
    var v = getValue('tourDate');
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return Number(v.slice(0, 4));
    return Number(todaySeoul().slice(0, 4));
  }

  var validators = {
    nameKo: function (v) {
      v = v.trim();
      if (!v) return t('err.nameKo.empty');
      if (v.length < 2) return t('err.nameKo.short');
      if (!/^[가-힣A-Za-z\s·.-]+$/.test(v)) return t('err.nameKo.chars');
      return '';
    },
    nameEn: function (v) {
      v = v.trim();
      if (!v) return t('err.nameEn.empty');
      if (!/^[A-Za-z][A-Za-z .'-]*$/.test(v)) return t('err.nameEn.chars');
      return '';
    },
    birthDate: function (v) {
      if (!v) return t('err.birthDate.empty');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return t('err.birthDate.fmt');
      var d = new Date(v + 'T00:00:00');
      if (isNaN(d.getTime())) return t('err.birthDate.invalid');
      if (v > todaySeoul()) return t('err.birthDate.future');
      if (v < '1900-01-01') return t('err.birthDate.invalid');
      return '';
    },
    phone: function (v) {
      var d = digits(v);
      if (!d) return t('err.phone.empty');
      if (LANG === 'en') return validPhoneDigitsEn(d) ? '' : t('err.phone.invalid');
      if (!validPhoneDigits(d)) return t('err.phone.invalid');
      return '';
    },
    email: function (v) {
      v = v.trim();
      if (!v) return t('err.email.empty');
      if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(v)) return t('err.email.fmt');
      return '';
    },
    emergencyName: function (v) {
      if (!v.trim()) return t('err.emergencyName.empty');
      return '';
    },
    emergencyRelation: function (v) {
      if (!v.trim()) return t('err.emergencyRelation.empty');
      return '';
    },
    emergencyPhone: function (v) {
      var d = digits(v);
      if (!d) return t('err.emergencyPhone.empty');
      if (LANG === 'en') return validPhoneDigitsEn(d) ? '' : t('err.emergencyPhone.invalid');
      if (!validPhoneDigits(d)) return t('err.emergencyPhone.invalid');
      return '';
    },
    certOrg: function (v) {
      v = v.trim();
      if (!v) return t('err.certOrg.empty');
      if (v.length < 2) return t('err.certOrg.short');
      return '';
    },
    certLevel: function (v) {
      v = v.trim();
      if (!v) return t('err.certLevel.empty');
      return '';
    },
    certNumber: function (v) {
      v = v.trim();
      if (!v) return t('err.certNumber.empty');
      if (!/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(v) || v.length < 2) return t('err.certNumber.invalid');
      return '';
    },
    diveStartYear: function (v) {
      v = String(v).trim();
      if (!v) return t('err.diveStartYear.empty');
      if (!/^\d{4}$/.test(v)) return t('err.diveStartYear.fmt');
      var y = Number(v);
      if (y < 1950) return t('err.diveStartYear.range');
      var ty = tourYear();
      if (y > ty) return t('err.diveStartYear.afterTour', { ty: ty });
      return '';
    },
    diveYears: function (v) {
      v = String(v).trim();
      if (!v) return t('err.diveYears.empty');
      var n = Number(v);
      if (!isFinite(n) || n < 1 || n > 80) return t('err.diveYears.range');
      return '';
    },
    diveCount: function (v) {
      var s = String(v).trim();
      if (s === '') return t('err.diveCount.empty');
      var n = Number(s);
      if (!isFinite(n) || n < 0 || n > 20000 || Math.floor(n) !== n) return t('err.diveCount.range');
      return '';
    },
    diveMaxDepth: function (v) {
      var s = String(v).trim();
      if (s === '') return t('err.diveMaxDepth.empty');
      var n = Number(s);
      if (!isFinite(n) || n < 0 || n > 150) return t('err.diveMaxDepth.range');
      return '';
    },
    tourDate: function (v) {
      if (!v) return t('err.tourDate.empty');
      if (!validDateStr(v)) return t('err.tourDate.fmt');
      if (!validTourDate(v)) return t('err.tourDate.range');
      return '';
    },
    tourEndDate: function (v) {
      v = String(v || '').trim();
      if (!v) return '';  /* 선택 항목 — 비어 있으면 당일 투어 */
      if (!validDateStr(v)) return t('err.tourEndDate.fmt');
      if (!validTourDate(v)) return t('err.tourEndDate.range');
      var start = getValue('tourDate');
      if (validDateStr(start) && v < start) return t('err.tourEndDate.beforeStart');
      return '';
    },
    boatName: function (v) {
      if (!v.trim()) return t('err.boatName.empty');
      return '';
    },
    captainName: function (v) {
      if (!v.trim()) return t('err.captainName.empty');
      return '';
    },
    privacyConsent: function () {
      return els.privacyConsent.checked ? '' : t('err.privacyConsent');
    }
  };

  function getValue(key) {
    var input = $(key);
    if (input && typeof input.value === 'string') return input.value;
    return '';
  }

  function validateOne(key) {
    return validators[key](getValue(key));
  }

  var activeErrors = {};

  function setFieldAria(key, invalid) {
    if (key === 'privacyConsent') {
      var row = els.privacyConsent ? els.privacyConsent.closest('.check-row') : null;
      if (row) row.classList.toggle('is-invalid', invalid);
      return;
    }
    var input = $(key);
    if (!input) return;
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function renderErrorSummary() {
    var keys = FIELD_ORDER.filter(function (k) { return !!activeErrors[k]; });
    if (!keys.length) {
      els.errorSummary.hidden = true;
      els.errorSummaryList.textContent = '';
      return;
    }
    els.errorSummaryTitle.textContent = t('err.summaryCount', { n: keys.length });
    els.errorSummaryList.textContent = '';
    keys.forEach(function (k) {
      var li = document.createElement('li');
      li.textContent = activeErrors[k];
      els.errorSummaryList.appendChild(li);
    });
    els.errorSummary.hidden = false;
  }

  function showFieldError(key, message) {
    var errEl = $('err-' + key);
    if (errEl) {
      errEl.textContent = message;
      errEl.hidden = false;
    }
    setFieldAria(key, true);
    activeErrors[key] = message;
    renderErrorSummary();
  }

  function clearFieldError(key) {
    var errEl = $('err-' + key);
    if (errEl) {
      errEl.textContent = '';
      errEl.hidden = true;
    }
    setFieldAria(key, false);
    if (activeErrors[key]) {
      delete activeErrors[key];
      renderErrorSummary();
    }
  }

  function clearAllErrors() {
    activeErrors = {};
    FIELD_ORDER.forEach(function (k) {
      var errEl = $('err-' + k);
      if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
      setFieldAria(k, false);
    });
    els.errorSummary.hidden = true;
    els.errorSummaryList.textContent = '';
  }

  function showErrorSummary(errors) {
    activeErrors = {};
    FIELD_ORDER.forEach(function (k) {
      if (errors[k]) activeErrors[k] = errors[k];
    });
    renderErrorSummary();
  }

  function validateAll() {
    var errors = {};
    FIELD_ORDER.forEach(function (key) {
      var msg = '';
      try { msg = validateOne(key); } catch (e) { msg = ''; }
      if (msg) errors[key] = msg;
    });
    return errors;
  }

  /* 경력(년) 자동 계산: 투어 연도 − 시작 연도 (최소 1) */
  function syncDiveYears() {
    var input = $('diveYears');
    if (!input) return;
    var start = String($('diveStartYear').value || '').trim();
    if (!/^\d{4}$/.test(start)) { input.value = ''; return; }
    var y = Number(start);
    var ty = tourYear();
    if (y > ty) { input.value = ''; return; }
    input.value = String(Math.max(1, ty - y));
  }

  /* 투어 일정 표시: 당일이면 "YYYY-MM-DD", 여러 날이면 "YYYY-MM-DD ~ YYYY-MM-DD (N일)" (EN: – / N days) */
  function tourDaysBetween(start, end) {
    var a = Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1, Number(start.slice(8, 10)));
    var b = Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1, Number(end.slice(8, 10)));
    return Math.round((b - a) / 86400000) + 1;
  }

  function formatTourDateRange(start, end) {
    start = String(start || '').trim();
    end = String(end || '').trim();
    if (!start) return '';
    if (!end || end === start || !validDateStr(start) || !validDateStr(end) || end < start) return start;
    var days = tourDaysBetween(start, end);
    if (!(days > 1)) return start;
    return t('tour.range', { start: start, end: end, days: days });
  }

  /* ───────────── Fill tokens → inputs ───────────── */
  function fillValue(key) {
    if (key === 'instructor') return INSTRUCTOR;
    if (key === 'center') return CENTER;
    if (key === 'tourDate') return formatTourDateRange(getValue('tourDate'), getValue('tourEndDate'));
    if (key === 'name' && LANG === 'en') {
      return String(getValue('nameEn') || getValue('nameKo') || '').trim();
    }
    var src = FILL_SOURCES[key];
    if (!src) return '';
    return String(getValue(src) || '').trim();
  }

  function syncIdentityFills() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-fill]'), function (el) {
      var key = el.getAttribute('data-fill');
      var val = fillValue(key);
      if (!val) {
        el.textContent = FILL_EMPTY[key] || t('fill.notEntered');
        el.classList.add('is-empty');
      } else {
        el.textContent = val;
        el.classList.remove('is-empty');
      }
    });
    if (els.minorHint) {
      if (state.minor) {
        els.minorHint.textContent = t('minor.hint');
        els.minorHint.hidden = false;
      } else {
        els.minorHint.hidden = true;
      }
    }
  }

  function tokenizeInto(parent, text) {
    var parts = String(text || '').split(TOKEN_RE);
    parts.forEach(function (part) {
      if (!part) return;
      if (FILL_KEYS.indexOf(part) >= 0) {
        var val = fillValue(part);
        parent.appendChild(h('span', {
          class: 'fill-token' + (val ? '' : ' is-empty'),
          dataset: { fill: part },
          text: val || FILL_EMPTY[part] || t('fill.notEntered')
        }));
      } else {
        parent.appendChild(document.createTextNode(part));
      }
    });
  }

  function resolveTokens(text, vals) {
    return String(text || '').replace(TOKEN_RE, function (m, k) {
      return (vals[k] !== undefined && vals[k] !== null && vals[k] !== '') ? String(vals[k]) : m;
    });
  }

  function newTokenValues(p) {
    var nameVal = (LANG === 'en') ? (p.nameEn || p.nameKo) : p.nameKo;
    return {
      name: nameVal, agency: p.certOrg, level: p.certLevel, certNumber: p.certNumber,
      startYear: String(p.diveStartYear), years: String(p.diveYears), dives: String(p.diveCount), maxDepth: String(p.diveMaxDepth),
      instructor: INSTRUCTOR, center: CENTER,
      tourDate: formatTourDateRange(p.tourDate, p.tourEndDate), boat: p.boatName, captain: p.captainName
    };
  }

  /* ═══════════════════════════════════════════════════════════════
     전자서명 패드 (Signature Pad)
     ═══════════════════════════════════════════════════════════════ */
  function createPad(canvas) {
    var ctx = canvas.getContext('2d');
    canvas.width = PAD_W;
    canvas.height = PAD_H;

    var pad = {
      canvas: canvas,
      ctx: ctx,
      hasInk: false,
      drawing: false,
      last: null,
      dataUrl: '',
      onChange: null
    };

    function baseStyle() {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#10263a';
      ctx.fillStyle = '#10263a';
      ctx.lineWidth = 6;
    }

    function pos(e) {
      var r = canvas.getBoundingClientRect();
      var w = r.width || 1;
      var hh = r.height || 1;
      return {
        x: (e.clientX - r.left) * PAD_W / w,
        y: (e.clientY - r.top) * PAD_H / hh
      };
    }

    function notify() {
      if (typeof pad.onChange === 'function') pad.onChange(pad);
    }

    function markInk() {
      if (!pad.hasInk) {
        pad.hasInk = true;
        canvas.classList.add('has-ink');
      }
    }

    function commit() {
      pad.dataUrl = pad.hasInk ? canvas.toDataURL('image/png') : '';
      notify();
    }

    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      pad.drawing = true;
      try { canvas.setPointerCapture(e.pointerId); } catch (ignore) {}
      baseStyle();
      var p = pos(e);
      pad.last = p;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2);
      ctx.fill();
      markInk();
      commit();
    });

    canvas.addEventListener('pointermove', function (e) {
      if (!pad.drawing) return;
      e.preventDefault();
      var p = pos(e);
      if (pad.last) {
        ctx.beginPath();
        ctx.moveTo(pad.last.x, pad.last.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      pad.last = p;
    });

    function endStroke(e) {
      if (!pad.drawing) return;
      pad.drawing = false;
      try { if (e && e.pointerId !== undefined) canvas.releasePointerCapture(e.pointerId); } catch (ignore) {}
      pad.last = null;
      commit();
    }

    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);

    pad.clear = function () {
      ctx.clearRect(0, 0, PAD_W, PAD_H);
      pad.hasInk = false;
      pad.dataUrl = '';
      pad.drawing = false;
      pad.last = null;
      canvas.classList.remove('has-ink');
      notify();
    };

    pad.load = function (url, cb) {
      var img = new Image();
      img.onload = function () {
        ctx.clearRect(0, 0, PAD_W, PAD_H);
        var s = Math.min(PAD_W / img.width, PAD_H / img.height, 1);
        var w = img.width * s;
        var hh = img.height * s;
        ctx.drawImage(img, (PAD_W - w) / 2, (PAD_H - hh) / 2, w, hh);
        pad.hasInk = true;
        pad.dataUrl = canvas.toDataURL('image/png');
        canvas.classList.add('has-ink');
        notify();
        if (cb) cb(null);
      };
      img.onerror = function () { if (cb) cb(new Error('signature load failed')); };
      img.src = url;
    };

    pad.toDataURL = function () {
      if (!pad.hasInk) return '';
      return pad.dataUrl || canvas.toDataURL('image/png');
    };

    return pad;
  }

  function makeSignCard(opts) {
    /* opts: { padKey, title, reuseFrom, reuseLabel, required } */
    var canvas = h('canvas', { class: 'sign-canvas', 'aria-label': t('sign.canvasAria', { title: opts.title }) });
    var placeholder = h('span', { class: 'sign-placeholder', text: t('sign.placeholder') });
    var stateEl = h('span', { class: 'pad-state', text: t('sign.stateEmpty') });
    var errEl = h('p', { class: 'field-error js-err', role: 'alert', hidden: true });

    var actions = [];
    if (opts.reuseFrom) {
      actions.push(h('button', {
        type: 'button',
        class: 'btn-mini btn-reuse',
        dataset: { reuseFrom: opts.reuseFrom },
        text: opts.reuseLabel || t('sign.reuseDefault')
      }));
    }
    actions.push(h('button', { type: 'button', class: 'btn-mini', dataset: { signClear: opts.padKey }, text: t('sign.clear') }));

    var card = h('div', { class: 'sign-card', dataset: { pad: opts.padKey } },
      h('div', { class: 'sign-head' },
        h('span', { class: 'sign-title' }, opts.title, opts.required === false ? null : h('em', { text: ' *' })),
        h('div', { class: 'sign-actions' }, actions)
      ),
      h('div', { class: 'sign-pad-wrap' }, canvas, placeholder),
      h('div', { class: 'sign-foot' }, stateEl),
      errEl
    );

    var pad = createPad(canvas);
    pad.onChange = function () {
      placeholder.hidden = pad.hasInk;
      stateEl.textContent = pad.hasInk ? t('sign.stateSigned') : t('sign.stateEmpty');
      stateEl.classList.toggle('is-signed', pad.hasInk);
      if (pad.hasInk) {
        errEl.hidden = true;
        errEl.textContent = '';
        card.classList.remove('has-error');
      }
      refreshReuseButtons();
    };
    state.pads[opts.padKey] = pad;

    card.querySelector('[data-sign-clear]').addEventListener('click', function () {
      pad.clear();
    });

    return card;
  }

  function refreshReuseButtons() {
    var btns = document.querySelectorAll('button[data-reuse-from]');
    Array.prototype.forEach.call(btns, function (btn) {
      var src = state.pads[btn.getAttribute('data-reuse-from')];
      var ok = !!(src && src.hasInk);
      btn.disabled = !ok;
      btn.title = ok ? t('sign.reuseTitleOk') : t('sign.reuseTitleNo');
    });
  }

  function setPadError(padKey, msg) {
    var card = document.querySelector('.sign-card[data-pad="' + padKey + '"]');
    if (!card) return;
    var errEl = card.querySelector('.js-err');
    if (msg) {
      if (errEl) { errEl.textContent = msg; errEl.hidden = false; }
      card.classList.add('has-error');
    } else {
      if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
      card.classList.remove('has-error');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     공용 조각 (동의 행·조항·날짜·보호자·신원 표시)
     ═══════════════════════════════════════════════════════════════ */
  function makeAgreeRow(id, text, opts) {
    opts = opts || {};
    var input = h('input', { type: 'checkbox', id: id });
    var textEl = h('span', { class: 'check-text' });
    if (text) tokenizeInto(textEl, text);
    else textEl.textContent = opts.label || '';
    var row = h('label', { class: 'check-row doc-agree', for: id }, input, h('span', { class: 'check-box', 'aria-hidden': 'true' }), textEl);
    row.addEventListener('change', function () {
      if (input.checked) row.classList.remove('is-invalid');
      var item = row.closest('.consent-item');
      if (item && input.checked) item.classList.remove('is-invalid');
    });
    return row;
  }

  function makeMasterRow(id, label) {
    return h('label', { class: 'check-row check-master', for: id },
      h('input', { type: 'checkbox', id: id }),
      h('span', { class: 'check-box', 'aria-hidden': 'true' }),
      h('span', { class: 'check-text', text: label })
    );
  }

  function wireMaster(masterId, prefix, count, listId) {
    var master = $(masterId);
    var list = $(listId);
    if (!master || !list) return;
    master.addEventListener('change', function () {
      for (var i = 0; i < count; i++) {
        var cb = $(prefix + i);
        if (!cb) continue;
        cb.checked = master.checked;
        if (cb.checked) {
          var row = cb.closest('.check-row');
          if (row) row.classList.remove('is-invalid');
          var item = cb.closest('.consent-item');
          if (item) item.classList.remove('is-invalid');
        }
      }
    });
    list.addEventListener('change', function (e) {
      if (!e.target || e.target.type !== 'checkbox') return;
      var all = true;
      for (var i = 0; i < count; i++) {
        if (!$(prefix + i).checked) { all = false; break; }
      }
      master.checked = all;
    });
  }

  function makeClauseItem(id, index, text, agreeLabel) {
    var body = h('div', { class: 'consent-item-text' });
    body.appendChild(h('span', { class: 'clause-num', text: String(index + 1) }));
    tokenizeInto(body, text);
    var row = makeAgreeRow(id, '', { label: agreeLabel || t('agree.label') });
    return h('div', { class: 'consent-item', dataset: { clause: id } }, body, row);
  }

  function makeIdentityStrip(keys) {
    var strip = h('div', { class: 'doc-identity' });
    keys.forEach(function (k) {
      strip.appendChild(h('span', {}, (IDENTITY_LABELS[k] || k) + ' ', h('b', { dataset: { fill: k } })));
    });
    return strip;
  }

  function makeGuardianBlock(docKey) {
    var input = h('input', {
      type: 'text',
      class: 'input guardian-name-input',
      id: 'guardian-' + docKey,
      maxlength: '30',
      placeholder: t('guardian.namePlaceholder'),
      autocomplete: 'off',
      dataset: { guardianName: docKey }
    });
    var wrap = h('div', { class: 'guardian-block', dataset: { guardian: docKey }, hidden: true },
      h('div', { class: 'notice notice-guardian' },
        h('strong', { text: t('guardian.blockTitle') }),
        h('span', { text: t('guardian.blockNote') })
      ),
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'guardian-' + docKey }, t('guardian.nameLabel'), h('span', { class: 'req', text: '*' })),
        input
      ),
      makeSignCard({
        padKey: docKey + ':guardian',
        title: t('guardian.signTitle'),
        reuseFrom: docKey === 'general' ? null : 'general:guardian',
        reuseLabel: t('guardian.reuseLabel')
      })
    );
    input.addEventListener('input', function () {
      state.guardianName = input.value;
      syncGuardianNames(input);
    });
    return wrap;
  }

  function syncGuardianNames(source) {
    Array.prototype.forEach.call(document.querySelectorAll('.guardian-name-input'), function (el) {
      if (el !== source && el.value !== state.guardianName) el.value = state.guardianName;
    });
  }

  function buildDateField(docKey, label) {
    var input = h('input', {
      type: 'date',
      class: 'input input-date sign-date',
      id: docKey + 'Date',
      max: todaySeoul(),
      min: '1900-01-01'
    });
    input.value = todaySeoul();
    return h('div', { class: 'field date-field' },
      h('label', { class: 'field-label', for: docKey + 'Date' }, label || t('date.label'), h('span', { class: 'req', text: '*' })),
      input,
      h('p', { class: 'field-hint', text: t('date.hint') }),
      h('p', { class: 'field-error js-err', role: 'alert', hidden: true })
    );
  }

  /* ═══════════════════════════════════════════════════════════════
     STEP 2 · SCUBA 일반 면책 및 위험 고지(가이드)
     ═══════════════════════════════════════════════════════════════ */
  function buildGeneralStep() {
    if (state.built[2] || !CONSENTS) return;
    state.built[2] = true;
    var d = CONSENTS.general;
    var root = $('generalBody');
    root.textContent = '';

    var card = h('div', { class: 'card doc-card' });
    card.appendChild(h('h3', { class: 'doc-title', text: d.docTitle }));
    card.appendChild(h('p', { class: 'doc-lead', text: t('doc.lead') }));
    card.appendChild(h('div', { class: 'doc-text', text: d.notice }));
    card.appendChild(makeIdentityStrip(['name', 'tourDate', 'boat', 'captain', 'instructor', 'center']));

    card.appendChild(makeMasterRow('generalAll', t('agree.master', { n: GENERAL_CLAUSE_COUNT })));

    var list = h('div', { class: 'consent-list-flat', id: 'generalClauses' });
    for (var i = 0; i < GENERAL_CLAUSE_COUNT; i++) {
      list.appendChild(makeClauseItem('gClause' + i, i, d.clauses[i], i === 0 ? t('agree.readLabel') : t('agree.label')));
    }
    card.appendChild(list);

    card.appendChild(makeSignCard({ padKey: 'general:participant', title: t('s2.signTitle') }));
    card.appendChild(buildDateField('g', t('date.label')));
    card.appendChild(makeGuardianBlock('general'));

    root.appendChild(card);
    wireMaster('generalAll', 'gClause', GENERAL_CLAUSE_COUNT, 'generalClauses');
  }

  /* ═══════════════════════════════════════════════════════════════
     STEP 3 · SCUBA 장비 대여 동의서 (대여 함 / 개인 장비 지참)
     ═══════════════════════════════════════════════════════════════ */
  function buildEquipmentStep() {
    if (state.built[3] || !CONSENTS) return;
    state.built[3] = true;
    var d = CONSENTS.equipment;
    var root = $('equipmentBody');
    root.textContent = '';

    /* ── 대여 함: 전체 동의서 ── */
    var rental = h('div', { class: 'equip-panel', id: 'equipmentRental' });
    var card = h('div', { class: 'card doc-card' });
    card.appendChild(h('h3', { class: 'doc-title', text: d.docTitle }));
    card.appendChild(h('p', { class: 'doc-lead', text: t('doc.lead') }));
    card.appendChild(makeIdentityStrip(['name', 'tourDate', 'boat', 'instructor', 'center']));

    card.appendChild(h('div', { class: 'doc-subhead', text: t('rental.heading') }));
    card.appendChild(h('p', { class: 'field-hint', text: t('rental.hint') }));
    var grid = h('div', { class: 'rental-grid', id: 'rentalItems', role: 'group', 'aria-label': t('rental.aria') });
    RENTAL_ITEMS.forEach(function (name, idx) {
      var id = 'rent' + idx;
      var cb = h('input', { type: 'checkbox', id: id, name: 'rentalItem', value: name });
      var row = h('label', { class: 'check-row', for: id },
        cb,
        h('span', { class: 'check-box', 'aria-hidden': 'true' }),
        h('span', { class: 'check-text', text: name })
      );
      row.addEventListener('change', function () {
        if (cb.checked) grid.classList.remove('is-invalid');
        if (id === 'rent' + (RENTAL_ITEMS.length - 1)) toggleRentalOther();
      });
      grid.appendChild(row);
    });
    card.appendChild(grid);

    var otherWrap = h('div', { class: 'field rental-other-wrap', id: 'rentalOtherWrap', hidden: true },
      h('label', { class: 'field-label', for: 'rentalOther' }, t('rental.otherLabel')),
      h('input', { class: 'input rental-other-input', type: 'text', id: 'rentalOther', maxlength: '60', placeholder: t('rental.otherPlaceholder'), autocomplete: 'off', 'aria-describedby': 'err-rentalOther' }),
      h('p', { class: 'field-error', id: 'err-rentalOther', role: 'alert', hidden: true })
    );
    card.appendChild(otherWrap);

    card.appendChild(h('div', { class: 'doc-subhead', text: t('equip.clausesHeading') }));
    card.appendChild(makeMasterRow('equipmentAll', t('agree.master', { n: EQUIPMENT_CLAUSE_COUNT })));

    var list = h('div', { class: 'consent-list-flat', id: 'equipmentClauses' });
    for (var i = 0; i < EQUIPMENT_CLAUSE_COUNT; i++) {
      list.appendChild(makeClauseItem('eClause' + i, i, d.clauses[i], t('agree.label')));
    }
    card.appendChild(list);

    card.appendChild(makeSignCard({
      padKey: 'equipment:participant',
      title: t('s3.signTitle'),
      reuseFrom: 'general:participant',
      reuseLabel: t('sign.reuseDefault')
    }));
    card.appendChild(buildDateField('e', t('date.label')));
    card.appendChild(makeGuardianBlock('equipment'));
    rental.appendChild(card);

    /* ── 개인 장비 지참: 대여 없음 확인 ── */
    var personal = h('div', { class: 'equip-panel', id: 'equipmentPersonal', hidden: true });
    var pcard = h('div', { class: 'card doc-card personal-card' });
    pcard.appendChild(h('h3', { class: 'doc-title', text: t('personal.title') }));
    pcard.appendChild(h('p', { class: 'doc-lead', text: t('personal.lead') }));
    pcard.appendChild(h('div', { class: 'doc-text', text: t('personal.text') }));
    pcard.appendChild(makeIdentityStrip(['name', 'tourDate', 'boat']));
    pcard.appendChild(makeAgreeRow('eNoRental', '', { label: t('personal.agree') }));
    pcard.appendChild(h('p', { class: 'personal-note', text: t('personal.note') }));
    personal.appendChild(pcard);

    root.appendChild(rental);
    root.appendChild(personal);

    wireMaster('equipmentAll', 'eClause', EQUIPMENT_CLAUSE_COUNT, 'equipmentClauses');
    updateEquipmentMode();
  }

  function toggleRentalOther() {
    var wrap = $('rentalOtherWrap');
    var cb = $('rent' + (RENTAL_ITEMS.length - 1));
    if (!wrap || !cb) return;
    wrap.hidden = !cb.checked;
    if (!cb.checked) {
      var err = $('err-rentalOther');
      if (err) { err.textContent = ''; err.hidden = true; }
    }
  }

  function updateEquipmentMode() {
    var rentalMode = radioValue('equipment') !== 'personal';
    var rp = $('equipmentRental');
    var pp = $('equipmentPersonal');
    if (rp) rp.hidden = !rentalMode;
    if (pp) pp.hidden = rentalMode;
    var lead = $('step3Lead');
    if (lead) {
      lead.textContent = rentalMode ? t('s3.leadRental') : t('s3.leadPersonal');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     STEP 4 · SCUBA 선박 여행 책임 면제
     ═══════════════════════════════════════════════════════════════ */
  function buildBoatStep() {
    if (state.built[4] || !CONSENTS) return;
    state.built[4] = true;
    var d = CONSENTS.boat;
    var root = $('boatBody');
    root.textContent = '';

    var card = h('div', { class: 'card doc-card' });
    card.appendChild(h('h3', { class: 'doc-title', text: d.docTitle }));
    card.appendChild(h('p', { class: 'doc-lead', text: t('doc.lead') }));
    card.appendChild(h('div', { class: 'doc-text', text: d.notice }));
    card.appendChild(makeIdentityStrip(['name', 'tourDate', 'boat', 'captain', 'instructor']));

    card.appendChild(makeMasterRow('boatAll', t('agree.master', { n: BOAT_CLAUSE_COUNT })));

    var list = h('div', { class: 'consent-list-flat', id: 'boatClauses' });
    for (var i = 0; i < BOAT_CLAUSE_COUNT; i++) {
      list.appendChild(makeClauseItem('bClause' + i, i, d.clauses[i], t('agree.label')));
    }
    card.appendChild(list);

    card.appendChild(makeSignCard({
      padKey: 'boat:participant',
      title: t('s4.signTitle'),
      reuseFrom: 'general:participant',
      reuseLabel: t('sign.reuseDefault')
    }));
    card.appendChild(buildDateField('b', t('date.label')));
    card.appendChild(makeGuardianBlock('boat'));

    root.appendChild(card);
    wireMaster('boatAll', 'bClause', BOAT_CLAUSE_COUNT, 'boatClauses');
  }

  /* ═══════════════════════════════════════════════════════════════
     미성년자 판정 · 보호자 영역 표시
     ═══════════════════════════════════════════════════════════════ */
  function updateMinorState() {
    var minor = isMinorBirth(els.birthDate.value);
    state.minor = minor;
    Array.prototype.forEach.call(document.querySelectorAll('.guardian-block'), function (block) {
      block.hidden = !minor;
    });
    syncIdentityFills();
  }

  /* ═══════════════════════════════════════════════════════════════
     단계별 검증
     ═══════════════════════════════════════════════════════════════ */
  function stepErrEls(step) {
    return {
      box: $('step' + step + 'Error'),
      title: $('step' + step + 'ErrorTitle'),
      list: $('step' + step + 'ErrorList')
    };
  }

  function clearStepError(step) {
    var e = stepErrEls(step);
    if (e.box) e.box.hidden = true;
    if (e.list) e.list.textContent = '';
    var panel = $('step' + step);
    if (panel) {
      Array.prototype.forEach.call(panel.querySelectorAll('.is-invalid'), function (n) { n.classList.remove('is-invalid'); });
      Array.prototype.forEach.call(panel.querySelectorAll('.field-error.js-err'), function (n) { n.textContent = ''; n.hidden = true; });
      Array.prototype.forEach.call(panel.querySelectorAll('.field-error[id^="err-"]'), function (n) { n.textContent = ''; n.hidden = true; });
    }
  }

  function showStepError(step, messages) {
    var e = stepErrEls(step);
    if (!e.box) return;
    e.title.textContent = t('err.summaryCount', { n: messages.length });
    e.list.textContent = '';
    messages.forEach(function (m) {
      e.list.appendChild(h('li', { text: m }));
    });
    e.box.hidden = false;
    try { e.box.focus({ preventScroll: true }); } catch (ignore) {}
    e.box.scrollIntoView({ block: 'center', behavior: 'auto' });
  }

  function markRowInvalid(id) {
    var cb = $(id);
    if (!cb) return;
    var row = cb.closest('.check-row');
    if (row) row.classList.add('is-invalid');
    var item = cb.closest('.consent-item');
    if (item) item.classList.add('is-invalid');
  }

  function validateStep1() {
    clearAllErrors();
    var errors = validateAll();
    var keys = FIELD_ORDER.filter(function (k) { return !!errors[k]; });
    if (keys.length) {
      keys.forEach(function (k) { showFieldError(k, errors[k]); });
      showErrorSummary(errors);
      els.errorSummary.scrollIntoView({ block: 'center', behavior: 'auto' });
      try { els.errorSummary.focus({ preventScroll: true }); } catch (e) {}
      return false;
    }
    return true;
  }

  function guardSignature(msgs, padKey, label) {
    var pad = state.pads[padKey];
    if (!pad || !pad.hasInk) {
      msgs.push(t('guard.signRequest', { label: label }));
      setPadError(padKey, t('guard.signRequired', { label: label }));
    }
  }

  function guardDate(msgs, docKey, labelEl) {
    var input = $(docKey + 'Date');
    var field = input ? input.closest('.field') : null;
    var errEl = field ? field.querySelector('.js-err') : null;
    if (!input || !validSignDate(input.value)) {
      msgs.push(t('guard.dateInvalid', { label: labelEl || t('label.signDate') }));
      if (input) input.classList.add('is-invalid');
      if (errEl) { errEl.textContent = t('date.invalid'); errEl.hidden = false; }
      return false;
    }
    return true;
  }

  function guardGuardian(msgs, docKey, labelPrefix) {
    if (!state.minor) return;
    var nameInput = $('guardian-' + docKey);
    if (!nameInput || !nameInput.value.trim()) {
      msgs.push(t('guard.guardianName', { prefix: labelPrefix }));
      if (nameInput) nameInput.classList.add('is-invalid');
    }
    guardSignature(msgs, docKey + ':guardian', t('guard.guardianSignLabel', { prefix: labelPrefix }));
  }

  function validateStep2() {
    if (!CONSENTS) return false;
    clearStepError(2);
    setPadError('general:participant', '');
    setPadError('general:guardian', '');
    var msgs = [];

    var missing = [];
    for (var i = 0; i < GENERAL_CLAUSE_COUNT; i++) {
      var cb = $('gClause' + i);
      if (!cb || !cb.checked) { missing.push(i + 1); if (cb) markRowInvalid('gClause' + i); }
    }
    if (missing.length) msgs.push(t('err.missingGeneral', { n: missing.length, nums: missing.join(', ') }));

    guardSignature(msgs, 'general:participant', t('label.participantSign'));
    guardDate(msgs, 'g', t('label.signDate'));
    guardGuardian(msgs, 'general', t('docPrefix.general'));

    if (msgs.length) { showStepError(2, msgs); return false; }
    return true;
  }

  function rentalItemsSelected() {
    var out = [];
    for (var i = 0; i < RENTAL_ITEMS.length; i++) {
      var cb = $('rent' + i);
      if (cb && cb.checked) {
        var name = RENTAL_ITEMS[i];
        if (i === RENTAL_ITEMS.length - 1) {
          var other = $('rentalOther') ? $('rentalOther').value.trim() : '';
          name = other ? t('rental.otherWith', { v: other }) : t('rental.otherItem');
        }
        out.push(name);
      }
    }
    return out;
  }

  function validateStep3() {
    if (!CONSENTS) return false;
    var rentalMode = radioValue('equipment') !== 'personal';
    if (!rentalMode) {
      clearStepError(3);
      var pMsgs = [];
      var ok = $('eNoRental');
      if (!ok || !ok.checked) {
        pMsgs.push(t('err.step3Confirm'));
        if (ok) markRowInvalid('eNoRental');
        showStepError(3, pMsgs);
        return false;
      }
      return true;
    }

    clearStepError(3);
    setPadError('equipment:participant', '');
    setPadError('equipment:guardian', '');
    var msgs = [];

    var picked = rentalItemsSelected();
    if (!picked.length) {
      msgs.push(t('err.rentalPick'));
      var g = $('rentalItems');
      if (g) g.classList.add('is-invalid');
    }
    var otherCb = $('rent' + (RENTAL_ITEMS.length - 1));
    var otherInput = $('rentalOther');
    if (otherCb && otherCb.checked && otherInput && !otherInput.value.trim()) {
      msgs.push(t('err.rentalOther'));
      var oErr = $('err-rentalOther');
      if (oErr) { oErr.textContent = t('err.rentalOther'); oErr.hidden = false; }
      if (otherInput) otherInput.classList.add('is-invalid');
    }

    var missing = [];
    for (var i = 0; i < EQUIPMENT_CLAUSE_COUNT; i++) {
      var cb = $('eClause' + i);
      if (!cb || !cb.checked) { missing.push(i + 1); if (cb) markRowInvalid('eClause' + i); }
    }
    if (missing.length) msgs.push(t('err.missingEquipment', { n: missing.length, nums: missing.join(', ') }));

    guardSignature(msgs, 'equipment:participant', t('label.participantSignEquip'));
    guardDate(msgs, 'e', t('label.signDate'));
    guardGuardian(msgs, 'equipment', t('docPrefix.equipment'));

    if (msgs.length) { showStepError(3, msgs); return false; }
    return true;
  }

  function validateStep4() {
    if (!CONSENTS) return false;
    clearStepError(4);
    setPadError('boat:participant', '');
    setPadError('boat:guardian', '');
    var msgs = [];

    var missing = [];
    for (var i = 0; i < BOAT_CLAUSE_COUNT; i++) {
      var cb = $('bClause' + i);
      if (!cb || !cb.checked) { missing.push(i + 1); if (cb) markRowInvalid('bClause' + i); }
    }
    if (missing.length) msgs.push(t('err.missingBoat', { n: missing.length, nums: missing.join(', ') }));

    guardSignature(msgs, 'boat:participant', t('label.participantSign'));
    guardDate(msgs, 'b', t('label.signDate'));
    guardGuardian(msgs, 'boat', t('docPrefix.boat'));

    if (msgs.length) { showStepError(4, msgs); return false; }
    return true;
  }

  function validateStep(step) {
    if (step === 1) return validateStep1();
    if (step === 2) return validateStep2();
    if (step === 3) return validateStep3();
    if (step === 4) return validateStep4();
    return true;
  }

  /* ═══════════════════════════════════════════════════════════════
     위저드 진행 (스테퍼)
     ═══════════════════════════════════════════════════════════════ */
  function updateStepper() {
    Array.prototype.forEach.call(document.querySelectorAll('.stepper-item'), function (item) {
      var n = Number(item.dataset.step);
      item.classList.toggle('is-current', n === state.step);
      item.classList.toggle('is-done', !!state.completed[n] && n !== state.step);
      var btn = item.querySelector('.step-btn');
      if (btn) {
        btn.disabled = n > state.maxStepReached;
        if (n === state.step) btn.setAttribute('aria-current', 'step');
        else btn.removeAttribute('aria-current');
      }
    });
    if (els.stepStatus) {
      els.stepStatus.textContent = t('step.status', { n: state.step, total: TOTAL_STEPS, label: STEP_LONG[state.step - 1] });
    }
  }

  function goToStep(n) {
    if (n < 1 || n > TOTAL_STEPS) return;
    if (n > state.maxStepReached) return;
    state.step = n;
    for (var i = 1; i <= TOTAL_STEPS; i++) {
      var panel = $('step' + i);
      if (panel) panel.hidden = (i !== n);
    }
    if (els.prevBtn) els.prevBtn.hidden = (n === 1);
    if (els.nextBtn) els.nextBtn.hidden = (n === TOTAL_STEPS);
    if (els.submitBtn) els.submitBtn.hidden = (n !== TOTAL_STEPS);
    updateStepper();
    refreshReuseButtons();

    if (n === 2) { buildGeneralStep(); refreshDateInput($('gDate')); }
    if (n === 3) { buildEquipmentStep(); refreshDateInput($('eDate')); updateEquipmentMode(); }
    if (n === 4) { buildBoatStep(); refreshDateInput($('bDate')); }
    syncIdentityFills();
    window.scrollTo(0, 0);
  }

  function refreshDateInput(input) {
    if (!input) return;
    if (!input.value) input.value = todaySeoul();
    input.max = todaySeoul();
  }

  function handleNext() {
    var step = state.step;
    if (step >= TOTAL_STEPS) return;
    if (!validateStep(step)) return;
    state.completed[step] = true;
    if (step + 1 > state.maxStepReached) state.maxStepReached = step + 1;
    goToStep(step + 1);
  }

  function handlePrev() {
    if (state.step <= 1) return;
    goToStep(state.step - 1);
  }

  /* ═══════════════════════════════════════════════════════════════
     제출 페이로드
     ═══════════════════════════════════════════════════════════════ */
  function numOrEmpty(v) {
    v = String(v || '').trim();
    if (v === '') return '';
    var n = Number(v);
    return isFinite(n) ? n : '';
  }

  function radioValue(name) {
    var checked = document.querySelector('input[name="' + name + '"]:checked');
    return checked ? checked.value : '';
  }

  function padData(key) {
    var pad = state.pads[key];
    return pad ? pad.toDataURL() : '';
  }

  function collectPayload() {
    var birth = getValue('birthDate');
    var equipment = radioValue('equipment') === 'personal' ? 'personal' : 'rental';
    return {
      nameKo: getValue('nameKo').trim(),
      nameEn: getValue('nameEn').trim().replace(/\s+/g, ' '),
      birthDate: birth,
      age: calcAge(birth),
      minor: isMinorBirth(birth),
      phone: payloadPhone(getValue('phone')),
      email: getValue('email').trim(),
      emergencyName: getValue('emergencyName').trim(),
      emergencyRelation: getValue('emergencyRelation').trim(),
      emergencyPhone: payloadPhone(getValue('emergencyPhone')),
      certOrg: getValue('certOrg').trim(),
      certLevel: getValue('certLevel').trim(),
      certNumber: getValue('certNumber').trim(),
      diveStartYear: numOrEmpty(getValue('diveStartYear')),
      diveYears: numOrEmpty(getValue('diveYears')),
      diveCount: numOrEmpty(getValue('diveCount')),
      diveMaxDepth: numOrEmpty(getValue('diveMaxDepth')),
      tourDate: getValue('tourDate'),
      tourEndDate: (function () {
        var s = getValue('tourDate');
        var e = getValue('tourEndDate');
        return (e && s && e > s) ? e : '';  /* 당일 투어는 빈 문자열 */
      })(),
      boatName: getValue('boatName').trim(),
      captainName: getValue('captainName').trim(),
      certPhotoJpg: certState.dataUrl || '',
      instructor: INSTRUCTOR,
      center: CENTER,
      equipment: equipment,
      privacyConsent: !!els.privacyConsent.checked,
      consentAt: els.privacyConsent.checked ? new Date().toISOString() : '',
      meta: {
        form: FORM_NAME,
        appVersion: APP_VERSION,
        submittedFrom: location.origin + location.pathname
      }
    };
  }

  function collectConsentsPayload() {
    if (!CONSENTS) return null;
    var minor = state.minor;
    var gName = minor ? state.guardianName.trim() : '';
    var rentalMode = radioValue('equipment') !== 'personal';

    var gClauses = [];
    for (var i = 0; i < GENERAL_CLAUSE_COUNT; i++) gClauses.push(!!(($('gClause' + i) || {}).checked));

    var general = {
      minor: minor,
      clauses: gClauses,
      signaturePng: padData('general:participant'),
      signDate: $('gDate') ? $('gDate').value : '',
      guardianName: gName,
      guardianSignaturePng: minor ? padData('general:guardian') : ''
    };

    var equipment;
    if (rentalMode) {
      var eClauses = [];
      for (var j = 0; j < EQUIPMENT_CLAUSE_COUNT; j++) eClauses.push(!!(($('eClause' + j) || {}).checked));
      var eItems = [];
      for (var k = 0; k < RENTAL_ITEMS.length; k++) eItems.push(!!(($('rent' + k) || {}).checked));
      equipment = {
        rental: true,
        noRentalConfirm: false,
        rentalItems: eItems,
        rentalItemNames: rentalItemsSelected(),
        rentalOther: $('rentalOther') ? $('rentalOther').value.trim() : '',
        clauses: eClauses,
        signaturePng: padData('equipment:participant'),
        signDate: $('eDate') ? $('eDate').value : '',
        guardianName: gName,
        guardianSignaturePng: minor ? padData('equipment:guardian') : ''
      };
    } else {
      equipment = {
        rental: false,
        noRentalConfirm: !!(($('eNoRental') || {}).checked),
        rentalItems: [],
        rentalItemNames: [],
        rentalOther: '',
        clauses: [],
        signaturePng: '',
        signDate: '',
        guardianName: '',
        guardianSignaturePng: ''
      };
    }

    var bClauses = [];
    for (var m = 0; m < BOAT_CLAUSE_COUNT; m++) bClauses.push(!!(($('bClause' + m) || {}).checked));
    var boat = {
      minor: minor,
      clauses: bClauses,
      signaturePng: padData('boat:participant'),
      signDate: $('bDate') ? $('bDate').value : '',
      guardianName: gName,
      guardianSignaturePng: minor ? padData('boat:guardian') : ''
    };

    return { general: general, equipment: equipment, boat: boat };
  }

  /* ═══════════════════════════════════════════════════════════════
     제출
     ═══════════════════════════════════════════════════════════════ */
  function setSubmitting(on) {
    state.submitting = on;
    els.submitBtn.disabled = on;
    els.form.setAttribute('aria-busy', on ? 'true' : 'false');
    var spinner = els.submitBtn.querySelector('.btn-spinner');
    if (spinner) spinner.hidden = !on;
    els.submitLabel.textContent = on ? t('submit.sending') : t('submit.btn');
  }

  function hideSubmitError() {
    els.submitError.hidden = true;
  }

  function showSubmitError(detail) {
    els.submitErrorText.textContent = t('submit.errorText') + (detail ? ' (' + detail + ')' : '');
    els.submitError.hidden = false;
    try { els.submitError.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    els.submitError.scrollIntoView({ block: 'center', behavior: 'auto' });
  }

  function postToSheet(payload) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = null;
    if (controller) timer = setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS);

    return fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      redirect: 'follow',
      cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (text) {
      try { return JSON.parse(text); }
      catch (e) { throw new Error(t('submit.errUnreadable')); }
    }).catch(function (err) {
      if (err && err.name === 'AbortError') throw new Error(t('submit.errTimeout'));
      throw err;
    }).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  /* ═══════════════════════════════════════════════════════════════
     다이버 자격증 사진 → AI 자동 입력 (v1.2 · 선택)
     · 사진은 항상 선택 항목 — 없어도 직접 입력하고 제출할 수 있습니다.
     · 축소·압축한 JPEG data URL 은 메모리에만 두고, 제출 시 certPhotoJpg 로 보냅니다.
     ═══════════════════════════════════════════════════════════════ */
  function dataUrlBytes(dataUrl) {
    var s = String(dataUrl || '');
    var i = s.indexOf(',');
    var b64 = i >= 0 ? s.slice(i + 1) : s;
    var pad = b64.slice(-2) === '==' ? 2 : (b64.slice(-1) === '=' ? 1 : 0);
    return Math.max(0, Math.floor(b64.length * 3 / 4) - pad);
  }

  function renderCertUI() {
    var s = certState;
    var hasPhoto = !!s.dataUrl;
    if (els.certPreview) els.certPreview.hidden = !hasPhoto;
    if (els.certPickBtns) els.certPickBtns.hidden = hasPhoto;
    if (hasPhoto) {
      if (els.certThumb && els.certThumb.getAttribute('src') !== s.dataUrl) els.certThumb.src = s.dataUrl;
      if (els.certFileName) {
        els.certFileName.textContent = t('cert.fileInfo', {
          name: s.fileName || 'photo.jpg',
          size: Math.max(1, Math.round(s.bytes / 1024))
        });
      }
    }
    var st = els.certStatus;
    if (!st) return;
    var map = {
      loading: ['cert.statusLoading', 'is-loading'],
      done: ['cert.statusDone', 'is-done'],
      fail: ['cert.statusFail', 'is-fail'],
      demo: ['cert.statusDemo', 'is-info'],
      error: ['cert.statusDecodeErr', 'is-error']
    };
    var m = map[s.status];
    if (!m) {
      st.hidden = true;
      st.textContent = '';
      st.className = 'cert-status';
      return;
    }
    st.textContent = t(m[0]);
    st.className = 'cert-status ' + m[1];
    st.hidden = false;
  }

  function clearCertPhoto(focusPick) {
    certState.reqId++;
    certState.dataUrl = '';
    certState.bytes = 0;
    certState.fileName = '';
    certState.status = 'none';
    if (els.certThumb) els.certThumb.removeAttribute('src');
    if (els.certCameraInput) els.certCameraInput.value = '';
    if (els.certAlbumInput) els.certAlbumInput.value = '';
    renderCertUI();
    if (focusPick && els.certCameraBtn) {
      try { els.certCameraBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  function highlightAutofill(input) {
    if (!input) return;
    input.classList.add('is-autofilled');
    if (input.__autofillTimer) clearTimeout(input.__autofillTimer);
    input.__autofillTimer = setTimeout(function () {
      input.classList.remove('is-autofilled');
      input.__autofillTimer = null;
    }, 3200);
  }

  /* 원본 사진 → 긴 변 1600px 이하 JPEG(기본 품질 0.82, 800KB 미만 목표)로 축소·압축 */
  function compressCertImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h0 = img.naturalHeight || img.height;
          if (!w || !h0) { URL.revokeObjectURL(url); reject(new Error('decode')); return; }

          function encode(longEdge, quality) {
            var scale = Math.min(1, longEdge / Math.max(w, h0));
            var cw = Math.max(1, Math.round(w * scale));
            var ch = Math.max(1, Math.round(h0 * scale));
            var canvas = document.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, 0, 0, cw, ch);
            return canvas.toDataURL('image/jpeg', quality);
          }

          var out = encode(CERT_MAX_EDGE, CERT_JPEG_QUALITY);
          var tries = [0.74, 0.66, 0.58, 0.52];
          for (var i = 0; i < tries.length && dataUrlBytes(out) > CERT_TARGET_BYTES; i++) {
            out = encode(CERT_MAX_EDGE, tries[i]);
          }
          /* 그래도 800KB 를 넘으면 한 단계 더 줄입니다. (큰 사진 안전장치) */
          if (dataUrlBytes(out) > CERT_TARGET_BYTES) out = encode(1280, 0.72);
          if (dataUrlBytes(out) > CERT_TARGET_BYTES) out = encode(1024, 0.68);
          URL.revokeObjectURL(url);
          resolve({ dataUrl: out, bytes: dataUrlBytes(out) });
        } catch (e) {
          try { URL.revokeObjectURL(url); } catch (ignore) {}
          reject(e);
        }
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (ignore) {}
        reject(new Error('decode'));
      };
      img.src = url;
    });
  }

  function postOcrCert(dataUrl) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = null;
    if (controller) timer = setTimeout(function () { controller.abort(); }, OCR_TIMEOUT_MS);
    return fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      redirect: 'follow',
      cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'ocrCert', imageBase64: dataUrl }),
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (text) {
      try { return JSON.parse(text); } catch (e) { throw new Error('unreadable'); }
    }).catch(function (err) {
      if (err && err.name === 'AbortError') throw new Error('timeout');
      throw err;
    }).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  function cleanOcrText(v, maxLen) {
    var s = String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
    if (maxLen && s.length > maxLen) s = s.slice(0, maxLen);
    return s;
  }
  function cleanOcrNameEn(v) {
    return cleanOcrText(v, 60).replace(/,/g, ' ').replace(/[^A-Za-z .'-]/g, '').replace(/\s+/g, ' ').trim();
  }
  function cleanOcrBirth(v) {
    var m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(cleanOcrText(v));
    if (!m) return '';
    var mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return m[1] + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
  }

  /* OCR 결과 → 입력칸 채우기. 자격 3항목은 값이 있으면 채우고,
     영문 성명·생년월일은 비어 있을 때만 채웁니다. (사용자가 입력한 값은 덮어쓰지 않음) */
  function applyOcrResult(d) {
    if (!d || typeof d !== 'object') return 0;
    var accepted = 0;

    function put(id, value) {
      var el = $(id);
      if (!el || !value) return false;
      var v = String(value);
      if (el.maxLength > 0 && v.length > el.maxLength) v = v.slice(0, el.maxLength);
      if (el.value !== v) {
        el.value = v;
        clearFieldError(id);
        try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* ignore */ }
      }
      highlightAutofill(el);
      return true;
    }

    if (put('certOrg', cleanOcrText(d.certOrg, 40))) accepted++;
    if (put('certLevel', cleanOcrText(d.certLevel, 60))) accepted++;
    if (put('certNumber', cleanOcrText(String(d.certNumber || '').replace(/[^A-Za-z0-9 -]/g, ''), 40))) accepted++;

    /* 보너스: 비어 있을 때만 */
    if (!String(getValue('nameEn') || '').trim()) {
      var ne = cleanOcrNameEn(d.nameEn);
      if (ne && !validators.nameEn(ne)) put('nameEn', ne);
    }
    if (!String(getValue('birthDate') || '').trim()) {
      var bd = cleanOcrBirth(d.birthDate);
      if (bd && !validators.birthDate(bd)) put('birthDate', bd);
    }

    syncIdentityFills();
    return accepted;
  }

  function handleCertFile(input) {
    var file = input && input.files && input.files[0];
    if (input) input.value = '';  /* 같은 사진을 다시 골라도 change 가 오도록 */
    if (!file) return;
    var looksImage = /^image\//.test(file.type || '') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || '');
    if (!looksImage) {
      certState.status = 'error';
      renderCertUI();
      return;
    }

    compressCertImage(file).then(function (res) {
      certState.reqId++;
      var reqId = certState.reqId;
      certState.dataUrl = res.dataUrl;
      certState.bytes = res.bytes;
      certState.fileName = file.name || 'certificate.jpg';

      if (!IS_LIVE) {
        certState.status = 'demo';
        renderCertUI();
        return;
      }
      certState.status = 'loading';
      renderCertUI();

      postOcrCert(res.dataUrl).then(function (out) {
        if (reqId !== certState.reqId) return;  /* 그사이 사진을 바꿈·제거함 */
        if (!out || out.ok !== true || !out.data) {
          certState.status = 'fail';
          renderCertUI();
          return;
        }
        var n = applyOcrResult(out.data);
        certState.status = n > 0 ? 'done' : 'fail';
        renderCertUI();
      }).catch(function () {
        if (reqId !== certState.reqId) return;
        certState.status = 'fail';
        renderCertUI();
      });
    }).catch(function () {
      certState.status = 'error';
      renderCertUI();
    });
  }

  function handleSubmit(ev) {
    ev.preventDefault();
    if (state.submitting) return;

    /* 4단계 이전에서 Enter/제출이 눌리면 다음 단계로 이동 */
    if (state.step < TOTAL_STEPS) {
      handleNext();
      return;
    }

    hideSubmitError();

    /* 전체 4단계 검증 */
    var ok = true;
    for (var s = 1; s <= TOTAL_STEPS; s++) {
      if (!validateStep(s)) {
        ok = false;
        if (s !== state.step) {
          if (s <= state.maxStepReached) goToStep(s);
          else goToStep(state.step);
        }
        break;
      }
    }
    if (!ok) return;

    var payload = collectPayload();
    var consents = collectConsentsPayload();
    payload.consents = consents;
    var now = new Date();

    /* ── 데모(미리보기) 모드 ── */
    if (!IS_LIVE) {
      var p = seoulParts(now);
      state.result = {
        mode: 'demo',
        id: 'T' + p.year.slice(2) + p.month + p.day + '-' + randomCode(6),
        timestamp: formatDateTimeSeoul(now),
        payload: payload,
        consents: consents,
        serverConsents: null
      };
      showResult();
      return;
    }

    /* ── Google 시트 전송 ── */
    setSubmitting(true);
    postToSheet(payload).then(function (res) {
      if (!res || res.ok !== true) {
        throw new Error((res && res.error) ? String(res.error) : t('submit.errRejected'));
      }
      state.result = {
        mode: 'live',
        id: res.id ? String(res.id) : '-',
        timestamp: res.timestamp ? String(res.timestamp) : formatDateTimeSeoul(new Date()),
        payload: payload,
        consents: consents,
        serverConsents: res.consents || null,
        serverVersion: res.version || ''
      };
      setSubmitting(false);
      showResult();
    }).catch(function (err) {
      setSubmitting(false);
      var detail = err && err.message ? String(err.message) : '';
      if (detail.length > 120) detail = detail.slice(0, 120) + '…';
      showSubmitError(detail);
    });
  }

  /* ═══════════════════════════════════════════════════════════════
     결과 화면
     ═══════════════════════════════════════════════════════════════ */
  function equipmentSummaryText(consents) {
    var e = consents && consents.equipment;
    if (!e) return '-';
    if (!e.rental) return t('equip.ownGear');
    var names = e.rentalItemNames || [];
    return t('equip.rentalGear') + (names.length ? ' · ' + names.join(', ') : '');
  }

  function summaryItems(r) {
    var p = r.payload;
    var c = r.consents || {};
    var minorTxt = p.minor ? t('sum.minorSuffix') : '';
    return [
      [t('sum.01'), maskName(p.nameKo)],
      [t('sum.02'), maskEnglishName(p.nameEn)],
      [t('sum.03'), t('sum.age', { birth: maskBirth(p.birthDate), age: p.age, minor: minorTxt })],
      [t('sum.04'), maskPhone(p.phone)],
      [t('sum.05'), maskEmail(p.email)],
      [t('sum.06'), maskName(p.emergencyName) + ' (' + p.emergencyRelation + ') · ' + maskPhone(p.emergencyPhone)],
      [t('sum.07'), p.certOrg + ' · ' + p.certLevel + ' · No. ' + maskCertNumber(p.certNumber)],
      [t('sum.08'), t('sum.exp', { sy: p.diveStartYear, y: p.diveYears, c: p.diveCount, d: p.diveMaxDepth })],
      [t('sum.09'), formatTourDateRange(p.tourDate, p.tourEndDate)],
      [t('sum.10'), p.boatName + ' / ' + p.captainName],
      [t('sum.11'), equipmentSummaryText(c)]
    ];
  }

  function renderSummary(r) {
    els.summaryList.textContent = '';
    summaryItems(r).forEach(function (pair) {
      var row = document.createElement('div');
      row.className = 'summary-row';
      var dt = document.createElement('dt');
      dt.textContent = pair[0];
      var dd = document.createElement('dd');
      dd.textContent = pair[1];
      row.appendChild(dt);
      row.appendChild(dd);
      els.summaryList.appendChild(row);
    });
  }

  function renderResultDocs(r) {
    var c = r.consents || {};
    var g = c.general || {};
    var e = c.equipment || {};
    var b = c.boat || {};
    var minorNote = g.minor ? t('doclist.minorNote') : '';

    if (els.docChecklist) {
      els.docChecklist.textContent = '';
      var items = [
        {
          title: t('doclist.generalTitle'),
          meta: t('doclist.generalMeta', { n: GENERAL_CLAUSE_COUNT, d: g.signDate || '-', minor: minorNote })
        },
        e.rental
          ? {
            title: t('doclist.equipTitle'),
            meta: t('doclist.equipMeta', { items: (e.rentalItemNames || []).join(', ') || '-', n: EQUIPMENT_CLAUSE_COUNT, d: e.signDate || '-', minor: minorNote })
          }
          : {
            title: t('doclist.personalTitle'),
            meta: t('doclist.personalMeta')
          },
        {
          title: t('doclist.boatTitle'),
          meta: t('doclist.boatMeta', { boat: r.payload.boatName, captain: r.payload.captainName, n: BOAT_CLAUSE_COUNT, d: b.signDate || '-', minor: minorNote })
        }
      ];
      items.forEach(function (it, idx) {
        var li = h('li', {},
          h('span', { class: 'dc-check', text: '✓' }),
          h('div', { class: 'dc-body' },
            h('p', { class: 'dc-title', text: (idx + 1) + '. ' + it.title }),
            h('p', { class: 'dc-meta', text: it.meta })
          )
        );
        els.docChecklist.appendChild(li);
      });
    }

    if (els.resultPartial) {
      if (r.mode === 'live') {
        var sc = r.serverConsents;
        if (!sc) {
          els.resultPartial.hidden = false;
          els.resultPartialText.textContent = t('result.partialNoResult');
        } else if (sc.failed && sc.failed.length) {
          els.resultPartial.hidden = false;
          els.resultPartialText.textContent = t('result.partialSavedFailed', {
            saved: (sc.saved || []).join(', '),
            failed: sc.failed.map(function (f) { return f.key + ' (' + f.error + ')'; }).join(', ')
          });
        } else {
          els.resultPartial.hidden = true;
        }
      } else {
        els.resultPartial.hidden = true;
      }
    }
  }

  function renderResultTexts(r) {
    if (r.mode === 'live') {
      var sc = r.serverConsents;
      var consentSaved = !!sc && (!sc.failed || sc.failed.length === 0);
      els.resultIcon.classList.remove('is-demo');
      els.resultMode.classList.remove('is-demo');
      els.resultNotice.hidden = true;
      if (consentSaved) {
        els.resultMode.textContent = t('result.liveMode');
        els.resultTitle.textContent = t('result.liveTitle');
        els.resultSub.textContent = t('result.liveSub');
      } else {
        els.resultMode.textContent = t('result.partialMode');
        els.resultTitle.textContent = t('result.partialTitle2');
        els.resultSub.textContent = t('result.partialSub');
      }
    } else {
      els.resultIcon.classList.add('is-demo');
      els.resultMode.classList.add('is-demo');
      els.resultMode.textContent = t('result.demoMode');
      els.resultTitle.textContent = t('result.demoTitle');
      els.resultSub.textContent = t('result.demoSub');
      els.resultNotice.hidden = false;
    }
  }

  function showResult() {
    var r = state.result;
    if (!r) return;

    els.form.hidden = true;
    els.demoBanner.hidden = true;
    els.resultView.hidden = false;
    window.scrollTo(0, 0);

    renderResultTexts(r);
    els.resultId.textContent = r.id;
    els.resultTime.textContent = r.timestamp;
    renderResultDocs(r);
    renderSummary(r);
    renderPrintSheet(r);
    renderPrintDocs(r);

    try { els.resultTitle.setAttribute('tabindex', '-1'); els.resultTitle.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  /* ═══════════════════════════════════════════════════════════════
     인쇄 시트 (접수 확인서 + 동의서 3종)
     ═══════════════════════════════════════════════════════════════ */
  function printSections(r) {
    var p = r.payload;
    var c = r.consents || {};
    var e = c.equipment || {};
    var minorTxt = p.minor ? t('print.minorSuffix') : '';
    var tourRange = formatTourDateRange(p.tourDate, p.tourEndDate);
    return [
      {
        title: t('print.sec.participant'),
        rows: [
          ['01', t('print.name'), p.nameKo + ' / ' + p.nameEn],
          ['02', t('print.dob'), t('print.dobValue', { date: p.birthDate, age: p.age, minor: minorTxt })],
          ['03', t('print.phone'), p.phone],
          ['04', t('print.email'), p.email]
        ]
      },
      {
        title: t('print.sec.emergency'),
        rows: [
          ['05', t('print.emNameRel'), p.emergencyName + ' (' + p.emergencyRelation + ')'],
          ['06', t('print.emPhone'), p.emergencyPhone]
        ]
      },
      {
        title: t('print.sec.diver'),
        rows: [
          ['07', t('print.agency'), p.certOrg],
          ['08', t('print.level'), p.certLevel],
          ['09', t('print.certNo'), p.certNumber],
          ['10', t('print.diveStart'), t('print.diveStartValue', { y: p.diveStartYear, n: p.diveYears })],
          ['11', t('print.diveCount'), t('print.diveCountValue', { n: p.diveCount })],
          ['12', t('print.maxDepth'), p.diveMaxDepth + 'm']
        ]
      },
      {
        title: t('print.sec.tour'),
        rows: [
          ['13', t('print.tourDate'), tourRange],
          ['14', t('print.boatName'), p.boatName],
          ['15', t('print.captain'), p.captainName],
          ['16', t('print.instructorCenter'), INSTRUCTOR + ' · ' + CENTER],
          ['17', t('print.equipment'), e.rental ? t('print.equipRental') : t('print.equipPersonal')],
          ['18', t('print.rentalItems'), e.rental ? ((e.rentalItemNames || []).join(', ') || '-') : t('print.rentalItemsNone')]
        ]
      },
      {
        title: t('print.sec.docs'),
        rows: [
          ['19', t('print.doc1'), t('print.doc1Value', { title: t('print.doc1Title'), d: (c.general || {}).signDate || '-' })],
          ['20', t('print.doc2'), e.rental
            ? t('print.doc2Value', { title: t('print.doc2Title'), items: (e.rentalItemNames || []).join(', ') || '-', d: e.signDate || '-' })
            : t('print.doc2Personal')],
          ['21', t('print.doc3'), t('print.doc3Value', { title: t('print.doc3Title'), boat: p.boatName, captain: p.captainName, d: (c.boat || {}).signDate || '-' })]
        ]
      }
    ];
  }

  function renderPrintSheet(r) {
    var p = r.payload;
    els.psId.textContent = r.id;
    els.psTime.textContent = r.timestamp;
    els.psMode.textContent = r.mode === 'live' ? t('print.modeLive') : t('print.modeDemo');

    els.psTable.textContent = '';
    printSections(r).forEach(function (sec) {
      var secTr = document.createElement('tr');
      secTr.className = 'ps-section';
      var secTd = document.createElement('td');
      secTd.colSpan = 2;
      secTd.textContent = sec.title;
      secTr.appendChild(secTd);
      els.psTable.appendChild(secTr);

      sec.rows.forEach(function (row) {
        var tr = document.createElement('tr');
        var th = document.createElement('th');
        th.scope = 'row';
        var num = document.createElement('span');
        num.className = 'ps-num';
        num.textContent = row[0];
        th.appendChild(num);
        th.appendChild(document.createTextNode(row[1]));
        var td = document.createElement('td');
        td.textContent = row[2] === '' || row[2] === undefined || row[2] === null ? '-' : String(row[2]);
        tr.appendChild(th);
        tr.appendChild(td);
        els.psTable.appendChild(tr);
      });
    });

    els.psConsent.textContent = t('print.consentLine', {
      agree: p.privacyConsent ? t('print.agreed') : t('print.notAgreed'),
      ts: r.timestamp
    });
  }

  function psSigBox(label, dataUrl, extra) {
    var box = h('div', { class: 'ps-sig' });
    box.appendChild(h('span', { class: 'ps-sig-label', text: label }));
    if (dataUrl) {
      box.appendChild(h('img', { src: dataUrl, alt: t('print.sigAlt', { label: label }) }));
    } else {
      box.appendChild(h('span', { class: 'ps-sig-none' }));
    }
    if (extra) box.appendChild(h('span', { class: 'ps-sig-val', text: extra }));
    return box;
  }

  function psDocHead(eyebrow, title, metaText) {
    return h('header', { class: 'ps-doc-head' },
      h('p', { class: 'ps-doc-eyebrow', text: eyebrow }),
      h('h2', { text: title }),
      h('p', { class: 'ps-doc-meta', text: metaText })
    );
  }

  function psClauseTable(clauses, agreedArr, vals) {
    var table = h('table', { class: 'ps-doc-table' },
      h('thead', {}, h('tr', {},
        h('th', { class: 'qn', text: t('print.thNo') }),
        h('th', { text: t('print.thClause') }),
        h('th', { class: 'qn', text: t('print.thAgree') })
      ))
    );
    var tb = h('tbody');
    clauses.forEach(function (t0, i) {
      var agreed = !!(agreedArr && agreedArr[i]);
      tb.appendChild(h('tr', {},
        h('td', { class: 'qn', text: String(i + 1) }),
        h('td', { text: resolveTokens(t0, vals) }),
        h('td', { class: 'c' + (agreed ? '' : ' yes'), text: agreed ? t('print.cellAgreed') : t('print.cellNotAgreed') })
      ));
    });
    table.appendChild(tb);
    return table;
  }

  function renderPrintDocs(r) {
    var root = els.psDocs;
    if (!root) return;
    root.textContent = '';
    var c = r.consents;
    if (!c || !CONSENTS) return;

    var p = r.payload;
    var name = (LANG === 'en') ? (p.nameEn || p.nameKo) : p.nameKo;
    var nameEn = p.nameEn;
    var birth = p.birthDate;
    var minor = p.minor;
    var minorText = minor ? t('print.minorDocSuffix') : '';
    var vals = newTokenValues(p);
    var tourRange = formatTourDateRange(p.tourDate, p.tourEndDate);

    function sigRow(participantPng, signDate, guardianName, guardianPng, participantLabel) {
      var row = h('div', { class: 'ps-sig-row' });
      if (participantPng) row.appendChild(psSigBox(participantLabel || t('label.participantSign'), participantPng, signDate));
      if (minor && guardianPng) row.appendChild(psSigBox(t('guardian.signTitle'), guardianPng, guardianName));
      return row;
    }

    /* 1) SCUBA 일반 면책 및 위험 고지(가이드) */
    (function () {
      var d = CONSENTS.general;
      var x = c.general || {};
      var sec = h('section', { class: 'ps-doc ps-doc-general' });
      sec.appendChild(psDocHead(t('print.eyebrow', { n: '1/3' }), d.docTitle,
        t('print.meta.general', {
          name: name, nameEn: nameEn, birth: birth, minor: minorText,
          org: p.certOrg, level: p.certLevel, num: p.certNumber, tourDate: tourRange,
          boat: p.boatName, captain: p.captainName, instructor: INSTRUCTOR, center: CENTER,
          signDate: x.signDate || '-'
        })));
      sec.appendChild(h('p', { class: 'ps-doc-notice', text: d.notice }));
      sec.appendChild(psClauseTable(d.clauses.slice(0, GENERAL_CLAUSE_COUNT), x.clauses, vals));
      sec.appendChild(sigRow(x.signaturePng, x.signDate, x.guardianName, x.guardianSignaturePng, d.sigLabel));
      root.appendChild(sec);
    })();

    /* 2) SCUBA 장비 대여 동의서 (또는 장비 대여 없음 확인) */
    (function () {
      var d = CONSENTS.equipment;
      var x = c.equipment || {};
      var sec = h('section', { class: 'ps-doc ps-doc-equipment' });
      if (x.rental) {
        sec.appendChild(psDocHead(t('print.eyebrow', { n: '2/3' }), d.docTitle,
          t('print.meta.equipment', {
            name: name, birth: birth, minor: minorText, tourDate: tourRange, boat: p.boatName,
            instructor: INSTRUCTOR, center: CENTER, signDate: x.signDate || '-'
          })));
        sec.appendChild(h('p', { class: 'ps-doc-sub', text: t('rental.heading') }));
        var ul = h('ul', { class: 'ps-doc-list' });
        (x.rentalItemNames || []).forEach(function (n) { ul.appendChild(h('li', { text: n })); });
        sec.appendChild(ul);
        sec.appendChild(psClauseTable(d.clauses.slice(0, EQUIPMENT_CLAUSE_COUNT), x.clauses, vals));
        sec.appendChild(sigRow(x.signaturePng, x.signDate, x.guardianName, x.guardianSignaturePng, d.sigLabel));
      } else {
        sec.appendChild(psDocHead(t('print.eyebrow', { n: '2/3' }), t('print.personalDocTitle'),
          t('print.meta.personal', { name: name, birth: birth, minor: minorText, tourDate: tourRange, boat: p.boatName })));
        sec.appendChild(h('div', { class: 'ps-confirm-box' },
          h('strong', { text: t('print.personalBoxTitle') }),
          h('p', { text: t('print.personalBoxText') })
        ));
        sec.appendChild(h('p', { class: 'ps-doc-sign-note', text: t('print.personalSignNote', {
          result: x.noRentalConfirm ? t('print.confirmed') : t('print.notConfirmed'),
          date: tourRange || '-'
        }) }));
      }
      root.appendChild(sec);
    })();

    /* 3) SCUBA 선박 여행 및 스쿠버 다이빙 책임 면제 동의서 */
    (function () {
      var d = CONSENTS.boat;
      var x = c.boat || {};
      var sec = h('section', { class: 'ps-doc ps-doc-boat' });
      sec.appendChild(psDocHead(t('print.eyebrow', { n: '3/3' }), d.docTitle,
        t('print.meta.boat', {
          name: name, nameEn: nameEn, birth: birth, minor: minorText, tourDate: tourRange,
          boat: p.boatName, captain: p.captainName, instructor: INSTRUCTOR, signDate: x.signDate || '-'
        })));
      sec.appendChild(h('p', { class: 'ps-doc-notice', text: d.notice }));
      sec.appendChild(psClauseTable(d.clauses.slice(0, BOAT_CLAUSE_COUNT), x.clauses, vals));
      sec.appendChild(sigRow(x.signaturePng, x.signDate, x.guardianName, x.guardianSignaturePng, d.sigLabel));
      root.appendChild(sec);
    })();
  }

  function doPrint() {
    if (!state.result) return;
    try { window.print(); } catch (e) { /* ignore */ }
  }

  /* ───────────── JSON download ───────────── */
  function downloadJson() {
    if (!state.result) return;
    var r = state.result;
    var out = {
      form: FORM_NAME,
      service: 'SCUBAHOLIC JEJU',
      mode: r.mode === 'live' ? 'google-sheet' : 'demo',
      id: r.id,
      timestamp: r.timestamp,
      record: r.payload,
      consents: r.consents || null
    };
    var blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = t('json.filename', { id: r.id });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  /* ───────────── Reset ───────────── */
  function resetForm() {
    els.form.reset();
    clearAllErrors();
    hideSubmitError();
    clearCertPhoto();
    state.result = null;
    state.submitting = false;
    state.minor = false;
    state.guardianName = '';
    state.step = 1;
    state.maxStepReached = 1;
    state.completed = { 1: false, 2: false, 3: false, 4: false };

    els.psTable.textContent = '';
    if (els.psDocs) els.psDocs.textContent = '';
    els.summaryList.textContent = '';
    if (els.docChecklist) els.docChecklist.textContent = '';
    if (els.resultPartial) els.resultPartial.hidden = true;

    /* 서명 패드 초기화 */
    Object.keys(state.pads).forEach(function (k) { state.pads[k].clear(); });
    Array.prototype.forEach.call(document.querySelectorAll('.guardian-block'), function (b) { b.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('.is-invalid'), function (n) { n.classList.remove('is-invalid'); });

    /* 기본값 */
    ['gDate', 'eDate', 'bDate', 'tourDate'].forEach(function (id) {
      var el = $(id);
      if (el) el.value = todaySeoul();
    });
    var bn = $('boatName'); if (bn) bn.value = langDef('boat') || '더타라';
    var cn = $('captainName'); if (cn) cn.value = langDef('captain') || '김성일';
    var er = $('equip-rental'); if (er) er.checked = true;
    syncDiveYears();
    toggleRentalOther();
    updateEquipmentMode();

    setSubmitting(false);
    els.resultView.hidden = true;
    els.form.hidden = false;
    els.demoBanner.hidden = IS_LIVE;
    syncIdentityFills();
    goToStep(1);
    try { $('nameKo').focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  /* ═══════════════════════════════════════════════════════════════
     언어 전환 (KO | EN) · ?lang=en 자동 시작
     ═══════════════════════════════════════════════════════════════ */
  function applyStaticI18n() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      var val = t(el.getAttribute('data-i18n'));
      if (el.hasAttribute('data-i18n-html')) el.innerHTML = val;
      else el.textContent = val;
      if (el.hasAttribute('data-i18n-empty-hide')) el.hidden = !val;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-placeholder],[data-i18n-aria-label],[data-i18n-title],[data-i18n-content],[data-i18n-alt]'), function (el) {
      if (el.hasAttribute('data-i18n-placeholder')) el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
      if (el.hasAttribute('data-i18n-aria-label')) el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria-label')));
      if (el.hasAttribute('data-i18n-title')) el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
      if (el.hasAttribute('data-i18n-content')) el.setAttribute('content', t(el.getAttribute('data-i18n-content')));
      if (el.hasAttribute('data-i18n-alt')) el.setAttribute('alt', t(el.getAttribute('data-i18n-alt')));
    });
    document.documentElement.lang = (LANG === 'en') ? 'en' : 'ko';
    document.title = t('doc.title');
  }

  function updateLangSwitch() {
    Array.prototype.forEach.call(document.querySelectorAll('.lang-btn'), function (btn) {
      var on = btn.getAttribute('data-lang') === LANG;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function updateUrlLang() {
    try {
      var url = new URL(window.location.href);
      if (LANG === 'en') url.searchParams.set('lang', 'en');
      else url.searchParams.delete('lang');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch (e) { /* ignore */ }
  }

  function applyDefaultInputs() {
    var bn = $('boatName');
    var cn = $('captainName');
    var d = (I18N.defaults && I18N.defaults[LANG]) || {};
    var koD = (I18N.defaults && I18N.defaults.ko) || {};
    var enD = (I18N.defaults && I18N.defaults.en) || {};
    if (bn) {
      if (bn.value === koD.boat || bn.value === enD.boat) bn.value = d.boat;
      bn.placeholder = t('ph.boatName');
    }
    if (cn) {
      if (cn.value === koD.captain || cn.value === enD.captain) cn.value = d.captain;
      cn.placeholder = t('ph.captainName');
    }
  }

  function swapLangDefault(id, prevLang, nextLang) {
    var el = $(id);
    if (!el) return;
    var key = (id === 'boatName') ? 'boat' : (id === 'captainName') ? 'captain' : id;
    var prevVal = (I18N.defaults && I18N.defaults[prevLang]) ? I18N.defaults[prevLang][key] : '';
    var nextVal = (I18N.defaults && I18N.defaults[nextLang]) ? I18N.defaults[nextLang][key] : '';
    if (el.value === prevVal) el.value = nextVal;
  }

  /* 2~4단계 동의서의 체크·서명·날짜·보호자 이름을 언어 전환 중에도 그대로 보존 */
  function snapshotDocs() {
    var snap = { checks: {}, pads: {}, dates: {}, guardian: state.guardianName || '', other: '' };
    ['generalAll', 'equipmentAll', 'boatAll', 'eNoRental'].forEach(function (id) {
      var el = $(id);
      if (el) snap.checks[id] = el.checked;
    });
    ['gClause', 'eClause', 'bClause'].forEach(function (prefix) {
      for (var i = 0; i < 20; i++) {
        var cb = $(prefix + i);
        if (cb) snap.checks[prefix + i] = cb.checked;
      }
    });
    for (var r = 0; r < 8; r++) {
      var rb = $('rent' + r);
      if (rb) snap.checks['rent' + r] = rb.checked;
    }
    if ($('rentalOther')) snap.other = $('rentalOther').value;
    ['gDate', 'eDate', 'bDate'].forEach(function (id) {
      var el = $(id);
      if (el && el.value) snap.dates[id] = el.value;
    });
    Object.keys(state.pads).forEach(function (k) {
      if (state.pads[k] && state.pads[k].hasInk) snap.pads[k] = state.pads[k].toDataURL();
    });
    return snap;
  }

  function restoreDocs(snap) {
    if (!snap) return;
    Object.keys(snap.checks).forEach(function (id) {
      var el = $(id);
      if (el) el.checked = !!snap.checks[id];
    });
    var other = $('rentalOther');
    if (other) other.value = snap.other || '';
    toggleRentalOther();
    ['gDate', 'eDate', 'bDate'].forEach(function (id) {
      var el = $(id);
      if (el && snap.dates[id]) el.value = snap.dates[id];
    });
    state.guardianName = snap.guardian || '';
    Array.prototype.forEach.call(document.querySelectorAll('.guardian-name-input'), function (el) {
      el.value = state.guardianName;
    });
    Object.keys(snap.pads).forEach(function (k) {
      var pad = state.pads[k];
      if (pad) pad.load(snap.pads[k]);
    });
  }

  function rebuildDocs(snap) {
    ['generalBody', 'equipmentBody', 'boatBody'].forEach(function (id) {
      var el = $(id);
      if (el) el.textContent = '';
    });
    state.pads = {};
    state.built = { 2: false, 3: false, 4: false };
    buildGeneralStep();
    buildEquipmentStep();
    buildBoatStep();
    restoreDocs(snap);
    updateEquipmentMode();
    refreshReuseButtons();
    syncIdentityFills();
  }

  function setLang(next) {
    next = (next === 'en') ? 'en' : 'ko';
    if (next === LANG) return;
    if (state.submitting) return;
    var prev = LANG;
    var hadDocs = !!(state.built[2] || state.built[3] || state.built[4]);
    var snap = hadDocs ? snapshotDocs() : null;

    LANG = next;
    refreshLangConstants();
    applyStaticI18n();
    renderCertUI();
    updateLangSwitch();
    updateUrlLang();

    swapLangDefault('boatName', prev, LANG);
    swapLangDefault('captainName', prev, LANG);
    if ($('boatName')) $('boatName').placeholder = t('ph.boatName');
    if ($('captainName')) $('captainName').placeholder = t('ph.captainName');

    clearAllErrors();
    clearStepError(2); clearStepError(3); clearStepError(4);
    hideSubmitError();

    rebuildDocs(snap);
    updateMinorState();
    updateEquipmentMode();
    updateStepper();
    refreshReuseButtons();
    syncIdentityFills();
    refreshDateInput($('gDate'));
    refreshDateInput($('eDate'));
    refreshDateInput($('bDate'));

    if (state.result) {
      renderResultTexts(state.result);
      renderResultDocs(state.result);
      renderSummary(state.result);
      renderPrintSheet(state.result);
      renderPrintDocs(state.result);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     Event wiring
     ═══════════════════════════════════════════════════════════════ */
  function init() {
    refreshLangConstants();
    applyStaticI18n();
    updateLangSwitch();
    applyDefaultInputs();

    els.demoBanner.hidden = IS_LIVE;

    try {
      els.birthDate.max = todaySeoul();
      els.birthDate.min = '1900-01-01';
      $('tourDate').value = todaySeoul();
      $('tourDate').min = '2000-01-01';
      if ($('tourEndDate')) $('tourEndDate').min = '2000-01-01';
    } catch (e) { /* ignore */ }
    try {
      var limit = new Date();
      limit.setFullYear(limit.getFullYear() + 3);
      $('tourDate').max = seoulParts(limit).year + '-' + seoulParts(limit).month + '-' + seoulParts(limit).day;
      if ($('tourEndDate')) $('tourEndDate').max = $('tourDate').max;
    } catch (e2) { /* ignore */ }

    els.form.addEventListener('submit', handleSubmit);

    ['phone', 'emergencyPhone'].forEach(function (id) {
      var input = $(id);
      input.addEventListener('input', function () {
        var before = input.value;
        var after = (LANG === 'en') ? formatPhoneEn(before) : formatPhone(before);
        if (after !== before) input.value = after;
        if (input.getAttribute('aria-invalid') === 'true' && !validateOne(id)) clearFieldError(id);
      });
    });

    SIMPLE_INPUTS.forEach(function (id) {
      var input = $(id);
      if (!input) return;
      input.addEventListener('blur', function () {
        if (id === 'diveStartYear') syncDiveYears();
        if (input.value === '' && input.getAttribute('aria-invalid') !== 'true') return;
        var msg = validateOne(id);
        if (msg) showFieldError(id, msg);
        else clearFieldError(id);
        if (id === 'diveStartYear') {
          var yMsg = validateOne('diveYears');
          if (yMsg) showFieldError('diveYears', yMsg);
          else clearFieldError('diveYears');
        }
      });
      input.addEventListener('input', function () {
        if (id === 'diveStartYear' || id === 'tourDate') {
          syncDiveYears();
          syncIdentityFills();
          clearFieldError('diveYears');
        }
        if (id === 'tourDate') {
          /* 시작일을 바꾸면 종료일 오류 표시도 다시 확인 */
          var te = $('tourEndDate');
          if (te && te.getAttribute('aria-invalid') === 'true') {
            var teMsg = validateOne('tourEndDate');
            if (teMsg) showFieldError('tourEndDate', teMsg);
            else clearFieldError('tourEndDate');
          }
        }
        if (input.getAttribute('aria-invalid') === 'true' && !validateOne(id)) clearFieldError(id);
      });
    });

    els.privacyConsent.addEventListener('change', function () {
      if (els.privacyConsent.checked) clearFieldError('privacyConsent');
    });

    /* 이름·이메일·자격·투어 정보 → 동의서 빈칸 자동 연동 */
    ['nameKo', 'nameEn', 'email', 'certOrg', 'certLevel', 'certNumber', 'diveStartYear', 'diveCount', 'diveMaxDepth', 'tourDate', 'tourEndDate', 'boatName', 'captainName'].forEach(function (id) {
      var input = $(id);
      if (input) input.addEventListener('input', function () { syncIdentityFills(); });
    });

    /* 다이버 자격증 사진 촬영 / 첨부 → AI 자동 입력 */
    if (els.certCameraBtn) els.certCameraBtn.addEventListener('click', function () { els.certCameraInput.click(); });
    if (els.certAlbumBtn) els.certAlbumBtn.addEventListener('click', function () { els.certAlbumInput.click(); });
    if (els.certReselectBtn) els.certReselectBtn.addEventListener('click', function () { els.certAlbumInput.click(); });
    if (els.certRemoveBtn) els.certRemoveBtn.addEventListener('click', function () { clearCertPhoto(true); });
    if (els.certCameraInput) els.certCameraInput.addEventListener('change', function () { handleCertFile(els.certCameraInput); });
    if (els.certAlbumInput) els.certAlbumInput.addEventListener('change', function () { handleCertFile(els.certAlbumInput); });

    /* 언어 전환 (KO | EN) */
    Array.prototype.forEach.call(document.querySelectorAll('.lang-btn'), function (btn) {
      btn.addEventListener('click', function () {
        setLang(btn.getAttribute('data-lang'));
      });
    });

    /* 생년월일 → 미성년자 보호자 칸 */
    els.birthDate.addEventListener('change', updateMinorState);
    els.birthDate.addEventListener('input', updateMinorState);

    /* 장비 대여 여부 토글 → 3단계 화면 전환 */
    Array.prototype.forEach.call(document.querySelectorAll('input[name="equipment"]'), function (radio) {
      radio.addEventListener('change', function () {
        clearStepError(3);
        updateEquipmentMode();
      });
    });

    /* 스테퍼 클릭 */
    Array.prototype.forEach.call(document.querySelectorAll('.step-btn'), function (btn) {
      btn.addEventListener('click', function () {
        var n = Number(btn.dataset.goto);
        if (n <= state.maxStepReached) goToStep(n);
      });
    });

    els.nextBtn.addEventListener('click', handleNext);
    els.prevBtn.addEventListener('click', handlePrev);

    /* 동의서 3종 영역 생성 (숨김 상태에서 미리 만들어 둠) */
    buildGeneralStep();
    buildEquipmentStep();
    buildBoatStep();

    /* 2단계 서명 불러오기 (이벤트 위임) */
    document.addEventListener('click', function (e) {
      var clickEl = e.target;
      if (!clickEl || !clickEl.closest) return;
      var reuse = clickEl.closest('button[data-reuse-from]');
      if (reuse) {
        var srcKey = reuse.getAttribute('data-reuse-from');
        var src = state.pads[srcKey];
        var card = reuse.closest('.sign-card');
        if (src && src.hasInk && card) {
          var targetKey = card.getAttribute('data-pad');
          var target = state.pads[targetKey];
          if (target) {
            target.load(src.toDataURL(), function () {
              var st = card.querySelector('.pad-state');
              var isGuardian = /:guardian$/.test(targetKey);
              if (st) {
                st.textContent = isGuardian ? t('sign.reusedGuardian') : t('sign.reused');
                st.classList.add('is-signed');
              }
              setPadError(targetKey, '');
            });
          }
        }
        return;
      }
    });

    /* 결과 화면 버튼 */
    els.newRecordBtn.addEventListener('click', resetForm);
    els.printBtn.addEventListener('click', doPrint);
    els.downloadJsonBtn.addEventListener('click', downloadJson);

    /* 초기 상태 */
    ['gDate', 'eDate', 'bDate'].forEach(function (id) {
      var el = $(id);
      if (el) el.value = todaySeoul();
    });
    syncDiveYears();
    syncIdentityFills();
    updateMinorState();
    updateEquipmentMode();
    refreshReuseButtons();
    goToStep(1);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
