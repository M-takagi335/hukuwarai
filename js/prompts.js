"use strict";

window.Prompts = (() => {
  const everyday = [
    "犬", "猫", "うさぎ", "魚", "ちょうちょ", "カメ",
    "車", "電車", "飛行機", "船", "自転車", "家", "学校", "ビル", "橋",
    "花", "木", "きのこ", "雲", "山", "りんご", "バナナ", "ケーキ",
    "おにぎり", "アイスクリーム", "時計", "傘", "靴", "かばん",
    "メガネ", "カップ", "鉛筆", "本"
  ];
  const faces = [
    "普通の人間の顔", "怒っている顔", "泣いている顔", "大笑いしている顔",
    "驚いている顔", "寝起きの顔", "困っている顔", "目が3つある顔",
    "鼻がとても大きい顔", "口が2つある顔", "左右で形が違う顔",
    "目がとても離れている顔", "とても細長い顔"
  ];
  const subjects = ["宇宙人", "モンスター", "小さなロボット", "森の生き物", "猫", "うさぎ", "犬", "おばけ"];
  const shapes = ["四角い顔", "細長い顔", "まんまるの顔", "左右で形が違う顔", "大きな鼻", "とがった耳"];
  const details = ["目が3つ", "口が2つ", "片目だけつり上がっている", "目がとても離れている", "歯が1本だけ見える"];
  const expressions = ["大笑いしている", "びっくりしている", "眠そうな", "困り顔の", "怒っている"];
  const characters = subjects.flatMap(subject => shapes.flatMap(shape => details.flatMap(detail =>
    expressions.map(expression => `${shape}で、${detail}${detail.endsWith("つ") ? "ある" : ""}、${expression}${subject}`)
  )));

  const groups = [everyday, faces, characters];
  const pool = new Map();
  let previous = "";

  function draw() {
    const roll = Math.random();
    const group = groups[roll < .2 ? 0 : roll < .4 ? 1 : 2];
    if (!pool.get(group)?.length) pool.set(group, [...group]);
    const remaining = pool.get(group);
    let index = Math.floor(Math.random() * remaining.length);
    if (remaining[index] === previous) index = (index + 1) % remaining.length;
    previous = remaining[index];
    remaining[index] = remaining.at(-1);
    remaining.pop();
    return previous;
  }

  return { draw };
})();
