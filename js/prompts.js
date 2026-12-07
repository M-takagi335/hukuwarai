"use strict";

window.Prompts = (() => {
  const subjects = ["宇宙人", "モンスター", "小さなロボット", "森の生き物", "猫", "うさぎ", "犬", "おばけ"];
  const shapes = ["四角い顔", "細長い顔", "まんまるの顔", "左右で形が違う顔", "大きな鼻", "とがった耳"];
  const details = ["目が3つ", "口が2つ", "片目だけつり上がっている", "目がとても離れている", "歯が1本だけ見える"];
  const expressions = ["大笑いしている", "びっくりしている", "眠そうな", "困り顔の", "怒っている"];
  const characters = subjects.flatMap(subject => shapes.flatMap(shape => details.flatMap(detail =>
    expressions.map(expression => `${shape}で、${detail}${detail.endsWith("つ") ? "ある" : ""}、${expression}${subject}`)
  )));

  let remaining = [];
  let previous = "";

  function draw() {
    if (!remaining.length) remaining = [...characters];
    let index = Math.floor(Math.random() * remaining.length);
    if (remaining[index] === previous) index = (index + 1) % remaining.length;
    previous = remaining[index];
    remaining[index] = remaining.at(-1);
    remaining.pop();
    return previous;
  }

  return { draw };
})();
