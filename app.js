/* ═══════════════════════════════════════════════════════════════
   스쿠버홀릭 제주 · SCUBA 투어 책임동의서 3종 (v1.0)
   - 4단계 위저드: ① 기본정보 & 투어 설정 → ② 일반 면책 → ③ 장비 대여 → ④ 선박 면책
   - 시트 전송: config.js 의 window.APP_CONFIG.APPS_SCRIPT_URL (비어 있으면 데모 모드)
   - 제출된 개인정보는 localStorage/sessionStorage 등에 저장하지 않습니다.
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ───────────── Config ───────────── */
  var CONFIG = (window.APP_CONFIG && typeof window.APP_CONFIG === 'object') ? window.APP_CONFIG : {};
  var APPS_SCRIPT_URL = typeof CONFIG.APPS_SCRIPT_URL === 'string' ? CONFIG.APPS_SCRIPT_URL.trim() : '';
  var IS_LIVE = /^https:\/\/script\.google\.com\//.test(APPS_SCRIPT_URL);
  var CONSENTS = (window.TOUR_CONSENTS && typeof window.TOUR_CONSENTS === 'object') ? window.TOUR_CONSENTS : null;

  /* ───────────── Constants ───────────── */
  var APP_VERSION = '1.0.0';
  var TOTAL_STEPS = 4;
  var REQUEST_TIMEOUT_MS = 30000;

  var INSTRUCTOR = '이명욱';
  var CENTER = '스쿠버홀릭';

  var STEP_LONG = [
    '기본정보 & 투어 설정',
    'SCUBA 일반 면책 및 위험 고지(가이드)',
    'SCUBA 장비 대여 동의서',
    'SCUBA 선박 여행 책임 면제'
  ];

  var GENERAL_CLAUSE_COUNT = 15;
  var EQUIPMENT_CLAUSE_COUNT = 9;
  var BOAT_CLAUSE_COUNT = 4;

  var RENTAL_ITEMS = ['BCD', '호흡기(레귤레이터)', '슈트', '오리발·마스크·스노클', '다이브 컴퓨터', '기타'];

  var FIELD_ORDER = [
    'nameKo', 'nameEn', 'birthDate', 'phone', 'email',
    'emergencyName', 'emergencyRelation', 'emergencyPhone',
    'certOrg', 'certLevel', 'certNumber',
    'diveStartYear', 'diveYears', 'diveCount', 'diveMaxDepth',
    'tourDate', 'boatName', 'captainName', 'privacyConsent'
  ];

  var SIMPLE_INPUTS = [
    'nameKo', 'nameEn', 'birthDate', 'phone', 'email',
    'emergencyName', 'emergencyRelation', 'emergencyPhone',
    'certOrg', 'certLevel', 'certNumber',
    'diveStartYear', 'diveCount', 'diveMaxDepth',
    'tourDate', 'boatName', 'captainName'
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
  var FILL_EMPTY = {
    name: '(1단계 성명)', agency: '(1단계 교육기관)', level: '(1단계 자격등급)', certNumber: '(1단계 자격번호)',
    startYear: '(1단계 시작연도)', years: '(자동 계산)', dives: '(1단계 횟수)', maxDepth: '(1단계 최대수심)',
    instructor: INSTRUCTOR, center: CENTER,
    tourDate: '(1단계 투어일자)', boat: '(1단계 선박명)', captain: '(1단계 선장)'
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
    psDocs: $('psDocs')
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
      if (!v) return '성명(한글)을 입력해 주세요.';
      if (v.length < 2) return '성명을 정확히 입력해 주세요.';
      if (!/^[가-힣A-Za-z\s·.-]+$/.test(v)) return '성명(한글)은 한글 또는 영문으로 입력해 주세요.';
      return '';
    },
    nameEn: function (v) {
      v = v.trim();
      if (!v) return '영문 성명을 입력해 주세요.';
      if (!/^[A-Za-z][A-Za-z .'-]*$/.test(v)) return '영문 성명은 영문으로 입력해 주세요. (예: Hong Gil Dong)';
      return '';
    },
    birthDate: function (v) {
      if (!v) return '생년월일을 선택해 주세요.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return '생년월일 형식이 올바르지 않습니다.';
      var d = new Date(v + 'T00:00:00');
      if (isNaN(d.getTime())) return '생년월일을 다시 확인해 주세요.';
      if (v > todaySeoul()) return '생년월일은 오늘 이후일 수 없습니다.';
      if (v < '1900-01-01') return '생년월일을 다시 확인해 주세요.';
      return '';
    },
    phone: function (v) {
      var d = digits(v);
      if (!d) return '연락처를 입력해 주세요.';
      if (!validPhoneDigits(d)) return '연락처를 정확히 입력해 주세요. (예: 010-1234-5678)';
      return '';
    },
    email: function (v) {
      v = v.trim();
      if (!v) return '이메일을 입력해 주세요.';
      if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(v)) return '이메일 형식을 확인해 주세요. (예: name@example.com)';
      return '';
    },
    emergencyName: function (v) {
      if (!v.trim()) return '비상연락처 성명을 입력해 주세요.';
      return '';
    },
    emergencyRelation: function (v) {
      if (!v.trim()) return '비상연락처와의 관계를 입력해 주세요.';
      return '';
    },
    emergencyPhone: function (v) {
      var d = digits(v);
      if (!d) return '비상연락처 전화를 입력해 주세요.';
      if (!validPhoneDigits(d)) return '비상연락처 전화를 정확히 입력해 주세요. (예: 010-1234-5678)';
      return '';
    },
    certOrg: function (v) {
      v = v.trim();
      if (!v) return '교육기관을 입력해 주세요. (예: PADI, SSI, CMAS)';
      if (v.length < 2) return '교육기관명을 정확히 입력해 주세요.';
      return '';
    },
    certLevel: function (v) {
      v = v.trim();
      if (!v) return '자격등급을 입력해 주세요. (예: Open Water Diver)';
      return '';
    },
    certNumber: function (v) {
      v = v.trim();
      if (!v) return '자격번호를 입력해 주세요.';
      if (!/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(v) || v.length < 2) return '자격번호를 영문·숫자로 정확히 입력해 주세요.';
      return '';
    },
    diveStartYear: function (v) {
      v = String(v).trim();
      if (!v) return '다이빙 시작 연도를 입력해 주세요. (예: 2020)';
      if (!/^\d{4}$/.test(v)) return '다이빙 시작 연도를 4자리 숫자로 입력해 주세요.';
      var y = Number(v);
      if (y < 1950) return '다이빙 시작 연도를 다시 확인해 주세요.';
      var ty = tourYear();
      if (y > ty) return '다이빙 시작 연도는 투어 연도(' + ty + ') 이후일 수 없습니다.';
      return '';
    },
    diveYears: function (v) {
      v = String(v).trim();
      if (!v) return '다이빙 경력이 자동 계산되지 않았습니다. 시작 연도와 투어 일자를 확인해 주세요.';
      var n = Number(v);
      if (!isFinite(n) || n < 1 || n > 80) return '다이빙 경력을 1~80년 사이로 확인해 주세요.';
      return '';
    },
    diveCount: function (v) {
      var s = String(v).trim();
      if (s === '') return '총 다이빙 횟수를 입력해 주세요.';
      var n = Number(s);
      if (!isFinite(n) || n < 0 || n > 20000 || Math.floor(n) !== n) return '총 다이빙 횟수를 0~20000 사이 정수로 입력해 주세요.';
      return '';
    },
    diveMaxDepth: function (v) {
      var s = String(v).trim();
      if (s === '') return '최대 수심을 입력해 주세요.';
      var n = Number(s);
      if (!isFinite(n) || n < 0 || n > 150) return '최대 수심을 0~150m 사이 숫자로 입력해 주세요.';
      return '';
    },
    tourDate: function (v) {
      if (!v) return '투어 일자를 선택해 주세요.';
      if (!validDateStr(v)) return '투어 일자 형식이 올바르지 않습니다.';
      if (!validTourDate(v)) return '투어 일자를 다시 확인해 주세요. (2000년 이후 ~ 3년 이내)';
      return '';
    },
    boatName: function (v) {
      if (!v.trim()) return '선박명을 입력해 주세요.';
      return '';
    },
    captainName: function (v) {
      if (!v.trim()) return '선장 성명을 입력해 주세요.';
      return '';
    },
    privacyConsent: function () {
      return els.privacyConsent.checked ? '' : '개인정보 수집·이용에 동의해 주세요.';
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
    els.errorSummaryTitle.textContent = '확인이 필요한 항목이 ' + keys.length + '개 있습니다.';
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

  /* ───────────── Fill tokens → inputs ───────────── */
  function fillValue(key) {
    if (key === 'instructor') return INSTRUCTOR;
    if (key === 'center') return CENTER;
    var src = FILL_SOURCES[key];
    if (!src) return '';
    return String(getValue(src) || '').trim();
  }

  function syncIdentityFills() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-fill]'), function (el) {
      var key = el.getAttribute('data-fill');
      var val = fillValue(key);
      if (!val) {
        el.textContent = FILL_EMPTY[key] || '(미입력)';
        el.classList.add('is-empty');
      } else {
        el.textContent = val;
        el.classList.remove('is-empty');
      }
    });
    if (els.minorHint) {
      if (state.minor) {
        els.minorHint.textContent = '생년월일 기준 만 18세 미만(미성년자)입니다 — 2~4단계 동의서에 보호자 성명·서명이 필요합니다.';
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
          text: val || FILL_EMPTY[part] || '(미입력)'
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
    return {
      name: p.nameKo, agency: p.certOrg, level: p.certLevel, certNumber: p.certNumber,
      startYear: String(p.diveStartYear), years: String(p.diveYears), dives: String(p.diveCount), maxDepth: String(p.diveMaxDepth),
      instructor: INSTRUCTOR, center: CENTER,
      tourDate: p.tourDate, boat: p.boatName, captain: p.captainName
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
    var canvas = h('canvas', { class: 'sign-canvas', 'aria-label': opts.title + ' 서명란' });
    var placeholder = h('span', { class: 'sign-placeholder', text: '여기에 손가락 또는 Apple Pencil로 서명해 주세요' });
    var stateEl = h('span', { class: 'pad-state', text: '아직 서명 전' });
    var errEl = h('p', { class: 'field-error js-err', role: 'alert', hidden: true });

    var actions = [];
    if (opts.reuseFrom) {
      actions.push(h('button', {
        type: 'button',
        class: 'btn-mini btn-reuse',
        dataset: { reuseFrom: opts.reuseFrom },
        text: opts.reuseLabel || '2단계 서명 그대로 불러오기'
      }));
    }
    actions.push(h('button', { type: 'button', class: 'btn-mini', dataset: { signClear: opts.padKey }, text: '다시 지우기' }));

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
      stateEl.textContent = pad.hasInk ? '서명됨' : '아직 서명 전';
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
      btn.title = ok ? '2단계에서 서명한 그대로 불러옵니다.' : '2단계에서 먼저 서명해 주세요.';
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
    var row = makeAgreeRow(id, '', { label: agreeLabel || '위 조항에 동의합니다.' });
    return h('div', { class: 'consent-item', dataset: { clause: id } }, body, row);
  }

  var IDENTITY_LABELS = {
    name: '참가자', agency: '교육기관', level: '자격등급', certNumber: '자격번호',
    startYear: '시작연도', years: '경력', dives: '다이빙', maxDepth: '최대수심',
    instructor: '강사', center: '센터', tourDate: '투어일자', boat: '선박', captain: '선장'
  };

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
      placeholder: '보호자 성명',
      autocomplete: 'off',
      dataset: { guardianName: docKey }
    });
    var wrap = h('div', { class: 'guardian-block', dataset: { guardian: docKey }, hidden: true },
      h('div', { class: 'notice notice-guardian' },
        h('strong', { text: '미성년자(만 18세 미만) — 보호자 성명·서명이 필요합니다.' }),
        h('span', { text: '1단계 생년월일 기준으로 자동 표시되었습니다. 모든 동의서에 동일하게 적용됩니다.' })
      ),
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'guardian-' + docKey }, '보호자 성명', h('span', { class: 'req', text: '*' })),
        input
      ),
      makeSignCard({
        padKey: docKey + ':guardian',
        title: '보호자 서명',
        reuseFrom: docKey === 'general' ? null : 'general:guardian',
        reuseLabel: '2단계 보호자 서명 그대로 불러오기'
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
      h('label', { class: 'field-label', for: docKey + 'Date' }, label || '서명 날짜', h('span', { class: 'req', text: '*' })),
      input,
      h('p', { class: 'field-hint', text: '오늘 날짜가 자동으로 입력됩니다. 실제 서명 날짜로 수정할 수 있습니다.' }),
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
    card.appendChild(h('p', { class: 'doc-lead', text: '서명하기 전에 주의 깊게 읽고 모든 빈칸을 채우십시오.' }));
    card.appendChild(h('div', { class: 'doc-text', text: d.notice }));
    card.appendChild(makeIdentityStrip(['name', 'tourDate', 'boat', 'captain', 'instructor', 'center']));

    card.appendChild(makeMasterRow('generalAll', '15개 조항 전체 동의'));

    var list = h('div', { class: 'consent-list-flat', id: 'generalClauses' });
    for (var i = 0; i < GENERAL_CLAUSE_COUNT; i++) {
      list.appendChild(makeClauseItem('gClause' + i, i, d.clauses[i], i === 0 ? '위 주의사항을 읽고 확인했습니다.' : '위 조항에 동의합니다.'));
    }
    card.appendChild(list);

    card.appendChild(makeSignCard({ padKey: 'general:participant', title: '참가자 서명 · 일반 면책 및 위험 고지' }));
    card.appendChild(buildDateField('g', '서명 날짜'));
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
    card.appendChild(h('p', { class: 'doc-lead', text: '서명하기 전에 주의 깊게 읽고 모든 빈칸을 채우십시오.' }));
    card.appendChild(makeIdentityStrip(['name', 'tourDate', 'boat', 'instructor', 'center']));

    card.appendChild(h('div', { class: 'doc-subhead', text: '대여 장비 품목' }));
    card.appendChild(h('p', { class: 'field-hint', text: '스쿠버홀릭 제주에서 대여받은 장비를 모두 선택해 주세요. (복수 선택)' }));
    var grid = h('div', { class: 'rental-grid', id: 'rentalItems', role: 'group', 'aria-label': '대여 장비 품목' });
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
      h('label', { class: 'field-label', for: 'rentalOther' }, '기타 대여 품목'),
      h('input', { class: 'input rental-other-input', type: 'text', id: 'rentalOther', maxlength: '60', placeholder: '예: 웨이트벨트, 수중랜턴', autocomplete: 'off', 'aria-describedby': 'err-rentalOther' }),
      h('p', { class: 'field-error', id: 'err-rentalOther', role: 'alert', hidden: true })
    );
    card.appendChild(otherWrap);

    card.appendChild(h('div', { class: 'doc-subhead', text: '동의 조항' }));
    card.appendChild(makeMasterRow('equipmentAll', '9개 조항 전체 동의'));

    var list = h('div', { class: 'consent-list-flat', id: 'equipmentClauses' });
    for (var i = 0; i < EQUIPMENT_CLAUSE_COUNT; i++) {
      list.appendChild(makeClauseItem('eClause' + i, i, d.clauses[i], '위 조항에 동의합니다.'));
    }
    card.appendChild(list);

    card.appendChild(makeSignCard({
      padKey: 'equipment:participant',
      title: '참여자 서명 · 장비 대여 동의서',
      reuseFrom: 'general:participant',
      reuseLabel: '2단계 서명 그대로 불러오기'
    }));
    card.appendChild(buildDateField('e', '서명 날짜'));
    card.appendChild(makeGuardianBlock('equipment'));
    rental.appendChild(card);

    /* ── 개인 장비 지참: 대여 없음 확인 ── */
    var personal = h('div', { class: 'equip-panel', id: 'equipmentPersonal', hidden: true });
    var pcard = h('div', { class: 'card doc-card personal-card' });
    pcard.appendChild(h('h3', { class: 'doc-title', text: '장비 대여 없음 확인' }));
    pcard.appendChild(h('p', { class: 'doc-lead', text: '개인 장비 지참 선택 — 장비 대여 동의서 대상이 아닙니다.' }));
    pcard.appendChild(h('div', { class: 'doc-text', text: '1단계에서 「개인 장비 지참」을 선택하셨습니다. 이번 투어에서는 스쿠버홀릭 제주의 장비를 대여하지 않으므로 「SCUBA 장비 대여 동의서」를 작성하지 않고 아래 확인만으로 대신합니다.' }));
    pcard.appendChild(makeIdentityStrip(['name', 'tourDate', 'boat']));
    pcard.appendChild(makeAgreeRow('eNoRental', '', { label: '이번 투어에서 대여 장비를 사용하지 않으며(개인 장비 지참), 장비 대여 동의서 대상이 아님을 확인합니다.' }));
    pcard.appendChild(h('p', { class: 'personal-note', text: '장비를 대여(렌탈)로 바꾸려면 1단계의 「장비 대여 함」을 선택해 주세요. A4 인쇄에는 「장비 대여 없음 확인」으로 함께 묶여 출력됩니다.' }));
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
      lead.textContent = rentalMode
        ? '장비 대여 동의서·면책 및 위험 가정 인식 동의서 — 대여 품목을 고르고 9개 조항에 동의·서명합니다.'
        : '개인 장비 지참 선택 — 대여 장비가 없어 「장비 대여 없음 확인」만 체크하면 됩니다.';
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
    card.appendChild(h('p', { class: 'doc-lead', text: '서명하기 전에 주의 깊게 읽고 모든 빈칸을 채우십시오.' }));
    card.appendChild(h('div', { class: 'doc-text', text: d.notice }));
    card.appendChild(makeIdentityStrip(['name', 'tourDate', 'boat', 'captain', 'instructor']));

    card.appendChild(makeMasterRow('boatAll', '4개 조항 전체 동의'));

    var list = h('div', { class: 'consent-list-flat', id: 'boatClauses' });
    for (var i = 0; i < BOAT_CLAUSE_COUNT; i++) {
      list.appendChild(makeClauseItem('bClause' + i, i, d.clauses[i], '위 조항에 동의합니다.'));
    }
    card.appendChild(list);

    card.appendChild(makeSignCard({
      padKey: 'boat:participant',
      title: '참가자 서명 · 선박 여행 책임 면제',
      reuseFrom: 'general:participant',
      reuseLabel: '2단계 서명 그대로 불러오기'
    }));
    card.appendChild(buildDateField('b', '서명 날짜'));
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
    e.title.textContent = '확인이 필요한 항목이 ' + messages.length + '개 있습니다.';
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
      msgs.push(label + '를 해 주세요.');
      setPadError(padKey, label + '가 필요합니다.');
    }
  }

  function guardDate(msgs, docKey, labelEl) {
    var input = $(docKey + 'Date');
    var field = input ? input.closest('.field') : null;
    var errEl = field ? field.querySelector('.js-err') : null;
    if (!input || !validSignDate(input.value)) {
      msgs.push((labelEl || '서명 날짜') + '를 올바르게 입력해 주세요.');
      if (input) input.classList.add('is-invalid');
      if (errEl) { errEl.textContent = '오늘 이전의 올바른 날짜를 입력해 주세요.'; errEl.hidden = false; }
      return false;
    }
    return true;
  }

  function guardGuardian(msgs, docKey, labelPrefix) {
    if (!state.minor) return;
    var nameInput = $('guardian-' + docKey);
    if (!nameInput || !nameInput.value.trim()) {
      msgs.push(labelPrefix + ' 보호자 성명을 입력해 주세요.');
      if (nameInput) nameInput.classList.add('is-invalid');
    }
    guardSignature(msgs, docKey + ':guardian', labelPrefix + ' 보호자 서명');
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
    if (missing.length) msgs.push('일반 면책 조항 ' + missing.length + '개에 아직 동의하지 않았습니다. (번호: ' + missing.join(', ') + ')');

    guardSignature(msgs, 'general:participant', '참가자 서명');
    guardDate(msgs, 'g', '서명 날짜');
    guardGuardian(msgs, 'general', '일반 면책 동의서');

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
          name = other ? ('기타(' + other + ')') : '기타';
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
        pMsgs.push('「대여 장비 없음 확인」에 체크해 주세요.');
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
      msgs.push('대여받은 장비 품목을 하나 이상 선택해 주세요.');
      var g = $('rentalItems');
      if (g) g.classList.add('is-invalid');
    }
    var otherCb = $('rent' + (RENTAL_ITEMS.length - 1));
    var otherInput = $('rentalOther');
    if (otherCb && otherCb.checked && otherInput && !otherInput.value.trim()) {
      msgs.push('기타 대여 품목을 입력해 주세요.');
      var oErr = $('err-rentalOther');
      if (oErr) { oErr.textContent = '기타 대여 품목을 입력해 주세요.'; oErr.hidden = false; }
      if (otherInput) otherInput.classList.add('is-invalid');
    }

    var missing = [];
    for (var i = 0; i < EQUIPMENT_CLAUSE_COUNT; i++) {
      var cb = $('eClause' + i);
      if (!cb || !cb.checked) { missing.push(i + 1); if (cb) markRowInvalid('eClause' + i); }
    }
    if (missing.length) msgs.push('장비 대여 동의서 조항 ' + missing.length + '개에 아직 동의하지 않았습니다. (번호: ' + missing.join(', ') + ')');

    guardSignature(msgs, 'equipment:participant', '참여자 서명');
    guardDate(msgs, 'e', '서명 날짜');
    guardGuardian(msgs, 'equipment', '장비 대여 동의서');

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
    if (missing.length) msgs.push('선박 면책 조항 ' + missing.length + '개에 아직 동의하지 않았습니다. (번호: ' + missing.join(', ') + ')');

    guardSignature(msgs, 'boat:participant', '참가자 서명');
    guardDate(msgs, 'b', '서명 날짜');
    guardGuardian(msgs, 'boat', '선박 면책 동의서');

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
      els.stepStatus.textContent = state.step + ' / ' + TOTAL_STEPS + ' 단계 · ' + STEP_LONG[state.step - 1];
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
      phone: formatPhone(getValue('phone')),
      email: getValue('email').trim(),
      emergencyName: getValue('emergencyName').trim(),
      emergencyRelation: getValue('emergencyRelation').trim(),
      emergencyPhone: formatPhone(getValue('emergencyPhone')),
      certOrg: getValue('certOrg').trim(),
      certLevel: getValue('certLevel').trim(),
      certNumber: getValue('certNumber').trim(),
      diveStartYear: numOrEmpty(getValue('diveStartYear')),
      diveYears: numOrEmpty(getValue('diveYears')),
      diveCount: numOrEmpty(getValue('diveCount')),
      diveMaxDepth: numOrEmpty(getValue('diveMaxDepth')),
      tourDate: getValue('tourDate'),
      boatName: getValue('boatName').trim(),
      captainName: getValue('captainName').trim(),
      instructor: INSTRUCTOR,
      center: CENTER,
      equipment: equipment,
      privacyConsent: !!els.privacyConsent.checked,
      consentAt: els.privacyConsent.checked ? new Date().toISOString() : '',
      meta: {
        form: 'SCUBA 투어 책임동의서 + 동의서 3종 (기밀사항)',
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
    els.submitLabel.textContent = on ? '전송 중…' : '동의서 3종 제출하기';
  }

  function hideSubmitError() {
    els.submitError.hidden = true;
  }

  function showSubmitError(detail) {
    els.submitErrorText.textContent = '인터넷 연결을 확인한 뒤 다시 제출해 주세요. 입력한 내용은 이 화면에 그대로 남아 있습니다.' + (detail ? ' (' + detail + ')' : '');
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
      catch (e) { throw new Error('서버 응답을 해석할 수 없습니다.'); }
    }).catch(function (err) {
      if (err && err.name === 'AbortError') throw new Error('응답 시간 초과');
      throw err;
    }).finally(function () {
      if (timer) clearTimeout(timer);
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
        throw new Error((res && res.error) ? String(res.error) : '서버가 저장을 거부했습니다.');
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
    if (!e.rental) return '개인 장비 지참 (대여 없음 확인)';
    var names = e.rentalItemNames || [];
    return '장비 대여 함' + (names.length ? ' · ' + names.join(', ') : '');
  }

  function summaryItems(r) {
    var p = r.payload;
    var c = r.consents || {};
    var minorTxt = p.minor ? ' · 미성년자(보호자 서명 포함)' : '';
    return [
      ['01 성명 (한글)', maskName(p.nameKo)],
      ['02 영문 성명', maskEnglishName(p.nameEn)],
      ['03 생년월일', maskBirth(p.birthDate) + ' (만 ' + p.age + '세' + minorTxt + ')'],
      ['04 연락처', maskPhone(p.phone)],
      ['05 이메일', maskEmail(p.email)],
      ['06 비상연락처', maskName(p.emergencyName) + ' (' + p.emergencyRelation + ') · ' + maskPhone(p.emergencyPhone)],
      ['07 다이버 자격', p.certOrg + ' · ' + p.certLevel + ' · No. ' + maskCertNumber(p.certNumber)],
      ['08 다이빙 경력', p.diveStartYear + '년 시작 · ' + p.diveYears + '년 · ' + p.diveCount + '회 · 최대 ' + p.diveMaxDepth + 'm'],
      ['09 투어 일자', p.tourDate],
      ['10 선박 / 선장', p.boatName + ' / ' + p.captainName],
      ['11 장비', equipmentSummaryText(c)]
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
    var minorNote = g.minor ? ' · 미성년자 보호자 서명 포함' : '';

    if (els.docChecklist) {
      els.docChecklist.textContent = '';
      var items = [
        {
          title: 'SCUBA 일반 면책 및 위험 고지(가이드)',
          meta: '15개 조항 동의 · 전자서명 · 서명일 ' + (g.signDate || '-') + minorNote
        },
        e.rental
          ? {
            title: 'SCUBA 장비 대여 동의서 · 면책 및 위험 가정 인식 동의서',
            meta: '대여 품목: ' + ((e.rentalItemNames || []).join(', ') || '-') + ' · 9개 조항 동의 · 전자서명 · 서명일 ' + (e.signDate || '-') + minorNote
          }
          : {
            title: '장비 대여 없음 확인 (개인 장비 지참)',
            meta: '대여 장비 없음 확인 완료 — 장비 대여 동의서 대상 아님 (서명 생략)'
          },
        {
          title: 'SCUBA 선박 여행 및 스쿠버 다이빙 책임 면제 동의서',
          meta: '선박 ' + r.payload.boatName + ' / 선장 ' + r.payload.captainName + ' · 4개 조항 동의 · 전자서명 · 서명일 ' + (b.signDate || '-') + minorNote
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
          els.resultPartialText.textContent = '서버 응답에 동의서 저장 결과가 없습니다. A4 인쇄 / PDF로 보관해 주세요.';
        } else if (sc.failed && sc.failed.length) {
          els.resultPartial.hidden = false;
          els.resultPartialText.textContent = '저장된 항목: ' + (sc.saved || []).join(', ') + ' · 실패: ' + sc.failed.map(function (f) { return f.key + ' (' + f.error + ')'; }).join(', ');
        } else {
          els.resultPartial.hidden = true;
        }
      } else {
        els.resultPartial.hidden = true;
      }
    }
  }

  function showResult() {
    var r = state.result;
    if (!r) return;

    els.form.hidden = true;
    els.demoBanner.hidden = true;
    els.resultView.hidden = false;
    window.scrollTo(0, 0);

    if (r.mode === 'live') {
      var sc = r.serverConsents;
      var consentSaved = !!sc && (!sc.failed || sc.failed.length === 0);
      els.resultIcon.classList.remove('is-demo');
      els.resultMode.classList.remove('is-demo');
      els.resultNotice.hidden = true;
      if (consentSaved) {
        els.resultMode.textContent = '3종 서류 시트 전송 완료';
        els.resultTitle.textContent = '제출이 완료되었습니다';
        els.resultSub.textContent = '투어 참가 정보와 책임동의서 3종이 안전하게 접수되었습니다. 담당 강사가 확인 후 연락드립니다.';
      } else {
        els.resultMode.textContent = '일부 서류 시트 저장 완료';
        els.resultTitle.textContent = '접수가 접수되었습니다';
        els.resultSub.textContent = '참가 정보는 시트에 저장되었습니다. 저장되지 못한 동의서 항목은 아래 안내를 확인하고 A4 인쇄 / PDF로 보관해 주세요.';
      }
    } else {
      els.resultIcon.classList.add('is-demo');
      els.resultMode.classList.add('is-demo');
      els.resultMode.textContent = '데모(미리보기) 모드';
      els.resultTitle.textContent = '미리보기 제출 내역이 정리되었습니다';
      els.resultSub.textContent = '아직 Google 시트에 연결되지 않아 서버로 전송되지 않았습니다. 아래에서 제출 내역을 확인하고 JSON 또는 A4 인쇄(PDF)로 저장할 수 있습니다.';
      els.resultNotice.hidden = false;
    }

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
    var minorTxt = p.minor ? ' (미성년자)' : '';
    return [
      {
        title: '참가자 정보',
        rows: [
          ['01', '성명', p.nameKo + ' / ' + p.nameEn],
          ['02', '생년월일', p.birthDate + ' (만 ' + p.age + '세' + minorTxt + ')'],
          ['03', '연락처', p.phone],
          ['04', '이메일', p.email]
        ]
      },
      {
        title: '비상연락처',
        rows: [
          ['05', '성명 · 관계', p.emergencyName + ' (' + p.emergencyRelation + ')'],
          ['06', '전화', p.emergencyPhone]
        ]
      },
      {
        title: '다이버 자격·경력',
        rows: [
          ['07', '교육기관', p.certOrg],
          ['08', '자격등급', p.certLevel],
          ['09', '자격번호', p.certNumber],
          ['10', '다이빙 시작', p.diveStartYear + '년도 부터 · ' + p.diveYears + '년 동안'],
          ['11', '다이빙 횟수', p.diveCount + '회'],
          ['12', '최대 수심', p.diveMaxDepth + 'm']
        ]
      },
      {
        title: '투어 정보',
        rows: [
          ['13', '투어 일자', p.tourDate],
          ['14', '선박명', p.boatName],
          ['15', '선장', p.captainName],
          ['16', '강사 · 센터', INSTRUCTOR + ' · ' + CENTER],
          ['17', '장비 대여 여부', e.rental ? '장비 대여 함' : '개인 장비 지참'],
          ['18', '대여 품목', e.rental ? ((e.rentalItemNames || []).join(', ') || '-') : '없음 (대여 없음 확인)']
        ]
      },
      {
        title: '제출 서류 3종',
        rows: [
          ['19', '1/3 일반 면책', 'SCUBA 일반 면책 및 위험 고지(가이드) — 15개 조항 동의 · 서명일 ' + ((c.general || {}).signDate || '-')],
          ['20', '2/3 장비 대여', e.rental
            ? ('SCUBA 장비 대여 동의서 — 대여 품목: ' + ((e.rentalItemNames || []).join(', ') || '-') + ' · 서명일 ' + (e.signDate || '-'))
            : '장비 대여 없음 확인 (개인 장비 지참) — 서명 생략'],
          ['21', '3/3 선박 면책', 'SCUBA 선박 여행 책임 면제 동의서 — 선박 ' + p.boatName + ' / 선장 ' + p.captainName + ' · 서명일 ' + ((c.boat || {}).signDate || '-')]
        ]
      }
    ];
  }

  function renderPrintSheet(r) {
    var p = r.payload;
    els.psId.textContent = r.id;
    els.psTime.textContent = r.timestamp;
    els.psMode.textContent = r.mode === 'live' ? 'Google 시트 전송 완료' : '데모(미리보기) — 시트 미전송';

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

    els.psConsent.textContent = '개인정보 수집·이용 동의: ' + (p.privacyConsent ? '동의함' : '미동의')
      + ' · 동의 시각 ' + r.timestamp
      + ' · 수집 항목: 성명, 생년월일, 연락처, 이메일, 비상연락처, 다이버 자격·경력, 투어 일자·선박·선장, 장비 대여 여부·품목, SCUBA 책임동의서 3종';
  }

  function psSigBox(label, dataUrl, extra) {
    var box = h('div', { class: 'ps-sig' });
    box.appendChild(h('span', { class: 'ps-sig-label', text: label }));
    if (dataUrl) {
      box.appendChild(h('img', { src: dataUrl, alt: label + ' 서명' }));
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
        h('th', { class: 'qn', text: '번호' }),
        h('th', { text: '조항' }),
        h('th', { class: 'qn', text: '동의' })
      ))
    );
    var tb = h('tbody');
    clauses.forEach(function (t, i) {
      var agreed = !!(agreedArr && agreedArr[i]);
      tb.appendChild(h('tr', {},
        h('td', { class: 'qn', text: String(i + 1) }),
        h('td', { text: resolveTokens(t, vals) }),
        h('td', { class: 'c' + (agreed ? '' : ' yes'), text: agreed ? '동의' : '미동의' })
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
    var name = p.nameKo;
    var birth = p.birthDate;
    var minor = p.minor;
    var minorText = minor ? ' · 미성년자 (보호자 서명 포함)' : '';
    var vals = newTokenValues(p);

    function sigRow(participantPng, signDate, guardianName, guardianPng, participantLabel) {
      var row = h('div', { class: 'ps-sig-row' });
      if (participantPng) row.appendChild(psSigBox(participantLabel || '참가자 서명', participantPng, signDate));
      if (minor && guardianPng) row.appendChild(psSigBox('보호자 서명', guardianPng, guardianName));
      return row;
    }

    /* 1) SCUBA 일반 면책 및 위험 고지(가이드) */
    (function () {
      var d = CONSENTS.general;
      var x = c.general || {};
      var sec = h('section', { class: 'ps-doc ps-doc-general' });
      sec.appendChild(psDocHead('SCUBA 투어 책임동의서 · 1/3', d.docTitle,
        '성명: ' + name + ' (' + p.nameEn + ') · 생년월일: ' + birth + minorText + ' · 자격: ' + p.certOrg + ' ' + p.certLevel + ' (No. ' + p.certNumber + ') · 투어일자: ' + p.tourDate + ' · 선박: ' + p.boatName + ' / 선장: ' + p.captainName + ' · 강사: ' + INSTRUCTOR + ' · 센터: ' + CENTER + ' · 서명일: ' + (x.signDate || '-')));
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
        sec.appendChild(psDocHead('SCUBA 투어 책임동의서 · 2/3', d.docTitle,
          '성명: ' + name + ' · 생년월일: ' + birth + minorText + ' · 투어일자: ' + p.tourDate + ' · 선박: ' + p.boatName + ' · 강사: ' + INSTRUCTOR + ' · 센터: ' + CENTER + ' 제주 · 서명일: ' + (x.signDate || '-')));
        sec.appendChild(h('p', { class: 'ps-doc-sub', text: '대여 장비 품목' }));
        var ul = h('ul', { class: 'ps-doc-list' });
        (x.rentalItemNames || []).forEach(function (n) { ul.appendChild(h('li', { text: n })); });
        sec.appendChild(ul);
        sec.appendChild(psClauseTable(d.clauses.slice(0, EQUIPMENT_CLAUSE_COUNT), x.clauses, vals));
        sec.appendChild(sigRow(x.signaturePng, x.signDate, x.guardianName, x.guardianSignaturePng, d.sigLabel));
      } else {
        sec.appendChild(psDocHead('SCUBA 투어 책임동의서 · 2/3', '장비 대여 없음 확인',
          '성명: ' + name + ' · 생년월일: ' + birth + minorText + ' · 투어일자: ' + p.tourDate + ' · 선박: ' + p.boatName));
        sec.appendChild(h('div', { class: 'ps-confirm-box' },
          h('strong', { text: '개인 장비 지참 — 대여 장비 없음 확인' }),
          h('p', { text: '1단계에서 「개인 장비 지참」을 선택했습니다. 이번 투어에서는 스쿠버홀릭 제주의 장비를 대여하지 않으므로 「SCUBA 장비 대여 동의서」를 작성하지 않고, 이 확인으로 대신합니다.' })
        ));
        sec.appendChild(h('p', { class: 'ps-doc-sign-note', text: '확인 결과: ' + (x.noRentalConfirm ? '대여 장비 없음 확인함' : '미확인') + ' · 확인일: ' + (p.tourDate || '-') + ' · 대여 장비가 없어 서명은 생략합니다.' }));
      }
      root.appendChild(sec);
    })();

    /* 3) SCUBA 선박 여행 및 스쿠버 다이빙 책임 면제 동의서 */
    (function () {
      var d = CONSENTS.boat;
      var x = c.boat || {};
      var sec = h('section', { class: 'ps-doc ps-doc-boat' });
      sec.appendChild(psDocHead('SCUBA 투어 책임동의서 · 3/3', d.docTitle,
        '성명: ' + name + ' (' + p.nameEn + ') · 생년월일: ' + birth + minorText + ' · 투어일자: ' + p.tourDate + ' · 선박: ' + p.boatName + ' · 선장: ' + p.captainName + ' · 강사: ' + INSTRUCTOR + ' · 서명일: ' + (x.signDate || '-')));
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
      form: 'SCUBA 투어 책임동의서 + 동의서 3종 (기밀사항)',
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
    a.download = 'SCUBA_투어동의서_' + r.id + '.json';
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
    var bn = $('boatName'); if (bn) bn.value = '더타라';
    var cn = $('captainName'); if (cn) cn.value = '김성일';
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
     Event wiring
     ═══════════════════════════════════════════════════════════════ */
  function init() {
    els.demoBanner.hidden = IS_LIVE;

    try {
      els.birthDate.max = todaySeoul();
      els.birthDate.min = '1900-01-01';
      $('tourDate').value = todaySeoul();
      $('tourDate').min = '2000-01-01';
    } catch (e) { /* ignore */ }
    try {
      var limit = new Date();
      limit.setFullYear(limit.getFullYear() + 3);
      $('tourDate').max = seoulParts(limit).year + '-' + seoulParts(limit).month + '-' + seoulParts(limit).day;
    } catch (e2) { /* ignore */ }

    els.form.addEventListener('submit', handleSubmit);

    ['phone', 'emergencyPhone'].forEach(function (id) {
      var input = $(id);
      input.addEventListener('input', function () {
        var before = input.value;
        var after = formatPhone(before);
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
        if (input.getAttribute('aria-invalid') === 'true' && !validateOne(id)) clearFieldError(id);
      });
    });

    els.privacyConsent.addEventListener('change', function () {
      if (els.privacyConsent.checked) clearFieldError('privacyConsent');
    });

    /* 이름·이메일·자격·투어 정보 → 동의서 빈칸 자동 연동 */
    ['nameKo', 'email', 'certOrg', 'certLevel', 'certNumber', 'diveStartYear', 'diveCount', 'diveMaxDepth', 'tourDate', 'boatName', 'captainName'].forEach(function (id) {
      var input = $(id);
      if (input) input.addEventListener('input', function () { syncIdentityFills(); });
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
      var t = e.target;
      if (!t || !t.closest) return;
      var reuse = t.closest('button[data-reuse-from]');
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
                st.textContent = isGuardian ? '2단계 보호자 서명을 불러왔습니다' : '2단계 서명을 불러왔습니다';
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
