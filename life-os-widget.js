// Scriptable 새 스크립트에 붙여넣고 홈 화면에서 중간 또는 큰 위젯으로 선택하세요.
const APP_URL = "https://kjss5001-cloud.github.io/life-os-pwa/";
const STATE_URL = "https://life-os-relay.life-os-hj.workers.dev/state";
const STAGES = ["모래쉼터", "새싹숲", "물고기길", "별꽃정원"];

// index.html의 TILES와 같은 순서. relay의 life에는 이름이 없을 수 있다.
const LIFE = [
  ["👛 돈", "2c34f31b-b0b8-4e78-a41a-d7df8c0173b7"],
  ["🏋 건강", "748e1c36-7ed6-4c56-9c91-2fda6159a659"],
  ["💼 일", "28d89976-90c3-4131-8259-cfcd8ba40b72"],
  ["👕 스케줄러", "45e691e6-985e-4526-b088-4c5e33f23b5e"],
];

async function readJSON(url) {
  try {
    const request = new Request(url);
    request.timeoutInterval = 4;
    const value = await request.loadJSON();
    const status = request.response.statusCode;
    if (status >= 200 && status < 300 && value && typeof value === "object" && !Array.isArray(value)) {
      return value;
    }
  } catch (error) {
    console.warn(String(error));
  }
  return {};
}

function clean(value) {
  return typeof value === "string"
    ? value.replace(/<br\s*\/?>/gi, "\n").trim()
    : "";
}

function headline(value) {
  return clean(value).split(/\n|\s+·\s+/)[0].trim();
}

function mailStatus(value) {
  const mail = clean(value);
  const counts = mail.match(/안\s*읽음\s*[\d,]+\s*건/g);
  if (!counts) return headline(mail);
  const total = counts.reduce((sum, part) => sum + Number(part.replace(/\D/g, "")), 0);
  return "안 읽음 " + total + "건";
}

// 일정과 정리는 기본 파일에만 있어 두 요청을 함께 시작한다.
const [state, base] = await Promise.all([readJSON(STATE_URL), readJSON(APP_URL + "data.json")]);
function findBody(collection, key, value) {
  for (const source of [state, base]) {
    const rows = source[collection];
    if (!Array.isArray(rows)) continue;
    const row = rows.find(item => item?.[key] === value && clean(item.body));
    if (row) return row;
  }
  return null;
}

const level = [state.level, base.pet?.level].find(n => Number.isInteger(n) && n >= 1 && n <= STAGES.length);
const speakers = ["짱구", "맹구"];
const slot = Math.floor(new Date().getHours() / 3) % 2;
const summary = findBody("summaries", "who", speakers[slot]) || findBody("summaries", "who", speakers[1 - slot]);
const tiles = [
  ["📅 일정", headline(state.schedule?.date) || headline(base.schedule?.date)],
  ["🧹 정리", mailStatus(state.cleanup?.mail) || mailStatus(base.cleanup?.mail)],
  ...LIFE.map(([label, id]) => [label, headline(findBody("life", "href", "pickle://mini-app?id=" + id)?.body)]),
];
if (!tiles[5][1]) tiles[5][1] = headline(base.schedule?.outfit);

const large = config.widgetFamily === "large";
const mint = new Color("#71E8C3");
const white = new Color("#F0FCF8");
const muted = new Color("#AACAC1");
const panel = new Color("#18332F");
const w = new ListWidget();
w.backgroundColor = new Color("#0B1D1B");
w.url = APP_URL;
const pad = large ? 15 : 10;
w.setPadding(pad, pad, pad, pad);

function label(parent, text, size, color, bold = false, lines = 1) {
  const node = parent.addText(text);
  node.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  node.textColor = color;
  node.lineLimit = lines;
  node.minimumScaleFactor = lines === 1 ? 0.75 : 1;
}

const header = w.addStack();
header.centerAlignContent();
label(header, "현준의 Life OS", large ? 17 : 14, white, true);
header.addSpacer();
label(header, "🦦 " + (level ? "Lv." + level + " " + STAGES[level - 1] : "단계 미확인"), large ? 13 : 11, mint, true);
w.addSpacer(large ? 10 : 4);
const heading = ["오늘의 종합", summary?.who, clean(summary?.when)].filter(Boolean).join(" · ");
label(w, heading, large ? 13 : 11, mint, true);
w.addSpacer(large ? 4 : 2);
const body = summary ? clean(summary.body).replace(/\s+/g, " ") : "오늘의 종합을 불러오지 못했어요.";
label(w, body, large ? 13 : 11, white, false, large ? 5 : 2);
w.addSpacer();

for (let r = 0; r < 3; r++) {
  if (r) w.addSpacer(large ? 7 : 3);
  const row = w.addStack();
  row.layoutHorizontally();
  for (let c = 0; c < 2; c++) {
    if (c) row.addSpacer(large ? 8 : 5);
    const [name, status] = tiles[r * 2 + c];
    const cell = row.addStack();
    cell.backgroundColor = panel;
    cell.cornerRadius = large ? 11 : 6;
    if (large) {
      cell.layoutVertically();
      cell.setPadding(7, 10, 7, 10);
      const top = cell.addStack();
      label(top, name, 12, mint, true);
      top.addSpacer();
      cell.addSpacer(2);
      label(cell, status || "현황 없음", 12, white);
    } else {
      cell.centerAlignContent();
      cell.setPadding(3, 5, 3, 5);
      label(cell, name, 10, mint, true);
      cell.addSpacer();
      label(cell, status || "현황 없음", 10, muted);
    }
  }
}

w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
Script.setWidget(w);
Script.complete();
