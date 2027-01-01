(function () {
  "use strict";

  const REPO = "patient-systems/patient-adt";
  const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
  const RELEASES_URL = `https://github.com/${REPO}/releases`;

  const statusEl = document.getElementById("release-status");
  const heroMetaEl = document.getElementById("hero-release-note");
  const heroDownloadBtn = document.getElementById("hero-download-btn");
  const heroServerLink = document.getElementById("hero-server-link");
  const downloadStartedEl = document.getElementById("download-started-note");
  const clientBtn = document.getElementById("client-download-btn");
  const clientAlt = document.getElementById("client-alt-link");
  const clientMeta = document.getElementById("client-meta");
  const serverBtn = document.getElementById("server-download-btn");
  const serverMeta = document.getElementById("server-meta");
  const checksumLink = document.getElementById("checksum-link");
  const releasePageLink = document.getElementById("release-page-link");
  const serverFilesList = document.getElementById("server-files-list");

  function bindDownloadFeedback() {
    const triggers = document.querySelectorAll("[data-direct-download]");
    triggers.forEach((el) => {
      el.addEventListener("click", () => {
        if (!downloadStartedEl) return;
        const label = el.getAttribute("data-direct-download") || "البرنامج";
        downloadStartedEl.textContent = `بدأ تحميل ${label} — بعد اكتماله افتح الملف لبدء التثبيت. إن ظهرت رسالة أمان Windows، اضغط «More info» ثم «Run anyway».`;
        downloadStartedEl.hidden = false;
      });
    });
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(1)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
  }

  function findAsset(assets, predicate) {
    return assets.find((a) => a && typeof a.name === "string" && predicate(a.name));
  }

  async function hydrateLatestRelease() {
    try {
      const res = await fetch(API_URL, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) {
        return;
      }
      const release = await res.json();
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const tag = typeof release.tag_name === "string" ? release.tag_name : "";

      if (releasePageLink && release.html_url) {
        releasePageLink.href = release.html_url;
      }

      const msi = findAsset(assets, (n) => /\.msi$/i.test(n));
      const exeInstaller = findAsset(assets, (n) => /^patient-adt_.*setup\.exe$/i.test(n));
      const primaryClient = exeInstaller || msi;
      const secondaryClient = exeInstaller && msi ? msi : null;

      if (primaryClient) {
        const sizeLabel = formatSize(primaryClient.size);
        if (heroDownloadBtn) {
          heroDownloadBtn.href = primaryClient.browser_download_url;
        }
        if (clientBtn) {
          clientBtn.href = primaryClient.browser_download_url;
          clientBtn.textContent = sizeLabel
            ? `تحميل تطبيق الاستقبال (${sizeLabel})`
            : "تحميل تطبيق الاستقبال";
        }
        if (clientMeta) {
          const parts = [];
          if (tag) parts.push(`الإصدار ${tag}`);
          parts.push("Windows 10 و11");
          if (sizeLabel) parts.push(sizeLabel);
          clientMeta.textContent = parts.join(" · ");
        }
        if (heroMetaEl) {
          heroMetaEl.textContent = "";
          const summaryParts = [];
          if (tag) summaryParts.push(`الإصدار ${tag}`);
          summaryParts.push("Windows 10 و11");
          if (sizeLabel) summaryParts.push(sizeLabel);
          summaryParts.push("مجاني دون إنترنت");
          heroMetaEl.append(document.createTextNode(`${summaryParts.join(" · ")} · `));
          const helpLink = document.createElement("a");
          helpLink.className = "inline-meta-link";
          helpLink.href = "#downloads";
          helpLink.textContent = "أي ملف أختار؟";
          heroMetaEl.append(helpLink);
        }
      }

      if (secondaryClient && clientAlt) {
        clientAlt.href = secondaryClient.browser_download_url;
        clientAlt.textContent = `نسخة بديلة (${formatSize(secondaryClient.size)})`;
        clientAlt.hidden = false;
      }

      if (tag && statusEl) {
        statusEl.textContent = `لتشغيل النظام في المستشفى تحتاج ملفين فقط (الإصدار ${tag}): تطبيق لكل جهاز استقبال، وخادم واحد يُثبّت مرة واحدة على الجهاز الرئيسي.`;
      }

      const serverSetupExe = findAsset(
        assets,
        (n) => /^patient-adt-server-setup\.exe$/i.test(n),
      );
      const serverNames = [
        "patient-adt-server.exe",
        "patient-adt-seed.exe",
        "setup-server.ps1",
        "install-server-service.ps1",
        "uninstall-server-service.ps1",
      ];
      const serverAssets = serverNames
        .map((target) => findAsset(assets, (n) => n.toLowerCase() === target))
        .filter(Boolean);
      const checksums = findAsset(assets, (n) => /SHA256SUMS\.txt$/i.test(n));

      if (serverSetupExe) {
        const sizeLabel = formatSize(serverSetupExe.size);
        if (heroServerLink) {
          heroServerLink.href = serverSetupExe.browser_download_url;
        }
        if (serverBtn) {
          serverBtn.href = serverSetupExe.browser_download_url;
          serverBtn.textContent = sizeLabel
            ? `تحميل الخادم المركزي (${sizeLabel})`
            : "تحميل الخادم المركزي";
        }
        if (serverMeta) {
          const parts = [];
          if (tag) parts.push(`الإصدار ${tag}`);
          parts.push("Windows 10 و11");
          if (sizeLabel) parts.push(sizeLabel);
          serverMeta.textContent = parts.join(" · ");
        }
      } else if (serverBtn) {
        serverBtn.href = release.html_url || RELEASES_URL;
      }

      if (serverFilesList && serverAssets.length > 0) {
        serverFilesList.innerHTML = "";
        for (const asset of serverAssets) {
          const li = document.createElement("li");
          const a = document.createElement("a");
          a.href = asset.browser_download_url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.dir = "ltr";
          const sz = formatSize(asset.size);
          a.textContent = sz ? `${asset.name} (${sz})` : asset.name;
          li.appendChild(a);
          serverFilesList.appendChild(li);
        }
        serverFilesList.hidden = false;
      }

      if (checksums && checksumLink) {
        checksumLink.href = checksums.browser_download_url;
        checksumLink.hidden = false;
      }
    } catch {
      // Quietly keep the safe static direct-download fallback URLs.
    }
  }


  function initPreviewTabs() {
    const previewEl = document.querySelector(".app-preview");
    const tablist = document.querySelector(".preview-tabs");
    const indicator = document.querySelector(".preview-tab-indicator");
    const progressEl = document.querySelector(".preview-tab-progress");
    const tabs = Array.from(document.querySelectorAll("[data-preview-tab]"));
    if (!previewEl || tabs.length === 0) return;

    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let currentIndex = Math.max(0, tabs.findIndex((t) => t.classList.contains("active")));
    let isManual = reduceMotion;
    let isHovered = false;
    let isFocused = false;
    let isVisible = true;

    function syncCycleState() {
      previewEl.classList.toggle("is-manual", isManual);
      previewEl.classList.toggle("is-cycling", !isManual);
      previewEl.classList.toggle("is-paused", !isManual && (isHovered || isFocused || !isVisible));
    }

    function restartProgress() {
      if (!progressEl || isManual) return;
      previewEl.classList.remove("is-cycling");
      void progressEl.offsetWidth;
      previewEl.classList.add("is-cycling");
      syncCycleState();
    }

    function stopAutoCycle() {
      if (isManual) return;
      isManual = true;
      syncCycleState();
    }

    function moveIndicator(activeTab) {
      if (!tablist || !indicator) return;
      const listRect = tablist.getBoundingClientRect();
      const tabRect = activeTab.getBoundingClientRect();
      // Compute logical inline-start offset in RTL (distance from right edge of tablist).
      const inlineStartOffset = listRect.right - tabRect.right;
      indicator.style.inlineSize = `${tabRect.width}px`;
      indicator.style.transform = `translateX(${-inlineStartOffset}px)`;
    }

    function activate(targetTab, focusTab, fromAuto) {
      if (!fromAuto) stopAutoCycle();
      currentIndex = tabs.indexOf(targetTab);
      for (const tab of tabs) {
        const isActive = tab === targetTab;
        const panelId = tab.getAttribute("aria-controls");
        const panel = panelId ? document.getElementById(panelId) : null;
        tab.setAttribute("aria-selected", isActive ? "true" : "false");
        tab.classList.toggle("active", isActive);
        tab.tabIndex = isActive ? 0 : -1;
        if (panel) {
          panel.hidden = !isActive;
          if (isActive) {
            // Restart entrance animation cleanly on every switch.
            panel.style.animation = "none";
            void panel.offsetWidth;
            panel.style.animation = "";
          }
        }
      }
      moveIndicator(targetTab);
      if (fromAuto) restartProgress();
      if (focusTab) targetTab.focus();
    }

    const initialTab = tabs[currentIndex];
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => moveIndicator(initialTab));
    }
    requestAnimationFrame(() => moveIndicator(initialTab));
    window.addEventListener("resize", () => moveIndicator(tabs[currentIndex]));

    // Advance automatically when the active progress bar finishes sweeping.
    if (progressEl) {
      progressEl.addEventListener("animationend", (event) => {
        if (event.animationName !== "previewProgress" || isManual) return;
        const nextIndex = (currentIndex + 1) % tabs.length;
        activate(tabs[nextIndex], false, true);
      });
    }

    // Pause while the user hovers over or focuses inside the preview window.
    previewEl.addEventListener("mouseenter", () => {
      isHovered = true;
      syncCycleState();
    });
    previewEl.addEventListener("mouseleave", () => {
      isHovered = false;
      syncCycleState();
    });
    previewEl.addEventListener("focusin", () => {
      isFocused = true;
      syncCycleState();
    });
    previewEl.addEventListener("focusout", (event) => {
      if (!previewEl.contains(event.relatedTarget)) {
        isFocused = false;
        syncCycleState();
      }
    });

    // Pause when scrolled out of view so it never cycles off-screen.
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          isVisible = entries.some((entry) => entry.isIntersecting);
          syncCycleState();
        },
        { threshold: 0.25 },
      );
      observer.observe(previewEl);
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => activate(tab, false, false));
      tab.addEventListener("keydown", (event) => {
        // RTL keyboard convention: ArrowLeft advances forward, ArrowRight goes back.
        let nextIndex = -1;
        if (event.key === "ArrowLeft") {
          nextIndex = (index + 1) % tabs.length;
        } else if (event.key === "ArrowRight") {
          nextIndex = (index - 1 + tabs.length) % tabs.length;
        } else if (event.key === "Home") {
          nextIndex = 0;
        } else if (event.key === "End") {
          nextIndex = tabs.length - 1;
        }
        if (nextIndex >= 0) {
          event.preventDefault();
          activate(tabs[nextIndex], true, false);
        }
      });
    });

    // Real interactive filter & search inside Tab 1 (sample records only).
    const searchInput = document.getElementById("preview-search-input");
    const filterButtons = Array.from(document.querySelectorAll("[data-preview-filter]"));
    const tableBody = document.getElementById("preview-table-body");
    const emptyRow = document.getElementById("preview-empty-row");
    const dataRows = tableBody
      ? Array.from(tableBody.querySelectorAll("tr[data-status]"))
      : [];
    let activeFilter = "all";

    function applyPreviewFilter() {
      const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
      let visibleCount = 0;
      for (const row of dataRows) {
        const matchesStatus = activeFilter === "all" || row.dataset.status === activeFilter;
        const matchesQuery = !query || (row.textContent || "").toLowerCase().includes(query);
        const show = matchesStatus && matchesQuery;
        row.hidden = !show;
        if (show) visibleCount += 1;
      }
      if (emptyRow) emptyRow.hidden = visibleCount > 0;
    }

    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        stopAutoCycle();
        activeFilter = btn.dataset.previewFilter || "all";
        for (const other of filterButtons) {
          const isCurrent = other === btn;
          other.classList.toggle("active", isCurrent);
          other.setAttribute("aria-pressed", isCurrent ? "true" : "false");
        }
        applyPreviewFilter();
      });
    });

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        stopAutoCycle();
        applyPreviewFilter();
      });
    }

    syncCycleState();
  }

  bindDownloadFeedback();
  initPreviewTabs();
  hydrateLatestRelease();
})();
