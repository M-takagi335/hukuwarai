"use strict";

window.Drawing = (() => {
  function paint(context, stroke, points = stroke.points, width = stroke.width, erase = stroke.erase) {
    context.globalCompositeOperation = erase ? "destination-out" : "source-over";
    context.strokeStyle = context.fillStyle = stroke.color;
    context.lineCap = context.lineJoin = "round";
    context.lineWidth = width;
    context.beginPath();
    if (points.length === 1) {
      context.arc(points[0].x, points[0].y, width / 2, 0, 2 * Math.PI);
      context.fill();
    } else {
      context.moveTo(points[0].x, points[0].y);
      for (const { x, y } of points) context.lineTo(x, y);
      context.stroke();
    }
    context.globalCompositeOperation = "source-over";
  }

  function create(canvas, brush, onChange, eraserRing) {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const operations = [];
    let pointer = null;
    let active = null;
    let editable = false;
    let visibleInk = false;
    let previewPoint = null;

    function render() {
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const operation of operations) {
        if (operation.clear) context.clearRect(0, 0, canvas.width, canvas.height);
        else paint(context, operation);
      }
      if (active) paint(context, active);
    }

    function strokes() {
      const lastClear = operations.findLastIndex(operation => operation.clear);
      return operations.slice(lastClear + 1);
    }

    function update() {
      render();
      const current = strokes();
      visibleInk = current.some(stroke => !stroke.erase);
      if (visibleInk && current.some(stroke => stroke.erase)) {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        visibleInk = false;
        for (let index = 3; index < pixels.length; index += 4) {
          if (pixels[index]) {
            visibleInk = true;
            break;
          }
        }
      }
      onChange({ canUndo: operations.length > 0, visibleInk, drawing: false });
    }

    function point(event, rect) {
      return {
        x: Math.max(0, Math.min(canvas.width, (event.clientX - rect.left) * canvas.width / rect.width)),
        y: Math.max(0, Math.min(canvas.height, (event.clientY - rect.top) * canvas.height / rect.height))
      };
    }

    function refreshPreview() {
      const { erase, width } = active ?? brush();
      const visible = editable && previewPoint !== null && erase;
      eraserRing.hidden = !visible;
      canvas.toggleAttribute("data-eraser-preview", visible);
      if (!visible) return;
      eraserRing.style.left = `${previewPoint.x / canvas.width * 100}%`;
      eraserRing.style.top = `${previewPoint.y / canvas.height * 100}%`;
      eraserRing.style.width = `${width / canvas.width * 100}%`;
    }

    function updatePreview(event) {
      const rect = canvas.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom;
      previewPoint = inside ? point(event, rect) : null;
      refreshPreview();
    }

    function hidePreview() {
      previewPoint = null;
      refreshPreview();
    }

    function addPoints(event) {
      const rect = canvas.getBoundingClientRect();
      const samples = event.getCoalescedEvents?.() ?? [];
      for (const sample of [...samples, event]) {
        const next = point(sample, rect);
        const last = active.points.at(-1);
        const distance = Math.hypot(next.x - last.x, next.y - last.y);
        if (distance < .5) continue;
        // Subdivide fast pointer moves so the distortion can bend a long segment.
        const count = Math.ceil(distance / 8);
        for (let index = 1; index <= count; index++) {
          active.points.push({
            x: last.x + (next.x - last.x) * index / count,
            y: last.y + (next.y - last.y) * index / count
          });
        }
      }
    }

    canvas.addEventListener("pointerdown", event => {
      if (!editable || pointer !== null || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      active = { ...brush(), points: [point(event, canvas.getBoundingClientRect())] };
      updatePreview(event);
      render();
      onChange({ canUndo: false, visibleInk, drawing: true });
    });

    canvas.addEventListener("pointerenter", event => {
      if (event.isPrimary && event.pointerType !== "touch" && pointer === null) updatePreview(event);
    });
    canvas.addEventListener("pointerleave", hidePreview);

    canvas.addEventListener("pointermove", event => {
      if (!event.isPrimary || (pointer !== null && event.pointerId !== pointer)) return;
      if (event.pointerType !== "touch" || event.pointerId === pointer) updatePreview(event);
      if (event.pointerId !== pointer) return;
      addPoints(event);
      render();
    });

    function finish(event) {
      if (event.pointerId !== pointer) return;
      if (event.type === "pointerup") addPoints(event);
      operations.push(active);
      active = null;
      pointer = null;
      if (event.type === "pointerup" && event.pointerType !== "touch") updatePreview(event);
      else hidePreview();
      update();
    }

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      canvas.addEventListener(type, finish);
    }

    return {
      render,
      refreshPreview,
      snapshot: () => strokes().map(stroke => ({ ...stroke, points: stroke.points.map(point => ({ ...point })) })),
      setEditable(value) {
        editable = value;
        canvas.toggleAttribute("data-readonly", !value);
        if (!value) hidePreview();
      },
      undo() {
        if (pointer !== null || !editable) return;
        operations.pop();
        update();
      },
      clear() {
        if (pointer !== null || !editable || !visibleInk) return;
        operations.push({ clear: true });
        update();
      },
      reset() {
        operations.length = 0;
        update();
      }
    };
  }

  return { create, paint };
})();
