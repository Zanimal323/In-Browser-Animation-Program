(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 600;
  const stage = document.querySelector("#stage");
  const ctx = stage.getContext("2d", { willReadFrequently: true });
  const $ = (selector) => document.querySelector(selector);
  const framesList = $("#framesList");
  const sizeSlider = $("#brushSize");
  const picker = $("#colorPicker");
  const hexInput = $("#hexInput");
  const cursor = $("#canvasCursor");
  const soundSelect = $("#soundSelect");
  const soundFiles = $("#soundFiles");
  const activeAudio = new Set();
  let draggedFrameIndex = null;
  let color = picker.value.toUpperCase();
  let tool = "pen";
  let brushSize = Number(sizeSlider.value);
  let currentFrame = 0;
  let onionEnabled = true;
  let onionCount = 1;
  let playing = false;
  let playbackTimer = null;
  let drawing = false;
  let lastPoint = null;
  let lassoPoints = [];
  let lassoPointerActive = false;
  let lassoPointerMoved = false;
  let lassoLastPoint = null;
  let soundModeEnabled = true;
  let nextSoundId = 1;
  let nextCueId = 1;
  const sounds = [];
  let soundCues = [];
  let recentColors = readColors("flipbook-recent-colors", [color]);
  let savedColors = readColors("flipbook-saved-colors", ["#20212B", "#F27F65", "#ECAF72", "#E7D993", "#8BC69C", "#6BB5A6", "#82A6D7", "#A78BC9", "#E59AB0", "#F5F2EB"]);

  function makeFrame(source) {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    if (source) canvas.getContext("2d").drawImage(source, 0, 0);
    return canvas;
  }

  const frames = [makeFrame(), makeFrame(), makeFrame()];
  const frameCtx = () => frames[currentFrame].getContext("2d", { willReadFrequently: true });
  const undoStack = [];
  const MAX_UNDO_STEPS = 20;

  function pushUndo(action) {
    undoStack.push(action);
    if (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
  }

  function cloneSoundCues() {
    return soundCues.map((cue) => ({ ...cue }));
  }

  function recordFrameUndo(label, index = currentFrame) {
    pushUndo({ type: "frame", index, frame: makeFrame(frames[index]), label });
  }

  function undo() {
    drawing = false;
    lastPoint = null;
    const action = undoStack.pop();
    if (!action) {
      $("#toolStatus").textContent = "Nothing to undo.";
      return;
    }

    if (action.type === "frame") {
      frames[action.index] = action.frame;
      currentFrame = action.index;
    } else if (action.type === "sound-cues") {
      soundCues = action.soundCues;
    } else if (action.type === "add-frame") {
      frames.splice(action.index, 1);
      soundCues = action.soundCues;
      currentFrame = action.previousCurrentFrame;
    } else if (action.type === "reorder-frame") {
      reorderFrame(action.to, action.from, false, false);
      soundCues = action.soundCues;
      currentFrame = action.previousCurrentFrame;
    } else {
      frames.splice(action.index, 0, action.frame);
      soundCues = action.soundCues;
      currentFrame = action.previousCurrentFrame;
    }

    lassoPoints = [];
    lassoPointerActive = false;
    lassoPointerMoved = false;
    lassoLastPoint = null;
    currentFrame = Math.max(0, Math.min(currentFrame, frames.length - 1));
    $("#toolStatus").textContent = `Undo: ${action.label}`;
    render();
    renderFrames();
  }

  function readColors(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "null");
      return Array.isArray(value) ? value.filter((item) => /^#[0-9a-f]{6}$/i.test(item)) : fallback;
    } catch (error) {
      console.warn(`Unable to load ${key} from local storage.`, error);
      return fallback;
    }
  }

  function persistColors(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      console.warn(`Unable to save ${key} to local storage.`, error);
    }
  }

  function render() {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    if (onionEnabled) {
      for (let distance = Math.min(onionCount, currentFrame); distance > 0; distance--) {
        ctx.save();
        ctx.globalAlpha = distance === 1 ? 0.22 : 0.11;
        ctx.drawImage(frames[currentFrame - distance], 0, 0);
        ctx.restore();
      }
    }
    ctx.drawImage(frames[currentFrame], 0, 0);
    if (tool === "lasso" && lassoPoints.length) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      lassoPoints.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      if (lassoPointerActive && lassoPoints.length > 1) ctx.lineTo(lassoPoints[0][0], lassoPoints[0][1]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      lassoPoints.forEach(([x, y]) => {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }
  }

  function renderFrames() {
    framesList.replaceChildren();
    frames.forEach((frame, index) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `frame-card${index === currentFrame ? " selected" : ""}`;
      card.draggable = true;
      card.title = `Frame ${index + 1} — drag to reorder`;
      card.setAttribute("aria-label", `Frame ${index + 1}${index === currentFrame ? ", selected" : ""}`);
      const thumbnail = document.createElement("canvas");
      thumbnail.width = 160;
      thumbnail.height = 100;
      thumbnail.className = "frame-thumb";
      thumbnail.getContext("2d").drawImage(frame, 0, 0, 160, 100);
      const meta = document.createElement("span");
      meta.className = "frame-meta";
      meta.innerHTML = `<span>${String(index + 1).padStart(2, "0")}</span><span class="frame-duration">${(1000 / fps()).toFixed(0)}ms</span>`;
      const cues = soundCues.filter((cue) => cue.frame === index);
      card.setAttribute("aria-label", `Frame ${index + 1}${index === currentFrame ? ", selected" : ""}${cues.length ? `, ${cues.length} sound ${cues.length === 1 ? "cue" : "cues"}` : ""}`);
      card.append(thumbnail, meta);
      if (cues.length) {
        const cueBadges = document.createElement("span");
        cueBadges.className = "frame-sound-cues";
        cueBadges.textContent = `♫ ${cues.length} ${cues.length === 1 ? "sound" : "sounds"}`;
        card.append(cueBadges);
      }
      card.addEventListener("click", () => selectFrame(index));
      card.addEventListener("dragstart", (event) => {
        if (playing) stopPlayback();
        draggedFrameIndex = index;
        card.classList.add("dragging");
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(index));
        }
      });
      card.addEventListener("dragover", (event) => {
        if (draggedFrameIndex === null) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        framesList.querySelectorAll(".drop-before, .drop-after").forEach((item) => item.classList.remove("drop-before", "drop-after"));
        card.classList.add(event.clientX < card.getBoundingClientRect().left + card.offsetWidth / 2 ? "drop-before" : "drop-after");
      });
      card.addEventListener("drop", (event) => {
        event.preventDefault();
        if (draggedFrameIndex === null) return;
        const from = draggedFrameIndex;
        const dropAfter = event.clientX >= card.getBoundingClientRect().left + card.offsetWidth / 2;
        const insertionIndex = index + Number(dropAfter);
        const to = Math.max(0, Math.min(frames.length - 1, from < insertionIndex ? insertionIndex - 1 : insertionIndex));
        draggedFrameIndex = null;
        if (from !== to) reorderFrame(from, to);
        else renderFrames();
      });
      card.addEventListener("dragend", () => {
        draggedFrameIndex = null;
        framesList.querySelectorAll(".dragging, .drop-before, .drop-after").forEach((item) => item.classList.remove("dragging", "drop-before", "drop-after"));
      });
      framesList.append(card);
    });
    $("#frameCount").textContent = `${frames.length} ${frames.length === 1 ? "frame" : "frames"}`;
    updateSoundControls();
    renderSoundCues();
  }

  function fps() {
    return Math.max(1, Math.min(24, Number($("#fpsInput").value) || 8));
  }

  function selectFrame(index) {
    currentFrame = Math.max(0, Math.min(index, frames.length - 1));
    lassoPoints = [];
    lassoPointerActive = false;
    lassoPointerMoved = false;
    lassoLastPoint = null;
    render();
    renderFrames();
  }

  function updateSoundControls() {
    const soundMode = $("#soundModeToggle");
    soundSelect.disabled = !soundModeEnabled || sounds.length === 0;
    $("#addSoundCue").disabled = !soundModeEnabled || !soundSelect.value;
    $("#previewSound").disabled = !soundModeEnabled || !soundSelect.value;
    $("#addSoundCue").textContent = `Add at frame ${currentFrame + 1} · ${(currentFrame / fps()).toFixed(2)}s`;
    soundMode.setAttribute("aria-checked", String(soundModeEnabled));
    soundFiles.disabled = !soundModeEnabled;
    document.querySelector(".sound-upload").classList.toggle("disabled", !soundModeEnabled);
  }

  function renderSoundCues() {
    const list = $("#soundCueList");
    list.replaceChildren();
    soundCues.forEach((cue) => {
      const sound = sounds.find((item) => item.id === cue.soundId);
      if (!sound) return;
      const entry = document.createElement("div");
      entry.className = "sound-cue";
      const label = document.createElement("span");
      label.textContent = `${sound.name} · frame ${cue.frame + 1} · ${(cue.frame / fps()).toFixed(2)}s`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-sound-cue";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${sound.name} sound cue at frame ${cue.frame + 1}`);
      remove.addEventListener("click", () => {
        pushUndo({ type: "sound-cues", soundCues: cloneSoundCues(), label: "remove sound cue" });
        soundCues = soundCues.filter((item) => item.id !== cue.id);
        renderFrames();
      });
      entry.append(label, remove);
      list.append(entry);
    });
  }

  function setSoundStatus(message) {
    $("#soundStatus").textContent = message;
  }

  function playSound(soundId) {
    const sound = sounds.find((item) => item.id === soundId);
    if (!sound) return;
    const audio = new Audio(sound.url);
    activeAudio.add(audio);
    const cleanup = () => activeAudio.delete(audio);
    audio.addEventListener("ended", cleanup, { once: true });
    audio.addEventListener("error", () => {
      cleanup();
      setSoundStatus(`Could not load "${sound.name}". Use a supported audio file.`);
    }, { once: true });
    audio.play().catch((error) => {
      cleanup();
      setSoundStatus(`Could not play "${sound.name}": ${error.message}`);
    });
  }

  function playSoundCuesAtFrame(frame) {
    if (!soundModeEnabled) return;
    soundCues.filter((cue) => cue.frame === frame).forEach((cue) => playSound(cue.soundId));
  }

  function stopSounds() {
    activeAudio.forEach((audio) => {
      audio.pause();
      audio.currentTime = 0;
      activeAudio.delete(audio);
    });
  }

  function populateSoundChoices(preferredId) {
    const selected = String(preferredId || soundSelect.value);
    soundSelect.replaceChildren();
    if (!sounds.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "Add an audio file first";
      soundSelect.append(option);
    } else {
      sounds.forEach((sound) => {
        const option = document.createElement("option");
        option.value = String(sound.id);
        option.textContent = sound.name;
        soundSelect.append(option);
      });
      soundSelect.value = sounds.some((sound) => String(sound.id) === selected) ? selected : String(sounds[0].id);
    }
    updateSoundControls();
  }

  function setTool(nextTool) {
    tool = nextTool;
    document.querySelectorAll(".tool-button").forEach((button) => button.classList.toggle("active", button.dataset.tool === tool));
    const labels = { pen: "Pen tool", bucket: "Fill bucket", eyedropper: "Eyedropper", lasso: "Lasso fill — drag to outline and release to fill" };
    $("#toolStatus").textContent = labels[tool];
    stage.style.cursor = tool === "eyedropper" ? "copy" : tool === "lasso" ? "crosshair" : "crosshair";
    cursor.style.display = tool === "pen" ? "block" : "none";
  }

  function selectColor(nextColor, addToRecent = true) {
    if (!/^#[0-9a-f]{6}$/i.test(nextColor)) return;
    color = nextColor.toUpperCase();
    picker.value = color;
    hexInput.value = color;
    if (addToRecent) {
      recentColors = [color, ...recentColors.filter((item) => item.toUpperCase() !== color)].slice(0, 10);
      persistColors("flipbook-recent-colors", recentColors);
    }
    renderSwatches();
  }

  function renderSwatches() {
    const renderGroup = (element, colors, saved) => {
      element.replaceChildren();
      colors.forEach((swatchColor) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `swatch${saved ? " saved-swatch" : ""}${swatchColor.toUpperCase() === color ? " active-swatch" : ""}`;
        button.style.backgroundColor = swatchColor;
        button.title = `${swatchColor}${saved ? " — click to use" : ""}`;
        button.setAttribute("aria-label", `Use color ${swatchColor}`);
        button.addEventListener("click", () => selectColor(swatchColor));
        element.append(button);
      });
    };
    renderGroup($("#savedColors"), savedColors, true);
    renderGroup($("#recentColors"), recentColors, false);
  }

  function pointFromEvent(event) {
    const bounds = stage.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * WIDTH / bounds.width,
      y: (event.clientY - bounds.top) * HEIGHT / bounds.height,
      clientX: event.clientX,
      clientY: event.clientY,
    };
  }

  function drawSegment(from, to) {
    const context = frameCtx();
    context.save();
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = brushSize;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
    context.restore();
  }

  function fillRegion(startX, startY) {
    const image = frameCtx().getImageData(0, 0, WIDTH, HEIGHT);
    const pixels = image.data;
    const start = (startY * WIDTH + startX) * 4;
    const target = [pixels[start], pixels[start + 1], pixels[start + 2], pixels[start + 3]];
    const replacement = [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16), 255];
    if (target.every((value, index) => value === replacement[index])) return;
    recordFrameUndo("bucket fill");

    const tolerance = 24;
    const matches = (pixel) => !(pixels[pixel] === replacement[0] &&
      pixels[pixel + 1] === replacement[1] &&
      pixels[pixel + 2] === replacement[2] &&
      pixels[pixel + 3] === replacement[3]) &&
      Math.abs(pixels[pixel] - target[0]) <= tolerance &&
      Math.abs(pixels[pixel + 1] - target[1]) <= tolerance &&
      Math.abs(pixels[pixel + 2] - target[2]) <= tolerance &&
      Math.abs(pixels[pixel + 3] - target[3]) <= tolerance;
    const stack = [startX, startY];
    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      let left = x;
      let pixel = (y * WIDTH + left) * 4;
      while (left >= 0 && matches(pixel)) {
        left--;
        pixel -= 4;
      }
      left++;
      let above = false;
      let below = false;
      pixel = (y * WIDTH + left) * 4;
      for (let fillX = left; fillX < WIDTH && matches(pixel); fillX++, pixel += 4) {
        pixels[pixel] = replacement[0];
        pixels[pixel + 1] = replacement[1];
        pixels[pixel + 2] = replacement[2];
        pixels[pixel + 3] = replacement[3];
        if (y > 0) {
          const adjacent = pixel - WIDTH * 4;
          if (matches(adjacent)) {
            if (!above) stack.push(fillX, y - 1);
            above = true;
          } else above = false;
        }
        if (y < HEIGHT - 1) {
          const adjacent = pixel + WIDTH * 4;
          if (matches(adjacent)) {
            if (!below) stack.push(fillX, y + 1);
            below = true;
          } else below = false;
        }
      }
    }
    frameCtx().putImageData(image, 0, 0);
    render();
    renderFrames();
  }

  function fillLasso() {
    if (lassoPoints.length < 3) {
      $("#toolStatus").textContent = "Lasso fill needs at least 3 points.";
      render();
      return;
    }
    const context = frameCtx();
    recordFrameUndo("lasso fill");
    context.save();
    context.fillStyle = color;
    context.beginPath();
    lassoPoints.forEach(([x, y], index) => index ? context.lineTo(x, y) : context.moveTo(x, y));
    context.closePath();
    context.fill();
    context.restore();
    lassoPoints = [];
    lassoPointerActive = false;
    lassoPointerMoved = false;
    lassoLastPoint = null;
    render();
    renderFrames();
  }

  stage.addEventListener("pointerdown", (event) => {
    if (playing) return;
    const point = pointFromEvent(event);
    const x = Math.max(0, Math.min(WIDTH - 1, Math.floor(point.x)));
    const y = Math.max(0, Math.min(HEIGHT - 1, Math.floor(point.y)));
    if (tool === "eyedropper") {
      const pixel = frameCtx().getImageData(x, y, 1, 1).data;
      if (pixel[3]) selectColor(`#${[pixel[0], pixel[1], pixel[2]].map((item) => item.toString(16).padStart(2, "0")).join("")}`);
      setTool("pen");
    } else if (tool === "bucket") {
      fillRegion(x, y);
    } else if (tool === "lasso") {
      lassoPoints = [[point.x, point.y]];
      lassoPointerActive = true;
      lassoPointerMoved = false;
      lassoLastPoint = point;
      stage.setPointerCapture(event.pointerId);
      render();
    } else {
      recordFrameUndo("pen stroke");
      drawing = true;
      lastPoint = point;
      stage.setPointerCapture(event.pointerId);
      drawSegment(point, point);
      render();
    }
  });

  stage.addEventListener("pointermove", (event) => {
    const point = pointFromEvent(event);
    const stageBounds = stage.getBoundingClientRect();
    const wrapBounds = stage.parentElement.parentElement.getBoundingClientRect();
    cursor.style.left = `${point.clientX - wrapBounds.left}px`;
    cursor.style.top = `${point.clientY - wrapBounds.top}px`;
    cursor.style.width = `${Math.max(3, brushSize * stageBounds.width / WIDTH)}px`;
    cursor.style.height = `${Math.max(3, brushSize * stageBounds.height / HEIGHT)}px`;
    if (drawing) {
      drawSegment(lastPoint || point, point);
      lastPoint = point;
      render();
    } else if (tool === "lasso" && lassoPointerActive) {
      const x = Math.max(0, Math.min(WIDTH, point.x));
      const y = Math.max(0, Math.min(HEIGHT, point.y));
      if (!lassoLastPoint || Math.hypot(x - lassoLastPoint.x, y - lassoLastPoint.y) >= 5) {
        lassoPoints.push([x, y]);
        lassoLastPoint = { x, y };
        lassoPointerMoved = true;
      }
      render();
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      lassoPoints.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.lineTo(point.x, point.y);
      if (lassoPoints.length > 1) ctx.lineTo(lassoPoints[0][0], lassoPoints[0][1]);
      ctx.stroke();
      ctx.restore();
    }
  });

  function stopLassoDrawing(fillOnRelease) {
    if (!lassoPointerActive) return;
    const shouldFill = fillOnRelease && lassoPointerMoved && lassoPoints.length >= 3;
    lassoPointerActive = false;
    lassoPointerMoved = false;
    lassoLastPoint = null;
    if (shouldFill) fillLasso();
    else {
      lassoPoints = [];
      render();
    }
  }

  function stopDrawing() {
    if (!drawing) return;
    drawing = false;
    lastPoint = null;
    render();
    renderFrames();
  }
  stage.addEventListener("pointerup", stopDrawing);
  stage.addEventListener("pointercancel", stopDrawing);
  stage.addEventListener("pointerup", () => stopLassoDrawing(true));
  stage.addEventListener("pointercancel", () => stopLassoDrawing(false));
  stage.addEventListener("pointerleave", () => { if (!drawing) cursor.style.display = "none"; });
  stage.addEventListener("pointerenter", () => { if (tool === "pen" && !playing) cursor.style.display = "block"; });

  document.querySelectorAll(".tool-button").forEach((button) => button.addEventListener("click", () => setTool(button.dataset.tool)));
  sizeSlider.addEventListener("input", () => {
    brushSize = Number(sizeSlider.value);
    $("#brushSizeLabel").textContent = `${brushSize} px`;
    document.querySelectorAll(".size-presets button").forEach((button) => button.classList.toggle("selected", Number(button.dataset.size) === brushSize));
  });
  document.querySelectorAll(".size-presets button").forEach((button) => button.addEventListener("click", () => {
    sizeSlider.value = button.dataset.size;
    sizeSlider.dispatchEvent(new Event("input"));
  }));
  picker.addEventListener("input", () => selectColor(picker.value));
  hexInput.addEventListener("change", () => {
    const value = hexInput.value.startsWith("#") ? hexInput.value : `#${hexInput.value}`;
    if (/^#[0-9a-f]{6}$/i.test(value)) selectColor(value);
    else hexInput.value = color;
  });
  $("#saveColorButton").addEventListener("click", () => {
    if (!savedColors.some((item) => item.toUpperCase() === color)) {
      savedColors = [...savedColors, color].slice(-20);
      persistColors("flipbook-saved-colors", savedColors);
      renderSwatches();
    }
  });

  $("#soundModeToggle").addEventListener("change", (event) => {
    soundModeEnabled = event.currentTarget.checked;
    if (!soundModeEnabled) stopSounds();
    updateSoundControls();
  });
  soundFiles.addEventListener("change", () => {
    const files = Array.from(soundFiles.files || []);
    let added = 0;
    const rejected = [];
    files.forEach((file) => {
      if (!file.type.startsWith("audio/")) {
        rejected.push(file.name);
        return;
      }
      sounds.push({ id: nextSoundId++, name: file.name, url: URL.createObjectURL(file) });
      added++;
    });
    if (added) {
      populateSoundChoices(sounds[sounds.length - added].id);
    }
    if (rejected.length) setSoundStatus(`${added} audio ${added === 1 ? "file" : "files"} ready; skipped unsupported file${rejected.length === 1 ? "" : "s"}: ${rejected.join(", ")}.`);
    else if (added) setSoundStatus(`${added} audio ${added === 1 ? "file" : "files"} ready for this page session.`);
    soundFiles.value = "";
  });
  soundSelect.addEventListener("change", updateSoundControls);
  $("#addSoundCue").addEventListener("click", () => {
    const soundId = Number(soundSelect.value);
    if (!sounds.some((sound) => sound.id === soundId)) return;
    pushUndo({ type: "sound-cues", soundCues: cloneSoundCues(), label: "add sound cue" });
    soundCues.push({ id: nextCueId++, soundId, frame: currentFrame });
    renderFrames();
    setSoundStatus(`Sound cue added at frame ${currentFrame + 1} (${(currentFrame / fps()).toFixed(2)}s).`);
  });
  $("#previewSound").addEventListener("click", () => playSound(Number(soundSelect.value)));

  $("#onionToggle").addEventListener("click", (event) => {
    onionEnabled = !onionEnabled;
    event.currentTarget.classList.toggle("on", onionEnabled);
    event.currentTarget.setAttribute("aria-checked", String(onionEnabled));
    render();
  });
  document.querySelectorAll(".onion-step").forEach((button) => button.addEventListener("click", () => {
    onionCount = Number(button.dataset.onion);
    document.querySelectorAll(".onion-step").forEach((step) => step.classList.toggle("selected", step === button));
    render();
  }));

  function addFrame(source = frames[currentFrame], duplicateSounds = false) {
    const insertionIndex = currentFrame + 1;
    pushUndo({
      type: "add-frame",
      index: insertionIndex,
      previousCurrentFrame: currentFrame,
      soundCues: cloneSoundCues(),
      label: duplicateSounds ? "duplicate frame" : "new frame",
    });
    const duplicatedCues = duplicateSounds ? soundCues.filter((cue) => cue.frame === currentFrame) : [];
    soundCues.forEach((cue) => {
      if (cue.frame >= insertionIndex) cue.frame++;
    });
    duplicatedCues.forEach((cue) => soundCues.push({ id: nextCueId++, soundId: cue.soundId, frame: insertionIndex }));
    frames.splice(insertionIndex, 0, makeFrame(source));
    selectFrame(currentFrame + 1);
  }

  function reorderFrame(from, to, recordUndo = true, updateDisplay = true) {
    if (from === to) return;
    if (recordUndo) {
      pushUndo({
        type: "reorder-frame",
        from,
        to,
        previousCurrentFrame: currentFrame,
        soundCues: cloneSoundCues(),
        label: "reorder frames",
      });
    }

    const [frame] = frames.splice(from, 1);
    frames.splice(to, 0, frame);
    const moveIndex = (index) => {
      if (index === from) return to;
      if (from < to && index > from && index <= to) return index - 1;
      if (to < from && index >= to && index < from) return index + 1;
      return index;
    };
    soundCues = soundCues.map((cue) => ({ ...cue, frame: moveIndex(cue.frame) }));
    currentFrame = moveIndex(currentFrame);
    if (updateDisplay) {
      render();
      renderFrames();
    }
  }

  $("#addFrame").addEventListener("click", () => addFrame(makeFrame()));
  $("#duplicateFrame").addEventListener("click", () => addFrame(frames[currentFrame], true));
  $("#deleteFrame").addEventListener("click", () => {
    if (frames.length === 1) {
      recordFrameUndo("clear frame");
      frames[0].getContext("2d").clearRect(0, 0, WIDTH, HEIGHT);
      render();
      renderFrames();
      return;
    }
    pushUndo({
      type: "delete-frame",
      index: currentFrame,
      frame: frames[currentFrame],
      previousCurrentFrame: currentFrame,
      soundCues: cloneSoundCues(),
      label: "delete frame",
    });
    soundCues = soundCues
      .filter((cue) => cue.frame !== currentFrame)
      .map((cue) => ({ ...cue, frame: cue.frame > currentFrame ? cue.frame - 1 : cue.frame }));
    frames.splice(currentFrame, 1);
    selectFrame(Math.min(currentFrame, frames.length - 1));
  });

  function stopPlayback() {
    playing = false;
    clearInterval(playbackTimer);
    playbackTimer = null;
    $("#playIcon").textContent = "▶";
    $("#playText").textContent = "Play";
    $("#playButton").setAttribute("aria-label", "Play animation (Space)");
    stopSounds();
    render();
  }
  function togglePlayback() {
    if (playing) return stopPlayback();
    if (lassoPoints.length >= 3) fillLasso();
    else if (lassoPoints.length) {
      lassoPoints = [];
      lassoPointerActive = false;
      lassoPointerMoved = false;
      lassoLastPoint = null;
      render();
    }
    playing = true;
    $("#playIcon").textContent = "Ⅱ";
    $("#playText").textContent = "Pause";
    $("#playButton").setAttribute("aria-label", "Pause animation (Space)");
    playSoundCuesAtFrame(currentFrame);
    playbackTimer = setInterval(() => {
      currentFrame = (currentFrame + 1) % frames.length;
      playSoundCuesAtFrame(currentFrame);
      render();
      renderFrames();
    }, 1000 / fps());
  }
  $("#playButton").addEventListener("click", togglePlayback);

  async function downloadAnimation() {
    const button = $("#downloadButton");
    if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
      $("#toolStatus").textContent = "Animation video download is not supported in this browser.";
      return;
    }

    const formats = [
      { mimeType: "video/webm;codecs=vp9", extension: "webm" },
      { mimeType: "video/webm;codecs=vp8", extension: "webm" },
      { mimeType: "video/webm", extension: "webm" },
      { mimeType: "video/mp4", extension: "mp4" },
    ];
    const supportsType = MediaRecorder.isTypeSupported;
    const format = typeof supportsType === "function" ? formats.find(({ mimeType }) => supportsType.call(MediaRecorder, mimeType)) : null;
    if (typeof supportsType === "function" && !format) {
      $("#toolStatus").textContent = "This browser cannot record a supported animation video format.";
      return;
    }

    const exportFrames = frames.map((frame) => makeFrame(frame));
    const exportFps = fps();
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const exportContext = canvas.getContext("2d");
    if (!exportContext) {
      $("#toolStatus").textContent = "Could not create the animation export canvas.";
      return;
    }

    let stream;
    let recorder;
    button.disabled = true;
    button.textContent = "Exporting…";
    $("#toolStatus").textContent = "Exporting animation video…";
    try {
      stream = canvas.captureStream(exportFps);
      recorder = format ? new MediaRecorder(stream, { mimeType: format.mimeType }) : new MediaRecorder(stream);
      const recording = new Promise((resolve, reject) => {
        const chunks = [];
        recorder.addEventListener("dataavailable", (event) => {
          if (event.data.size) chunks.push(event.data);
        });
        recorder.addEventListener("error", (event) => reject(event.error || new Error("The browser could not record the animation.")), { once: true });
        recorder.addEventListener("stop", () => resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" })), { once: true });
      });
      const drawExportFrame = (frame) => {
        exportContext.fillStyle = "#ffffff";
        exportContext.fillRect(0, 0, WIDTH, HEIGHT);
        exportContext.drawImage(frame, 0, 0);
      };
      recorder.start(100);
      for (const frame of exportFrames) {
        drawExportFrame(frame);
        await new Promise((resolve) => window.setTimeout(resolve, 1000 / exportFps));
      }
      recorder.stop();
      const blob = await recording;
      if (!blob.size) throw new Error("The browser returned an empty video.");

      const extension = format?.extension || "webm";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `flipbook-animation.${extension}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      $("#toolStatus").textContent = soundCues.length
        ? `Downloaded animation.${extension}; audio cues are not included in the video.`
        : `Downloaded animation.${extension}.`;
    } catch (error) {
      if (recorder && recorder.state !== "inactive") recorder.stop();
      $("#toolStatus").textContent = `Could not export animation: ${error.message}`;
    } finally {
      if (stream) stream.getTracks().forEach((track) => track.stop());
      button.disabled = false;
      button.textContent = "Download";
    }
  }
  $("#downloadButton").addEventListener("click", downloadAnimation);

  $("#fpsInput").addEventListener("change", () => {
    $("#fpsInput").value = fps();
    renderFrames();
    if (playing) {
      clearInterval(playbackTimer);
      playbackTimer = setInterval(() => {
        currentFrame = (currentFrame + 1) % frames.length;
        render();
        renderFrames();
      }, 1000 / fps());
    }
  });

  document.addEventListener("keydown", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable) return;
    if (event.code === "Space") {
      event.preventDefault();
      togglePlayback();
    } else if (event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (playing) stopPlayback();
      undo();
    } else if (event.key.toLowerCase() === "n") {
      event.preventDefault();
      if (playing) stopPlayback();
      addFrame(makeFrame());
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      if (playing) stopPlayback();
      selectFrame((currentFrame + (event.key === "ArrowRight" ? 1 : -1) + frames.length) % frames.length);
    } else if (event.key.toLowerCase() === "b") setTool("pen");
    else if (event.key.toLowerCase() === "g") setTool("bucket");
    else if (event.key.toLowerCase() === "i") setTool("eyedropper");
    else if (event.key.toLowerCase() === "l") setTool("lasso");
  });

  renderSwatches();
  render();
  renderFrames();
})();
