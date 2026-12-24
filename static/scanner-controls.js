// Панель управления камерой сканера штрихкодов.
// Добавляет кнопки фонарика и цифрового зума, НО только если устройство
// и браузер их действительно поддерживают (Android Chrome — да;
// iPhone/Safari — камера не отдаёт таких возможностей, кнопки не показываем).
//
// Использование: attachScannerControls(html5QrcodeInstance, readerElement)
// — вызвать сразу после успешного scanner.start(...).
(function () {
  // Версия панели управления сканером. Если вы видите другую цифру —
  // значит браузер отдал НОВЫЙ файл; если старую или строку нет вовсе —
  // обновите страницу с очисткой кэша (Ctrl+F5 / Загрузить без кэша).
  const SCANNER_CONTROLS_VERSION = "v5";

  // --- Звуковые сигналы сканера (общие для всех страниц) ---
  // Двухтон при удачном скане, низкий гудок — когда товар не найден.
  // Генерируются через Web Audio без внешних файлов. Контекст создаётся
  // и возобновляется по клику (требование autoplay-политики браузеров).
  let scanAudioCtx = null;

  window.initScanAudio = function () {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) {
        return;
      }
      if (!scanAudioCtx) {
        scanAudioCtx = new Ctx();
      }
      if (scanAudioCtx.state === "suspended") {
        scanAudioCtx.resume();
      }
    } catch (error) {
      scanAudioCtx = null;
    }
  };

  function playScanTone(freq, start, duration, type) {
    const osc = scanAudioCtx.createOscillator();
    const gain = scanAudioCtx.createGain();
    osc.type = type || "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.28, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(scanAudioCtx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  // Вибрация в те же моменты, что и звук: короткая двойная — удачно,
  // длинная двойная — не найдено. Работает на Android; iOS/Safari
  // не даёт сайтам вибрировать (там будет только звук).
  function vibrateScan(kind) {
    try {
      if (typeof navigator.vibrate !== "function") {
        return;
      }
      if (kind === "ok") {
        navigator.vibrate([60, 40, 60]);
      } else {
        navigator.vibrate([300, 70, 300]);
      }
    } catch (error) {
      // Вибрация не критична — игнорируем.
    }
  }

  window.playScanSound = function (kind) {
    vibrateScan(kind);
    window.initScanAudio();
    if (!scanAudioCtx) {
      return;
    }
    try {
      const now = scanAudioCtx.currentTime;
      if (kind === "ok") {
        // Удачно: два восходящих тона (бип-бип вверх).
        playScanTone(880, now, 0.09);
        playScanTone(1320, now + 0.11, 0.13);
      } else {
        // Не найдено: низкий гудок дважды, «неверно».
        playScanTone(220, now, 0.16, "square");
        playScanTone(170, now + 0.2, 0.22, "square");
      }
    } catch (error) {
      // Звук не критичен — игнорируем.
    }
  };

  function getCapabilitiesSafe(scanner) {
    try {
      if (!scanner || typeof scanner.getRunningTrackCameraCapabilities !== "function") {
        return null;
      }
      return scanner.getRunningTrackCameraCapabilities();
    } catch (error) {
      return null;
    }
  }

  function createButton(label, className) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className || "scanner-control-btn";
    button.textContent = label;
    return button;
  }

  // Рамка-прицел с бегущей линией поверх видео: видно, что область —
  // сканер и куда целиться. На распознавание не влияет (кадр декодируется
  // целиком), это чисто визуальный ориентир.
  function attachScannerOverlay(readerElement) {
    if (!readerElement) {
      return;
    }
    const existing = readerElement.querySelector(":scope > .scanner-overlay");
    if (existing) {
      existing.remove();
    }
    const overlay = document.createElement("div");
    overlay.className = "scanner-overlay";
    overlay.innerHTML =
      '<div class="scanner-frame">' +
      '<span class="scanner-corner scanner-corner-tl"></span>' +
      '<span class="scanner-corner scanner-corner-tr"></span>' +
      '<span class="scanner-corner scanner-corner-bl"></span>' +
      '<span class="scanner-corner scanner-corner-br"></span>' +
      '<span class="scanner-line"></span>' +
      "</div>";
    readerElement.appendChild(overlay);
  }

  // Включает в ZXing режим TRY_HARDER: декодер повторяет попытку
  // повёрнутым на 90° кадром — штрихкод читается и вертикально, не только
  // горизонтально. Подсказка лежит в Map hints и читается при каждом
  // кадре, поэтому достаточно выставить её один раз после start().
  function enableAnyOrientation(scanner) {
    try {
      const qrcode = scanner && scanner.qrcode;
      if (!qrcode) {
        return false;
      }
      let patched = false;
      for (const name of ["primaryDecoder", "secondaryDecoder"]) {
        const hints = qrcode[name] && qrcode[name].hints;
        if (hints instanceof Map) {
          // TRY_HARDER — единственная подсказка, выставленная в false.
          for (const [key, value] of hints) {
            if (value === false) {
              hints.set(key, true);
              patched = true;
            }
          }
        }
      }
      return patched;
    } catch (error) {
      return false;
    }
  }

  function buildTorchControl(torchFeature) {
    const button = createButton("💡 Включить фонарик");
    let torchOn = false;
    const render = () => {
      button.textContent = torchOn ? "💡 Выключить фонарик" : "💡 Включить фонарик";
      button.classList.toggle("active", torchOn);
    };
    render();
    button.addEventListener("click", async () => {
      try {
        await torchFeature.apply(!torchOn);
        torchOn = !torchOn;
        render();
      } catch (error) {
        // Устройство отклонило ограничение — убираем кнопку.
        button.remove();
      }
    });
    return button;
  }

  function buildZoomControls(zoomFeature) {
    let currentZoom = null;
    try {
      currentZoom = zoomFeature.value();
    } catch (error) {
      currentZoom = null;
    }

    const wrap = document.createElement("span");
    wrap.className = "scanner-zoom-group";

    const readRange = () => {
      let min, max, step;
      try {
        min = zoomFeature.min();
        max = zoomFeature.max();
        step = zoomFeature.step() || 0.1;
      } catch (error) {
        return null;
      }
      if (typeof min !== "number" || typeof max !== "number") {
        return null;
      }
      if (typeof currentZoom !== "number" || currentZoom < min || currentZoom > max) {
        currentZoom = min;
      }
      return { min, max, step };
    };

    const apply = async (delta) => {
      const range = readRange();
      if (!range) {
        return;
      }
      const next = Math.min(range.max, Math.max(range.min, currentZoom + delta * range.step));
      if (next === currentZoom) {
        return;
      }
      try {
        await zoomFeature.apply(next);
        currentZoom = next;
        if (typeof renderLabel === "function") {
          renderLabel();
        }
      } catch (error) {
        // Зум не применился — ничего не делаем.
      }
    };

    const minus = createButton("🔍−");
    minus.setAttribute("aria-label", "Уменьшить зум");
    minus.addEventListener("click", () => apply(-1));

    const plus = createButton("🔍+");
    plus.setAttribute("aria-label", "Увеличить зум");
    plus.addEventListener("click", () => apply(1));

    const label = createButton("Зум", "scanner-control-btn scanner-zoom-label");
    label.disabled = true;
    const renderLabel = () => {
      label.textContent = typeof currentZoom === "number"
        ? `Зум ${currentZoom.toFixed(1)}×`
        : "Зум";
    };
    renderLabel();

    wrap.appendChild(minus);
    wrap.appendChild(label);
    wrap.appendChild(plus);
    return wrap;
  }

  window.attachScannerControls = function (scanner, readerElement) {
    if (!readerElement || !readerElement.parentElement) {
      return null;
    }

    // Рамка-прицел — всегда, независимо от возможностей камеры.
    attachScannerOverlay(readerElement);
    // Чтение штрихкода под любым углом (горизонтально и вертикально).
    const anyOrientation = enableAnyOrientation(scanner);

    // Убираем панель от предыдущего открытия сканера.
    readerElement.parentElement
      .querySelectorAll(":scope > .scanner-controls, :scope > .scanner-controls-status")
      .forEach((node) => node.remove());

    const caps = getCapabilitiesSafe(scanner);

    let torchFeature = null;
    let zoomFeature = null;
    if (caps) {
      try {
        torchFeature = typeof caps.torchFeature === "function" ? caps.torchFeature() : null;
      } catch (error) {
        torchFeature = null;
      }
      try {
        zoomFeature = typeof caps.zoomFeature === "function" ? caps.zoomFeature() : null;
      } catch (error) {
        zoomFeature = null;
      }
    }

    const torchSupported = !!(torchFeature && torchFeature.isSupported());
    const zoomSupported = !!(zoomFeature && zoomFeature.isSupported());

    // Строка-маркер: видно, что НОВЫЙ код загружен, и почему кнопок нет.
    const status = document.createElement("div");
    status.className = "scanner-controls-status";
    const orientationPart = anyOrientation ? "угол: любой" : "угол: обычный";
    if (torchSupported || zoomSupported) {
      const parts = [`Сканер ${SCANNER_CONTROLS_VERSION}`];
      parts.push(torchSupported ? "фонарик: есть" : "фонарик: нет");
      parts.push(zoomSupported ? "зум: есть" : "зум: нет");
      parts.push(orientationPart);
      status.textContent = parts.join(" · ");
    } else {
      status.textContent =
        `Сканер ${SCANNER_CONTROLS_VERSION} · ${orientationPart} · ` +
        "💡 фонарик и зум не поддерживаются " +
        "на этом устройстве (нужен Android-телефон; iPhone/Safari и ПК их не отдают).";
    }
    readerElement.insertAdjacentElement("afterend", status);

    if (!torchSupported && !zoomSupported) {
      return null;
    }

    const bar = document.createElement("div");
    bar.className = "scanner-controls";

    if (torchSupported) {
      bar.appendChild(buildTorchControl(torchFeature));
    }
    if (zoomSupported) {
      bar.appendChild(buildZoomControls(zoomFeature));
    }

    status.insertAdjacentElement("afterend", bar);
    return bar;
  };
})();
