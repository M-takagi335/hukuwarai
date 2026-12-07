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
    let touchStroke = null;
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

    function pinchPosition(touches) {
      const first = touches[0];
      const second = touches[1];
      const rect = viewport.getBoundingClientRect();
      return {
        x: ((first.clientX + second.clientX) / 2 - rect.left) / rect.width,
        y: ((first.clientY + second.clientY) / 2 - rect.top) / rect.height,
        distance: Math.max(1, Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY))
      };
    }

    function startPinch(touches) {
      const position = pinchPosition(touches);
      pinch = {
        anchorX: (position.x - viewX) / zoom,
        anchorY: (position.y - viewY) / zoom,
        distance: position.distance,
        zoom
      };
      pinching = true;
      // The first finger may have started a stroke before the second arrived.
      active = null;
      touchStroke = null;
      hidePreview();
      render();
      onChange({ canUndo: false, visibleInk, drawing: true });
    }

    function movePinch(touches) {
      const position = pinchPosition(touches);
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

    function beginStroke(position) {
      active = { ...brush(), points: [point(position, canvas.getBoundingClientRect())] };
      updatePreview(position);
      render();
      onChange({ canUndo: false, visibleInk, drawing: true });
    }

    function finishStroke(position, hover = false) {
      if (position) addPoints(position);
      operations.push(active);
      active = null;
      if (hover) updatePreview(position);
      else hidePreview();
      update();
    }

    canvas.addEventListener("pointerdown", event => {
      if (!editable || event.pointerType === "touch" || event.button !== 0 ||
          !event.isPrimary || pointer !== null || touchStroke !== null || pinching) return;
      event.preventDefault();
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      beginStroke(event);
    });

    canvas.addEventListener("pointerenter", event => {
      if (event.isPrimary && event.pointerType !== "touch" && pointer === null &&
          touchStroke === null && !pinching) updatePreview(event);
    });
    canvas.addEventListener("pointerleave", event => {
      if (event.pointerType !== "touch") hidePreview();
    });
    canvas.addEventListener("pointermove", event => {
      if (event.pointerType === "touch" || !event.isPrimary || pinching || touchStroke !== null ||
          (pointer !== null && event.pointerId !== pointer)) return;
      updatePreview(event);
      if (event.pointerId !== pointer) return;
      addPoints(event);
      render();
    });

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      canvas.addEventListener(type, event => {
        if (event.pointerId !== pointer) return;
        pointer = null;
        const ended = event.type === "pointerup";
        finishStroke(ended ? event : null, ended);
      });
    }

    // Safari can take over a pinch before both pointer streams are available.
    // Read both contacts from the same non-passive touch event.
    const preventDefault = event => {
      if (editable && event.cancelable) event.preventDefault();
    };

    canvas.addEventListener("touchstart", event => {
      if (!editable || pointer !== null) return;
      preventDefault(event);
      const touches = event.targetTouches;
      if (touches.length === 2) startPinch(touches);
      if (touches.length !== 1 || pinching || touchStroke !== null) return;
      touchStroke = touches[0].identifier;
      beginStroke(touches[0]);
    }, { passive: false });

    canvas.addEventListener("touchmove", event => {
      if (!editable || pointer !== null) return;
      preventDefault(event);
      const touches = event.targetTouches;
      if (touches.length >= 2) {
        if (!pinching) startPinch(touches);
        else movePinch(touches);
        return;
      }
      const touch = touches[0];
      if (pinching || !touch || touch.identifier !== touchStroke) return;
      updatePreview(touch);
      addPoints(touch);
      render();
    }, { passive: false });

    function endTouch(event) {
      if (!editable) return;
      preventDefault(event);
      if (pinching) {
        const touches = event.targetTouches;
        if (touches.length >= 2) startPinch(touches);
        if (!touches.length) {
          pinching = false;
          pinch = null;
          update();
        }
        return;
      }
      const touch = Array.from(event.changedTouches).find(contact => contact.identifier === touchStroke);
      if (!touch) return;
      touchStroke = null;
      finishStroke(event.type === "touchend" ? touch : null);
    }

    canvas.addEventListener("touchend", endTouch, { passive: false });
    canvas.addEventListener("touchcancel", endTouch);
    for (const type of ["gesturestart", "gesturechange"]) {
      viewport.addEventListener(type, preventDefault, { passive: false });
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
        if (pointer !== null || touchStroke !== null || pinching || !editable) return;
        operations.pop();
        update();
      },
      clear() {
        if (pointer !== null || touchStroke !== null || pinching || !editable || !visibleInk) return;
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
