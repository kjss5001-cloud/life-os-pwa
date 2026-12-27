// Life OS 위젯 (Scriptable)
// 사용법: Scriptable 앱에서 새 스크립트를 만들고 이 내용을 붙여넣은 뒤,
// 홈 화면에 Scriptable 위젯을 추가하고 이 스크립트를 고르세요. 큰 위젯 권장.
const DATA_URL = "https://kjss5001-cloud.github.io/life-os-pwa/data.json";
const APP_URL = "https://kjss5001-cloud.github.io/life-os-pwa/";

let data = null;
try {
  data = await new Request(DATA_URL).loadJSON();
} catch (e) {}

const w = new ListWidget();
w.backgroundColor = new Color("#1c1c1e");
w.url = APP_URL;
w.setPadding(14, 14, 14, 14);

const title = w.addText("현준의 Life OS");
title.font = Font.boldSystemFont(16);
title.textColor = Color.white();
w.addSpacer(6);

// 오늘의 종합: 짱구/맹구 시간대 교차
const summaries = (data && data.summaries) || [];
if (summaries.length) {
  const idx = Math.floor(new Date().getHours() / 3) % summaries.length;
  const s = summaries[idx];
  const head = w.addText("오늘의 종합 · " + s.who + "  " + (s.when || ""));
  head.font = Font.systemFont(11);
  head.textColor = new Color("#aeaeb2");
  const body = w.addText(String(s.body || "").replace(/<br>/g, "\n"));
  body.font = Font.systemFont(12);
  body.textColor = Color.white();
  body.lineLimit = 4;
}
w.addSpacer(8);

const tiles = [
  ["📅 일정", "이번 코스 1/2~3"],
  ["🧹 정리", "안 읽음 17건"],
  ["👛 돈", "자동 기록 정상"],
  ["🏋 건강", "운동 주 2/3회"],
  ["💼 일", "공고 45건"],
  ["👕 스케줄러", "옷 5벌 동기화"],
];
for (let r = 0; r < 3; r++) {
  const row = w.addStack();
  row.layoutHorizontally();
  for (let c = 0; c < 2; c++) {
    const t = tiles[r * 2 + c];
    const cell = row.addStack();
    cell.layoutVertically();
    cell.backgroundColor = new Color("#2c2c2e");
    cell.cornerRadius = 12;
    cell.setPadding(8, 10, 8, 10);
    const a = cell.addText(t[0]);
    a.font = Font.systemFont(13);
    a.textColor = Color.white();
    const b = cell.addText(t[1]);
    b.font = Font.systemFont(11);
    b.textColor = new Color("#aeaeb2");
    if (c === 0) row.addSpacer(8);
  }
  if (r < 2) w.addSpacer(8);
}

w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
Script.setWidget(w);
Script.complete();
