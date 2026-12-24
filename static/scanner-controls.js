// Панель управления камерой сканера штрихкодов.
// Добавляет кнопки фонарика и цифрового зума, НО только если устройство
// и браузер их действительно поддерживают (Android Chrome — да;
// iPhone/Safari — камера не отдаёт таких возможностей, кнопки не показываем).
//
// Использование: attachScannerControls(html5QrcodeInstance, readerElement)
// — вызвать сразу после успешного scanner.start(...).
(function () {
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

    // Убираем панель от предыдущего открытия сканера.
    const existing = readerElement.parentElement.querySelector(":scope > .scanner-controls");
    if (existing) {
      existing.remove();
    }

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
    if (!torchSupported && !zoomSupported) {
      // Устройство не отдаёт фонарик/зум (ПК: у веб-камеры нет вспышки;
      // iPhone/Safari: не реализует эти API) — показываем пояснение,
      // чтобы было понятно, почему кнопок нет.
      const hint = document.createElement("div");
      hint.className = "scanner-controls scanner-controls-hint";
      hint.textContent =
        "💡 Фонарик и зум камеры поддерживаются на Android-телефонах — " +
        "на этом устройстве их нет.";
      readerElement.insertAdjacentElement("afterend", hint);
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

    readerElement.insertAdjacentElement("afterend", bar);
    return bar;
  };
})();
