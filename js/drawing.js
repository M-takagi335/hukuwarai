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
    const surface = canvas.parentElement;
    const viewport = surface.parentElement;
    const touches = new Map();
    let zoom = 1;
    let viewX = 0;
    let viewY = 0;
    let pinch = null;
    let pinching = false;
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

    function setView(scale, x, y) {
      zoom = scale;
      viewX = Math.min(0, Math.max(1 - zoom, x));
      viewY = Math.min(0, Math.max(1 - zoom, y));
      surface.style.transform = zoom === 1 ? "" :
        `translate(${viewX * 100}%, ${viewY * 100}%) scale(${zoom})`;
    }

    function pinchPosition() {
      const [first, second] = touches.values();
      const rect = viewport.getBoundingClientRect();
      return {
        x: ((first.clientX + second.clientX) / 2 - rect.left) / rect.width,
        y: ((first.clientY + second.clientY) / 2 - rect.top) / rect.height,
        distance: Math.max(1, Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY))
      };
    }

    function startPinch() {
      const position = pinchPosition();
      pinch = {
        anchorX: (position.x - viewX) / zoom,
        anchorY: (position.y - viewY) / zoom,
        distance: position.distance,
        zoom
      };
      pinching = true;
      // The first finger may have started a stroke before the second arrived.
      active = null;
      pointer = null;
      hidePreview();
      render();
      onChange({ canUndo: false, visibleInk, drawing: true });
    }

    function movePinch() {
      const position = pinchPosition();
      const scale = Math.min(4, Math.max(1, pinch.zoom * position.distance / pinch.distance));
      setView(scale, position.x - pinch.anchorX * scale, position.y - pinch.anchorY * scale);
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
      if (!editable || event.button !== 0) return;
      if (event.pointerType === "touch") {
        if (pointer !== null && !touches.size) return;
        touches.set(event.pointerId, event);
        canvas.setPointerCapture(event.pointerId);
        if (touches.size === 2) startPinch();
        if (pinching) return;
      }
      if (pointer !== null || pinching || !event.isPrimary) return;
      event.preventDefault();
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      active = { ...brush(), points: [point(event, canvas.getBoundingClientRect())] };
      updatePreview(event);
      render();
      onChange({ canUndo: false, visibleInk, drawing: true });
    });

    canvas.addEventListener("pointerenter", event => {
      if (event.isPrimary && event.pointerType !== "touch" && pointer === null && !pinching) updatePreview(event);
    });
    canvas.addEventListener("pointerleave", hidePreview);

    canvas.addEventListener("pointermove", event => {
      if (touches.has(event.pointerId)) {
        touches.set(event.pointerId, event);
        if (pinching && touches.size >= 2) movePinch();
      }
      if (pinching || !event.isPrimary || (pointer !== null && event.pointerId !== pointer)) return;
      if (event.pointerType !== "touch" || event.pointerId === pointer) updatePreview(event);
      if (event.pointerId !== pointer) return;
      addPoints(event);
      render();
    });

    function finish(event) {
      if (touches.delete(event.pointerId) && pinching) {
        if (touches.size >= 2) startPinch();
        if (!touches.size) {
          pinching = false;
          pinch = null;
          update();
        }
        return;
      }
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
        if (!value) {
          hidePreview();
          setView(1, 0, 0);
        }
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
