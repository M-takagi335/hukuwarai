"use strict";

window.Distortion = (() => {
  const random = (min, max) => min + Math.random() * (max - min);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function bounds(points) {
    const result = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const { x, y } of points) {
      result.left = Math.min(x, result.left);
      result.right = Math.max(x, result.right);
      result.top = Math.min(y, result.top);
      result.bottom = Math.max(y, result.bottom);
    }
    return result;
  }

  // Distances are measured on a 660 px short side and scale with the drawing area.
  const levels = [
    { distance: 3, angle: .1, scale: .001, wave: .15, share: .2 },
    { distance: 11, angle: 1.2, scale: .015, wave: .9, share: .45 },
    { distance: 23, angle: 3, scale: .035, wave: 2.1, share: .65 },
    { distance: 41, angle: 7, scale: .075, wave: 4.6, share: .8 },
    { distance: 70, angle: 13, scale: .145, wave: 9, share: 1 }
  ];

  function makeTransform(stroke, profile, width, height) {
    const box = bounds(stroke.points);
    const centerX = (box.left + box.right) / 2;
    const centerY = (box.top + box.bottom) / 2;
    const size = Math.min(width, height) / 660;
    const signed = limit => random(.55, 1) * limit * (Math.random() < .5 ? -1 : 1);
    const angle = signed(profile.angle) * Math.PI / 180;
    const scaleDelta = signed(profile.scale);
    const phaseX = random(0, 2 * Math.PI);
    const phaseY = random(0, 2 * Math.PI);
    const wave = random(.55, 1) * profile.wave * size;
    const direction = random(0, 2 * Math.PI);
    const distance = random(.55, 1) * profile.distance * size;
    const dx = Math.cos(direction) * distance;
    const dy = Math.sin(direction) * distance;
    const radius = stroke.width / 2;
    const limit = profile.distance * size;

    function fit(factor, preserveEdges) {
      const scale = 1 + scaleDelta * factor;
      const cosine = Math.cos(angle * factor);
      const sine = Math.sin(angle * factor);
      const local = ({ x, y }) => {
        const px = x - centerX;
        const py = y - centerY;
        return {
          x: centerX + scale * (px * cosine - py * sine) +
            wave * factor * Math.sin(py / (49 * size) + px / (86 * size) + phaseX),
          y: centerY + scale * (px * sine + py * cosine) +
            wave * factor * Math.sin(px / (57 * size) - py / (92 * size) + phaseY)
        };
      };
      const shape = bounds(stroke.points.map(local));
      const padding = radius * scale;
      const left = preserveEdges ? Math.min(0, box.left - radius) : 0;
      const right = preserveEdges ? Math.max(width, box.right + radius) : width;
      const top = preserveEdges ? Math.min(0, box.top - radius) : 0;
      const bottom = preserveEdges ? Math.max(height, box.bottom + radius) : height;
      const minX = left + padding - shape.left;
      const maxX = right - padding - shape.right;
      const minY = top + padding - shape.top;
      const maxY = bottom - padding - shape.bottom;
      if (minX > maxX || minY > maxY) return null;

      // The nearest feasible offset must also respect the translation budget.
      const nearX = clamp(0, minX, maxX);
      const nearY = clamp(0, minY, maxY);
      if (Math.hypot(nearX, nearY) > limit) return null;
      let offsetX = clamp(dx, minX, maxX);
      let offsetY = clamp(dy, minY, maxY);
      if (Math.hypot(offsetX, offsetY) > limit) {
        const extraX = offsetX - nearX;
        const extraY = offsetY - nearY;
        const remaining = Math.max(0, limit ** 2 - nearX ** 2 - nearY ** 2);
        const dot = nearX * extraX + nearY * extraY;
        const fraction = remaining === 0 ? 0 :
          remaining / (Math.hypot(dot, Math.hypot(extraX, extraY) * Math.sqrt(remaining)) + dot);
        offsetX = nearX + extraX * fraction;
        offsetY = nearY + extraY * fraction;
      }
      return {
        move(point) {
          const { x, y } = local(point);
          return { x: x + offsetX, y: y + offsetY };
        },
        widthScale: scale
      };
    }

    for (const preserveEdges of [false, true]) {
      for (const factor of [1, .5, .25, 0]) {
        const transformation = fit(factor, preserveEdges);
        if (transformation) return transformation;
      }
    }
    return { move: point => point, widthScale: 1 };
  }

  function chooseStrokes(count, share) {
    const indices = Array.from({ length: count }, (_, index) => index);
    const selectedCount = Math.ceil(count * share);
    for (let index = 0; index < selectedCount; index++) {
      const swap = index + Math.floor(Math.random() * (count - index));
      [indices[index], indices[swap]] = [indices[swap], indices[index]];
    }
    return new Set(indices.slice(0, selectedCount));
  }

  function prepare(strokes, level, width, height) {
    const profile = levels[level - 1];
    const visible = [];
    const mask = document.createElement("canvas");
    mask.width = width;
    mask.height = height;
    const maskContext = mask.getContext("2d", { willReadFrequently: true });
    const erasers = strokes.flatMap((stroke, index) =>
      stroke.erase ? [{ stroke, index, area: bounds(stroke.points) }] : []);
    // Later erasers travel with each earlier pen stroke they affected.
    for (const [index, stroke] of strokes.entries()) {
      if (stroke.erase) continue;
      const ink = bounds(stroke.points);
      const erasures = erasers.filter(({ stroke: eraser, index: eraserIndex, area }) => {
        const padding = (eraser.width + stroke.width) / 2;
        return eraserIndex > index && area.right + padding >= ink.left && area.left - padding <= ink.right &&
          area.bottom + padding >= ink.top && area.top - padding <= ink.bottom;
      }).map(entry => entry.stroke);
      if (erasures.length && !hasRemainingInk(maskContext, stroke, ink, erasures)) continue;
      visible.push({ stroke, erasures });
    }

    const selected = chooseStrokes(visible.length, profile.share);
    return visible.map(({ stroke, erasures }, index) => {
      const transform = selected.has(index) ? makeTransform(stroke, profile, width, height) : null;
      const mapStroke = original => ({
        original,
        target: transform ? original.points.map(transform.move) : original.points,
        targetWidth: original.width * (transform?.widthScale ?? 1)
      });
      return { ink: mapStroke(stroke), erasures: erasures.map(mapStroke) };
    });
  }

  function hasRemainingInk(context, stroke, ink, erasures) {
    const { width, height } = context.canvas;
    const radius = stroke.width / 2 + 1;
    const x = Math.max(0, Math.floor(ink.left - radius));
    const y = Math.max(0, Math.floor(ink.top - radius));
    const right = Math.min(width, Math.ceil(ink.right + radius));
    const bottom = Math.min(height, Math.ceil(ink.bottom + radius));
    context.clearRect(0, 0, width, height);
    Drawing.paint(context, stroke);
    for (const erasure of erasures) Drawing.paint(context, erasure);
    const pixels = context.getImageData(x, y, right - x, bottom - y).data;
    return pixels.some((value, index) => index % 4 === 3 && value > 0);
  }

  function renderer(canvas) {
    const context = canvas.getContext("2d");
    const layer = document.createElement("canvas");
    layer.width = canvas.width;
    layer.height = canvas.height;
    const layerContext = layer.getContext("2d");

    function paint(targetContext, { original, target, targetWidth }, progress) {
      const points = original.points.map(({ x, y }, index) => ({
        x: x + (target[index].x - x) * progress,
        y: y + (target[index].y - y) * progress
      }));
      Drawing.paint(targetContext, original, points,
        original.width + (targetWidth - original.width) * progress);
    }

    return (result, progress) => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const { ink, erasures } of result) {
        if (!erasures.length) {
          paint(context, ink, progress);
          continue;
        }
        layerContext.clearRect(0, 0, layer.width, layer.height);
        paint(layerContext, ink, progress);
        for (const erasure of erasures) paint(layerContext, erasure, progress);
        context.drawImage(layer, 0, 0);
      }
    };
  }

  return { prepare, renderer };
})();
