"use strict";

globalThis.ArchiveImages = (() => {
  const U = ThalamarkUI;
  const types = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/heic", "image/heif"]);

  async function thumbnail(source, signal) {
    const image = new Image();
    const url = URL.createObjectURL(source);
    const canvas = document.createElement("canvas");
    function release() {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    }
    signal.addEventListener("abort", release, {once: true});
    try {
      image.src = url;
      await image.decode();
      if (signal.aborted) return;
      const scale = Math.min(1, 192 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      return await new Promise(resolve => canvas.toBlob(resolve, "image/webp", .8));
    } finally {
      signal.removeEventListener("abort", release);
      release();
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  function loadThumbnails(targets, read) {
    if (!targets.size) return;
    const lifetime = new AbortController();
    const {signal} = lifetime;
    const queue = new Set();
    const urls = new Map();
    let loading = false;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) queue.add(entry.target);
        else queue.delete(entry.target);
      }
      load();
    });

    async function load() {
      if (loading) return;
      loading = true;
      while (!signal.aborted && queue.size) {
        const target = queue.values().next().value;
        queue.delete(target);
        observer.unobserve(target);
        const {image, file, placeholder} = targets.get(target);
        try {
          const source = await read(file, signal);
          if (!source || signal.aborted) continue;
          const blob = await thumbnail(source, signal);
          if (!blob || signal.aborted) continue;
          const url = URL.createObjectURL(blob);
          urls.set(image, url);
          image.src = url;
          image.hidden = false;
          placeholder.setAttribute("hidden", "");
        } catch {
          // The file icon remains available if Safari cannot decode the image.
        }
      }
      loading = false;
    }

    for (const target of targets.keys()) observer.observe(target);
    return () => {
      lifetime.abort();
      observer.disconnect();
      queue.clear();
      for (const [image, url] of urls) {
        image.removeAttribute("src");
        URL.revokeObjectURL(url);
      }
    };
  }

  function preview(surface, name, onClose) {
    const dialog = U.element("dialog");
    dialog.className = "archive-image-preview";
    dialog.setAttribute("aria-label", name);
    const header = U.element("header");
    const title = U.element("h2", name);
    const stage = U.element("div");
    stage.className = "archive-image-stage";
    stage.tabIndex = 0;
    stage.setAttribute("role", "group");
    stage.setAttribute("aria-label", "Image. Use arrow keys to pan when zoomed.");
    const notes = U.status();
    const image = U.element("img");
    image.alt = name;
    image.hidden = true;
    const points = new Map();
    const maxScale = 8;
    let scale = 1;
    let x = 0;
    let y = 0;
    let url;

    function center() {
      const box = stage.getBoundingClientRect();
      return {x: box.left + box.width / 2, y: box.top + box.height / 2};
    }

    const zoomOut = U.button("−", () => zoom(scale / 1.5, center(), center()));
    const zoomIn = U.button("+", () => zoom(scale * 1.5, center(), center()));
    const fit = U.button("Fit", () => zoom(1, center(), center()));
    zoomOut.setAttribute("aria-label", "Zoom out");
    zoomIn.setAttribute("aria-label", "Zoom in");
    fit.setAttribute("aria-label", "Fit image");
    const exit = U.button("Close", close);
    exit.autofocus = true;
    header.append(title, zoomOut, fit, zoomIn, exit);
    stage.append(image, notes);
    dialog.append(header, stage);

    function paint() {
      const limitX = Math.max(0, (image.offsetWidth * scale - stage.clientWidth) / 2);
      const limitY = Math.max(0, (image.offsetHeight * scale - stage.clientHeight) / 2);
      x = Math.max(-limitX, Math.min(limitX, x));
      y = Math.max(-limitY, Math.min(limitY, y));
      image.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(${scale})`;
      zoomOut.disabled = fit.disabled = image.hidden || scale <= 1;
      zoomIn.disabled = image.hidden || scale >= maxScale;
    }

    stage.addEventListener("keydown", event => {
      if (!event.isTrusted || scale <= 1) return;
      const offset = {ArrowLeft: [32, 0], ArrowRight: [-32, 0], ArrowUp: [0, 32], ArrowDown: [0, -32]}[event.key];
      if (!offset) return;
      event.preventDefault();
      x += offset[0];
      y += offset[1];
      paint();
    });

    function zoom(next, before, after) {
      if (image.hidden) return;
      const origin = center();
      next = Math.max(1, Math.min(maxScale, next));
      const ratio = next / scale;
      x = after.x - origin.x - (before.x - origin.x - x) * ratio;
      y = after.y - origin.y - (before.y - origin.y - y) * ratio;
      scale = next;
      paint();
    }

    function gesture() {
      const [first, second] = points.values();
      if (!second) return first;
      return {x: (first.x + second.x) / 2, y: (first.y + second.y) / 2,
        distance: Math.hypot(first.x - second.x, first.y - second.y)};
    }

    stage.addEventListener("pointerdown", event => {
      if (!event.isTrusted || event.button !== 0 || image.hidden || points.size >= 2) return;
      stage.setPointerCapture(event.pointerId);
      points.set(event.pointerId, {x: event.clientX, y: event.clientY});
    });
    stage.addEventListener("pointermove", event => {
      if (!event.isTrusted || !points.has(event.pointerId)) return;
      const before = gesture();
      points.set(event.pointerId, {x: event.clientX, y: event.clientY});
      const after = gesture();
      zoom(before.distance ? scale * after.distance / before.distance : scale, before, after);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      stage.addEventListener(type, event => {
        if (event.isTrusted) points.delete(event.pointerId);
      });
    }
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      close();
    });
    image.addEventListener("load", () => {
      image.hidden = false;
      paint();
    });
    image.addEventListener("error", () => {
      if (!url) return;
      release();
      notes.textContent = "Safari could not display this image.";
    });

    const observer = new ResizeObserver(paint);
    function release() {
      if (url) URL.revokeObjectURL(url);
      url = undefined;
      image.removeAttribute("src");
      image.hidden = true;
    }
    function close() {
      if (!dialog.isConnected) return;
      observer.disconnect();
      points.clear();
      release();
      dialog.close();
      dialog.replaceChildren();
      dialog.remove();
      onClose();
    }
    surface.append(dialog);
    dialog.showModal();
    observer.observe(stage);
    paint();
    return {
      close, notes,
      show(bytes, mime) {
        if (!dialog.isConnected) return;
        url = URL.createObjectURL(new Blob([bytes], {type: mime}));
        image.src = url;
      }
    };
  }

  return {supports: mime => types.has(mime), loadThumbnails, preview};
})();
