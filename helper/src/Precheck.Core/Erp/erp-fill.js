// 이 파일은 `npm run erp-fill:build`(scripts/build-erp-fill.mjs)가 erp-fill/src에서 만든다. 손으로 고치지 않는다.
var sskErpFillStart = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // erp-fill/src/main.ts
  var main_exports = {};
  __export(main_exports, {
    AUTO_TEXT: () => AUTO_TEXT,
    OPENING_MS: () => OPENING_MS,
    REPORT_WHY: () => REPORT_WHY,
    WATCH_MS: () => WATCH_MS,
    sskErpFillStart: () => sskErpFillStart,
    startPage: () => startPage
  });

  // src/lib/erp/fillJob.ts
  var ERP_URL = "https://erp.minesolution.com/h/closing";
  var MAX_FILL_CELLS = 300;
  var MAX_FILL_DAYS = 366;
  var MAX_ID = 64;
  var MAX_HOSPITAL = 60;
  var MAX_NAME = 40;
  var VALUE = /^-?[0-9]{1,15}$/;
  var DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
  var CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
  function isRec(v) {
    return typeof v === "object" && v !== null && !Array.isArray(v);
  }
  function hasOnly(v, keys) {
    const own = Object.keys(v);
    return own.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(v, key));
  }
  function isText(v, max) {
    return typeof v === "string" && v.length <= max && v.trim() !== "" && !CONTROL.test(v);
  }
  function isDate(v) {
    if (typeof v !== "string" || v.length !== 10 || !DATE.test(v)) return false;
    const [y, m, d] = v.split("-").map(Number);
    if (y < 1900 || m < 1 || m > 12 || d < 1) return false;
    const leap = y % 4 === 0 && y % 100 !== 0 || y % 400 === 0;
    return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  }
  function isValue(v) {
    return v === null || typeof v === "string" && v.length <= 16 && VALUE.test(v) && !CONTROL.test(v);
  }
  function readWhere(v) {
    if (!isRec(v)) return null;
    if (v.j === 1 && hasOnly(v, ["j", "box", "row"])) {
      return isText(v.box, MAX_NAME) && isText(v.row, MAX_NAME) ? { j: 1, box: v.box, row: v.row } : null;
    }
    if (v.j === 2 && hasOnly(v, ["j", "card", "row", "col"])) {
      return isText(v.card, MAX_NAME) && isText(v.row, MAX_NAME) && isText(v.col, MAX_NAME) ? { j: 2, card: v.card, row: v.row, col: v.col } : null;
    }
    if (v.j === 2 && hasOnly(v, ["j", "field"])) return isText(v.field, MAX_NAME) ? { j: 2, field: v.field } : null;
    return null;
  }
  function whereKey(where) {
    if (where.j === 1) return JSON.stringify([1, where.box, where.row]);
    return JSON.stringify("field" in where ? [2, where.field] : [2, where.card, where.row, where.col]);
  }
  function readFillJob(raw) {
    if (!isRec(raw) || !hasOnly(raw, ["v", "id", "hospital", "source", "madeAt", "cells", "days"])) return null;
    const { v, id, hospital, source, madeAt } = raw;
    if (v !== 1 || !isText(id, MAX_ID) || !isText(hospital, MAX_HOSPITAL)) return null;
    if (source !== "bit" && source !== "uisarang") return null;
    if (typeof madeAt !== "number" || !Number.isSafeInteger(madeAt) || madeAt < 0) return null;
    if (!Array.isArray(raw.cells) || raw.cells.length < 1 || raw.cells.length > MAX_FILL_CELLS) return null;
    const cells = [];
    const seen = /* @__PURE__ */ new Set();
    for (const item of raw.cells) {
      const where = readWhere(item);
      if (where === null || seen.has(whereKey(where))) return null;
      seen.add(whereKey(where));
      cells.push(where);
    }
    if (!Array.isArray(raw.days) || raw.days.length < 1 || raw.days.length > MAX_FILL_DAYS) return null;
    const days = [];
    for (const item of raw.days) {
      if (!isRec(item) || !hasOnly(item, ["date", "zero", "values"])) return null;
      const { date, zero, values } = item;
      if (!isDate(date) || typeof zero !== "boolean") return null;
      if (days.length > 0 && date <= days[days.length - 1].date) return null;
      if (!Array.isArray(values) || values.length !== cells.length || !values.every(isValue)) return null;
      days.push({ date, zero, values: [...values] });
    }
    return { v: 1, id, hospital, source, madeAt, cells, days };
  }

  // erp-fill/src/rangeView.ts
  var LIST_MAX = 10;
  var PLACES_MAX = 5;
  var KEPT_MAX = 5;
  var TITLE = "웹앱 숫자 채우기";
  function count(n) {
    return n.toLocaleString("ko-KR");
  }
  var AUTO_TEXT = "ERP 자동 마감이 채우는 중이에요. 끝날 때까지 이 창은 그대로 두세요.";
  var RANGE_TEXT = {
    /** 머리 작은 글(.pt) */
    head: {
      login: TITLE,
      elsewhere: TITLE,
      scanning: `${TITLE} · 살펴보는 중`,
      confirm: `${TITLE} · 확인`,
      running: `${TITLE} · 저장 중`,
      stopped: `${TITLE} · 멈춤`,
      blocked: `${TITLE} · 멈춤`,
      end: `${TITLE} · 끝`
    },
    close: "닫기",
    resume: "이어서 하기",
    login: {
      lead: "로그인하면 이어 가요.",
      hospital: (name) => `${name} 숫자예요. ERP도 같은 병원으로 로그인해 주세요.`
    },
    elsewhere: { lead: "마감일지 화면을 열면 이어 가요.", open: "마감일지 열기" },
    scanning: {
      lead: "기간 안 날을 살펴보는 중이에요.",
      count: (total, done) => `${count(total)}일 중 ${count(done)}일`,
      help: "아직 아무 칸도 바꾸지 않아요.",
      cancel: "그만두기"
    },
    confirm: {
      lead: (period, s) => `${period} 중 ${count(s)}일을 웹앱 숫자로 덮어쓰고 저장해요.`,
      /** 하루뿐 */
      leadOne: (period) => `${period}을 웹앱 숫자로 덮어쓰고 저장해요.`,
      /** 채울 날이 없음 */
      none: (period) => `${period}에는 채울 날이 없어요.`,
      hospital: (name) => `${name} 숫자예요. 이 ERP 화면이 같은 병원인지 확인해 주세요.`,
      fresh: (n) => `새로 채울 날 ${count(n)}일`,
      written: (m, a, b, list) => `이미 적어 둔 날 ${count(m)}일 — 작성중 ${count(a)}일 · 확정 ${count(b)}일 (${list})`,
      unloaded: (u, list) => `확인하지 못한 날 ${count(u)}일 — 채울 때 다시 불러와요 (${list})`,
      zero: (z, list) => `진료 0건이라 건너뛸 날 ${count(z)}일 (${list})`,
      empty: (z, list) => `넣을 숫자가 없어 건너뛸 날 ${count(z)}일 (${list})`,
      overwrite: (m) => `이미 적어 둔 ${count(m)}일도 웹앱 숫자로 바뀌어요.`,
      /** 확정한 날이 있으면 overwrite 뒤에 붙는다 */
      confirmedToo: " 확정한 날도 바뀌어요.",
      saves: "날마다 ERP의 '전체 저장'과 '일일 상세 저장'을 도우미가 눌러요. 상태(작성중 · 확정)는 그대로 둬요.",
      stay: "도는 동안 이 창을 닫거나 다른 화면으로 옮기지 마세요.",
      start: "덮어쓰고 저장 시작"
    },
    running: {
      lead: (s, k) => `${count(s)}일 중 ${count(k)}일 저장했어요.`,
      now: (day) => `지금: ${day} 채우는 중`,
      help: "[멈추기]를 누르면 지금 날까지 저장하고 멈춰요. 멈춘 뒤 다시 시작하면 남은 날부터 이어 가요.",
      stop: "멈추기",
      stopping: "멈추는 중…"
    },
    stopped: {
      lead: (k) => `멈췄어요. ${count(k)}일 저장했어요.`,
      rest: (r, list) => `남은 날 ${count(r)}일 (${list})`
    },
    blocked: {
      done: (k, r) => `${count(k)}일 저장했어요. 남은 ${count(r)}일은 하지 않았어요.`,
      dialog: { what: "ERP 화면에 안내 창이 떠서 멈췄어요.", how: "그 안내 창을 보고 닫은 뒤 [이어서 하기]를 눌러 주세요." },
      noSaveBar: {
        what: "업무일지 2 저장 줄이 없어 멈췄어요.",
        how: "ERP에 진료실이 하나 이상 있어야 업무일지 2를 저장할 수 있어요. 확인한 뒤 [이어서 하기]를 눌러 주세요."
      },
      dateChanged: {
        what: "채우는 동안 ERP 마감 일자가 바뀌어 멈췄어요.",
        how: "그날은 저장하지 않았어요. 도는 동안에는 마감 일자를 바꾸지 말고 [이어서 하기]를 눌러 주세요.",
        /** 그날 업무일지 1을 저장한 뒤 바뀌었다 */
        howW1: "그날은 업무일지 1만 저장했어요. 도는 동안에는 마감 일자를 바꾸지 말고 [이어서 하기]를 눌러 주세요."
      },
      readOnly: { what: "이 화면은 읽기 전용이라 저장할 수 없어요(본사 열람 등).", how: "저장할 수 있는 계정으로 로그인해 주세요." },
      todayOnly: {
        what: "이 계정은 오늘 마감일지만 열 수 있어 채울 수 없어요.",
        how: "날짜를 고를 수 있는 계정으로 로그인해 주세요. 아무 칸도 바꾸지 않았어요."
      },
      cellsMissing: {
        what: (n) => `ERP 화면에서 찾지 못한 칸이 ${count(n)}개 있어 멈췄어요.`,
        how: (names) => `ERP 화면이 바뀌었을 수 있어요. 그날은 아무 칸도 바꾸지 않았어요. 못 찾은 칸: ${names}`,
        more: (n) => ` 외 ${count(n)}개`
      },
      noSaveButton: {
        what: "ERP 저장 단추를 찾지 못해 멈췄어요.",
        how: "'전체 저장'과 '일일 상세 저장'이 하나씩 있어야 해요. ERP 화면이 바뀌었을 수 있어요. 그날은 아무 칸도 바꾸지 않았어요."
      },
      unexpected: {
        what: "채우다가 뜻밖의 문제가 생겨 멈췄어요.",
        how: "이 창을 새로 고치면(F5) 처음부터 다시 살펴봐요. 저장한 날은 '이미 적어 둔 날'로 보여요."
      }
    },
    end: {
      lead: (n) => `${count(n)}일을 웹앱 숫자로 저장했어요.`,
      none: "저장한 날이 없어요.",
      untouched: "직접 넣는 칸(담당자 · 지출 · 특이사항 등)은 건드리지 않았어요."
    },
    /** 결과 줄(stopped·blocked·end 같이 씀, 0인 줄 없음) */
    result: {
      zero: (z, list) => `건너뛴 날 ${count(z)}일 — 진료 0건 (${list})`,
      empty: (z, list) => `건너뛴 날 ${count(z)}일 — 넣을 숫자 없음 (${list})`,
      draft: (d, list) => `건너뛴 날 ${count(d)}일 — 저장하지 않은 입력이 남은 날 (${list})`,
      draftHow: "이 창에서 그날을 열어 [되살린 입력 버리기]를 누른 뒤, 웹앱에서 그날만 골라 다시 채워 주세요.",
      failed: (f) => `저장 못 한 날 ${count(f)}일`,
      again: "웹앱에서 그날만 골라 다시 채워 주세요.",
      againDraft: "다시 채울 때 그날에 되살린 입력이 보이면 먼저 [되살린 입력 버리기]를 눌러 주세요.",
      why: {
        load: "ERP가 그날을 불러오지 못했어요.",
        w1Error: "ERP가 업무일지 1 저장 오류를 알렸어요.",
        w1Timeout: "ERP가 업무일지 1을 저장했다는 답을 주지 않았어요.",
        w1Missing: "ERP 업무일지 1 저장 단추를 누르지 못했어요.",
        w2Error: "ERP가 업무일지 2 저장 오류를 알렸어요(업무일지 1은 저장됨).",
        w2Timeout: "ERP가 업무일지 2를 저장했다는 답을 주지 않았어요(업무일지 1은 저장됨).",
        w2Missing: "ERP 업무일지 2 저장 단추를 누르지 못했어요(업무일지 1은 저장됨)."
      },
      kept: (place, why, list) => `넣지 못한 칸 — ${place}: ${why} (${list})`,
      keptWhy: {
        therapist: "치료사별로 적는 줄이라 그대로 뒀어요",
        dept: "진료과별로 적는 줄이라 그대로 뒀어요",
        locked: "잠긴 칸이라 그대로 뒀어요",
        notFound: "화면에서 찾지 못했어요"
      },
      keptMore: (n) => `넣지 못한 칸이 ${count(n)}가지 더 있어요.`,
      keptHow: "이 칸은 ERP에서 직접 확인해 주세요."
    },
    /** dayList: 확정한 날 뒤에 붙는다 */
    confirmed: " 확정",
    /** dayList: 10개를 넘을 때 끝에 붙는다 */
    more: (k) => ` 외 ${count(k)}일`
  };
  function ymd(date) {
    const [y, m, d] = date.split("-").map(Number);
    return { y, m, d };
  }
  function dayLabel(date) {
    const { m, d } = ymd(date);
    return `${m}월 ${d}일`;
  }
  function shortDay(date) {
    const { m, d } = ymd(date);
    return `${m}/${d}`;
  }
  function periodLabel(from, to, today) {
    const a = ymd(from);
    const b = ymd(to);
    if (a.y !== b.y) return `${a.y}년 ${a.m}월 ${a.d}일~${b.y}년 ${b.m}월 ${b.d}일`;
    const year = today !== void 0 && ymd(today).y !== a.y ? `${a.y}년 ` : "";
    if (from === to) return `${year}${a.m}월 ${a.d}일`;
    if (a.m === b.m) return `${year}${a.m}월 ${a.d}일~${b.d}일`;
    return `${year}${a.m}월 ${a.d}일~${b.m}월 ${b.d}일`;
  }
  function localToday(now = /* @__PURE__ */ new Date()) {
    const two = (n) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  }
  function dayList(days, confirmed = []) {
    const sorted = [...days].sort();
    const marked = new Set(confirmed);
    const shown = sorted.slice(0, LIST_MAX).map((day) => shortDay(day) + (marked.has(day) ? RANGE_TEXT.confirmed : "")).join(" · ");
    return sorted.length > LIST_MAX ? shown + RANGE_TEXT.more(sorted.length - LIST_MAX) : shown;
  }
  function placeList(places) {
    const names = [...new Set(places)];
    const shown = names.slice(0, PLACES_MAX).join(" · ");
    return names.length > PLACES_MAX ? shown + RANGE_TEXT.blocked.cellsMissing.more(names.length - PLACES_MAX) : shown;
  }
  function keptLines(kept) {
    const { result } = RANGE_TEXT;
    const groups = /* @__PURE__ */ new Map();
    for (const { date, place, why } of kept) {
      const key = `${why} ${place}`;
      const group = groups.get(key) ?? { place, why, dates: /* @__PURE__ */ new Set() };
      group.dates.add(date);
      groups.set(key, group);
    }
    const lines = [...groups.values()].map((g) => result.kept(g.place, result.keptWhy[g.why], dayList([...g.dates])));
    return lines.length > KEPT_MAX ? [...lines.slice(0, KEPT_MAX), result.keptMore(lines.length - KEPT_MAX)] : lines;
  }
  function blockText(block) {
    if (block.kind === "dateChanged" && block.w1Saved) return { what: RANGE_TEXT.blocked.dateChanged.what, how: RANGE_TEXT.blocked.dateChanged.howW1 };
    if (block.kind !== "cellsMissing") return RANGE_TEXT.blocked[block.kind];
    const { what, how } = RANGE_TEXT.blocked.cellsMissing;
    return { what: what(block.places.length), how: how(placeList(block.places)) };
  }
  var RESUMABLE = /* @__PURE__ */ new Set(["dialog", "noSaveBar", "dateChanged"]);
  function renderRange(doc, view, act) {
    const h = (tag, attrs = {}, ...children) => {
      const node = doc.createElement(tag);
      for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
      for (const child of children) if (child) node.append(child);
      return node;
    };
    const lead = (text2) => h("p", { class: "lead" }, text2);
    const plain = (text2) => h("p", {}, text2);
    const small = (text2) => h("p", { class: "small" }, text2);
    const button = (label, primary, onClick) => {
      const one = h("button", { type: "button", class: primary ? "btn btn-1" : "btn btn-2" }, label);
      one.addEventListener("click", () => {
        if (!one.disabled) onClick();
      });
      return one;
    };
    const closeButton = () => button(RANGE_TEXT.close, false, () => act({ kind: "close" }));
    const resumeButton = () => button(RANGE_TEXT.resume, true, () => act({ kind: "resume" }));
    const acts = (...buttons) => h("div", { class: "acts" }, ...buttons);
    const line = (text2) => {
      const found = /[\d,]+일/.exec(text2);
      if (!found) return plain(text2);
      return h("p", {}, text2.slice(0, found.index), h("b", {}, found[0]), text2.slice(found.index + found[0].length));
    };
    const progress = (done, total) => {
      const fill = h("i");
      fill.style.width = `${total > 0 ? Math.round(done / total * 1e3) / 10 : 0}%`;
      return h(
        "div",
        { class: "prog", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(total), "aria-valuenow": String(done) },
        fill
      );
    };
    const results = (run) => {
      const skipped = (why) => run.skipped.filter((s) => s.why === why).map((s) => s.date);
      const [zero, empty, draft] = [skipped("zero"), skipped("empty"), skipped("draft")];
      const { result } = RANGE_TEXT;
      const failed = [...run.failed].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
      const reason = (f) => `${shortDay(f.date)}: ${result.why[f.why]}`;
      const again = `${result.again} ${result.againDraft}`;
      const rows = [
        zero.length > 0 && line(result.zero(zero.length, dayList(zero))),
        empty.length > 0 && line(result.empty(empty.length, dayList(empty))),
        ...draft.length > 0 ? [line(result.draft(draft.length, dayList(draft))), small(result.draftHow)] : []
      ];
      if (failed.length === 1) {
        rows.push(h("p", {}, h("span", { class: "bad" }, result.failed(1)), ` — ${reason(failed[0])} ${again}`));
      } else if (failed.length > 1) {
        rows.push(
          h("p", { class: "bad" }, result.failed(failed.length)),
          h("ul", { class: "fails" }, ...failed.map((f) => h("li", {}, reason(f)))),
          small(again)
        );
      }
      if (run.kept.length > 0) rows.push(...keptLines(run.kept).map(plain), small(result.keptHow));
      return rows.some(Boolean) ? h("div", { class: "check" }, ...rows) : null;
    };
    function confirm(hospital, scan) {
      const t = RANGE_TEXT.confirm;
      const period = periodLabel(scan.from, scan.to, localToday());
      const s = scan.fill.length;
      const skips = [
        scan.zero.length > 0 && line(t.zero(scan.zero.length, dayList(scan.zero))),
        scan.empty.length > 0 && line(t.empty(scan.empty.length, dayList(scan.empty)))
      ];
      if (s === 0) return [lead(t.none(period)), skips.some(Boolean) && h("div", { class: "check" }, ...skips), acts(closeButton())];
      const written = scan.written.map((w) => w.date);
      const confirmed = scan.written.filter((w) => w.status === "confirmed").map((w) => w.date);
      const drafts = scan.written.filter((w) => w.status === "draft").length;
      const m = written.length;
      return [
        lead(s === 1 && scan.from === scan.to ? t.leadOne(period) : t.lead(period, s)),
        small(t.hospital(hospital)),
        h(
          "div",
          { class: "check" },
          scan.fresh.length > 0 && line(t.fresh(scan.fresh.length)),
          m > 0 && line(t.written(m, drafts, confirmed.length, dayList(written, confirmed))),
          scan.unloaded.length > 0 && line(t.unloaded(scan.unloaded.length, dayList(scan.unloaded))),
          ...skips
        ),
        h(
          "ul",
          { class: "warns" },
          m > 0 && h("li", {}, t.overwrite(m) + (confirmed.length > 0 ? t.confirmedToo : "")),
          h("li", {}, t.saves)
        ),
        small(t.stay),
        acts(closeButton(), button(t.start, true, () => act({ kind: "start" })))
      ];
    }
    function running(v) {
      const t = RANGE_TEXT.running;
      const stop = button(t.stop, false, () => {
        stopping();
        act({ kind: "stop" });
      });
      const stopping = () => {
        stop.disabled = true;
        stop.textContent = t.stopping;
      };
      if (v.stopping) stopping();
      return [
        lead(t.lead(v.total, v.saved)),
        v.auto && small(AUTO_TEXT),
        progress(v.saved, v.total),
        small(t.now(dayLabel(v.current))),
        small(t.help),
        acts(stop)
      ];
    }
    function parts(v) {
      switch (v.kind) {
        case "login":
          return [lead(RANGE_TEXT.login.lead), small(RANGE_TEXT.login.hospital(v.hospital))];
        case "elsewhere":
          return [lead(RANGE_TEXT.elsewhere.lead), acts(button(RANGE_TEXT.elsewhere.open, true, () => act({ kind: "open" })))];
        case "scanning":
          return [
            lead(RANGE_TEXT.scanning.lead),
            v.auto && small(AUTO_TEXT),
            progress(v.done, v.total),
            small(RANGE_TEXT.scanning.count(v.total, v.done)),
            small(RANGE_TEXT.scanning.help),
            acts(button(RANGE_TEXT.scanning.cancel, false, () => act({ kind: "close" })))
          ];
        case "confirm":
          return confirm(v.hospital, v.scan);
        case "running":
          return running(v);
        case "stopped":
          return [
            lead(RANGE_TEXT.stopped.lead(v.run.saved.length)),
            plain(RANGE_TEXT.stopped.rest(v.run.remaining.length, dayList(v.run.remaining))),
            results(v.run),
            acts(closeButton(), resumeButton())
          ];
        case "blocked": {
          const { what, how } = blockText(v.block);
          return [
            lead(what),
            small(how),
            plain(RANGE_TEXT.blocked.done(v.run.saved.length, v.run.remaining.length)),
            results(v.run),
            acts(closeButton(), RESUMABLE.has(v.block.kind) && resumeButton())
          ];
        }
        case "end": {
          const n = v.run.saved.length;
          const days = `${count(n)}일`;
          return [
            n > 0 ? h("p", { class: "lead" }, h("span", { class: "ok" }, days), RANGE_TEXT.end.lead(n).slice(days.length)) : lead(RANGE_TEXT.end.none),
            results(v.run),
            small(RANGE_TEXT.end.untouched),
            acts(closeButton())
          ];
        }
      }
    }
    return h("div", { class: "pb" }, ...parts(view));
  }

  // erp-fill/src/dock.ts
  var HOST_ID = "erp-fill-host";
  var CSS = `
:host{all:initial}
*{box-sizing:border-box;margin:0;padding:0}
[hidden]{display:none !important}
ul{list-style:none}
.dock{--surface:#FFFFFF;--canvas:#F7F8FA;--line:#E5E7EB;--line-strong:#D1D5DB;--muted:#6B7280;--ink-2:#374151;--ink:#111827;
--accent:#2563EB;--accent-strong:#1D4ED8;--negative:#C2410C;--warning:#B45309;--warning-soft:#FDF4E3;--ok:#15803D;--r-control:4px;--r-float:8px;
--shadow-float:0 8px 24px rgba(17,24,39,.14),0 1px 3px rgba(17,24,39,.08);
position:fixed;right:24px;bottom:24px;z-index:2147483000;max-width:calc(100vw - 48px);
font-family:'Pretendard','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif;color:var(--ink);font-size:14px;line-height:22px;font-variant-numeric:tabular-nums;text-align:left}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.panel{width:440px;max-width:100%;max-height:calc(100vh - 48px);overflow-x:hidden;overflow-y:auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-float);box-shadow:var(--shadow-float);color:var(--ink-2);word-break:keep-all;overflow-wrap:anywhere}
.panel::-webkit-scrollbar{width:10px}
.panel::-webkit-scrollbar-track{background:transparent}
.panel::-webkit-scrollbar-thumb{background:#C4C9D2;border-radius:5px;border:2px solid #FFFFFF}
.panel::-webkit-scrollbar-thumb:hover{background:#9CA3AF}
.ph{display:flex;justify-content:space-between;align-items:center;min-height:42px;padding:10px 12px 0 18px}
.pt{font-size:12px;font-weight:500;color:var(--muted)}
.x{width:32px;height:32px;border-radius:var(--r-control);color:var(--muted);font-size:18px}
.x:hover{background:var(--canvas)}
.pb{padding:4px 18px 16px;display:flex;flex-direction:column;gap:12px}
.lead{font-size:15px;line-height:23px;font-weight:600;color:var(--ink)}
.small{font-size:13px;line-height:20px;color:var(--muted)}
.check{display:flex;flex-direction:column;gap:2px;background:var(--canvas);border:1px solid var(--line);border-radius:var(--r-control);padding:10px 12px}
.check b{color:var(--ink);font-weight:600}
.check .small{margin-top:2px}
.warns{display:flex;flex-direction:column;gap:8px;background:var(--warning-soft);border-radius:var(--r-control);padding:10px 12px}
.warns li{display:flex;gap:8px;align-items:flex-start}
.warns li::before{content:'!';flex:none;display:inline-flex;justify-content:center;align-items:center;width:18px;height:18px;margin-top:2px;border-radius:50%;background:var(--warning);color:#fff;font-size:12px;font-weight:600}
.prog{height:10px;background:var(--line);border-radius:5px;overflow:hidden}
.prog i{display:block;height:100%;background:var(--accent)}
.ok{color:var(--ok);font-weight:600}
.bad{color:var(--negative);font-weight:600}
.fails{display:flex;flex-direction:column;gap:2px;padding-left:12px}
.acts{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;position:sticky;bottom:0;z-index:1;background:var(--surface);border-top:1px solid var(--line);margin:0 -18px -16px;padding:10px 18px 16px}
.btn{display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border-radius:var(--r-control);font-weight:500;white-space:nowrap}
.btn-2{border:1px solid var(--line-strong);background:var(--surface);color:var(--ink)}
.btn-2:hover{background:var(--canvas)}
.btn-2:disabled{color:var(--muted);cursor:default}
.btn-1{background:var(--accent);color:var(--surface);font-weight:600}
.btn-1:hover{background:var(--accent-strong)}
`;
  var NO_CROSS = /* @__PURE__ */ new Set(["scanning", "running"]);
  function escapable(view) {
    if (view.kind === "blocked") return view.block.kind !== "dialog";
    return view.kind === "confirm" || view.kind === "stopped" || view.kind === "end";
  }
  function createDock(doc, onAction) {
    const make = (tag, name = "") => {
      const node = doc.createElement(tag);
      if (name) node.className = name;
      return node;
    };
    const host = make("div");
    host.id = HOST_ID;
    const root = host.attachShadow({ mode: "closed" });
    const style = make("style");
    style.textContent = CSS;
    const title = make("span", "pt");
    const cross = make("button", "x");
    cross.setAttribute("type", "button");
    cross.setAttribute("aria-label", RANGE_TEXT.close);
    cross.textContent = "×";
    const head = make("div", "ph");
    head.append(title, cross);
    const body = make("div", "pb");
    const panel = make("div", "panel");
    panel.setAttribute("role", "status");
    panel.append(head, body);
    panel.hidden = true;
    const dock = make("div", "dock");
    dock.append(panel);
    root.append(style, dock);
    let shown = null;
    cross.addEventListener("click", () => {
      if (shown && !NO_CROSS.has(shown.kind)) onAction({ kind: "close" });
    });
    const onKey = (event) => {
      if (event.key === "Escape" && shown && escapable(shown)) onAction({ kind: "close" });
    };
    doc.addEventListener("keydown", onKey);
    return {
      show(view) {
        shown = view;
        title.textContent = RANGE_TEXT.head[view.kind];
        cross.hidden = NO_CROSS.has(view.kind);
        body.replaceChildren(...renderRange(doc, view, onAction).childNodes);
        panel.hidden = false;
      },
      hide() {
        shown = null;
        panel.hidden = true;
      },
      attach() {
        if (!host.isConnected) doc.body.append(host);
      },
      remove() {
        shown = null;
        doc.removeEventListener("keydown", onKey);
        host.remove();
      }
    };
  }

  // erp-fill/src/rangeTypes.ts
  var LOAD_TIMEOUT_MS = 3e4;
  var SAVE_TIMEOUT_MS = 3e4;
  var STABLE_MS = 400;
  var FALLBACK_MS = 1e3;

  // erp-fill/src/erpday.ts
  var POLL_MS = 100;
  var W1_WAIT_MS = 2e3;
  var DATE_LABEL = "마감 일자";
  var YEAR_PICKER = "연도 선택";
  var DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
  var TODAY = /(\d{4}-\d{2}-\d{2})\s*\(오늘\)/;
  var SAVE_W1 = "전체 저장";
  var SAVE_W2 = "일일 상세 저장";
  var SAVING = "저장 중...";
  var LOADING_OUT = "불러오는 중입니다.";
  var LOADING_W2 = "로딩 중";
  var DELETE = "마감일지 삭제";
  var STATUS_LABEL = "상태";
  var SUCCESS = ".toast-success";
  var ERROR = ".toast-error";
  var tidy = (text2) => (text2 ?? "").replace(/\s+/g, " ").trim();
  var sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  function realDay(text2) {
    const m = DAY.exec(text2);
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const at2 = new Date(Date.UTC(y, mo - 1, d));
    return at2.getUTCFullYear() === y && at2.getUTCMonth() === mo - 1 && at2.getUTCDate() === d ? text2 : null;
  }
  function dateLabels(doc) {
    return [...doc.querySelectorAll("label")].filter((label) => tidy(label.textContent) === DATE_LABEL);
  }
  function dateSource(doc) {
    for (const label of dateLabels(doc)) {
      let row = label.parentElement;
      for (let up = 0; row && up < 3; up += 1, row = row.parentElement) {
        const input = [...row.querySelectorAll("input.datepicker-input")].find(
          (el) => el.getAttribute("aria-label") !== YEAR_PICKER
        );
        if (input) return { input };
        const today = TODAY.exec(row.textContent ?? "");
        if (today) return { today: today[1] };
      }
    }
    return null;
  }
  function readDate(doc) {
    const found = dateSource(doc);
    if (!found) return null;
    return realDay("input" in found ? found.input.value.trim() : found.today);
  }
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  var CLOSING_PATH = "/h/closing";
  async function setDate(doc, date) {
    const view = doc.defaultView;
    const found = dateSource(doc);
    if (found && "input" in found) {
      const setter = Object.getOwnPropertyDescriptor((view?.HTMLInputElement ?? HTMLInputElement).prototype, "value")?.set;
      setter?.call(found.input, date);
      found.input.dispatchEvent(new (view?.Event ?? Event)("input", { bubbles: true }));
    }
    await sleep(FALLBACK_MS);
    if (readDate(doc) === date || !view || view.location.pathname !== CLOSING_PATH) return;
    const { history } = view;
    const state = isRecord(history.state) ? history.state : {};
    const usr = isRecord(state.usr) ? state.usr : {};
    history.replaceState({ ...state, usr: { ...usr, selectDate: date } }, "", view.location.pathname);
    view.dispatchEvent(new view.PopStateEvent("popstate", { state: history.state }));
  }
  function only(items) {
    return items.length === 1 ? items[0] : null;
  }
  function scopeButtons(doc, which) {
    if (which === "w2") return [...doc.querySelectorAll(".cdf-save-bar button")];
    return [...doc.querySelectorAll("button")].filter((b) => !b.closest("#closing-panel-w2"));
  }
  function saveButton(doc, which) {
    const want = which === "w1" ? SAVE_W1 : SAVE_W2;
    return only(scopeButtons(doc, which).filter((b) => tidy(b.textContent) === want));
  }
  var w1Tab = (doc) => doc.querySelector("#closing-tab-w1");
  function onW1(doc) {
    const tab = w1Tab(doc);
    return !tab || tab.getAttribute("aria-selected") === "true";
  }
  function loadState(doc, date) {
    if (doc.querySelector(".load-state-error")) return "error";
    if (date !== null && readDate(doc) !== date) return "wait";
    if ([...doc.querySelectorAll(".closing-pdf-out")].some((el) => (el.textContent ?? "").includes(LOADING_OUT))) return "wait";
    if (onW1(doc) && !doc.querySelector(".closing-w1-box")) return "wait";
    if ([...doc.querySelectorAll("#closing-panel-w2 .cdf-empty")].some((el) => (el.textContent ?? "").includes(LOADING_W2))) return "wait";
    const all = saveButton(doc, "w1");
    if (all?.disabled) return "wait";
    return "ok";
  }
  async function waitLoaded(doc, date, timeoutMs = LOAD_TIMEOUT_MS) {
    const tab = w1Tab(doc);
    if (tab && !onW1(doc)) tab.click();
    let okSince = null;
    let errorSince = null;
    for (let waited = 0; ; waited += POLL_MS) {
      const now = loadState(doc, date);
      okSince = now === "ok" ? okSince ?? waited : null;
      errorSince = now === "error" ? errorSince ?? waited : null;
      if (okSince !== null && waited - okSince >= STABLE_MS) return "ok";
      if (errorSince !== null && waited - errorSince >= STABLE_MS) return "error";
      if (waited >= timeoutMs) return "timeout";
      await sleep(POLL_MS);
    }
  }
  function hasSize(el) {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function todayOnly(doc) {
    const found = dateSource(doc);
    return found !== null && "today" in found;
  }
  function oneSaveButton(doc, which) {
    const want = which === "w1" ? SAVE_W1 : SAVE_W2;
    return scopeButtons(doc, which).filter((b) => tidy(b.textContent) === want).length === 1;
  }
  function blocker(doc) {
    if ([...doc.querySelectorAll(".dialog-overlay")].some(hasSize)) return { kind: "dialog" };
    if (todayOnly(doc)) return { kind: "todayOnly" };
    if ([...doc.querySelectorAll("fieldset[disabled]")].some((f) => f.querySelector(".closing-w1-box, .cdf-table"))) return { kind: "readOnly" };
    if (!doc.querySelector(".cdf-save-bar")) return { kind: "noSaveBar" };
    if (!oneSaveButton(doc, "w1") || !oneSaveButton(doc, "w2")) return { kind: "noSaveButton" };
    return null;
  }
  function draftNotice(doc) {
    return [...doc.querySelectorAll(".journal-draft-notice")].some((el) => !el.hidden);
  }
  function statusSelect(doc) {
    for (const label of doc.querySelectorAll("label")) {
      if (tidy(label.textContent) !== STATUS_LABEL) continue;
      let row = label.parentElement;
      for (let up = 0; row && up < 3; up += 1, row = row.parentElement) {
        const selects = [...row.querySelectorAll("select")];
        if (selects.length > 0) return only(selects);
      }
    }
    return null;
  }
  function readJournal(doc) {
    const exists = [...doc.querySelectorAll("button")].some((b) => tidy(b.textContent) === DELETE);
    if (!exists) return { exists, status: null };
    const value = statusSelect(doc)?.value;
    return { exists, status: value === "draft" || value === "confirmed" ? value : null };
  }
  function journalGuard(doc) {
    if (statusSelect(doc)?.value === "confirmed") return "confirmed";
    const { exists, status } = readJournal(doc);
    return exists && status === null ? "unsure" : "ok";
  }
  async function toW1(doc) {
    const tab = w1Tab(doc);
    if (!tab || onW1(doc)) return;
    tab.click();
    for (let waited = 0; !saveButton(doc, "w1") && waited < W1_WAIT_MS; waited += POLL_MS) await sleep(POLL_MS);
  }
  async function save(doc, which, timeoutMs = SAVE_TIMEOUT_MS) {
    if (which === "w1") await toW1(doc);
    const btn = saveButton(doc, which);
    if (!btn || btn.disabled || btn.closest("fieldset[disabled]")) return "missing";
    const seen = { success: false, error: false };
    const look = (records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          const el = node;
          if (el.matches(SUCCESS) || el.querySelector(SUCCESS)) seen.success = true;
          if (el.matches(ERROR) || el.querySelector(ERROR)) seen.error = true;
        }
      }
    };
    const Observer = doc.defaultView?.MutationObserver ?? MutationObserver;
    const watch = new Observer(look);
    watch.observe(doc.body, { childList: true, subtree: true });
    try {
      btn.click();
      for (let waited = 0; waited < timeoutMs; waited += POLL_MS) {
        await sleep(POLL_MS);
        look(watch.takeRecords());
        if (seen.error) return "error";
        if (seen.success && !scopeButtons(doc, which).some((b) => tidy(b.textContent) === SAVING)) return "ok";
      }
      return "timeout";
    } finally {
      watch.disconnect();
    }
  }

  // erp-fill/src/fill.ts
  var W1_WAIT_MS2 = 2e3;
  var STEP_MS = 50;
  var THERAPIST = "치료사별 입력";
  var DEPT = "진료과별 입력";
  var MARKS = ["자동", "업로드 시 생략 가능", THERAPIST, DEPT];
  var RENAMED = /* @__PURE__ */ new Map([
    ["재진(원본 합계)", "재진"],
    ["재진(90일초진 포함)", "재진"]
  ]);
  var TREAT_CARDS = ["치료별 신환/90일초진/재진 건수", "치료별 매출"];
  var TREAT_ROWS = ["씨암(주사)", "SONO(주사)", "씨암", "SONO", "관절조영", "도수", "충격파", "물리치료"];
  var isEtcRow = (where) => "card" in where && TREAT_CARDS.includes(where.card) && !TREAT_ROWS.includes(where.row);
  var MARK_SELECTOR = ".af-badge, .cdf-fill-tag";
  var squash = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  function text(el) {
    const copy = el.cloneNode(true);
    copy.querySelectorAll(MARK_SELECTOR).forEach((mark) => mark.remove());
    let s = squash(copy.textContent);
    for (let again = true; again; ) {
      again = false;
      for (const mark of MARKS) {
        if (s.length > mark.length && s.endsWith(mark)) {
          s = s.slice(0, -mark.length).trim();
          again = true;
        }
      }
    }
    return RENAMED.get(s) ?? s;
  }
  function only2(items) {
    return items.length === 1 ? items[0] : null;
  }
  function inputIn(cells) {
    for (const cell of cells) {
      const input = cell.querySelector("input");
      if (input) return input;
    }
    return null;
  }
  var NONE = { input: null, row: null };
  function findW1(doc, box, row) {
    const title = only2([...doc.querySelectorAll("h4.closing-panel-title")].filter((h) => text(h) === box));
    const scope = title?.closest(".closing-w1-box") ?? title?.parentElement;
    if (!scope) return NONE;
    const tr = only2(
      [...scope.querySelectorAll("tbody tr")].filter((r) => r.cells.length > 1 && text(r.cells[0]) === row)
    );
    return tr ? { input: inputIn([...tr.cells].slice(1)), row: tr } : NONE;
  }
  function w2Scope(doc) {
    return doc.querySelector("#closing-panel-w2") ?? doc;
  }
  function findTable(doc, card, row, col) {
    const title = only2([...w2Scope(doc).querySelectorAll("h3.cdf-section-title")].filter((h) => text(h) === card));
    const table = (title?.closest(".card") ?? title?.parentElement)?.querySelector("table.cdf-table");
    if (!table) return NONE;
    const heads = [...table.querySelectorAll("thead th")].map(text);
    const at2 = only2(heads.flatMap((h, i) => h === col ? [i] : []));
    if (at2 === null) return NONE;
    const tr = only2(
      [...table.querySelectorAll("tbody tr")].filter((r) => {
        const label = r.cells[0];
        return label?.classList.contains("rowlabel") === true && text(label) === row;
      })
    );
    if (!tr) return NONE;
    const cell = tr.cells[at2];
    return { input: cell ? inputIn([cell]) : null, row: tr };
  }
  function findField(doc, field) {
    const label = only2([...w2Scope(doc).querySelectorAll("div.cdf-field > label")].filter((l) => text(l) === field));
    return { input: label?.parentElement?.querySelector("input") ?? null, row: null };
  }
  function find(doc, where) {
    if (where.j === 1) return findW1(doc, where.box, where.row);
    if ("field" in where) return findField(doc, where.field);
    return findTable(doc, where.card, where.row, where.col);
  }
  function locked(input) {
    return input.disabled || input.readOnly || input.closest("fieldset[disabled]") !== null;
  }
  function locate(doc, where) {
    const found = find(doc, where);
    if (found.input) return locked(found.input) ? { skip: "locked" } : { input: found.input };
    const label = squash(found.row?.cells[0]?.textContent);
    if (label.includes(THERAPIST)) return { skip: "therapist" };
    if (label.includes(DEPT)) return { skip: "dept" };
    return { skip: "notFound" };
  }
  var SHORT_CARDS = {
    "치료별 신환/90일초진/재진 건수": "치료별 건수",
    "연령별 신환/90일초진/재진": "연령별"
  };
  function shortPlace(where) {
    if (where.j === 1) return `${where.box === "진료 · 치료현황" ? "치료현황" : where.box} ${where.row}`;
    if ("field" in where) return where.field;
    return `${SHORT_CARDS[where.card] ?? where.card} ${where.row}`;
  }
  function putValue(input, value) {
    const view = input.ownerDocument.defaultView;
    const setter = Object.getOwnPropertyDescriptor((view?.HTMLInputElement ?? HTMLInputElement).prototype, "value")?.set;
    if (!setter) return;
    const EventOf = view?.Event ?? Event;
    const set = (v) => {
      setter.call(input, v);
      input.dispatchEvent(new EventOf("input", { bubbles: true }));
    };
    if (!input.classList.contains("money-input")) {
      set(value);
      return;
    }
    input.focus({ preventScroll: true });
    set("");
    set(value);
    input.blur();
  }
  var sleep2 = (ms) => new Promise((done) => setTimeout(done, ms));
  var w1Ready = (doc) => doc.querySelector(".closing-w1-box") !== null;
  async function openW1(doc) {
    if (w1Ready(doc)) return null;
    const tab = doc.querySelector("#closing-tab-w1");
    if (!tab) return null;
    let back = null;
    if (tab.getAttribute("aria-selected") !== "true") {
      back = tab.closest('[role="tablist"]')?.querySelector('[role="tab"][aria-selected="true"]') ?? null;
      tab.click();
    }
    for (let waited = 0; !w1Ready(doc) && waited < W1_WAIT_MS2; waited += STEP_MS) await sleep2(STEP_MS);
    return back;
  }
  async function fillAll(doc, plan) {
    const result = { filled: 0, skipped: [] };
    const put = ({ where, value }) => {
      const at2 = locate(doc, where);
      if ("skip" in at2) {
        result.skipped.push({ where, skip: at2.skip });
        return;
      }
      putValue(at2.input, value);
      result.filled += 1;
    };
    const w1 = plan.filter((cell) => cell.where.j === 1);
    if (w1.length > 0) {
      const back = await openW1(doc);
      w1.forEach(put);
      back?.click();
    }
    plan.filter((cell) => cell.where.j === 2).forEach(put);
    return result;
  }

  // erp-fill/src/range.ts
  function splitDays(days) {
    const out = { from: days[0]?.date ?? "", to: days[days.length - 1]?.date ?? "", open: [], zero: [], empty: [] };
    for (const day of days) {
      if (day.zero) out.zero.push(day.date);
      else if (day.values.every((value) => value === null)) out.empty.push(day.date);
      else out.open.push(day.date);
    }
    return out;
  }
  async function scanRange(days, deps, onProgress) {
    const scan = {
      from: days.from,
      to: days.to,
      fill: [],
      fresh: [],
      written: [],
      zero: [...days.zero],
      empty: [...days.empty],
      unloaded: []
    };
    try {
      for (const [i, date] of days.open.entries()) {
        if (deps.gone()) return { gone: true };
        await deps.setDate(date);
        if (deps.gone()) return { gone: true };
        const loaded = await deps.waitLoaded(date);
        if (deps.gone()) return { gone: true };
        if (loaded !== "ok") scan.unloaded.push(date);
        else {
          const block = deps.blocker();
          if (block) return { block };
          const journal = deps.readJournal();
          if (journal.exists) scan.written.push({ date, status: journal.status });
          else scan.fresh.push(date);
        }
        scan.fill.push(date);
        onProgress(i + 1);
      }
    } catch {
      return deps.gone() ? { gone: true } : { block: { kind: "unexpected" } };
    }
    return deps.gone() ? { gone: true } : { scan };
  }
  var FAIL_WHY = {
    w1: { error: "w1Error", timeout: "w1Timeout", missing: "w1Missing" },
    w2: { error: "w2Error", timeout: "w2Timeout", missing: "w2Missing" }
  };
  async function runRange(days, deps, onProgress, stop, prior, options = {}) {
    const run = {
      from: prior?.from ?? days[0] ?? "",
      to: prior?.to ?? days[days.length - 1] ?? "",
      total: prior?.total ?? days.length,
      saved: [...prior?.saved ?? []],
      skipped: [...prior?.skipped ?? []],
      failed: [...prior?.failed ?? []],
      kept: [...prior?.kept ?? []],
      remaining: [...days]
    };
    const done = () => {
      run.remaining.shift();
    };
    const halt = (block) => ({ run, outcome: "blocked", block });
    try {
      for (const date of days) {
        if (deps.gone()) return { gone: true };
        if (stop()) return { run, outcome: "stopped" };
        onProgress(run.saved.length, date);
        await deps.setDate(date);
        if (deps.gone()) return { gone: true };
        const loaded = await deps.waitLoaded(date);
        if (deps.gone()) return { gone: true };
        if (loaded !== "ok") {
          run.failed.push({ date, why: "load" });
          done();
          continue;
        }
        const block = deps.blocker();
        if (block) return halt(block);
        const guard = options.guard?.() ?? (options.skipConfirmed && deps.readJournal().status === "confirmed" ? "confirmed" : "ok");
        if (guard === "unsure") return halt({ kind: "cellsMissing", places: ["상태"] });
        if (guard === "confirmed") {
          run.skipped.push({ date, why: "confirmed" });
          done();
          continue;
        }
        if (deps.draftNotice()) {
          run.skipped.push({ date, why: "draft" });
          done();
          continue;
        }
        if (!deps.dateIs(date)) return halt({ kind: "dateChanged" });
        const places = deps.missingCells(date);
        if (places.length > 0) return halt({ kind: "cellsMissing", places });
        const kept = await deps.fill(date);
        if (deps.gone()) return { gone: true };
        if (!deps.dateIs(date)) return halt({ kind: "dateChanged" });
        const w1 = await deps.save("w1");
        if (deps.gone()) return { gone: true };
        if (w1 !== "ok") {
          run.failed.push({ date, why: FAIL_WHY.w1[w1] });
          done();
          continue;
        }
        if (!deps.dateIs(date)) return halt({ kind: "dateChanged", w1Saved: true });
        const w2 = await deps.save("w2");
        if (deps.gone()) return { gone: true };
        if (w2 !== "ok") {
          run.failed.push({ date, why: FAIL_WHY.w2[w2] });
          done();
          continue;
        }
        run.saved.push(date);
        run.kept.push(...kept.map((cell) => ({ date, ...cell })));
        done();
        await deps.waitLoaded(date);
      }
    } catch {
      return deps.gone() ? { gone: true } : halt({ kind: "unexpected" });
    }
    if (deps.gone()) return { gone: true };
    return { run, outcome: "end" };
  }

  // erp-fill/src/main.ts
  var REPORT_WHY = [
    "dialog",
    "todayOnly",
    "noSaveBar",
    "readOnly",
    "noSaveButton",
    "dateChanged",
    "cellsMissing",
    "unexpected",
    "draft",
    "load",
    "w1",
    "w2",
    "none"
  ];
  var WATCH_MS = 500;
  var OPENING_MS = 1e4;
  var ETC_WAIT_MS = 3e3;
  var CLOSING = new URL(ERP_URL);
  var LOGIN_PATH = "/login";
  var at = (win, path) => win.location.pathname === path || win.location.pathname === `${path}/`;
  function startPage(win, job, signal, options = {}) {
    const doc = win.document;
    const auto = options.auto;
    const open = options.open ?? (() => win.location.assign(ERP_URL));
    const days = splitDays(job.days);
    const plans = new Map(
      job.days.map((day) => [day.date, job.cells.flatMap((where, i) => day.values[i] === null ? [] : [{ where, value: day.values[i] }])])
    );
    const planOf = (date) => plans.get(date) ?? [];
    const dock = createDock(doc, act);
    let place = null;
    let openingFor = 0;
    let flow = null;
    let busy = false;
    let ended = false;
    let reported = false;
    function finish(s, run, why) {
      if (!auto || reported || ended) return;
      reported = true;
      setBusy(false);
      const saved = new Set(run?.saved ?? []);
      const kept = run?.kept.length ?? 0;
      const first = run?.failed[0]?.why;
      const report = {
        s,
        days: saved.size,
        cells: [...saved].reduce((n, date) => n + planOf(date).length, 0) - kept,
        skipped: run?.skipped.length ?? 0,
        failed: run?.failed.length ?? 0,
        missed: kept,
        why: why ?? (first === void 0 ? "none" : first === "load" ? "load" : first.startsWith("w1") ? "w1" : "w2")
      };
      const used = win;
      used.sskErpFillUsed = [...used.sskErpFillUsed ?? [], job.id];
      end();
      auto.report(`report:${JSON.stringify(report)}`);
      signal("drop");
    }
    function step(i, of, date, name) {
      if (date !== void 0) auto?.step?.(`step:${i}:${of}:${date}:${name}`);
    }
    function halt() {
      if (!auto || ended) return;
      if (flow?.phase === "running") flow.halt = true;
      else finish("stopped");
    }
    function setBusy(on) {
      if (on === busy) return;
      busy = on;
      if (on) signal("running");
      else signal("idle");
    }
    async function waitEtc(date) {
      const etc = planOf(date).filter(({ where }) => isEtcRow(where));
      const missing = () => etc.some(({ where }) => "skip" in locate(doc, where));
      for (let waited = 0; waited < ETC_WAIT_MS && missing(); waited += 100) await new Promise((done) => setTimeout(done, 100));
    }
    function depsFor(f) {
      return {
        setDate: (date) => setDate(doc, date),
        waitLoaded: (date) => waitLoaded(doc, date),
        blocker: () => blocker(doc),
        draftNotice: () => draftNotice(doc),
        readJournal: () => readJournal(doc),
        dateIs: (date) => readDate(doc) === date,
        // 업무일지 1 칸은 waitLoaded가 둔 1 탭에서 찾는다
        missingCells: (date) => planOf(date).flatMap(({ where }) => {
          const found = locate(doc, where);
          if (auto && isEtcRow(where)) return [];
          return "skip" in found && found.skip === "notFound" ? [shortPlace(where)] : [];
        }),
        async fill(date) {
          if (auto) await waitEtc(date);
          const { skipped } = await fillAll(doc, planOf(date));
          return skipped.map(({ where, skip }) => ({ place: shortPlace(where), why: skip }));
        },
        save: (which) => save(doc, which),
        gone: () => flow !== f || !at(win, CLOSING.pathname)
      };
    }
    function lost(f) {
      if (flow !== f) return;
      if (auto) return finish("elsewhere");
      leave();
      watch();
    }
    function pause(f, block, run) {
      if (auto) return finish("blocked", run, block.kind);
      f.phase = "paused";
      f.run = run;
      const total = days.open.length;
      const none = { from: days.from, to: days.to, total, saved: [], skipped: [], failed: [], kept: [], remaining: days.open };
      dock.show({ kind: "blocked", block, run: run ?? none });
    }
    async function scanFlow(f) {
      const deps = depsFor(f);
      f.phase = "scanning";
      const total = days.open.length;
      const progress = (done) => {
        if (flow !== f) return;
        dock.show({ kind: "scanning", total, done, ...auto ? { auto: true } : {} });
        step(done + 1, total, days.open[done], "scan");
      };
      progress(0);
      if (total > 0) {
        try {
          await waitLoaded(doc, null);
          if (deps.gone()) return lost(f);
          if (todayOnly(doc)) return pause(f, { kind: "todayOnly" });
        } catch {
          return deps.gone() ? lost(f) : pause(f, { kind: "unexpected" });
        }
      }
      const out = await scanRange(days, deps, progress);
      if ("gone" in out || flow !== f) return lost(f);
      if ("block" in out) return pause(f, out.block);
      f.scan = out.scan;
      if (auto) return autoStart(f, out.scan);
      f.phase = "confirm";
      dock.show({ kind: "confirm", hospital: job.hospital, scan: out.scan });
    }
    function autoStart(f, scan) {
      const confirmed = new Set(auto?.skipConfirmed ? scan.written.filter((w) => w.status === "confirmed").map((w) => w.date) : []);
      const todo = scan.fill.filter((date) => !confirmed.has(date));
      const skipped = [
        ...scan.zero.map((date) => ({ date, why: "zero" })),
        ...scan.empty.map((date) => ({ date, why: "empty" })),
        ...[...confirmed].map((date) => ({ date, why: "confirmed" }))
      ];
      void fillFlow(f, todo, { from: scan.from, to: scan.to, total: todo.length, saved: [], skipped, failed: [], kept: [], remaining: [...todo] });
    }
    async function fillFlow(f, rest, prior) {
      f.phase = "running";
      f.halt = false;
      setBusy(true);
      const deps = depsFor(f);
      let day = "";
      const mark = (name) => step(rest.indexOf(day) + 1, rest.length, day, name);
      const out = await runRange(
        rest,
        {
          ...deps,
          save(which) {
            if (which === "w1") mark("save");
            return deps.save(which);
          }
        },
        (saved, current) => {
          if (flow !== f) return;
          dock.show({ kind: "running", total: prior.total, saved, current, stopping: f.halt, ...auto ? { auto: true } : {} });
          day = current;
          mark("fill");
        },
        () => f.halt,
        prior,
        auto ? { skipConfirmed: auto.skipConfirmed, ...auto.step ? { guard: () => journalGuard(doc) } : {} } : void 0
      );
      if ("gone" in out || flow !== f) return lost(f);
      setBusy(false);
      if (auto) {
        if (out.outcome === "blocked") return finish("blocked", out.run, out.block?.kind ?? "unexpected");
        if (out.outcome === "stopped") return finish("stopped", out.run);
        if (out.run.saved.length + out.run.failed.length === 0 && out.run.skipped.some((s) => s.why === "draft")) return finish("blocked", out.run, "draft");
        return finish(out.run.saved.length === 0 && out.run.failed.length > 0 ? "failed" : "done", out.run);
      }
      if (out.outcome === "blocked" && out.block) return pause(f, out.block, out.run);
      f.run = out.run;
      f.phase = out.outcome === "stopped" ? "paused" : "done";
      dock.show({ kind: out.outcome === "stopped" ? "stopped" : "end", run: out.run });
    }
    function act(action) {
      const f = flow;
      switch (action.kind) {
        case "open":
          open();
          return;
        case "start": {
          if (f?.phase !== "confirm" || !f.scan) return;
          const { from, to, fill, zero, empty } = f.scan;
          const skipped = [...zero.map((date) => ({ date, why: "zero" })), ...empty.map((date) => ({ date, why: "empty" }))];
          void fillFlow(f, fill, { from, to, total: fill.length, saved: [], skipped, failed: [], kept: [], remaining: [...fill] });
          return;
        }
        case "stop":
          if (f?.phase === "running") f.halt = true;
          return;
        case "resume":
          if (f?.phase !== "paused") return;
          if (f.run) void fillFlow(f, f.run.remaining, f.run);
          else void scanFlow(f);
          return;
        case "close":
          if (ended || f?.phase === "running") return;
          if (auto) return finish("stopped", f?.run);
          end();
          signal("drop");
          return;
      }
    }
    function leave() {
      flow = null;
      place = null;
      dock.hide();
      setBusy(false);
    }
    function end() {
      ended = true;
      flow = null;
      win.clearInterval(timer);
      win.removeEventListener("pagehide", hide);
      dock.remove();
    }
    function placeNow() {
      if (at(win, LOGIN_PATH)) return "login";
      if (!at(win, CLOSING.pathname)) return "elsewhere";
      if (place === "closing" || dateLabels(doc).length > 0) return "closing";
      if (place !== "opening" && place !== "late") openingFor = 0;
      return openingFor >= OPENING_MS ? "late" : "opening";
    }
    function watch() {
      if (ended) return;
      dock.attach();
      const now = placeNow();
      if (now === "opening") openingFor += WATCH_MS;
      if (now === place) return;
      if (auto && now !== "opening" && now !== "closing") return finish(now === "login" ? "login" : "elsewhere");
      leave();
      place = now;
      if (now === "login") dock.show({ kind: "login", hospital: job.hospital });
      else if (now === "elsewhere" || now === "late") dock.show({ kind: "elsewhere" });
      else if (now === "closing") {
        flow = { phase: "scanning", halt: false };
        void scanFlow(flow);
      }
    }
    const timer = win.setInterval(watch, WATCH_MS);
    const hide = auto ? () => flow ? finish("elsewhere") : void 0 : leave;
    win.addEventListener("pagehide", hide);
    watch();
    return { stop: end, halt };
  }
  function sskErpFillStart(raw, channel, third, fourth) {
    const given = isWindow(third) ? third : fourth;
    const win = given ?? window;
    if (win.top !== win || win.location.origin !== CLOSING.origin) return;
    const job = readFillJob(raw);
    if (!job) return;
    const options = isWindow(third) ? null : readAutoOptions(third);
    if (options && win.sskErpFillUsed?.includes(job.id)) return;
    const signal = (word) => {
      if (typeof channel !== "function") return;
      try {
        channel(word);
      } catch {
      }
    };
    const line = (head) => (text2) => {
      if (typeof channel !== "function" || !text2.startsWith(head)) return;
      try {
        channel(text2);
      } catch {
      }
    };
    const auto = options ? { skipConfirmed: options.skipConfirmed, report: line("report:"), ...options.steps ? { step: line("step:") } : {} } : void 0;
    let page = null;
    let halted = false;
    if (options?.steps) {
      ;
      win.sskErpFillHalt = () => {
        halted = true;
        page?.halt();
      };
    }
    const begin = () => {
      if (win.document.getElementById(HOST_ID)) return;
      page = startPage(win, job, signal, auto ? { auto } : {});
      if (halted) page.halt();
    };
    if (win.document.readyState === "loading") win.addEventListener("DOMContentLoaded", begin, { once: true });
    else begin();
  }
  function isWindow(value) {
    return typeof value === "object" && value !== null && "document" in value && "location" in value;
  }
  function readAutoOptions(value) {
    if (typeof value !== "object" || value === null) return null;
    const o = value;
    return o.auto === true ? { skipConfirmed: o.skipConfirmed === true, steps: o.steps === true } : null;
  }
  return __toCommonJS(main_exports);
})();
sskErpFillStart = sskErpFillStart.sskErpFillStart;
