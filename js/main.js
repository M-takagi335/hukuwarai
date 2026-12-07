"use strict";

const byId = id => document.getElementById(id);
const canvas = byId("drawing");
const prompts = [
  "犬", "猫", "うさぎ", "魚", "ちょうちょ", "カメ",
  "車", "電車", "飛行機", "船", "自転車",
  "家", "学校", "ビル", "橋",
  "花", "木", "きのこ", "雲", "山",
  "りんご", "バナナ", "ケーキ", "おにぎり", "アイスクリーム",
  "時計", "傘", "靴", "かばん", "メガネ", "カップ", "鉛筆", "本"
];
const palette = [
  ["墨", "#292621"], ["赤", "#c74c3d"], ["山吹", "#c78412"],
  ["緑", "#267362"], ["青", "#355d9f"], ["紫", "#804f85"]
];

let color = palette[0][1];
let erase = false;
let promptIndex = Math.floor(Math.random() * prompts.length);
let mode = "start";
let state = { canUndo: false, visibleInk: false, drawing: false };
let original = [];
let result = [];
let showOriginal = false;
let animating = false;
let saving = false;

const drawing = Drawing.create(canvas, () => ({
  color, erase, width: Number(byId("width").value) + (erase ? 4 : 0)
}), next => {
  state = next;
  updateControls();
});
const renderResult = Distortion.renderer(canvas);

function announce(message) {
  byId("status").textContent = message;
}

function updateControls() {
  byId("undo").disabled = !state.canUndo || state.drawing;
  byId("clear").disabled = !state.visibleInk || state.drawing;
  byId("change-prompt").disabled = state.drawing;
  byId("transform").disabled = animating || !state.visibleInk || state.drawing;
  for (const id of ["before", "after", "strength", "restart"]) byId(id).disabled = animating;
  byId("save").disabled = animating || saving;
}

function showMode(next) {
  mode = next;
  const isResult = mode === "result";
  byId("start").hidden = mode !== "start";
  byId("game").hidden = mode === "start";
  byId("draw-controls").hidden = isResult;
  byId("result-controls").hidden = !isResult;
  byId("restart").hidden = !isResult;
  byId("change-prompt").hidden = isResult;
  byId("prompt-label").textContent = isResult ? prompts[promptIndex] : "今日のお題";
  byId("game-title").textContent = isResult ? "できあがり！" : prompts[promptIndex];
  byId("transform").textContent = isResult ? "もう一度変形する ↻" : "福笑いにする";
  drawing.setEditable(mode === "draw");
  document.querySelectorAll(".steps li").forEach((step, index) => {
    if (index === ["start", "draw", "result"].indexOf(mode)) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
  byId("game-title").focus({ preventScroll: true });
  updateControls();
}

function nextPrompt() {
  promptIndex = (promptIndex + 1 + Math.floor(Math.random() * (prompts.length - 1))) % prompts.length;
}

function selectTool(useEraser) {
  erase = useEraser;
  byId("pen").setAttribute("aria-pressed", String(!erase));
  byId("eraser").setAttribute("aria-pressed", String(erase));
}

for (const [name, shade] of palette) {
  const swatch = document.createElement("button");
  const dot = document.createElement("span");
  dot.style.setProperty("--swatch", shade);
  swatch.append(dot);
  swatch.setAttribute("aria-label", name);
  swatch.setAttribute("aria-pressed", String(shade === color));
  swatch.addEventListener("click", () => {
    color = shade;
    for (const button of byId("colors").children) {
      button.setAttribute("aria-pressed", String(button === swatch));
    }
    selectTool(false);
  });
  byId("colors").append(swatch);
}

function compare(originalSelected) {
  showOriginal = originalSelected;
  byId("before").setAttribute("aria-pressed", String(showOriginal));
  byId("after").setAttribute("aria-pressed", String(!showOriginal));
  if (showOriginal) drawing.render();
  else renderResult(result, 1);
}

function transform() {
  if (animating || state.drawing || !state.visibleInk) return;
  if (mode === "draw") original = drawing.snapshot();
  result = Distortion.prepare(original, Number(byId("strength").value), canvas.width, canvas.height);
  animating = true;
  showMode("result");
  showOriginal = false;
  byId("before").setAttribute("aria-pressed", "false");
  byId("after").setAttribute("aria-pressed", "true");
  drawing.render();
  byId("game-title").textContent = "変形中…";
  announce("線が動いています。");

  const complete = () => {
    animating = false;
    byId("game-title").textContent = "できあがり！";
    compare(false);
    announce("福笑いができあがりました。");
    updateControls();
  };

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    complete();
    return;
  }
  const start = performance.now();
  function animate(now) {
    const progress = Math.max(0, Math.min(1, (now - start) / 1050));
    if (progress === 1) {
      complete();
      return;
    }
    renderResult(result, progress * progress * (3 - 2 * progress));
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
}

function save() {
  if (animating || saving) return;
  saving = true;
  updateControls();
  const exportCanvas = document.createElement("canvas");
  exportCanvas.width = canvas.width;
  exportCanvas.height = canvas.height;
  const context = exportCanvas.getContext("2d");
  context.fillStyle = "#fffdf6";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(canvas, 0, 0);
  const filename = `書く福笑い-${prompts[promptIndex]}-${showOriginal ? "元の絵" : "福笑い"}.png`;
  exportCanvas.toBlob(blob => {
    saving = false;
    updateControls();
    if (!blob) {
      announce("PNGを作成できませんでした。もう一度お試しください。");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }, "image/png");
}

byId("start-game").addEventListener("click", () => showMode("draw"));
byId("change-prompt").addEventListener("click", () => {
  nextPrompt();
  byId("game-title").textContent = prompts[promptIndex];
  announce(`お題は「${prompts[promptIndex]}」です。`);
});
byId("pen").addEventListener("click", () => selectTool(false));
byId("eraser").addEventListener("click", () => selectTool(true));
byId("undo").addEventListener("click", drawing.undo);
byId("clear").addEventListener("click", drawing.clear);
byId("transform").addEventListener("click", transform);
byId("before").addEventListener("click", () => compare(true));
byId("after").addEventListener("click", () => compare(false));
byId("save").addEventListener("click", save);
byId("restart").addEventListener("click", () => {
  original = [];
  result = [];
  drawing.reset();
  selectTool(false);
  nextPrompt();
  announce("");
  showMode("draw");
});
byId("width").addEventListener("input", event => {
  byId("width-value").value = event.target.value;
});
byId("strength").addEventListener("input", event => {
  const label = ["ほんのり", "控えめ", "ほどほど", "大胆", "めちゃくちゃ"][event.target.value - 1];
  byId("strength-value").value = label;
  event.target.setAttribute("aria-valuetext", label);
});
