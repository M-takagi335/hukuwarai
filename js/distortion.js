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

  function makeTransform(stroke, strength, width, height) {
    const box = bounds(stroke.points);
    const centerX = (box.left + box.right) / 2;
    const centerY = (box.top + box.bottom) / 2;
    const angle = random(.42, 1.3) * (Math.random() < .5 ? -1 : 1) * strength;
    const scale = 1 + random(-.54, .65) * strength;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const phaseX = random(0, 2 * Math.PI);
    const phaseY = random(0, 2 * Math.PI);
    const wave = random(12, 39) * strength;
    const slideAngle = random(0, 2 * Math.PI);
    const slide = random(72, 210) * strength;
    const local = ({ x, y }) => {
      const dx = x - centerX;
      const dy = y - centerY;
      return {
        x: scale * (dx * cosine - dy * sine) + wave * Math.sin(dy / 49 + dx / 86 + phaseX),
        y: scale * (dx * sine + dy * cosine) + wave * Math.sin(dx / 57 - dy / 92 + phaseY)
      };
    };

    const shape = bounds(stroke.points.map(local));
    const margin = 12 + stroke.width * scale / 2;
    const fit = Math.min(1,
      (width - 2 * margin) / Math.max(1, shape.right - shape.left),
      (height - 2 * margin) / Math.max(1, shape.bottom - shape.top));
    const offsetX = clamp(centerX + Math.cos(slideAngle) * slide,
      margin - shape.left * fit, width - margin - shape.right * fit);
    const offsetY = clamp(centerY + Math.sin(slideAngle) * slide,
      margin - shape.top * fit, height - margin - shape.bottom * fit);
    const move = point => {
      const { x, y } = local(point);
      return { x: x * fit + offsetX, y: y * fit + offsetY };
    };
    return { move, widthScale: scale * fit };
  }

  function prepare(strokes, level, width, height) {
    const strength = [.25, .43, .65, .84, 1][level - 1];
    const transformed = [];
    const mask = document.createElement("canvas");
    mask.width = width;
    mask.height = height;
    const maskContext = mask.getContext("2d", { willReadFrequently: true });
    const erasers = strokes.flatMap((stroke, index) =>
      stroke.erase ? [{ stroke, index, area: bounds(stroke.points) }] : []);
    // Later erasers travel with each earlier pen stroke they affected.
    for (const [index, stroke] of strokes.entries()) {
      if (stroke.erase) continue;
      const { move, widthScale } = makeTransform(stroke, strength, width, height);
      const mapStroke = original => ({
        original,
        target: original.points.map(move),
        targetWidth: original.width * widthScale
      });
      const ink = bounds(stroke.points);
      const erasures = erasers.filter(({ stroke: eraser, index: eraserIndex, area }) => {
        const padding = (eraser.width + stroke.width) / 2;
        return eraserIndex > index && area.right + padding >= ink.left && area.left - padding <= ink.right &&
          area.bottom + padding >= ink.top && area.top - padding <= ink.bottom;
      }).map(entry => entry.stroke);
      if (erasures.length && !hasRemainingInk(maskContext, stroke, ink, erasures)) continue;
      transformed.push({ ink: mapStroke(stroke), erasures: erasures.map(mapStroke) });
    }
    return transformed;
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
